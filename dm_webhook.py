"""Shared DM helpers: per-account webhook notifications + cross-process de-duplication (stdlib only)."""
from __future__ import annotations

import json
import sqlite3
import urllib.request
from datetime import datetime, timezone

UA = "Mozilla/5.0 (Nyxhost DM Logger)"  # Discord rejects the default Python user-agent


def _con(db_path):
    con = sqlite3.connect(str(db_path), timeout=10)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE IF NOT EXISTS dm_claims(kind TEXT NOT NULL, key TEXT NOT NULL, "
                "created_at TEXT NOT NULL, PRIMARY KEY(kind, key))")
    return con


def claim(db_path, kind: str, key: str) -> bool:
    """True only for the FIRST process/session that claims (kind, key). Works across processes."""
    try:
        con = _con(db_path)
        try:
            cur = con.execute("INSERT OR IGNORE INTO dm_claims(kind,key,created_at) VALUES(?,?,?)",
                              (kind, str(key), datetime.now(timezone.utc).isoformat()))
            con.commit()
            return cur.rowcount == 1
        finally:
            con.close()
    except Exception as e:
        print(f"[dm-claim] failed ({e}) - allowing", flush=True)
        return True


def load_notify_cfg(db_path, account_id: str) -> dict:
    """Live notification settings of one account (read per message)."""
    cfg = {
        "url": "", "mode": "all", "whitelist": [],
        "ping_everyone": False, "ping_here": False,
        "ping_user_id": "", "ping_role_id": "",
        # legacy single-select still read for old rows
        "ping": "none",
    }
    try:
        con = sqlite3.connect(str(db_path), timeout=10)
        try:
            # Prefer new multi columns; fall back gracefully if migration not applied yet
            cols = {r[1] for r in con.execute("PRAGMA table_info(discord_accounts)").fetchall()}
            select = [
                "COALESCE(dm_webhook_url,'')",
                "COALESCE(notify_mode,'all')",
                "COALESCE(notify_whitelist,'[]')",
                "COALESCE(notify_ping,'none')",
                "COALESCE(notify_ping_role_id,'')",
            ]
            if "notify_ping_everyone" in cols:
                select.append("COALESCE(notify_ping_everyone,0)")
            if "notify_ping_here" in cols:
                select.append("COALESCE(notify_ping_here,0)")
            if "notify_ping_user_id" in cols:
                select.append("COALESCE(notify_ping_user_id,'')")
            row = con.execute(
                f"SELECT {', '.join(select)} FROM discord_accounts WHERE id=?",
                (account_id,),
            ).fetchone()
        finally:
            con.close()
        if row:
            url = (row[0] or "").strip()
            cfg["url"] = url if url.startswith("http") else ""
            cfg["mode"] = row[1] if row[1] in ("all", "whitelist", "new_user") else "all"
            try:
                wl = json.loads(row[2] or "[]")
            except Exception:
                wl = [w for w in str(row[2] or "").split(",")]
            cfg["whitelist"] = [str(w).strip().lower() for w in (wl if isinstance(wl, list) else []) if str(w).strip()]
            legacy = (row[3] or "none").strip().lower() if row[3] else "none"
            cfg["ping"] = legacy
            cfg["ping_role_id"] = "".join(c for c in str(row[4] or "") if c.isdigit())
            # multi flags (indices depend on which cols existed)
            i = 5
            if "notify_ping_everyone" in cols:
                cfg["ping_everyone"] = bool(int(row[i] or 0)); i += 1
            if "notify_ping_here" in cols:
                cfg["ping_here"] = bool(int(row[i] or 0)); i += 1
            if "notify_ping_user_id" in cols:
                cfg["ping_user_id"] = "".join(c for c in str(row[i] or "") if c.isdigit())
            # legacy single-select → multi
            if legacy == "everyone":
                cfg["ping_everyone"] = True
            elif legacy == "here":
                cfg["ping_here"] = True
            elif legacy == "role" and cfg["ping_role_id"]:
                pass  # role id already set
    except Exception as e:
        print(f"[dm-webhook] settings read failed: {e}", flush=True)
    return cfg


def _post(url: str, payload: dict) -> None:
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"),
                                 headers={"Content-Type": "application/json", "User-Agent": UA}, method="POST")
    with urllib.request.urlopen(req, timeout=15) as r:
        r.read()


def _ping_parts(cfg: dict) -> tuple:
    """Build content + allowed_mentions from multi ping flags."""
    bits = []
    parse = []
    users = []
    roles = []
    if cfg.get("ping_everyone"):
        bits.append("@everyone")
        parse.append("everyone")
    if cfg.get("ping_here"):
        bits.append("@here")
        if "everyone" not in parse:
            parse.append("everyone")
    uid = "".join(c for c in str(cfg.get("ping_user_id") or "") if c.isdigit())
    if uid:
        bits.append(f"<@{uid}>")
        users.append(uid)
    rid = "".join(c for c in str(cfg.get("ping_role_id") or "") if c.isdigit())
    if rid:
        bits.append(f"<@&{rid}>")
        roles.append(rid)
    # legacy single
    leg = (cfg.get("ping") or "none").lower()
    if not bits:
        if leg == "everyone":
            bits.append("@everyone"); parse.append("everyone")
        elif leg == "here":
            bits.append("@here"); parse.append("everyone")
        elif leg == "role" and rid:
            bits.append(f"<@&{rid}>"); roles.append(rid)
    allowed = {"parse": parse}
    if users:
        allowed["users"] = users
    if roles:
        allowed["roles"] = roles
    return (" ".join(bits), allowed)


def send_dm_embed(db_path, url: str, account_id: str, message_id, author: str, author_id, content: str,
                  me: str = "", mode: str = "all", ping: str = "none", ping_role_id: str = "") -> None:
    if not claim(db_path, "webhook", str(message_id)):
        return  # this exact DM was already logged by another session
    text = (content or "").strip() or "(no text - attachment/embed)"
    label = {"all": "All DMs", "whitelist": "Whitelist word match", "new_user": "New user"}.get(mode, mode)
    ping_cfg = {
        "ping": ping or "none",
        "ping_role_id": ping_role_id or "",
        "ping_everyone": False,
        "ping_here": False,
        "ping_user_id": "",
    }
    if db_path and account_id:
        try:
            live = load_notify_cfg(db_path, account_id)
            ping_cfg.update({
                "ping": live.get("ping") or ping or "none",
                "ping_role_id": live.get("ping_role_id") or ping_role_id or "",
                "ping_everyone": bool(live.get("ping_everyone")),
                "ping_here": bool(live.get("ping_here")),
                "ping_user_id": live.get("ping_user_id") or "",
            })
        except Exception:
            pass
    ping_content, allowed = _ping_parts(ping_cfg)
    payload = {
        "username": "Nyxhost DM Log",
        "allowed_mentions": allowed,
        "embeds": [{
            "title": "New DM received",
            "description": text[:1900],
            "color": 0x5865F2,
            "fields": [
                {"name": "From", "value": f"{author} (`{author_id}`)"[:1000], "inline": True},
                {"name": "To account", "value": (me or account_id or "-")[:1000], "inline": True},
            ],
            "footer": {"text": f"Notify filter: {label}" + (f" · {ping_content}" if ping_content else "")},
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }],
    }
    if ping_content:
        payload["content"] = ping_content
    try:
        _post(url, payload)
        print(f"[dm-webhook] logged DM from {author_id} ({label}, ping={ping})", flush=True)
    except Exception as e:
        print(f"[dm-webhook] post failed: {e}", flush=True)
