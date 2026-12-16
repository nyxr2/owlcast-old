#!/usr/bin/env python3
"""
Nyxhost DM Manager — watches SQLite and starts/stops dm_responder_safe.py
when auto_reply_enabled flips on the dashboard.

Runs as a long-lived process (started by app.py). Survives the browser closing.
Only the manager + responder processes need to stay alive (Termux is enough).

Token decrypt uses pure-Python AES-256-GCM (no cryptography package).
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import signal
import sqlite3
import struct
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB = ROOT / "owlcast.db"
STATUS_FILE = ROOT / ".dm_manager_status.json"
RESPONDER = ROOT / "dm_responder_safe.py"
POLL_S = 0.1
PYTHON = sys.executable

# AES-256-GCM, same layout as src/lib/vault.server.ts
# blob = base64(iv[12] | tag[16] | ciphertext)
IV_LEN = 12
TAG_LEN = 16


# ---------------------------------------------------------------------------
# Pure-Python AES-256-GCM (stdlib only) — no cryptography / pycryptodome
# ---------------------------------------------------------------------------

# AES S-box and inverse
_SBOX = bytes([
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
])

_RCON = [0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36]


def _xtime(a: int) -> int:
    return ((a << 1) ^ 0x1B) & 0xFF if (a & 0x80) else (a << 1) & 0xFF


def _mul(a: int, b: int) -> int:
    p = 0
    for _ in range(8):
        if b & 1:
            p ^= a
        a = _xtime(a)
        b >>= 1
    return p & 0xFF


def _aes_key_expansion(key: bytes) -> list[list[int]]:
    """Expand 32-byte key into 15 round keys (AES-256)."""
    Nk, Nb, Nr = 8, 4, 14
    w = [0] * (Nb * (Nr + 1))
    for i in range(Nk):
        w[i] = (key[4*i] << 24) | (key[4*i+1] << 16) | (key[4*i+2] << 8) | key[4*i+3]
    for i in range(Nk, Nb * (Nr + 1)):
        temp = w[i - 1]
        if i % Nk == 0:
            # RotWord + SubWord + Rcon
            temp = ((temp << 8) | (temp >> 24)) & 0xFFFFFFFF
            temp = (
                (_SBOX[(temp >> 24) & 0xFF] << 24)
                | (_SBOX[(temp >> 16) & 0xFF] << 16)
                | (_SBOX[(temp >> 8) & 0xFF] << 8)
                | _SBOX[temp & 0xFF]
            )
            temp ^= (_RCON[(i // Nk) - 1] << 24)
        elif i % Nk == 4:
            temp = (
                (_SBOX[(temp >> 24) & 0xFF] << 24)
                | (_SBOX[(temp >> 16) & 0xFF] << 16)
                | (_SBOX[(temp >> 8) & 0xFF] << 8)
                | _SBOX[temp & 0xFF]
            )
        w[i] = w[i - Nk] ^ temp
    # group into 16-byte round keys
    round_keys = []
    for r in range(Nr + 1):
        rk = []
        for c in range(4):
            word = w[r * 4 + c]
            rk.extend([(word >> 24) & 0xFF, (word >> 16) & 0xFF, (word >> 8) & 0xFF, word & 0xFF])
        round_keys.append(rk)
    return round_keys


def _aes_encrypt_block(block: bytes, round_keys: list[list[int]]) -> bytes:
    """Encrypt one 16-byte block (AES-256)."""
    state = list(block)
    # AddRoundKey 0
    for i in range(16):
        state[i] ^= round_keys[0][i]
    for rnd in range(1, 14):
        # SubBytes
        for i in range(16):
            state[i] = _SBOX[state[i]]
        # ShiftRows
        state[1], state[5], state[9], state[13] = state[5], state[9], state[13], state[1]
        state[2], state[6], state[10], state[14] = state[10], state[14], state[2], state[6]
        state[3], state[7], state[11], state[15] = state[15], state[3], state[7], state[11]
        # MixColumns
        for c in range(4):
            i = c * 4
            a, b, c_, d = state[i], state[i+1], state[i+2], state[i+3]
            state[i]   = _mul(a,2) ^ _mul(b,3) ^ c_ ^ d
            state[i+1] = a ^ _mul(b,2) ^ _mul(c_,3) ^ d
            state[i+2] = a ^ b ^ _mul(c_,2) ^ _mul(d,3)
            state[i+3] = _mul(a,3) ^ b ^ c_ ^ _mul(d,2)
        # AddRoundKey
        for i in range(16):
            state[i] ^= round_keys[rnd][i]
    # Final round (no MixColumns)
    for i in range(16):
        state[i] = _SBOX[state[i]]
    state[1], state[5], state[9], state[13] = state[5], state[9], state[13], state[1]
    state[2], state[6], state[10], state[14] = state[10], state[14], state[2], state[6]
    state[3], state[7], state[11], state[15] = state[15], state[3], state[7], state[11]
    for i in range(16):
        state[i] ^= round_keys[14][i]
    return bytes(state)


# GHASH for GCM
def _gf_mul(x: int, y: int) -> int:
    """Multiply two 128-bit values in GF(2^128) for GHASH."""
    R = 0xE1000000000000000000000000000000
    z = 0
    v = y
    for i in range(127, -1, -1):
        if (x >> i) & 1:
            z ^= v
        if v & 1:
            v = (v >> 1) ^ R
        else:
            v >>= 1
    return z


def _bytes_to_int(b: bytes) -> int:
    return int.from_bytes(b, "big")


def _int_to_bytes(n: int) -> bytes:
    return n.to_bytes(16, "big")


def _ghash(h: int, aad: bytes, ciphertext: bytes) -> bytes:
    """Compute GHASH(H, AAD, C)."""
    y = 0
    # AAD blocks
    for i in range(0, len(aad), 16):
        block = aad[i:i+16]
        if len(block) < 16:
            block = block + b"\x00" * (16 - len(block))
        y = _gf_mul(y ^ _bytes_to_int(block), h)
    # Ciphertext blocks
    for i in range(0, len(ciphertext), 16):
        block = ciphertext[i:i+16]
        if len(block) < 16:
            block = block + b"\x00" * (16 - len(block))
        y = _gf_mul(y ^ _bytes_to_int(block), h)
    # lengths
    len_block = ((len(aad) * 8) << 64) | (len(ciphertext) * 8)
    y = _gf_mul(y ^ len_block, h)
    return _int_to_bytes(y)


def _inc32(counter: bytearray) -> None:
    """Increment the last 32 bits of a 16-byte counter."""
    for i in range(15, 11, -1):
        counter[i] = (counter[i] + 1) & 0xFF
        if counter[i] != 0:
            break


def aes_gcm_decrypt(key: bytes, iv: bytes, ciphertext: bytes, tag: bytes, aad: bytes = b"") -> bytes:
    """
    AES-256-GCM decrypt. Raises ValueError on auth failure.
    key: 32 bytes, iv: 12 bytes, tag: 16 bytes.
    """
    if len(key) != 32:
        raise ValueError("AES-256 key must be 32 bytes")
    if len(iv) != 12:
        raise ValueError("GCM IV must be 12 bytes")
    if len(tag) != 16:
        raise ValueError("GCM tag must be 16 bytes")

    round_keys = _aes_key_expansion(key)

    # H = AES_K(0^128)
    H = _bytes_to_int(_aes_encrypt_block(b"\x00" * 16, round_keys))

    # J0 for 96-bit IV: IV || 0^31 || 1
    j0 = bytearray(iv + b"\x00\x00\x00\x01")

    # Encrypt counter blocks to get keystream
    counter = bytearray(j0)
    _inc32(counter)  # start from J0+1 for ciphertext

    plain = bytearray()
    for i in range(0, len(ciphertext), 16):
        block = ciphertext[i:i+16]
        ks = _aes_encrypt_block(bytes(counter), round_keys)
        plain.extend(b ^ k for b, k in zip(block, ks))
        _inc32(counter)

    # Verify tag: T = GHASH(H, AAD, C) XOR AES_K(J0)
    s = _ghash(H, aad, ciphertext)
    e_j0 = _aes_encrypt_block(bytes(j0), round_keys)
    expected_tag = bytes(a ^ b for a, b in zip(s, e_j0))

    # constant-time compare
    diff = 0
    for a, b in zip(expected_tag, tag):
        diff |= a ^ b
    if diff != 0 or len(expected_tag) != len(tag):
        raise ValueError("GCM authentication failed")

    return bytes(plain)


# ---------------------------------------------------------------------------
# Vault helpers (same contract as before)
# ---------------------------------------------------------------------------

def _load_vault_secret() -> str:
    """Match app.py secret resolution so manager works standalone or under app.py."""
    secret = os.environ.get("NYXHOST_VAULT_SECRET") or os.environ.get("NYXHOST_JWT_SECRET")
    if secret:
        return secret
    secrets_path = ROOT / ".owlcast-secrets.json"
    if secrets_path.exists():
        try:
            data = json.loads(secrets_path.read_text())
            if data.get("vault"):
                return data["vault"]
            if data.get("jwt"):
                return data["jwt"]
        except (OSError, json.JSONDecodeError, TypeError):
            pass
    return "change-me-before-public"


def vault_key() -> bytes:
    return hashlib.sha256(_load_vault_secret().encode("utf-8")).digest()


def _b64decode_loose(blob: str) -> bytes:
    """Node Buffer.from(blob, 'base64') accepts missing padding; Python does not."""
    s = (blob or "").strip().replace("\n", "").replace("\r", "").replace(" ", "")
    if not s:
        raise ValueError("empty token blob")
    for decoder in (base64.b64decode, base64.urlsafe_b64decode):
        pad = (-len(s)) % 4
        try:
            return decoder(s + ("=" * pad), validate=False)
        except Exception:
            continue
    try:
        return base64.b64decode(s + ("=" * ((-len(s)) % 4)), validate=False)
    except Exception as e:
        raise ValueError(f"base64 decode failed: {e}") from e


def decrypt_token(blob: str) -> str:
    if not blob:
        raise ValueError("empty token blob")
    # strip accidental JSON quotes if a client double-encoded the field
    if isinstance(blob, str) and len(blob) >= 2 and blob[0] == '"' and blob[-1] == '"':
        blob = blob[1:-1]
    raw = _b64decode_loose(blob)
    if len(raw) < IV_LEN + TAG_LEN + 1:
        raise ValueError(f"invalid vault blob (len={len(raw)})")
    iv = raw[:IV_LEN]
    tag = raw[IV_LEN : IV_LEN + TAG_LEN]
    data = raw[IV_LEN + TAG_LEN :]
    try:
        plain = aes_gcm_decrypt(vault_key(), iv, data, tag, aad=b"")
    except Exception as e:
        raise ValueError(
            f"AES-GCM decrypt failed ({e}). "
            "Token was encrypted under a different NYXHOST_VAULT_SECRET — "
            "re-add the account after secrets match, or restore .owlcast-secrets.json."
        ) from e
    return plain.decode("utf-8")


def load_enabled_accounts() -> list[dict]:
    if not DB.exists():
        return []
    con = sqlite3.connect(str(DB), timeout=5)
    con.row_factory = sqlite3.Row
    try:
        rows = con.execute(
            """
            SELECT id, username, token_encrypted, auto_reply_message,
                   auto_reply_cooldown_min, status,
                   COALESCE(auto_reply_mode, 'all') AS auto_reply_mode,
                   COALESCE(auto_reply_whitelist, '[]') AS auto_reply_whitelist,
                   COALESCE(auto_reply_first_only, 0) AS auto_reply_first_only,
                   COALESCE(auto_reply_once, 0) AS auto_reply_once,
                   COALESCE(auto_reply_enabled, 0) AS auto_reply_enabled,
                   COALESCE(dm_webhook_url, '') AS dm_webhook_url,
                   COALESCE(notify_only, 0) AS notify_only,
                   COALESCE(notify_mode, 'all') AS notify_mode,
                   COALESCE(notify_whitelist, '[]') AS notify_whitelist,
                   COALESCE(notify_ping_everyone, 0) AS notify_ping_everyone,
                   COALESCE(notify_ping_here, 0) AS notify_ping_here,
                   COALESCE(notify_ping_user_id, '') AS notify_ping_user_id,
                   COALESCE(notify_ping_role_id, '') AS notify_ping_role_id
            FROM discord_accounts
            WHERE (auto_reply_enabled = 1 OR COALESCE(dm_webhook_url, '') <> '') AND status != 'invalid'
            """
        ).fetchall()
        return [dict(r) for r in rows]
    except sqlite3.Error as e:
        print(f"[dm-manager] db read error: {e}", flush=True)
        return []
    finally:
        con.close()



def config_fingerprint(acc: dict) -> str:
    """Restart responder when any of these change (auto-reply AND notify are independent)."""
    mode = (acc.get("auto_reply_mode") or "all").strip().lower()
    wl = acc.get("auto_reply_whitelist") or "[]"
    if not isinstance(wl, str):
        try:
            wl = json.dumps(wl)
        except Exception:
            wl = "[]"
    msg = (acc.get("auto_reply_message") or "").strip()
    first = int(acc.get("auto_reply_first_only") or 0)
    once = int(acc.get("auto_reply_once") or 0)
    cd = int(acc.get("auto_reply_cooldown_min") or 0)
    en = int(acc.get("auto_reply_enabled") or 0)
    # notify side — independent of auto-reply
    hook = (acc.get("dm_webhook_url") or "").strip()
    nmode = (acc.get("notify_mode") or "all").strip().lower()
    nwl = acc.get("notify_whitelist") or "[]"
    if not isinstance(nwl, str):
        try:
            nwl = json.dumps(nwl)
        except Exception:
            nwl = "[]"
    pe = int(acc.get("notify_ping_everyone") or 0)
    ph = int(acc.get("notify_ping_here") or 0)
    pu = (acc.get("notify_ping_user_id") or "").strip()
    pr = (acc.get("notify_ping_role_id") or "").strip()
    return f"{mode}|{wl}|{msg}|{first}|{once}|{cd}|{en}|{hook}|{nmode}|{nwl}|{pe}|{ph}|{pu}|{pr}"


class Manager:
    def __init__(self):
        self.procs: dict[str, subprocess.Popen] = {}  # account_id -> Popen
        self.meta: dict[str, dict] = {}  # account_id -> {username, pid, started, error}
        self.crash_count: dict[str, int] = {}  # account_id -> consecutive exits
        self.next_ok: dict[str, float] = {}  # account_id -> earliest restart time

    def write_status(self):
        accounts = {}
        for aid, m in self.meta.items():
            alive = aid in self.procs and self.procs[aid].poll() is None
            accounts[aid] = {
                "state": "connected" if alive else ("error" if m.get("error") else "stopped"),
                "lastError": m.get("error", ""),
                "pid": m.get("pid"),
                "username": m.get("username", ""),
            }
        payload = {
            "available": True,
            "reason": "",
            "accounts": accounts,
            "updated_at": time.time(),
        }
        try:
            STATUS_FILE.write_text(json.dumps(payload, indent=2))
        except OSError as e:
            print(f"[dm-manager] status write failed: {e}", flush=True)

    def stop(self, account_id: str, reason: str = ""):
        p = self.procs.pop(account_id, None)
        if p and p.poll() is None:
            try:
                p.terminate()
                try:
                    p.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    p.kill()
            except Exception as e:
                print(f"[dm-manager] stop {account_id}: {e}", flush=True)
        if account_id in self.meta:
            self.meta[account_id]["error"] = reason
            self.meta[account_id]["pid"] = None

    def start(self, acc: dict):
        aid = acc["id"]
        username = acc.get("username") or aid
        message = (acc.get("auto_reply_message") or "hi").strip() or "hi"
        # DM responder cooldown is SECONDS.
        # Unrestricted mode (no once / new_user / whitelist permanence) uses 0
        # so every incoming DM gets a reply immediately — constant reply.
        cooldown = int(acc.get("auto_reply_cooldown_min") or 0)
        cooldown_s = max(0, min(cooldown, 600))

        # crash backoff — avoid tight restart loops when responder exits 1
        now = time.time()
        if now < self.next_ok.get(aid, 0):
            return

        try:
            token = decrypt_token(acc["token_encrypted"])
        except Exception as e:
            self.meta[aid] = {
                "username": username,
                "pid": None,
                "error": f"decrypt failed: {e}",
            }
            print(f"[dm-manager] {username}: decrypt failed: {e}", flush=True)
            return

        log_path = ROOT / f".dm_responder_{aid}.log"
        try:
            log_f = open(log_path, "a", encoding="utf-8")
        except OSError:
            log_f = subprocess.DEVNULL

        mode = (acc.get("auto_reply_mode") or "all").strip().lower()
        if mode not in ("all", "whitelist", "new_user"):
            mode = "all"
        whitelist_raw = acc.get("auto_reply_whitelist") or "[]"
        if not isinstance(whitelist_raw, str):
            import json as _json
            try:
                whitelist_raw = _json.dumps(whitelist_raw)
            except Exception:
                whitelist_raw = "[]"
        first_only = int(acc.get("auto_reply_first_only") or 0) == 1
        reply_once = int(acc.get("auto_reply_once") or 0) == 1
        # Mutual exclusion (server may already enforce; belt-and-suspenders here)
        if mode in ("new_user", "whitelist"):
            reply_once = False
        if mode != "whitelist":
            first_only = False
        if reply_once:
            mode = "all"
        # unrestricted → force 0 so every DM is answered with no gap
        if not first_only and not reply_once and mode == "all":
            cooldown_s = 0
        else:
            cooldown_s = 0  # once / new_user permanence from history/session

        cmd = [
            PYTHON,
            str(RESPONDER),
            "--token",
            token,
            "--message",
            message,
            "--cooldown",
            str(cooldown_s),
            "--mode",
            mode,
            "--whitelist",
            whitelist_raw,
            "--account-id",
            str(aid),
            "--db",
            str(DB),
        ]
        if first_only:
            cmd.append("--first-only")
        if reply_once:
            cmd.append("--reply-once")
        # listen-only ONLY when auto-reply is off — notify never forces auto-reply off at runtime.
        # auto_reply_enabled and dm_webhook_url are independent switches per account.
        if int(acc.get("auto_reply_enabled") or 0) != 1:
            cmd.append("--notify-only")
        if True:  # always request invisible presence for safety
            cmd.append("--invisible")

        try:
            p = subprocess.Popen(
                cmd,
                stdout=log_f,
                stderr=subprocess.STDOUT,
                cwd=str(ROOT),
                start_new_session=True,  # survive parent signals better
            )
        except Exception as e:
            self.meta[aid] = {
                "username": username,
                "pid": None,
                "error": f"spawn failed: {e}",
            }
            print(f"[dm-manager] {username}: spawn failed: {e}", flush=True)
            return

        self.procs[aid] = p
        self.meta[aid] = {
            "username": username,
            "pid": p.pid,
            "error": "",
            "started": time.time(),
            "fingerprint": config_fingerprint(acc),
        }
        self.crash_count[aid] = 0
        print(
            f"[dm-manager] started {username} (pid {p.pid}) "
            f"mode={mode} once={reply_once} first={first_only} wl={whitelist_raw!r}",
            flush=True,
        )

    def reconcile(self):
        enabled = {a["id"]: a for a in load_enabled_accounts()}

        # stop ones that are no longer enabled
        for aid in list(self.procs.keys()):
            if aid not in enabled:
                print(f"[dm-manager] stopping {aid} (switch off)", flush=True)
                self.stop(aid)
                self.meta.pop(aid, None)

        # reap dead children
        for aid in list(self.procs.keys()):
            p = self.procs[aid]
            code = p.poll()
            if code is not None:
                n = self.crash_count.get(aid, 0) + 1
                self.crash_count[aid] = n
                # exponential backoff: 5s, 15s, 45s, ... cap 5 min
                delay = min(300, 5 * (3 ** min(n - 1, 4)))
                self.next_ok[aid] = time.time() + delay
                log_hint = ROOT / f".dm_responder_{aid}.log"
                print(
                    f"[dm-manager] {aid} exited code={code} "
                    f"(crash #{n}, retry in {int(delay)}s) — see {log_hint}",
                    flush=True,
                )
                self.procs.pop(aid, None)
                if aid in self.meta:
                    self.meta[aid]["error"] = f"process exited ({code}) — check {log_hint.name}"
                    self.meta[aid]["pid"] = None

        # restart if config changed (mode / whitelist / once / message)
        for aid, acc in list(enabled.items()):
            if aid not in self.procs:
                continue
            fp = config_fingerprint(acc)
            old_fp = (self.meta.get(aid) or {}).get("fingerprint")
            if old_fp is not None and old_fp != fp:
                print(f"[dm-manager] config changed for {aid} — restarting responder", flush=True)
                self.stop(aid, reason="config changed")
                self.next_ok[aid] = 0  # allow immediate restart

        # start missing ones
        for aid, acc in enabled.items():
            if aid in self.procs:
                continue
            self.start(acc)

        self.write_status()

    def shutdown(self, *_):
        print("[dm-manager] shutting down", flush=True)
        for aid in list(self.procs.keys()):
            self.stop(aid)
        self.write_status()
        sys.exit(0)

    def run(self):
        signal.signal(signal.SIGTERM, self.shutdown)
        signal.signal(signal.SIGINT, self.shutdown)
        print(f"[dm-manager] watching {DB} every {POLL_S}s", flush=True)
        while True:
            try:
                self.reconcile()
            except Exception as e:
                print(f"[dm-manager] reconcile error: {e}", flush=True)
            time.sleep(POLL_S)


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _read_pid_file(path: Path) -> int:
    try:
        return int(path.read_text().strip() or "0")
    except Exception:
        return 0


def _acquire_singleton_lock():
    """Exclusive lock. If a dead process left the lock, steal it."""
    try:
        import fcntl
    except ImportError:
        return True
    lock_path = ROOT / ".dm_manager.lock"
    pid_path = ROOT / ".dm_manager.pid"

    def try_lock():
        fh = open(lock_path, "a+")
        try:
            fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            fh.close()
            return None
        fh.seek(0)
        fh.truncate()
        fh.write(str(os.getpid()))
        fh.flush()
        try:
            pid_path.write_text(str(os.getpid()))
        except OSError:
            pass
        globals()["_LOCK_FH"] = fh
        return fh

    fh = try_lock()
    if fh is not None:
        return True

    # Lock held — is the holder still alive?
    holder = _read_pid_file(pid_path)
    if holder and holder != os.getpid() and _pid_alive(holder):
        return False

    # Stale lock / dead holder: remove and retry once
    try:
        lock_path.unlink(missing_ok=True)
    except TypeError:
        try:
            if lock_path.exists():
                lock_path.unlink()
        except OSError:
            pass
    except OSError:
        pass
    fh = try_lock()
    return fh is not None


def main() -> int:
    if not RESPONDER.exists():
        print(f"missing {RESPONDER}", file=sys.stderr)
        return 1
    if not _acquire_singleton_lock():
        # Exit 0 so app.py supervisor does NOT treat us as a crash-loop restart.
        # The living instance is the real manager.
        print("[dm-manager] another instance is already running — ok.", flush=True)
        return 0
    import atexit

    def _cleanup():
        try:
            (ROOT / ".dm_manager.pid").unlink(missing_ok=True)
        except Exception:
            try:
                p = ROOT / ".dm_manager.pid"
                if p.exists():
                    p.unlink()
            except Exception:
                pass
    atexit.register(_cleanup)
    Manager().run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
