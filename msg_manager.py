#!/usr/bin/env python3
"""
Nyxhost Message Manager — watches campaigns table and runs msg_sender.py
(gateway selfbot) for every running campaign.

This replaces the Node REST burst path that gets accounts limited/restricted.
Same pattern as a plain discord.py-self script: one Client process per campaign.

Start alongside dm_manager (app.py can launch both).
"""

from __future__ import annotations

import json
import os
import re
import signal
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB = ROOT / "owlcast.db"
STATUS_FILE = ROOT / ".msg_manager_status.json"
SENDER = ROOT / "msg_sender.py"
POLL_S = 0.1
PYTHON = sys.executable

# reuse token decrypt from dm_manager
sys.path.insert(0, str(ROOT))
try:
    from dm_manager import decrypt_token
except Exception as e:
    print(f"[msg-manager] cannot import decrypt_token from dm_manager: {e}", flush=True)
    sys.exit(1)


def load_running_campaigns() -> list[dict]:
    if not DB.exists():
        return []
    con = sqlite3.connect(str(DB), timeout=5)
    con.row_factory = sqlite3.Row
    try:
        rows = con.execute(
            """
            SELECT c.id AS campaign_id, c.user_id, c.account_id, c.name,
                   c.messages, c.target_channels, c.delay_value, c.delay_unit,
                   c.jitter_percent, c.status,
                   a.username, a.token_encrypted, a.status AS account_status
            FROM campaigns c
            JOIN discord_accounts a ON a.id = c.account_id
            WHERE c.status = 'running'
              AND a.status != 'invalid'
            """
        ).fetchall()
        return [dict(r) for r in rows]
    except sqlite3.Error as e:
        print(f"[msg-manager] db read error: {e}", flush=True)
        return []
    finally:
        con.close()


def _parse_json_list(raw) -> list:
    if isinstance(raw, list):
        return raw
    if not raw:
        return []
    try:
        data = json.loads(raw)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _interval_seconds(value, unit) -> float:
    """Cooldown in seconds. A missing/unknown unit means minutes (the DB default), never seconds."""
    try:
        v = float(value if value is not None else 1)
    except Exception:
        v = 1.0
    if v <= 0:
        v = 1.0
    u = str(unit or "minutes").strip().lower()
    if u.startswith("sec") or u == "s":
        return max(1.0, v)
    if u.startswith("hour") or u == "h":
        return max(1.0, v * 3600.0)
    return max(1.0, v * 60.0)


def _safe_id(raw: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", str(raw or ""))


def _is_sender_pid(pid: int, cid: str = "") -> bool:
    """True only if pid is alive AND verifiably a msg_sender.py process (never kill a recycled pid)."""
    if pid <= 0 or pid == os.getpid():
        return False
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    try:
        args = Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")
    except OSError:
        return False
    if not any(a.endswith(b"msg_sender.py") for a in args):
        return False
    return (not cid) or (cid.encode() in args)


def _kill_pid(pid: int) -> None:
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        return
    for _ in range(50):
        time.sleep(0.1)
        try:
            os.kill(pid, 0)
        except OSError:
            return
    try:
        os.kill(pid, signal.SIGKILL)
    except OSError:
        pass


def reap_orphans(only_cid: str = "", keep_pids: frozenset = frozenset()) -> None:
    """Kill leftover msg_sender processes (they run in their own session and outlive a dead manager)."""
    for lock in ROOT.glob(".msg_sender_*.lock"):
        try:
            pid = int(lock.read_text().strip() or "0")
        except Exception:
            continue
        if pid in keep_pids:
            continue
        if _is_sender_pid(pid, only_cid):
            print(f"[msg-manager] reaping orphan sender pid={pid} ({lock.name})", flush=True)
            _kill_pid(pid)


def acquire_manager_lock() -> None:
    """Only one manager may own the senders. A second copy waits in standby instead of exiting,
    so the app.py supervisor never respawns it in a loop."""
    try:
        import fcntl
    except ImportError:
        return
    fh = open(ROOT / ".msg_manager.lock", "a+")
    announced = False
    while True:
        try:
            fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
            break
        except OSError:
            if not announced:
                print("[msg-manager] another manager owns the senders — standing by", flush=True)
                announced = True
            time.sleep(2.0)
    fh.seek(0)
    fh.truncate()
    fh.write(str(os.getpid()))
    fh.flush()
    globals()["_MANAGER_LOCK_FH"] = fh


def _split_config(camp: dict) -> tuple:
    channels = [str(x).strip() for x in _parse_json_list(camp.get("target_channels")) if str(x).strip()]
    messages = [str(x).strip() for x in _parse_json_list(camp.get("messages")) if str(x).strip()]
    return channels, messages


def _fingerprint(camp: dict) -> tuple:
    channels, messages = _split_config(camp)
    interval = _interval_seconds(camp.get("delay_value"), camp.get("delay_unit"))
    return (interval, tuple(channels), tuple(messages), str(camp.get("account_id") or ""), str(camp.get("token_encrypted") or ""))


class Manager:
    def __init__(self):
        self.procs: dict[str, subprocess.Popen] = {}  # campaign_id -> Popen
        self.meta: dict[str, dict] = {}
        self.crash_count: dict[str, int] = {}
        self.next_ok: dict[str, float] = {}
        # campaigns that already have a live "run session" (started and not paused since)
        self.session: set[str] = set()

    def write_status(self):
        accounts = {}
        for cid, m in self.meta.items():
            alive = cid in self.procs and self.procs[cid].poll() is None
            accounts[cid] = {
                "state": "sending" if alive else ("error" if m.get("error") else "stopped"),
                "lastError": m.get("error", ""),
                "pid": m.get("pid"),
                "name": m.get("name", ""),
                "username": m.get("username", ""),
            }
        payload = {"available": True, "campaigns": accounts, "updated_at": time.time()}
        try:
            STATUS_FILE.write_text(json.dumps(payload, indent=2))
        except OSError as e:
            print(f"[msg-manager] status write failed: {e}", flush=True)

    def stop(self, campaign_id: str, reason: str = ""):
        p = self.procs.pop(campaign_id, None)
        if p and p.poll() is None:
            try:
                p.terminate()
                try:
                    p.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    p.kill()
            except Exception as e:
                print(f"[msg-manager] stop {campaign_id}: {e}", flush=True)
        if campaign_id in self.meta:
            self.meta[campaign_id]["error"] = reason
            self.meta[campaign_id]["pid"] = None

    def start(self, camp: dict):
        cid = camp["campaign_id"]
        name = camp.get("name") or cid
        username = camp.get("username") or ""
        now = time.time()
        if now < self.next_ok.get(cid, 0):
            return

        channels, messages = _split_config(camp)
        if not channels:
            self.meta[cid] = {"name": name, "username": username, "pid": None, "error": "no channels"}
            return
        if not messages:
            messages = ["hi"]

        try:
            token = decrypt_token(camp["token_encrypted"])
        except Exception as e:
            self.meta[cid] = {"name": name, "username": username, "pid": None, "error": f"decrypt failed: {e}"}
            print(f"[msg-manager] {name}: decrypt failed: {e}", flush=True)
            return

        interval = _interval_seconds(camp.get("delay_value"), camp.get("delay_unit"))
        fp = _fingerprint(camp)

        # never let a leftover sender for this campaign run next to the new one
        reap_orphans(only_cid=str(cid))

        # Fresh start (first start, or resumed after a pause): first message goes out immediately and
        # the cooldown runs from there. Crash restarts and settings-change restarts keep the saved
        # last-attempt time, so they can never send early.
        if cid not in self.session:
            try:
                (ROOT / f".msg_last_{_safe_id(cid)}.json").unlink()
            except FileNotFoundError:
                pass
            except OSError as e:
                print(f"[msg-manager] could not reset cooldown state for {cid}: {e}", flush=True)

        # write temp files so long message/channel lists stay out of argv
        ch_file = ROOT / f".msg_channels_{cid}.txt"
        msg_file = ROOT / f".msg_messages_{cid}.json"
        try:
            ch_file.write_text("\n".join(channels) + "\n", encoding="utf-8")
            msg_file.write_text(json.dumps(messages, ensure_ascii=False), encoding="utf-8")
        except OSError as e:
            self.meta[cid] = {"name": name, "username": username, "pid": None, "error": f"temp write: {e}"}
            return

        log_path = ROOT / f".msg_sender_{cid}.log"
        try:
            log_f = open(log_path, "a", encoding="utf-8")
        except OSError:
            log_f = subprocess.DEVNULL

        # bare selfbot: one tasks.loop per channel, fixed interval, no typing/presence/jitter
        cmd = [
            PYTHON,
            str(SENDER),
            "--token",
            token,
            "--channels-file",
            str(ch_file),
            "--messages-file",
            str(msg_file),
            "--interval",
            str(interval),
            "--account-id",
            str(camp.get("account_id") or ""),
            "--campaign-id",
            str(cid),
            "--db",
            str(DB),
        ]

        try:
            p = subprocess.Popen(
                cmd,
                stdout=log_f,
                stderr=subprocess.STDOUT,
                cwd=str(ROOT),
                start_new_session=True,
            )
        except Exception as e:
            self.meta[cid] = {"name": name, "username": username, "pid": None, "error": f"spawn failed: {e}"}
            print(f"[msg-manager] {name}: spawn failed: {e}", flush=True)
            return

        self.procs[cid] = p
        self.session.add(cid)
        self.meta[cid] = {
            "name": name,
            "username": username,
            "pid": p.pid,
            "error": "",
            "started": time.time(),
            "fp": fp,
        }
        self.crash_count[cid] = 0
        print(f"[msg-manager] started campaign={name} user=@{username} pid={p.pid} channels={len(channels)} interval={interval}s", flush=True)

    def reconcile(self):
        enabled = {c["campaign_id"]: c for c in load_running_campaigns()}

        for cid in list(self.procs.keys()):
            if cid not in enabled:
                print(f"[msg-manager] stopping {cid} (paused/removed)", flush=True)
                self.stop(cid)
                self.meta.pop(cid, None)
                self.session.discard(cid)

        for cid in list(self.procs.keys()):
            p = self.procs[cid]
            code = p.poll()
            if code is not None:
                n = self.crash_count.get(cid, 0) + 1
                self.crash_count[cid] = n
                delay = min(300, 5 * (3 ** min(n - 1, 4)))
                self.next_ok[cid] = time.time() + delay
                log_hint = ROOT / f".msg_sender_{cid}.log"
                print(f"[msg-manager] {cid} exited code={code} (crash #{n}, retry in {int(delay)}s) — see {log_hint}", flush=True)
                self.procs.pop(cid, None)
                if cid in self.meta:
                    self.meta[cid]["error"] = f"process exited ({code}) — check {log_hint.name}"
                    self.meta[cid]["pid"] = None

        for cid, camp in enabled.items():
            if cid in self.procs:
                if self.meta.get(cid, {}).get("fp") == _fingerprint(camp):
                    continue
                # cooldown / channels / messages / account edited: restart so the new settings apply.
                # The sender persists its last attempt, so a restart can never trigger an early send.
                print(f"[msg-manager] {cid} settings changed — restarting sender", flush=True)
                self.stop(cid, "settings changed")
                self.next_ok.pop(cid, None)
            self.start(camp)

        self.write_status()

    def shutdown(self, *_):
        print("[msg-manager] shutting down", flush=True)
        for cid in list(self.procs.keys()):
            self.stop(cid)
        self.write_status()
        sys.exit(0)

    def run(self):
        signal.signal(signal.SIGTERM, self.shutdown)
        signal.signal(signal.SIGINT, self.shutdown)
        acquire_manager_lock()
        reap_orphans()
        print(f"[msg-manager] watching {DB} every {POLL_S}s — gateway senders only", flush=True)
        while True:
            try:
                self.reconcile()
            except Exception as e:
                print(f"[msg-manager] reconcile error: {e}", flush=True)
            time.sleep(POLL_S)


def main() -> int:
    if not SENDER.exists():
        print(f"missing {SENDER}", file=sys.stderr)
        return 1
    Manager().run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
