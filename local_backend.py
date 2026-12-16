#!/usr/bin/env python3
"""Local SQLite replacement for the small Supabase Auth/PostgREST surface Nyxhost uses."""
import base64, hashlib, hmac, json, os, secrets, sqlite3, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

ROOT=os.path.dirname(os.path.abspath(__file__))
DB=os.path.join(ROOT,"owlcast.db")
ANON="owlcast-local-public-key"
JWT_SECRET=os.environ.get("NYXHOST_JWT_SECRET","change-this-local-owlcast-secret-before-public-hosting")
PUBLIC=os.environ.get("NYXHOST_PUBLIC","")=="1"          # set by app.py when NYXHOST_DOMAIN is configured
ALLOW_ORIGIN=os.environ.get("NYXHOST_CORS_ORIGIN","*")   # locked to https://<domain> in public mode
API_BIND=os.environ.get("NYXHOST_API_BIND","0.0.0.0")    # 127.0.0.1 in public mode (never exposed directly)
TRUST_PROXY=os.environ.get("NYXHOST_TRUST_PROXY","")=="1"
CLIENT_IP_HEADER=os.environ.get("NYXHOST_CLIENT_IP_HEADER","x-forwarded-for").lower()
MAX_BODY=2*1024*1024
# Service-role key: always from the environment; if missing, a random one (never a known default).
SERVICE_KEY=os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or secrets.token_urlsafe(48)
_RATE={}

SCHEMA="""
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,created_at TEXT NOT NULL,raw_user_meta_data TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY,email TEXT NOT NULL,name TEXT DEFAULT '',avatar TEXT DEFAULT '',plan TEXT DEFAULT 'NONE',language TEXT DEFAULT 'en',daily_limit INTEGER DEFAULT 0,daily_sent INTEGER DEFAULT 0,daily_sent_date TEXT DEFAULT '',bound_ip TEXT DEFAULT '',expires_at TEXT,revoked INTEGER DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_roles(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,role TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(user_id,role));
CREATE TABLE IF NOT EXISTS discord_accounts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,discord_user_id TEXT DEFAULT '',username TEXT NOT NULL,global_name TEXT DEFAULT '',avatar_url TEXT DEFAULT '',token_encrypted TEXT NOT NULL,token_masked TEXT NOT NULL,status TEXT DEFAULT 'active',auto_reply_enabled INTEGER DEFAULT 0,auto_reply_message TEXT DEFAULT '',auto_reply_cooldown_min INTEGER DEFAULT 60,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS campaigns(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,account_id TEXT NOT NULL,name TEXT NOT NULL,delivery_mode TEXT DEFAULT 'message',content_mode TEXT DEFAULT 'rotation',messages TEXT DEFAULT '[]',delay_value INTEGER DEFAULT 1,delay_unit TEXT DEFAULT 'minutes',jitter_percent INTEGER DEFAULT 20,typing_simulation INTEGER DEFAULT 1,auto_pause_on_error INTEGER DEFAULT 1,daily_window_enabled INTEGER DEFAULT 0,window_start TEXT DEFAULT '09:00',window_end TEXT DEFAULT '22:00',target_channels TEXT DEFAULT '[]',dm_webhook_url TEXT DEFAULT '',status TEXT DEFAULT 'paused',sent_count INTEGER DEFAULT 0,failed_count INTEGER DEFAULT 0,sequence_index INTEGER DEFAULT 0,last_error TEXT DEFAULT '',next_run_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS activity_logs(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,campaign_id TEXT,account_id TEXT,campaign_name TEXT DEFAULT '',account_username TEXT DEFAULT '',channel_id TEXT DEFAULT '',status TEXT DEFAULT 'sent',detail TEXT DEFAULT '',created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY,email TEXT NOT NULL,category TEXT DEFAULT 'access',subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT DEFAULT 'open',admin_reply TEXT DEFAULT '',granted_password_encrypted TEXT DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS site_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY,name TEXT NOT NULL,price REAL DEFAULT 0,period TEXT DEFAULT 'month',days INTEGER DEFAULT 30,enabled INTEGER DEFAULT 1,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS referral_codes(user_id TEXT PRIMARY KEY,code TEXT UNIQUE NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS referral_transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,referred_user_id TEXT NOT NULL,referral_code TEXT NOT NULL,reward_days INTEGER NOT NULL,created_at TEXT NOT NULL,UNIQUE(referred_user_id));
CREATE TABLE IF NOT EXISTS redeem_codes(code TEXT PRIMARY KEY,max_uses INTEGER NOT NULL,used_count INTEGER NOT NULL DEFAULT 0,days INTEGER NOT NULL,created_by TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS redeem_transactions(id TEXT PRIMARY KEY,code TEXT NOT NULL,user_id TEXT NOT NULL,days INTEGER NOT NULL,created_at TEXT NOT NULL,UNIQUE(code,user_id));
CREATE TABLE IF NOT EXISTS quest_tasks(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,account_id TEXT NOT NULL,name TEXT NOT NULL,target_seconds INTEGER NOT NULL DEFAULT 0,remaining_seconds INTEGER NOT NULL DEFAULT 0,started_at TEXT,status TEXT DEFAULT 'ready',created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS user_preferences(user_id TEXT PRIMARY KEY,quest_theme_color TEXT DEFAULT '#8b5cf6',created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dm_reply_history(account_id TEXT NOT NULL,peer_id TEXT NOT NULL,replied_at TEXT NOT NULL,PRIMARY KEY(account_id,peer_id));

"""
def connect():
 # Cheap per-request connection: no DDL, no migrations (those run once in init_schema()).
 c=sqlite3.connect(DB,timeout=15); c.row_factory=sqlite3.Row
 c.execute('PRAGMA busy_timeout=15000'); c.execute('PRAGMA synchronous=NORMAL'); c.execute('PRAGMA foreign_keys=ON')
 return c
def db(): return connect()
INDEXES="""
CREATE INDEX IF NOT EXISTS idx_discord_accounts_user ON discord_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_user ON campaigns(user_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_due ON campaigns(status,next_run_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_created ON activity_logs(user_id,created_at);
CREATE INDEX IF NOT EXISTS idx_quest_tasks_user_account ON quest_tasks(user_id,account_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id,role);
"""
def init_schema():
 c=sqlite3.connect(DB,timeout=30); c.row_factory=sqlite3.Row
 c.execute('PRAGMA journal_mode=WAL'); c.execute('PRAGMA synchronous=NORMAL')
 c.executescript(SCHEMA)
 existing={r['name'] for r in c.execute("PRAGMA table_info(profiles)")}
 existing_q={r['name'] for r in c.execute("PRAGMA table_info(quest_tasks)")}
 for name,ddl in [('external_id',"TEXT DEFAULT ''"),('progress_seconds','INTEGER DEFAULT 0'),('task_name',"TEXT DEFAULT ''"),('application_id',"TEXT DEFAULT ''"),('last_heartbeat_at','TEXT'),('last_error',"TEXT DEFAULT ''"),('retry_until','TEXT'),('enrolled_at','TEXT')]:
  if name not in existing_q: c.execute(f'ALTER TABLE quest_tasks ADD COLUMN {name} {ddl}')
 existing_acc={r['name'] for r in c.execute("PRAGMA table_info(discord_accounts)")}
 for name,ddl in [('auto_reply_mode',"TEXT DEFAULT 'all'"),('auto_reply_whitelist',"TEXT DEFAULT '[]'"),('auto_reply_first_only','INTEGER DEFAULT 0'),('auto_reply_once','INTEGER DEFAULT 0'),('dm_webhook_url',"TEXT DEFAULT ''"),('notify_only','INTEGER DEFAULT 0'),('notify_mode',"TEXT DEFAULT 'all'"),('notify_whitelist',"TEXT DEFAULT '[]'"),('notify_ping',"TEXT DEFAULT 'none'"),('notify_ping_role_id',"TEXT DEFAULT ''"),('notify_ping_everyone','INTEGER DEFAULT 0'),('notify_ping_here','INTEGER DEFAULT 0'),('notify_ping_user_id',"TEXT DEFAULT ''")]:
  if name not in existing_acc: c.execute(f'ALTER TABLE discord_accounts ADD COLUMN {name} {ddl}')
 c.execute("""CREATE TABLE IF NOT EXISTS quest_logs(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,account_id TEXT NOT NULL,quest_id TEXT NOT NULL,quest_name TEXT DEFAULT '',status TEXT DEFAULT '',detail TEXT DEFAULT '',created_at TEXT NOT NULL)""")
 for name,ddl in [('referral_code',"TEXT DEFAULT ''"),('referred_by',"TEXT DEFAULT ''"),('suspended_until','TEXT'),('suspension_reason',"TEXT DEFAULT ''"),('access_until','TEXT')]:
  if name not in existing: c.execute(f'ALTER TABLE profiles ADD COLUMN {name} {ddl}')
 # one-time carry-over: a webhook that used to live on a campaign moves to its account
 c.execute("UPDATE discord_accounts SET dm_webhook_url=(SELECT dm_webhook_url FROM campaigns WHERE account_id=discord_accounts.id AND COALESCE(dm_webhook_url,'')<>'' LIMIT 1) WHERE COALESCE(dm_webhook_url,'')='' AND EXISTS(SELECT 1 FROM campaigns WHERE account_id=discord_accounts.id AND COALESCE(dm_webhook_url,'')<>'')")  # notify_webhook_migrate
 c.executescript(INDEXES)
 c.execute("DROP TRIGGER IF EXISTS campaigns_sent_monotonic")
 c.execute("""CREATE TRIGGER campaigns_sent_monotonic AFTER UPDATE OF sent_count ON campaigns WHEN NEW.sent_count < OLD.sent_count BEGIN UPDATE campaigns SET sent_count = OLD.sent_count WHERE id = NEW.id; END""")
 c.execute("CREATE INDEX IF NOT EXISTS idx_quest_logs_user_created ON quest_logs(user_id,created_at)")
 c.execute("INSERT OR IGNORE INTO site_settings(key,value) VALUES('referral_reward_days','7')")
 # Existing accounts receive permanent referral codes during the schema upgrade.
 for profile in c.execute("SELECT id FROM profiles WHERE COALESCE(referral_code,'')='' ").fetchall():
  code=secrets.token_hex(4).upper()
  while c.execute("SELECT 1 FROM referral_codes WHERE code=?",(code,)).fetchone(): code=secrets.token_hex(4).upper()
  c.execute("INSERT OR IGNORE INTO referral_codes(user_id,code,created_at) VALUES(?,?,?)",(profile['id'],code,now()))
  c.execute("UPDATE profiles SET referral_code=? WHERE id=?",(code,profile['id']))
 old_name=c.execute("SELECT value FROM site_settings WHERE key='site_name'").fetchone()
 if old_name and (not old_name['value'].strip() or old_name['value'].strip().lower() == 'owlcast'):
  c.execute("UPDATE site_settings SET value='Nyxhost' WHERE key='site_name'")
 c.commit(); return c
def now(): return time.strftime('%Y-%m-%dT%H:%M:%S.000Z',time.gmtime())
def b64(x): return base64.urlsafe_b64encode(x).rstrip(b'=').decode()
def token(uid,email):
 head=b64(b'{"alg":"HS256","typ":"JWT"}'); payload=b64(json.dumps({"sub":uid,"email":email,"role":"authenticated","aud":"authenticated","iat":int(time.time()),"exp":int(time.time())+86400*30}).encode())
 sig=b64(hmac.new(JWT_SECRET.encode(),f"{head}.{payload}".encode(),hashlib.sha256).digest()); return f"{head}.{payload}.{sig}"
def decode(tok):
 try:
  a,b,s=tok.split('.'); good=hmac.compare_digest(s,b64(hmac.new(JWT_SECRET.encode(),f'{a}.{b}'.encode(),hashlib.sha256).digest()))
  p=json.loads(base64.urlsafe_b64decode(b+'=='))
  if good and p.get('exp',0)>time.time(): return p
 except: pass
 return {}
def pw_hash(pw,salt=None):
 salt=salt or secrets.token_hex(16); return salt+':'+hashlib.pbkdf2_hmac('sha256',pw.encode(),salt.encode(),180000).hex()
def verify(pw,v):
 try:
  salt,h=v.split(':'); return hmac.compare_digest(h,pw_hash(pw,salt).split(':')[1])
 except: return False
class Server(ThreadingHTTPServer):
 request_queue_size=128
 daemon_threads=True
class H(BaseHTTPRequestHandler):
 protocol_version='HTTP/1.1'   # keep-alive: Node reuses one connection instead of reconnecting per call
 timeout=60                    # drop idle keep-alive sockets
 disable_nagle_algorithm=True    # headers and body go out as two writes; Nagle + delayed ACK would add ~40 ms per call
 _raw=b''
 def log_message(self,*a): pass
 def send(self,obj,status=200,headers=None):
  raw=json.dumps(obj,default=str).encode(); self.send_response(status); self.send_header('Content-Type','application/json'); self.send_header('Access-Control-Allow-Origin',ALLOW_ORIGIN); self.send_header('Access-Control-Allow-Headers','*'); self.send_header('Access-Control-Allow-Methods','GET,POST,PATCH,DELETE,OPTIONS,PUT'); self.send_header('Access-Control-Max-Age','86400'); self.send_header('Content-Length',str(len(raw)))
  for k,v in (headers or {}).items(): self.send_header(k,v)
  self.end_headers(); self.wfile.write(raw)
 def body(self):
  return json.loads(self._raw or b'{}')
 def is_service(self):
  k=SERVICE_KEY
  return hmac.compare_digest(self.headers.get('apikey','') or '',k) or hmac.compare_digest(self.headers.get('Authorization','') or '','Bearer '+k)
 def client_ip(self):
  if TRUST_PROXY:
   v=(self.headers.get(CLIENT_IP_HEADER) or '').split(',')[0].strip()
   if v: return v
  return self.client_address[0]
 def rate_limited(self,bucket,limit,window):
  key=(bucket,self.client_ip()); t=time.time()
  hits=[x for x in _RATE.get(key,[]) if t-x<window]
  hits.append(t); _RATE[key]=hits
  if len(_RATE)>5000:
   for k in [k for k,v in _RATE.items() if not v or t-v[-1]>window]: _RATE.pop(k,None)
  return len(hits)>limit
 def auth(self):
  tok=self.headers.get('Authorization','').removeprefix('Bearer '); p=decode(tok); return p.get('sub'),p
 def do_OPTIONS(self):
  self.send_response(204); self.send_header('Access-Control-Allow-Origin',ALLOW_ORIGIN); self.send_header('Access-Control-Allow-Headers','*'); self.send_header('Access-Control-Allow-Methods','GET,POST,PATCH,DELETE,OPTIONS,PUT'); self.send_header('Access-Control-Max-Age','86400'); self.send_header('Content-Length','0'); self.end_headers()
 def do_GET(self): self.route_request()
 def do_POST(self): self.route_request()
 def do_PATCH(self): self.route_request()
 def do_PUT(self): self.route_request()
 def do_DELETE(self): self.route_request()
 def route_request(self):
  u=urlparse(self.path); path=u.path; q=parse_qs(u.query)
  try: n=int(self.headers.get('Content-Length','0') or 0)
  except ValueError: n=0
  if n>MAX_BODY:
   self.close_connection=True
   return self.send({"message":"Request body too large"},413)
  self._raw=self.rfile.read(n) if n>0 else b''
  c=db()
  try:
   if path.endswith('/auth/v1/signup') and self.command=='POST':
    if self.rate_limited('signup',5,3600): return self.send({"msg":"Too many sign-ups from this address. Try again later."},429)
    x=self.body(); email=x.get('email','').strip().lower(); pw=x.get('password','')
    # Registration always stays open, paid or not - paid mode only gates dashboard access (see profiles.plan).
    if not email or len(pw)<8: return self.send({"msg":"Invalid email or password. Use at least 8 characters."},400)
    local,sep,domain=email.rpartition('@')
    allowed=domain=='gmail.com' or domain in {'outlook.com','hotmail.com','live.com','msn.com','hotmail.co.uk','live.co.uk','outlook.co.uk'} or bool(__import__('re').match(r'^(outlook|hotmail|live|msn)\.[a-z.]+$',domain))
    if not sep or not local or not domain or email.count('@') != 1 or any(ch.isspace() for ch in email) or not allowed or '+' in local or '.' in local:
     return self.send({"msg":"Use a supported Gmail or Microsoft email address. Plus aliases and dotted local-part aliases are not supported."},400)
    referral=str((x.get('data') or {}).get('referral_code') or '').strip().upper()
    referrer=None
    if referral:
     referrer=c.execute("SELECT user_id FROM referral_codes WHERE code=?",(referral,)).fetchone()
     if not referrer: return self.send({"msg":"Referral code is invalid."},400)
    uid=str(uuid.uuid4()); t=now()
    try:
     c.execute("INSERT INTO users VALUES(?,?,?,?,?)",(uid,email,pw_hash(pw),t,json.dumps(x.get('data') or {})))
     meta=x.get('data') or {}; name=meta.get('name') or email.split('@')[0]
     # Signing up/logging in is not the same as the admin granting bot access - but while the site is
     # FREE (paid mode off), new members ride the free plan automatically instead of sitting on NONE.
     paid_row=c.execute("SELECT value FROM site_settings WHERE key='paid_enabled'").fetchone()
     paid_only=str(paid_row['value'] if paid_row else '').lower() in ('1','true','yes')
     starting_plan="NONE" if paid_only else "FREE"
     c.execute("INSERT INTO profiles(id,email,name,plan,created_at,updated_at,daily_sent_date,referral_code,referred_by) VALUES(?,?,?,?,?,?,?,?,?)",(uid,email,name,starting_plan,t,t,t[:10],"",referral if referrer else ""))
     own_code=secrets.token_hex(4).upper()
     while c.execute("SELECT 1 FROM referral_codes WHERE code=?",(own_code,)).fetchone(): own_code=secrets.token_hex(4).upper()
     c.execute("INSERT INTO referral_codes(user_id,code,created_at) VALUES(?,?,?)",(uid,own_code,t))
     c.execute("UPDATE profiles SET referral_code=? WHERE id=?",(own_code,uid))
     if referrer:
      cfg=c.execute("SELECT value FROM site_settings WHERE key='referral_reward_days'").fetchone()
      days=max(0,min(3650,int(cfg['value']) if cfg and str(cfg['value']).isdigit() else 0))
      c.execute("INSERT INTO referral_transactions(id,user_id,referred_user_id,referral_code,reward_days,created_at) VALUES(?,?,?,?,?,?)",(str(uuid.uuid4()),referrer['user_id'],uid,referral,days,t))
      if days:
       old=c.execute("SELECT expires_at FROM profiles WHERE id=?",(referrer['user_id'],)).fetchone()
       base=max(time.time(),time.mktime(time.strptime(old['expires_at'][:19],'%Y-%m-%dT%H:%M:%S'))) if old and old['expires_at'] else time.time()
       until=time.strftime('%Y-%m-%dT%H:%M:%S.000Z',time.gmtime(base+days*86400))
       # A referral reward is paid access, not just a free-site free-ride: grant PAID plan too.
       c.execute("UPDATE profiles SET expires_at=?, plan='PAID' WHERE id=?",(until,referrer['user_id']))
     c.commit()
    except sqlite3.IntegrityError: return self.send({"msg":"User already registered"},400)
    tok=token(uid,email); user={"id":uid,"email":email,"user_metadata":meta,"created_at":t}
    return self.send({"access_token":tok,"token_type":"bearer","expires_in":2592000,"expires_at":int(time.time())+2592000,"refresh_token":secrets.token_urlsafe(32),"user":user},200)
   if path.endswith('/auth/v1/token') and self.command=='POST':
    if self.rate_limited('login',10,60): return self.send({"msg":"Too many login attempts. Try again in a minute."},429)
    x=self.body(); email=x.get('email','').lower(); row=c.execute("SELECT * FROM users WHERE email=?",(email,)).fetchone()
    if not row or not verify(x.get('password',''),row['password_hash']): return self.send({"msg":"Invalid login credentials"},400)
    tok=token(row['id'],email); return self.send({"access_token":tok,"token_type":"bearer","expires_in":2592000,"expires_at":int(time.time())+2592000,"refresh_token":secrets.token_urlsafe(32),"user":{"id":row['id'],"email":email,"user_metadata":json.loads(row['raw_user_meta_data'])}},200)
   if path.endswith('/auth/v1/user'):
    uid,_=self.auth()
    if not uid: return self.send({"message":"Invalid JWT"},401)
    row=c.execute("SELECT * FROM users WHERE id=?",(uid,)).fetchone()
    if not row: return self.send({"message":"User not found"},404)
    meta=json.loads(row['raw_user_meta_data'])
    profile=c.execute("SELECT suspended_until,suspension_reason,expires_at FROM profiles WHERE id=?",(uid,)).fetchone()
    if profile and profile['suspended_until'] and profile['suspended_until'] > now():
     meta.update({"account_suspended":True,"suspended_until":profile['suspended_until'],"suspension_reason":profile['suspension_reason'] or "Account suspended"})
    else: meta.update({"account_suspended":False})
    if profile and profile['expires_at']: meta['expires_at']=profile['expires_at']
    return self.send({"id":uid,"email":row['email'],"user_metadata":meta,"created_at":row['created_at']})
   if path.endswith('/auth/v1/logout'): return self.send({})
   if path.rstrip('/').endswith('/auth/v1/admin/users') and self.command=='POST':
    if not self.is_service(): return self.send({'message':'Service role required'},403)
    x=self.body(); email=str(x.get('email') or '').strip().lower()
    if not email: return self.send({'message':'Email is required'},400)
    if c.execute('SELECT 1 FROM users WHERE email=?',(email,)).fetchone(): return self.send({'message':'A user with this email address has already been registered'},422)
    pw=x.get('password') or secrets.token_urlsafe(14); meta=x.get('user_metadata') or {}
    uid=str(uuid.uuid4()); t=now()
    c.execute("INSERT INTO users VALUES(?,?,?,?,?)",(uid,email,pw_hash(pw),t,json.dumps(meta))); c.commit()
    return self.send({'user':{'id':uid,'email':email,'user_metadata':meta,'created_at':t,'aud':'authenticated','role':'authenticated'}},200)
   if path.startswith('/auth/v1/admin/users/') and self.command=='PUT':
    if not self.is_service(): return self.send({'message':'Service role required'},403)
    target=unquote(path.rsplit('/',1)[-1])
    row=c.execute('SELECT * FROM users WHERE id=?',(target,)).fetchone()
    if not row: return self.send({'message':'User not found'},404)
    x=self.body()
    if x.get('email'):
     new_email=str(x['email']).strip().lower()
     if c.execute('SELECT 1 FROM users WHERE email=? AND id!=?',(new_email,target)).fetchone(): return self.send({'message':'A user with this email address has already been registered'},422)
     c.execute('UPDATE users SET email=? WHERE id=?',(new_email,target))
     c.execute('UPDATE profiles SET email=? WHERE id=?',(new_email,target))
    if x.get('password'):
     if len(str(x['password']))<6: return self.send({'message':'Password should be at least 6 characters.'},422)
     c.execute('UPDATE users SET password_hash=? WHERE id=?',(pw_hash(str(x['password'])),target))
    if 'user_metadata' in x:
     meta=json.loads(row['raw_user_meta_data'] or '{}'); meta.update(x.get('user_metadata') or {})
     c.execute('UPDATE users SET raw_user_meta_data=? WHERE id=?',(json.dumps(meta),target))
    if 'email_confirm' in x: pass  # local backend never gates on confirmation state
    c.commit()
    row=c.execute('SELECT * FROM users WHERE id=?',(target,)).fetchone()
    return self.send({'user':{'id':row['id'],'email':row['email'],'user_metadata':json.loads(row['raw_user_meta_data'] or '{}'),'created_at':row['created_at'],'aud':'authenticated','role':'authenticated'}},200)
   if path.startswith('/auth/v1/admin/users/') and self.command=='DELETE':
    service_role=self.is_service()
    if not service_role: return self.send({'message':'Service role required'},403)
    target=unquote(path.rsplit('/',1)[-1])
    if not c.execute('SELECT 1 FROM users WHERE id=?',(target,)).fetchone(): return self.send({'message':'User not found'},404)
    for table in ('profiles','user_roles','discord_accounts','campaigns','activity_logs','referral_codes','redeem_transactions','quest_tasks','user_preferences'):
     col='id' if table=='profiles' else 'user_id'
     c.execute(f'DELETE FROM "{table}" WHERE "{col}"=?',(target,))
    c.execute('DELETE FROM referral_transactions WHERE user_id=? OR referred_user_id=?',(target,target))
    c.execute('DELETE FROM users WHERE id=?',(target,)); c.commit(); return self.send({'id':target})
   if path == '/api/redeem' and self.command == 'POST':
    uid,_=self.auth()
    if not uid: return self.send({'message':'Unauthorized'},401)
    suspension=c.execute('SELECT suspended_until FROM profiles WHERE id=?',(uid,)).fetchone()
    if suspension and suspension['suspended_until'] and suspension['suspended_until'] > now(): return self.send({'message':'Account suspended'},403)
    x=self.body(); code=str(x.get('code') or '').strip().upper()
    row=c.execute('SELECT * FROM redeem_codes WHERE code=?',(code,)).fetchone()
    if not row: return self.send({'message':'Redeem code not found.'},404)
    if c.execute('SELECT 1 FROM redeem_transactions WHERE code=? AND user_id=?',(code,uid)).fetchone(): return self.send({'message':'You have already used this code.'},409)
    if row['used_count'] >= row['max_uses']: return self.send({'message':'This redeem code has reached its usage limit.'},409)
    stamp=now(); used=c.execute('UPDATE redeem_codes SET used_count=used_count+1 WHERE code=? AND used_count<max_uses',(code,))
    if used.rowcount < 1: c.rollback(); return self.send({'message':'This redeem code has reached its usage limit.'},409)
    c.execute('INSERT INTO redeem_transactions(id,code,user_id,days,created_at) VALUES(?,?,?,?,?)',(str(uuid.uuid4()),code,uid,row['days'],stamp))
    profile=c.execute('SELECT expires_at FROM profiles WHERE id=?',(uid,)).fetchone()
    base=time.time()
    if profile and profile['expires_at']:
     try: base=max(base,time.mktime(time.strptime(profile['expires_at'][:19],'%Y-%m-%dT%H:%M:%S')))
     except: pass
    until=time.strftime('%Y-%m-%dT%H:%M:%S.000Z',time.gmtime(base+row['days']*86400))
    # Redeem codes grant paid access, not just a free-site free-ride: grant PAID plan too.
    c.execute('UPDATE profiles SET expires_at=?, plan=\'PAID\' WHERE id=?',(until,uid)); c.commit()
    return self.send({'ok':True,'days':row['days'],'expires_at':until})
   if path.endswith('/rest/v1/rpc/has_role'):
    uid,claims=self.auth()
    service_role=self.is_service()
    x=self.body()
    if not service_role and (not uid or x.get('_user_id') != uid):
     return self.send({"message":"Unauthorized"},401)
    yes=c.execute("SELECT 1 FROM user_roles WHERE user_id=? AND role=?",(x.get('_user_id'),x.get('_role'))).fetchone()
    return self.send(bool(yes))
   if path.startswith('/rest/v1/'):
    table=path.split('/')[-1]; allowed={'profiles','user_roles','discord_accounts','campaigns','activity_logs','tickets','site_settings','plans','referral_codes','referral_transactions','redeem_codes','redeem_transactions','quest_tasks','quest_logs','user_preferences','dm_reply_history'}
    if table not in allowed: return self.send({"message":"Unknown table"},404)
    uid,claims=self.auth()
    service_role=self.is_service()
    admin=service_role or bool(uid and c.execute("SELECT 1 FROM user_roles WHERE user_id=? AND role='admin'",(uid,)).fetchone())
    if uid and not admin and table not in ('site_settings',) and self.command in ('GET','POST','PATCH','PUT','DELETE'):
     status=c.execute('SELECT suspended_until FROM profiles WHERE id=?',(uid,)).fetchone()
     if status and status['suspended_until'] and status['suspended_until'] > now(): return self.send({'message':'Account suspended','suspended_until':status['suspended_until']},403)
    if not uid and not service_role and not (table == 'site_settings' and self.command == 'GET'):
      return self.send({"message":"Unauthorized"},401)
    cols=[r['name'] for r in c.execute(f'PRAGMA table_info({table})')]
    filters=[]; vals=[]
    for k,vs in q.items():
     if k in cols and vs:
      v=vs[0]
      if v.startswith('eq.'): filters.append(f'"{k}"=?'); vals.append(v[3:])
      elif v.startswith('neq.'): filters.append(f'"{k}"!=?'); vals.append(v[4:])
      elif v.startswith('gt.'): filters.append(f'"{k}">?'); vals.append(v[3:])
      elif v.startswith('gte.'): filters.append(f'"{k}">=?'); vals.append(v[4:])
      elif v.startswith('lt.'): filters.append(f'"{k}"<?'); vals.append(v[3:])
      elif v.startswith('lte.'): filters.append(f'"{k}"<=?'); vals.append(v[4:])
      elif v.startswith('ilike.'): filters.append(f'LOWER("{k}") LIKE LOWER(?)'); vals.append(v[6:].replace('*','%'))
      elif v.startswith('is.'): filters.append(f'"{k}" IS ?'); vals.append(None if v[3:]=='null' else v[3:])
      elif v.startswith('in.'):
       arr=v[3:].strip('()').split(','); filters.append(f'"{k}" IN ({",".join("?" for _ in arr)})'); vals.extend(arr)
    if table in ('tickets','site_settings','plans','redeem_codes','redeem_transactions','dm_reply_history') and not admin and not ((table in ('site_settings','plans')) and self.command == 'GET'):
     return self.send({"message":"Forbidden"},403)
    if not admin and uid:
     if table in ('profiles','discord_accounts','campaigns','activity_logs','quest_tasks'):
      filters.append('"id"=?' if table=='profiles' else '"user_id"=?'); vals.append(uid)
     elif table in ('user_roles','referral_codes','referral_transactions','redeem_transactions','user_preferences'): filters.append('"user_id"=?'); vals.append(uid)
    where=(' WHERE '+' AND '.join(filters)) if filters else ''
    if self.command=='GET':
     sql=f'SELECT * FROM "{table}"{where}'
     order=q.get('order',[None])[0]
     if order:
      key,_,direction=order.partition('.'); 
      if key in cols: sql+=f' ORDER BY "{key}" '+('DESC' if direction=='desc' else 'ASC')
     if q.get('limit'): sql+=' LIMIT '+str(max(1,min(1000,int(q['limit'][0]))))
     rows=[dict(r) for r in c.execute(sql,vals).fetchall()]
     for r in rows:
      for k in ('messages','target_channels'):
       if k in r and isinstance(r[k],str):
        try:r[k]=json.loads(r[k])
        except:pass
     select=q.get('select',['*'])[0]
     if select!='*':
      wanted=[x.strip() for x in select.split(',') if x.strip() in cols]; rows=[{k:r.get(k) for k in wanted} for r in rows]
     singular='application/vnd.pgrst.object+json' in self.headers.get('Accept','')
     return self.send((rows[0] if rows else None) if singular else rows)
    x=self.body()
    items=x if isinstance(x,list) else [x]
    if self.command in ('POST','PUT'):
     out=[]
     for item in items:
      item=dict(item); 
      if 'id' in cols and 'id' not in item: item['id']=str(uuid.uuid4())
      for k,v in list(item.items()):
       if k in ('messages','target_channels') and isinstance(v,(list,dict)): item[k]=json.dumps(v)
      if 'created_at' in cols: item.setdefault('created_at',now())
      if 'updated_at' in cols: item.setdefault('updated_at',now())
      keys=[k for k in item if k in cols]
      prefer=self.headers.get('Prefer','')
      if self.command=='PUT' or 'resolution=merge-duplicates' in prefer:
       # Use the real SQLite primary key (site_settings is keyed by `key`, not `id`).
       primary=[r['name'] for r in c.execute(f'PRAGMA table_info("{table}")') if r['pk']]
       conflict=[k for k in primary if k in item]
       if not conflict:
        raise ValueError(f"Upsert for {table} requires primary key: {', '.join(primary)}")
       updates=[k for k in keys if k not in conflict]
       target=','.join(f'"{k}"' for k in conflict)
       cols_sql=','.join(f'"{k}"' for k in keys)
       values_sql=','.join('?' for _ in keys)
       update_sql=(' DO UPDATE SET '+','.join(f'"{k}"=excluded."{k}"' for k in updates)) if updates else ' DO NOTHING'
       c.execute(f'INSERT INTO "{table}" ({cols_sql}) VALUES ({values_sql}) ON CONFLICT({target})'+update_sql,[item[k] for k in keys])
      else:c.execute(f'INSERT INTO "{table}" ({",".join(keys)}) VALUES ({",".join("?" for _ in keys)})',[item[k] for k in keys])
      out.append(item)
     c.commit()
     select=q.get('select',['*'])[0]
     if select!='*':
      wanted=[k.strip() for k in select.split(',') if k.strip() in cols]
      out=[{k:r.get(k) for k in wanted} for r in out]
     singular='application/vnd.pgrst.object+json' in self.headers.get('Accept','')
     return self.send((out[0] if out else None) if singular else out,201)
    if self.command=='PATCH':
     if not filters: return self.send({"message":"Refusing unfiltered update"},400)
     sets=[]; v=[]
     for k,val in x.items():
      if k in cols:
       sets.append(f'"{k}"=?'); v.append(json.dumps(val) if isinstance(val,(dict,list)) else val)
     if 'updated_at' in cols and 'updated_at' not in x: sets.append('"updated_at"=?'); v.append(now())
     c.execute(f'UPDATE "{table}" SET '+','.join(sets)+where,v+vals)
     changed=[dict(r) for r in c.execute(f'SELECT * FROM "{table}"{where}',vals).fetchall()]
     c.commit()
     if 'return=representation' in self.headers.get('Prefer',''):
      select=q.get('select',['*'])[0]
      if select!='*':
       wanted=[k.strip() for k in select.split(',') if k.strip() in cols]
       changed=[{k:r.get(k) for k in wanted} for r in changed]
      return self.send(changed)
     return self.send([])
    if self.command=='DELETE':
     if not filters: return self.send({"message":"Refusing unfiltered delete"},400)
     c.execute(f'DELETE FROM "{table}"{where}',vals); c.commit(); return self.send([])
   return self.send({"message":"Not found","path":path},404)
  except Exception as e:
   c.rollback(); return self.send({"message":str(e)},400)
  finally:c.close()
def ensure_bootstrap_admin():
 c=db(); email=os.environ.get("NYXHOST_ADMIN_EMAIL", "admin@gmail.com").strip().lower()
 password=os.environ.get("NYXHOST_ADMIN_PASSWORD", "")
 if not password:
  c.close(); return
 row=c.execute("SELECT id,password_hash FROM users WHERE lower(email)=lower(?)",(email,)).fetchone()
 if row:
  uid=row["id"]
  # Public hosting: the documented default admin password must never stay valid.
  if PUBLIC and verify("admin@211707",row["password_hash"]):
   newpw=password if password and password!="admin@211707" else secrets.token_urlsafe(14)
   c.execute("UPDATE users SET password_hash=? WHERE id=?",(pw_hash(newpw),uid))
   path=os.path.join(ROOT,"admin-password.txt")
   open(path,"w").write(f"{email}\n{newpw}\n")
   try: os.chmod(path,0o600)
   except OSError: pass
   print(f"[Nyxhost] Default admin password replaced. New login saved in {path} - change it after logging in, then delete the file.",flush=True)
 else:
  uid=str(uuid.uuid4()); stamp=now()
  c.execute("INSERT INTO users(id,email,password_hash,created_at,raw_user_meta_data) VALUES(?,?,?,?,?)",(uid,email,pw_hash(password),stamp,json.dumps({"name":"Administrator"})))
  c.execute("INSERT INTO profiles(id,email,name,created_at,updated_at,daily_sent_date) VALUES(?,?,?,?,?,?)",(uid,email,"Administrator",stamp,stamp,stamp[:10]))
 c.execute("INSERT OR IGNORE INTO user_roles(id,user_id,role,created_at) VALUES(?,?,?,?)",(str(uuid.uuid4()),uid,"admin",now()))
 c.commit(); c.close()


def _ensure_managers():
  """Start dm_manager + msg_manager if they are not already running (PID files)."""
  import subprocess as _sp
  import sys
  for name, script in (("dm_manager", "dm_manager.py"), ("msg_manager", "msg_manager.py")):
    pid_path = os.path.join(ROOT, f".{name}.pid")
    alive = False
    if os.path.exists(pid_path):
      try:
        old = int(open(pid_path).read().strip() or "0")
        os.kill(old, 0)
        alive = True
      except Exception:
        alive = False
    if alive:
      print(f"[Nyxhost] {name} already running", flush=True)
      continue
    path = os.path.join(ROOT, script)
    if not os.path.exists(path):
      print(f"[Nyxhost] missing {script}", flush=True)
      continue
    try:
      log = open(os.path.join(ROOT, f".{name}.log"), "a", encoding="utf-8")
      proc = _sp.Popen([sys.executable, path], cwd=ROOT, stdout=log, stderr=_sp.STDOUT, start_new_session=True)
      open(pid_path, "w").write(str(proc.pid))
      print(f"[Nyxhost] started {name} pid={proc.pid}", flush=True)
    except Exception as e:
      print(f"[Nyxhost] failed to start {name}: {e}", flush=True)

if __name__=='__main__':
 init_schema().close()
 ensure_bootstrap_admin()
 # managers owned by app.py — do not double-start
 # _ensure_managers()
 Server((API_BIND,54321),H).serve_forever()
