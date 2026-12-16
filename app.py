#!/usr/bin/env python3
"""Start Nyxhost with its original Vite UI and a local SQLite-backed API."""
from __future__ import annotations
import os, shutil, subprocess, sys, time, signal, socket, json, secrets
from pathlib import Path

ROOT=Path(__file__).resolve().parent
processes=[]

def wait_port(host,port,timeout=20):
    end=time.time()+timeout
    while time.time()<end:
        try:
            with socket.create_connection((host,port),timeout=1): return True
        except OSError: time.sleep(.25)
    return False

def load_dotenv():
    """Read KEY=VALUE lines from .env (does not override variables already set)."""
    f=ROOT/".env"
    if not f.exists(): return
    for line in f.read_text().splitlines():
        line=line.strip()
        if not line or line.startswith("#") or "=" not in line: continue
        k,v=line.split("=",1)
        os.environ.setdefault(k.strip(),v.strip().strip('"').strip("'"))

def main():
    load_dotenv()
    if not shutil.which("node") or not shutil.which("npm"):
        print("Node.js 20+ and npm are required. Install them, then run python app.py.")
        return 1
    env=os.environ.copy()
    # The browser must reach the API through the same LAN interface as the UI.
    # 127.0.0.1 breaks signup when Nyxhost is opened from another device.
    probe=socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("1.1.1.1", 80))
        api_host=probe.getsockname()[0]
    except OSError:
        api_host="127.0.0.1"
    finally:
        probe.close()
    # ---- public hosting config ------------------------------------------------------------
    # Set NYXHOST_DOMAIN (in .env or the environment) to serve the site on your domain.
    domain=env.get("NYXHOST_DOMAIN","").strip().lower()
    for pre in ("https://","http://"):
        if domain.startswith(pre): domain=domain[len(pre):]
    domain=domain.strip("/")
    public=bool(domain)
    public_url=(env.get("NYXHOST_PUBLIC_URL","").strip().rstrip("/") or (f"https://{domain}" if public else ""))
    env["SUPABASE_URL"]="http://127.0.0.1:54321"
    env["SUPABASE_PUBLISHABLE_KEY"]="owlcast-local-public-key"   # public by design (needs a login token)
    env["VITE_SUPABASE_PUBLISHABLE_KEY"]="owlcast-local-public-key"
    # Persist per-install secrets; never reuse a shared development encryption key.
    secret_file = ROOT / ".owlcast-secrets.json"
    secret_values = json.loads(secret_file.read_text()) if secret_file.exists() else {}
    changed=False
    for k in ("jwt","vault","service","admin_pw"):
        if k not in secret_values:
            secret_values[k]=secrets.token_urlsafe(48 if k!="admin_pw" else 14); changed=True
    if changed:
        secret_file.write_text(json.dumps(secret_values))
        try: secret_file.chmod(0o600)
        except OSError: pass
    # Random service-role key per install (the old fixed key must never be used).
    env["SUPABASE_SERVICE_ROLE_KEY"]=env.get("NYXHOST_SERVICE_ROLE_KEY") or secret_values["service"]
    env.setdefault("NYXHOST_JWT_SECRET", secret_values["jwt"])
    env.setdefault("NYXHOST_VAULT_SECRET", secret_values["vault"])
    env.setdefault("NYXHOST_ADMIN_EMAIL", "admin@gmail.com")
    if public:
        env["VITE_SUPABASE_URL"]=public_url          # same origin: the web server proxies /auth/v1 and /rest/v1
        env["VITE_NYXHOST_PUBLIC"]="1"                # tells client.ts to stop guessing a LAN host:54321 URL
        env["NYXHOST_PUBLIC"]="1"
        env["NYXHOST_CORS_ORIGIN"]=public_url
        env["NYXHOST_TRUST_PROXY"]="1"
        env["NYXHOST_API_BIND"]="127.0.0.1"          # API is never exposed directly
        env["NYXHOST_ALLOWED_HOST"]=domain
        if env.get("NYXHOST_ADMIN_PASSWORD","") in ("","admin@211707"):
            env["NYXHOST_ADMIN_PASSWORD"]=secret_values["admin_pw"]
        bind="127.0.0.1"
    else:
        env["VITE_SUPABASE_URL"]=f"http://{api_host}:54321"
        env.setdefault("NYXHOST_ADMIN_PASSWORD", "admin@211707")
        bind="0.0.0.0"
    if not (ROOT/"node_modules").exists() or not (ROOT/"node_modules"/"ws").exists():
        print("[Nyxhost] Installing dependencies...")
        subprocess.run(["npm","install"],cwd=ROOT,check=True)
    api=subprocess.Popen([sys.executable,str(ROOT/"local_backend.py")],cwd=ROOT,env=env)
    processes.append(api)
    # Safe DM manager: watches SQLite and starts/stops dm_responder_safe.py per enabled account
    dm=subprocess.Popen([sys.executable,str(ROOT/"dm_manager.py")],cwd=ROOT,env=env)
    processes.append(dm)
    print("[Nyxhost] DM manager started (safe auto-reply)")
    msg=subprocess.Popen([sys.executable,str(ROOT/"msg_manager.py")],cwd=ROOT,env=env)
    processes.append(msg)
    print("[Nyxhost] MSG manager started (gateway channel sender)")
    if not wait_port("127.0.0.1",54321):
        print("[Nyxhost] Local database service failed to start.")
        return 1
    env.setdefault("HOST",bind)
    # NYXHOST_PROD=1: serve the built site instead of the Vite dev server (dev compiles every module on
    # demand and ships hundreds of unbundled requests - painfully slow through a tunnel).
    # VITE_* values are baked in at build time, so the build runs with this same env. Rebuild after
    # every code update:  NYXHOST_REBUILD=1 python app.py   (or delete dist/).
    prod=env.get("NYXHOST_PROD","").strip()=="1"
    if prod and (env.get("NYXHOST_REBUILD","").strip()=="1" or not (ROOT/"dist").exists()):
        print("[Nyxhost] Building production site (first run takes a minute)...")
        if subprocess.run(["npm","run","build"],cwd=ROOT,env=env).returncode!=0:
            print("[Nyxhost] Build failed - not starting.")
            return 1
    def start_web():
        if prod:
            return subprocess.Popen(["npm","run","preview","--","--host",bind,"--port","3000"],cwd=ROOT,env=env)
        return subprocess.Popen(["npm","run","dev","--","--host",bind,"--port","3000"],cwd=ROOT,env=env)
    web=start_web()
    processes.append(web)
    print("\nNyxhost is running with the original UI and local SQLite database.")
    print(f"API reachable at: http://{api_host}:54321")
    if public:
        print(f"PUBLIC MODE: point your tunnel / reverse proxy for https://{domain} at http://127.0.0.1:3000")
        print(f"Admin login: {env['NYXHOST_ADMIN_EMAIL']} / {env['NYXHOST_ADMIN_PASSWORD']}  (change it after logging in)")
    print("Open: http://127.0.0.1:3000")
    print("Database: owlcast.db (created automatically in this folder)")
    print("Press Ctrl+C to stop.\n")
    # Keep the Quest engine alive: the web server loads (and boots the engine) on its first request,
    # so poke it once it is up and keep poking it. This also restarts the engine after a web restart.
    import threading, urllib.request
    stop_evt=threading.Event()
    # On Termux/Android the OS suspends the process when the screen is off or the app is closed,
    # which silently stops the DM responder. A wake lock keeps it running (no-op elsewhere).
    if shutil.which("termux-wake-lock"):
        try: subprocess.run(["termux-wake-lock"],timeout=10,check=False)
        except Exception: pass
    def keepalive():
        # Poking the web server boots the background engines (src/server.ts) after every restart.
        while not stop_evt.is_set():
            try: urllib.request.urlopen("http://127.0.0.1:3000/login",timeout=30).read(1)
            except Exception: pass
            stop_evt.wait(10)
    threading.Thread(target=keepalive,daemon=True).start()
    try:
        # Supervisor: if the web process or API dies, restart it so background quests keep running.
        while True:
            time.sleep(3)
            if api.poll() is not None:
                print("[Nyxhost] API stopped; restarting...")
                api=subprocess.Popen([sys.executable,str(ROOT/"local_backend.py")],cwd=ROOT,env=env); processes.append(api)
            if dm.poll() is not None:
                # If a peer instance holds the lock (started earlier / leftover), don't spawn a storm.
                alive_pid = 0
                try:
                    alive_pid = int((ROOT/".dm_manager.pid").read_text().strip() or "0")
                except Exception:
                    alive_pid = 0
                peer_alive = False
                if alive_pid > 0:
                    try:
                        os.kill(alive_pid, 0)
                        peer_alive = True
                    except OSError:
                        peer_alive = False
                if peer_alive:
                    # Adopt: treat as running; supervisor child already exited with 0.
                    pass
                else:
                    print("[Nyxhost] DM manager stopped; restarting...")
                    dm=subprocess.Popen([sys.executable,str(ROOT/"dm_manager.py")],cwd=ROOT,env=env); processes.append(dm)
            if msg.poll() is not None:
                print("[Nyxhost] MSG manager stopped; restarting...")
                msg=subprocess.Popen([sys.executable,str(ROOT/"msg_manager.py")],cwd=ROOT,env=env); processes.append(msg)
            if web.poll() is not None:
                print("[Nyxhost] Web server stopped; restarting...")
                web=start_web(); processes.append(web)
    except KeyboardInterrupt: return 0
    finally:
        stop_evt.set()
        if shutil.which("termux-wake-unlock"):
            try: subprocess.run(["termux-wake-unlock"],timeout=10,check=False)
            except Exception: pass
        for p in processes:
            if p.poll() is None: p.terminate()
        for p in processes:
            try:p.wait(timeout=3)
            except subprocess.TimeoutExpired:p.kill()

if __name__=="__main__": raise SystemExit(main())
