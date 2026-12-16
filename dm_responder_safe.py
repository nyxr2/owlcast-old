#!/usr/bin/env python3
"""
Nyxhost Safe DM Responder — minimal discord.py-self detection (same gates as the
working script), plus optional reply filters / webhook notify.

  python dm_responder_safe.py --token "USER_TOKEN" --message "hi"
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sqlite3
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Set

try:
    import discord
except ImportError:
    print("Missing dependency. Install with:  pip install discord.py-self", flush=True)
    sys.exit(1)

try:
    from dm_webhook import load_notify_cfg, send_dm_embed
except Exception:
    load_notify_cfg = None  # type: ignore
    send_dm_embed = None  # type: ignore


# "New user" = this account never sent a single DM to that person. Scan this many messages of the real
# DM channel history; a longer history with none of ours is treated as "cannot tell" (fail closed).
HISTORY_SCAN_LIMIT = 1000


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser()
    p.add_argument("--token", default=os.environ.get("DISCORD_TOKEN", ""))
    p.add_argument("--message", default=os.environ.get("DISCORD_REPLY_MESSAGE", "hi"))
    p.add_argument("--cooldown", type=int, default=int(os.environ.get("DISCORD_REPLY_COOLDOWN", "0")))
    p.add_argument("--invisible", action="store_true", default=True)
    p.add_argument("--mode", default="all", choices=("all", "whitelist", "new_user"))
    p.add_argument("--whitelist", default="[]")
    p.add_argument("--first-only", action="store_true", default=False)
    p.add_argument("--reply-once", action="store_true", default=False)
    p.add_argument("--notify-only", action="store_true", default=False)
    p.add_argument("--account-id", default="")
    p.add_argument("--db", default="")
    return p.parse_args()


def _parse_whitelist(raw: str) -> List[str]:
    try:
        data = json.loads(raw or "[]")
        if isinstance(data, list):
            return [str(x).strip().lower() for x in data if str(x).strip()]
    except Exception:
        pass
    return [p.strip().lower() for p in (raw or "").split(",") if p.strip()]


class HistoryStore:
    def __init__(self, db_path: Path, account_id: str):
        self.db_path = db_path
        self.account_id = account_id
        self._mem: Set[str] = set()
        self._talked: Set[str] = set()  # peers this account has DMed before (New User check)
        self._ensure()
        self._load()

    def _con(self) -> sqlite3.Connection:
        con = sqlite3.connect(str(self.db_path), timeout=10)
        con.execute("PRAGMA journal_mode=WAL")
        return con

    def _ensure(self) -> None:
        try:
            con = self._con()
            try:
                con.execute(
                    """CREATE TABLE IF NOT EXISTS dm_reply_history(
                        account_id TEXT NOT NULL, peer_id TEXT NOT NULL,
                        replied_at TEXT NOT NULL, PRIMARY KEY(account_id, peer_id))"""
                )
                con.execute(
                    """CREATE TABLE IF NOT EXISTS dm_talked(
                        account_id TEXT NOT NULL, peer_id TEXT NOT NULL,
                        seen_at TEXT NOT NULL, PRIMARY KEY(account_id, peer_id))"""
                )
                con.commit()
            finally:
                con.close()
        except Exception as e:
            print(f"history ensure failed: {e}", flush=True)

    def _load(self) -> None:
        if not self.account_id or not self.db_path.exists():
            return
        try:
            con = self._con()
            try:
                rows = con.execute(
                    "SELECT peer_id FROM dm_reply_history WHERE account_id=?",
                    (self.account_id,),
                ).fetchall()
                self._mem = {str(r[0]) for r in rows}
                rows = con.execute(
                    "SELECT peer_id FROM dm_talked WHERE account_id=?",
                    (self.account_id,),
                ).fetchall()
                self._talked = {str(r[0]) for r in rows}
            finally:
                con.close()
        except Exception as e:
            print(f"history load failed: {e}", flush=True)

    def already(self, peer_id) -> bool:
        """Bot reply log - used by First Reply Only, NOT by New User."""
        return str(peer_id) in self._mem

    def talked(self, peer_id) -> bool:
        return str(peer_id) in self._talked

    def mark_talked(self, peer_id) -> None:
        pid = str(peer_id)
        self._talked.add(pid)
        if not self.account_id:
            return
        try:
            con = self._con()
            try:
                con.execute(
                    "INSERT OR IGNORE INTO dm_talked(account_id,peer_id,seen_at) VALUES(?,?,?)",
                    (self.account_id, pid, datetime.now(timezone.utc).isoformat()),
                )
                con.commit()
            finally:
                con.close()
        except Exception as e:
            print(f"talked mark failed: {e}", flush=True)

    def mark(self, peer_id) -> None:
        pid = str(peer_id)
        self._mem.add(pid)
        if not self.account_id:
            return
        try:
            con = self._con()
            try:
                con.execute(
                    "INSERT OR IGNORE INTO dm_reply_history(account_id,peer_id,replied_at) VALUES(?,?,?)",
                    (self.account_id, pid, datetime.now(timezone.utc).isoformat()),
                )
                con.commit()
            finally:
                con.close()
        except Exception as e:
            print(f"history mark failed: {e}", flush=True)


class SafeDMResponder(discord.Client):
    """Plain Client — same detection as the minimal working script."""

    def __init__(
        self,
        reply: str,
        cooldown: int,
        invisible: bool,
        mode: str,
        whitelist: List[str],
        first_only: bool,
        reply_once: bool,
        notify_only: bool,
        account_id: str,
        db_path: Optional[Path],
        history: Optional[HistoryStore],
    ):
        super().__init__()  # no intents — selfbot style
        self.reply_text = reply or "hi"
        self.cooldown = max(0, int(cooldown))
        self.invisible = invisible
        self.mode = mode
        self.whitelist = whitelist
        self.first_only = first_only
        self.reply_once = reply_once
        self.notify_only = notify_only
        self.account_id = account_id
        self.db_path = db_path
        self.history = history
        self.start_time = datetime.now(timezone.utc)
        self._last_reply: Dict[int, float] = {}
        self._session_replied: Set[str] = set()
        self._peer_locks: Dict[int, asyncio.Lock] = {}

    def _peer_lock(self, peer: int) -> asyncio.Lock:
        return self._peer_locks.setdefault(peer, asyncio.Lock())

    async def _is_new_user(self, message: discord.Message) -> Optional[bool]:
        """True: this account never sent a DM to the author. False: it did (or already talked).
        None: could not tell (API error / history too long) - callers treat that as "not new"."""
        peer = message.author.id
        if self.history and self.history.talked(peer):
            return False
        scanned = 0
        try:
            async for m in message.channel.history(limit=HISTORY_SCAN_LIMIT):
                scanned += 1
                if m.author is not None and m.author.id == self.user.id:
                    if self.history:
                        self.history.mark_talked(peer)
                    return False
        except Exception as e:
            print(f"new_user: history read failed for {peer}: {e}", flush=True)
            return None
        if scanned >= HISTORY_SCAN_LIMIT:
            print(f"new_user: {peer} has {scanned}+ messages, none from us found in scan - cannot tell", flush=True)
            return None
        return True

    async def on_ready(self):
        print(f"Logged in as {self.user} (ID: {self.user.id})", flush=True)
        print(f"Listening for new DMs after {self.start_time.isoformat()}", flush=True)
        print(
            f"mode={self.mode} notify_only={self.notify_only} first_only={self.first_only} "
            f"reply_once={self.reply_once} cooldown={self.cooldown}s reply={self.reply_text!r}",
            flush=True,
        )
        if self.invisible:
            try:
                await self.change_presence(status=discord.Status.invisible)
                print("Presence set to invisible", flush=True)
            except Exception as e:
                print(f"Could not set invisible: {e}", flush=True)

    def _whitelist_ok(self, content: str) -> bool:
        if not self.whitelist:
            return False
        text = (content or "").lower()
        return any(w in text for w in self.whitelist)

    async def _notify(self, message: discord.Message, is_new) -> None:
        if load_notify_cfg is None or send_dm_embed is None:
            return
        if not self.db_path or not self.account_id:
            return
        try:
            cfg = await asyncio.to_thread(load_notify_cfg, self.db_path, self.account_id)
            url = (cfg.get("url") or "").strip()
            if not url:
                return
            mode = cfg.get("mode") or "all"
            content = message.content or ""
            peer = message.author.id
            if mode == "whitelist":
                low = content.lower()
                if not any(w in low for w in (cfg.get("whitelist") or [])):
                    return
            elif mode == "new_user":
                if await is_new() is not True:
                    return
            await asyncio.to_thread(
                send_dm_embed,
                self.db_path,
                url,
                self.account_id,
                message.id,
                str(message.author),
                peer,
                content,
                str(self.user),
                mode,
                cfg.get("ping") or "none",
                cfg.get("ping_role_id") or "",
            )
            print(f"Notified about DM from {message.author} ({peer})", flush=True)
        except Exception as e:
            print(f"notify error: {e}", flush=True)

    async def on_message(self, message: discord.Message):
        # ===== EXACT same gates as the working minimal script =====
        if self.user is None:
            return
        if message.author is None or message.author.id == self.user.id:
            return
        if not isinstance(message.channel, discord.DMChannel):
            return
        created = message.created_at
        if created is not None:
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            if created < self.start_time:
                return
        # ===== end minimal gates =====

        print(
            f"DM from {message.author} ({message.author.id}): {(message.content or '')[:80]!r}",
            flush=True,
        )

        peer = message.author.id
        # One message per person at a time, so a second DM can't slip past the New User check
        # before our first reply exists in the channel history.
        async with self._peer_lock(peer):
            await self._handle_dm(message, peer)

    async def _handle_dm(self, message: discord.Message, peer: int):
        memo: Dict[str, Optional[bool]] = {}

        async def is_new() -> Optional[bool]:
            if "v" not in memo:
                memo["v"] = await self._is_new_user(message)
            return memo["v"]

        # Webhook notify (independent filters from reply)
        await self._notify(message, is_new)

        if self.notify_only:
            return

        # Optional reply filters
        if self.mode == "whitelist" and not self._whitelist_ok(message.content or ""):
            print("skip: whitelist miss", flush=True)
            return
        if self.mode == "new_user" and await is_new() is not True:
            print("skip: new_user - we already talked to them (or history unreadable)", flush=True)
            return
        if self.first_only and self.history and self.history.already(peer):
            print("skip: first_only already replied", flush=True)
            return
        if self.reply_once and str(peer) in self._session_replied:
            print("skip: reply_once session", flush=True)
            return
        if self.cooldown > 0 and not self.first_only and not self.reply_once:
            now = asyncio.get_event_loop().time()
            if (now - self._last_reply.get(peer, 0.0)) < self.cooldown:
                print("skip: cooldown", flush=True)
                return

        try:
            await message.channel.send(self.reply_text)
        except discord.HTTPException as e:
            print(f"Send failed ({e.status}): {getattr(e, 'text', e)}", flush=True)
            if e.status in (401, 403):
                await self.close()
            return
        except Exception as e:
            print(f"Send error: {e}", flush=True)
            traceback.print_exc()
            return

        self._last_reply[peer] = asyncio.get_event_loop().time()
        if self.reply_once:
            self._session_replied.add(str(peer))
        if self.history and self.first_only:
            self.history.mark(peer)
        if self.history and self.mode == "new_user":
            self.history.mark_talked(peer)
        print(f"Replied to {message.author} ({peer})", flush=True)

    async def on_error(self, event_method, *args, **kwargs):
        print(f"Event error in {event_method}:", flush=True)
        traceback.print_exc()


def main() -> int:
    args = parse_args()
    token = (args.token or "").strip().strip('"').strip("'")
    if not token:
        print("No token. Use --token or DISCORD_TOKEN.", flush=True)
        return 1
    if len(token) < 50:
        print(f"Token too short ({len(token)}).", flush=True)
        return 1

    root = Path(__file__).resolve().parent
    db_path = Path(args.db) if args.db else (root / "owlcast.db")
    account_id = (args.account_id or "").strip()
    mode = (args.mode or "all").strip().lower()
    if mode not in ("all", "whitelist", "new_user"):
        mode = "all"
    whitelist = _parse_whitelist(args.whitelist)
    first_only = bool(args.first_only)
    reply_once = bool(args.reply_once)
    notify_only = bool(args.notify_only)

    history: Optional[HistoryStore] = None
    if first_only or mode == "new_user" or True:
        # always open history so notify new_user can use it
        if account_id:
            history = HistoryStore(db_path, account_id)

    print(
        f"Starting SafeDMResponder token_len={len(token)} mode={mode} "
        f"notify_only={notify_only} account={account_id or '-'}",
        flush=True,
    )

    client = SafeDMResponder(
        reply=args.message,
        cooldown=args.cooldown,
        invisible=bool(args.invisible),
        mode=mode,
        whitelist=whitelist,
        first_only=first_only,
        reply_once=reply_once,
        notify_only=notify_only,
        account_id=account_id,
        db_path=db_path,
        history=history,
    )
    try:
        client.run(token)
    except discord.LoginFailure as e:
        print(f"Login failed: {e}", flush=True)
        return 1
    except KeyboardInterrupt:
        print("Stopped.", flush=True)
        return 0
    except Exception as e:
        print(f"Fatal: {type(e).__name__}: {e}", flush=True)
        traceback.print_exc()
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
