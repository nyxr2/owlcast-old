#!/usr/bin/env python3
"""
Nyxhost Channel Sender — plain discord.py-self Client + one cooldown-gated worker per channel.

  - one independent worker task per channel
  - a CooldownGate per channel: the gap between two send attempts is never shorter than the
    interval, even across reconnects, restarts and failed sends (last attempt is persisted)
  - one continuous sender per campaign (exclusive lock file); a second copy exits with code 3
  - no typing, no presence, no jitter, no stagger
  - bumps campaigns.sent_count in owlcast.db after each successful send

Requires: pip install discord.py-self
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sqlite3
import sys
import time
import traceback
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Dict, List, Optional

try:
    import discord
except ImportError:
    print("Missing dependency. Install with:  pip install discord.py-self", flush=True)
    sys.exit(1)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Multi-channel selfbot sender (one loop per channel)")
    p.add_argument("--token", default=os.environ.get("DISCORD_TOKEN", ""))
    p.add_argument("--channels", default=os.environ.get("DISCORD_CHANNELS", ""))
    p.add_argument("--channels-file", default="")
    p.add_argument("--message", default=os.environ.get("DISCORD_MESSAGE", "hi"))
    p.add_argument("--messages-file", default="")
    p.add_argument("--interval", type=float, default=float(os.environ.get("DISCORD_INTERVAL", "10")))
    p.add_argument("--channel-intervals", default=os.environ.get("DISCORD_CHANNEL_INTERVALS", ""))
    p.add_argument("--account-id", default=os.environ.get("DISCORD_ACCOUNT_ID", ""))
    p.add_argument("--campaign-id", default=os.environ.get("DISCORD_CAMPAIGN_ID", ""))
    p.add_argument("--db", default=os.environ.get("DISCORD_DB", ""))
    p.add_argument("--once", action="store_true", help="Send one message per channel then exit")
    return p.parse_args()


def load_channels(args: argparse.Namespace) -> List[int]:
    ids: List[int] = []
    raw = (args.channels or "").strip()
    if raw:
        for part in raw.replace("\n", ",").split(","):
            part = part.strip()
            if part.isdigit():
                ids.append(int(part))
    if args.channels_file:
        path = Path(args.channels_file)
        if path.exists():
            for line in path.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line.isdigit():
                    ids.append(int(line))
    seen, out = set(), []
    for i in ids:
        if i not in seen:
            seen.add(i)
            out.append(i)
    return out


def load_messages(args: argparse.Namespace) -> List[str]:
    """Each entry is ONE complete message, line breaks included.

    A .json messages file holds a JSON array of strings (what msg_manager and the Run Once path
    write). Any other file is the legacy format: one message per line.
    """
    msgs: List[str] = []
    if args.messages_file:
        path = Path(args.messages_file)
        if path.exists():
            if path.suffix.lower() == ".json":
                try:
                    data = json.loads(path.read_text(encoding="utf-8"))
                except (OSError, ValueError) as e:
                    print(f"[msg-sender] cannot read messages file {path.name}: {e}", flush=True)
                    data = []
                if isinstance(data, list):
                    for item in data:
                        text = str(item).replace("\r\n", "\n").strip()
                        if text:
                            msgs.append(text)
            else:
                for line in path.read_text(encoding="utf-8").splitlines():
                    if line.strip():
                        msgs.append(line)
    if not msgs:
        msgs = [(args.message or "hi").strip() or "hi"]
    return msgs


def load_intervals(args: argparse.Namespace, n: int, default: float) -> List[float]:
    raw = (args.channel_intervals or "").strip()
    vals: List[float] = []
    if raw:
        for part in raw.split(","):
            part = part.strip()
            if not part:
                continue
            try:
                vals.append(max(1.0, float(part)))
            except ValueError:
                pass
    if len(vals) == n:
        return vals
    return [max(1.0, float(default))] * n


LOCK_EXIT_CODE = 3
_HELD_LOCKS: list = []


def safe_id(raw: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", str(raw or ""))


class CooldownGate:
    """Pure cooldown bookkeeping: next attempt is allowed `interval` seconds after the last one.

    A persisted timestamp in the future (clock moved back) is clamped to `now`, so a bad clock
    can never lock a channel out for longer than one interval.
    """

    def __init__(self, interval: float, last_attempt: Optional[float] = None, now: Optional[float] = None):
        self.interval = max(1.0, float(interval))
        t = time.time() if now is None else now
        if last_attempt is None:
            self.next_allowed = t
        else:
            self.next_allowed = min(float(last_attempt), t) + self.interval

    def remaining(self, now: float) -> float:
        return max(0.0, self.next_allowed - now)

    def mark(self, now: float) -> None:
        self.next_allowed = now + self.interval


def load_last_attempts(path: Optional[Path]) -> Dict[str, float]:
    if path is None or not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    out: Dict[str, float] = {}
    if isinstance(data, dict):
        for k, v in data.items():
            try:
                out[str(k)] = float(v)
            except (TypeError, ValueError):
                pass
    return out


def save_last_attempts(path: Optional[Path], data: Dict[str, float]) -> None:
    if path is None:
        return
    try:
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(data), encoding="utf-8")
        os.replace(tmp, path)
    except OSError as e:
        print(f"[msg-sender] could not persist cooldown state: {e}", flush=True)


def acquire_campaign_lock(root: Path, campaign_id: str) -> bool:
    """Exclusive per-campaign lock; the lock file also stores our pid for msg_manager's reaper."""
    if not campaign_id:
        return True
    try:
        import fcntl
    except ImportError:
        print("[msg-sender] fcntl unavailable — duplicate-sender lock disabled on this platform", flush=True)
        return True
    fh = open(root / f".msg_sender_{safe_id(campaign_id)}.lock", "a+")
    try:
        fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        fh.close()
        return False
    fh.seek(0)
    fh.truncate()
    fh.write(str(os.getpid()))
    fh.flush()
    _HELD_LOCKS.append(fh)
    return True


def set_next_run(db_path: Path, campaign_id: str, when_epoch: float) -> None:
    """Keep the dashboard countdown honest now that the Node scheduler no longer drives sends."""
    if not campaign_id or not db_path.exists():
        return
    try:
        con = sqlite3.connect(str(db_path), timeout=5)
        try:
            iso = datetime.fromtimestamp(when_epoch, timezone.utc).isoformat()
            con.execute(
                "UPDATE campaigns SET next_run_at = ? WHERE id = ? AND status = 'running'",
                (iso, campaign_id),
            )
            con.commit()
        finally:
            con.close()
    except Exception as e:
        print(f"[msg-sender] next_run_at update failed: {e}", flush=True)


def bump_sent(db_path: Path, campaign_id: str, channel_id: int, detail: str) -> None:
    if not campaign_id or not db_path.exists():
        return
    try:
        con = sqlite3.connect(str(db_path), timeout=5)
        try:
            now = datetime.now(timezone.utc).isoformat()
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
            con.commit()
        finally:
            con.close()
    except Exception as e:
        print(f"[msg-sender] sent_count bump failed: {e}", flush=True)


class SelfBot(discord.Client):
    def __init__(
        self,
        *,
        channels: List[int],
        messages: List[str],
        intervals: List[float],
        account_id: str,
        campaign_id: str,
        db_path: Path,
        once: bool = False,
        state_path: Optional[Path] = None,
        clock: Callable[[], float] = time.time,
    ):
        try:
            super().__init__()
        except TypeError:
            super().__init__(self_bot=True)

        self.channel_ids = channels
        self.messages = messages
        self.intervals = intervals
        self.account_id = account_id or "-"
        self.campaign_id = campaign_id or ""
        self.db_path = db_path
        self.once = once
        self.state_path = state_path
        self._clock = clock
        self._seq = 0
        self._started = False  # on_ready fires again after every gateway reconnect
        self._tasks: list = []
        self._last_attempt: Dict[str, float] = load_last_attempts(state_path)

    def _pick(self) -> str:
        if len(self.messages) == 1:
            return self.messages[0]
        msg = self.messages[self._seq % len(self.messages)]
        self._seq += 1
        return msg

    async def send_message(self, channel_id: int, message: str, label: str) -> None:
        channel = self.get_channel(channel_id)
        if channel is None:
            try:
                channel = await self.fetch_channel(channel_id)
            except Exception as e:
                print(f"[{label}] Could not fetch channel: {e}", flush=True)
                return
        try:
            await channel.send(message)
            print(f"[{label}] Message sent successfully.", flush=True)
            bump_sent(self.db_path, self.campaign_id, channel_id, message[:120])
        except Exception as e:
            print(f"[{label}] Failed to send message: {e}", flush=True)

    async def _channel_worker(self, channel_id: int, interval: float, index: int) -> None:
        label = f"ch{index + 1}/{channel_id} ({interval:g}s)"
        gate = CooldownGate(interval, self._last_attempt.get(str(channel_id)), self._clock())
        await self.wait_until_ready()
        while not self.is_closed():
            wait = gate.remaining(self._clock())
            if wait > 0:
                await asyncio.sleep(min(wait, 5.0))
                continue
            # Mark BEFORE sending: a slow, failed or rate-limited send can never shorten the gap.
            now = self._clock()
            gate.mark(now)
            self._last_attempt[str(channel_id)] = now
            save_last_attempts(self.state_path, self._last_attempt)
            set_next_run(self.db_path, self.campaign_id, gate.next_allowed)
            try:
                await self.send_message(channel_id, self._pick(), label)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                print(f"[{label}] worker error: {e}", flush=True)

    async def on_ready(self):
        print(
            f"Logged in successfully as: {self.user} (ID: {self.user.id}) "
            f"account={self.account_id} campaign={self.campaign_id or '-'}",
            flush=True,
        )
        if self._started:
            print("Reconnected — workers already running, not starting new ones", flush=True)
            return
        self._started = True
        if self.once:
            print(f"Run Once: sending to {len(self.channel_ids)} channel(s) then exit", flush=True)
            for i, cid in enumerate(self.channel_ids):
                label = f"once/{cid}"
                await self.send_message(cid, self._pick(), label)
                if i + 1 < len(self.channel_ids):
                    await asyncio.sleep(1.2)
            print("Run Once complete — closing", flush=True)
            await self.close()
            return
        print(f"Starting {len(self.channel_ids)} channel worker(s), {len(self.messages)} message(s)", flush=True)
        for i, (cid, interval) in enumerate(zip(self.channel_ids, self.intervals)):
            self._tasks.append(asyncio.get_running_loop().create_task(self._channel_worker(cid, interval, i)))
            print(f"  worker started → channel {cid} every {interval:g}s (min gap enforced)", flush=True)

    async def on_error(self, event_method, *args, **kwargs):
        print(f"Event error in {event_method}:", flush=True)
        traceback.print_exc()

    async def on_disconnect(self):
        print("Disconnected — discord.py will reconnect", flush=True)


def main() -> int:
    args = parse_args()
    token = (args.token or "").strip().strip('"').strip("'")
    if not token:
        print("No token. Use --token or DISCORD_TOKEN.", flush=True)
        return 1
    if len(token) < 50:
        print(f"Token looks too short ({len(token)} chars).", flush=True)
        return 1

    channels = load_channels(args)
    if not channels:
        print("No channel IDs. Use --channels or --channels-file.", flush=True)
        return 1

    messages = load_messages(args)
    intervals = load_intervals(args, len(channels), args.interval)
    root = Path(__file__).resolve().parent
    db_path = Path(args.db) if args.db else (root / "owlcast.db")

    state_path: Optional[Path] = None
    if not args.once and args.campaign_id:
        if not acquire_campaign_lock(root, args.campaign_id):
            print(f"Another sender already runs campaign {args.campaign_id} — exiting.", flush=True)
            return LOCK_EXIT_CODE
        state_path = root / f".msg_last_{safe_id(args.campaign_id)}.json"

    client = SelfBot(
        channels=channels,
        messages=messages,
        intervals=intervals,
        account_id=args.account_id,
        campaign_id=args.campaign_id,
        db_path=db_path,
        once=bool(args.once),
        state_path=state_path,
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
