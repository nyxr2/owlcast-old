#!/usr/bin/env python3
from pathlib import Path

lb = Path("local_backend.py"); s = lb.read_text()
MARK = "campaigns_sent_monotonic"
if MARK not in s:
    anchor = ' c.executescript(INDEXES)\n'
    trig = anchor + (
        ' c.execute("DROP TRIGGER IF EXISTS campaigns_sent_monotonic")\n'
        ' c.execute("""CREATE TRIGGER campaigns_sent_monotonic AFTER UPDATE OF sent_count ON campaigns '
        'WHEN NEW.sent_count < OLD.sent_count BEGIN UPDATE campaigns SET sent_count = OLD.sent_count WHERE id = NEW.id; END""")\n')
    assert anchor in s, "anchor not found in local_backend.py"
    lb.write_text(s.replace(anchor, trig, 1)); print("local_backend.py patched")
else:
    print("local_backend.py already patched")

ms = Path("msg_sender.py"); t = ms.read_text()
if "daily_sent" not in t:
    old = '''            con.execute(
                "UPDATE campaigns SET sent_count = COALESCE(sent_count,0) + 1, "
                "last_error = '', updated_at = ? WHERE id = ?",
                (datetime.now(timezone.utc).isoformat(), campaign_id),
            )
            con.commit()'''
    new = '''            now = datetime.now(timezone.utc).isoformat()
            con.execute(
                "UPDATE campaigns SET sent_count = COALESCE(sent_count,0) + 1, "
                "last_error = '', updated_at = ? WHERE id = ?",
                (now, campaign_id),
            )
            row = con.execute(
                "SELECT user_id, account_id, name FROM campaigns WHERE id = ?", (campaign_id,)
            ).fetchone()
            if row:
                uid, aid, cname = row
                today = now[:10]
                con.execute(
                    "UPDATE profiles SET daily_sent = CASE WHEN daily_sent_date = ? "
                    "THEN COALESCE(daily_sent,0) + 1 ELSE 1 END, daily_sent_date = ?, updated_at = ? WHERE id = ?",
                    (today, today, now, uid),
                )
                un = con.execute("SELECT username FROM discord_accounts WHERE id = ?", (aid,)).fetchone()
                con.execute(
                    "INSERT INTO activity_logs(id,user_id,campaign_id,account_id,campaign_name,"
                    "account_username,channel_id,status,detail,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (__import__("uuid").uuid4().hex, uid, campaign_id, aid, cname or "",
                     (un[0] if un else "") or "", str(channel_id), "sent", (detail or "")[:120], now),
                )
            con.commit()'''
    assert old in t, "bump_sent block not found in msg_sender.py"
    ms.write_text(t.replace(old, new, 1)); print("msg_sender.py patched")
else:
    print("msg_sender.py already patched")
