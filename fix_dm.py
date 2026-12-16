from pathlib import Path

def patch(path, pairs):
    p = Path(path); s = p.read_text()
    for old, new, tag in pairs:
        if tag in s:
            print(f"{path}: {tag} already applied"); continue
        assert old in s, f"{path}: anchor for {tag} not found"
        s = s.replace(old, new, 1); print(f"{path}: {tag} applied")
    p.write_text(s)

patch("dm_responder_safe.py", [
 ("import traceback\n", "import traceback\nfrom dm_webhook import claim, notify_dm_sync\n", "from dm_webhook import"),
 ("        self._send_lock = asyncio.Lock()\n",
  "        self._send_lock = asyncio.Lock()\n        self.db_path = None\n        self.account_id = ''\n        self._seen_ids: Set[int] = set()\n",
  "self._seen_ids"),
 ("            if not self._should_reply(message):\n                return\n\n            peer_id = message.author.id\n",
  "            if message.id in self._seen_ids:\n                return\n            self._seen_ids.add(message.id)\n"
  "            if len(self._seen_ids) > 5000:\n                self._seen_ids.clear()\n"
  "            if self.db_path is not None:\n"
  "                try:\n"
  "                    await asyncio.to_thread(\n"
  "                        notify_dm_sync, self.db_path, self.account_id, '', message.id,\n"
  "                        str(message.author), message.author.id, message.content or '', str(self.user))\n"
  "                except Exception as e:\n"
  "                    print(f'dm-webhook error: {e}', flush=True)\n"
  "            if not self._should_reply(message):\n                return\n\n            peer_id = message.author.id\n",
  "notify_dm_sync, self.db_path"),
 ("                try:\n                    await message.channel.send(self.reply_text)\n",
  "                if self.db_path is not None and not await asyncio.to_thread(\n"
  "                        claim, self.db_path, 'reply:' + self.account_id, str(message.id)):\n"
  "                    return  # another responder session already answered this exact message\n"
  "                try:\n                    await message.channel.send(self.reply_text)\n",
  "'reply:' + self.account_id"),
 ("        history=history,\n    )\n    try:\n        client.run(token)",
  "        history=history,\n    )\n    client.db_path = db_path\n    client.account_id = account_id\n    try:\n        client.run(token)",
  "client.db_path = db_path"),
])

patch("msg_sender.py", [
 ("import traceback\n", "import traceback\nimport asyncio\nfrom dm_webhook import notify_dm_sync\n", "from dm_webhook import"),
 ("    async def on_error(self, event_method, *args, **kwargs):\n        print(f\"Event error in {event_method}:\", flush=True)",
  "    async def on_message(self, message):\n"
  "        try:\n"
  "            if self.once or self.user is None or message.author is None or message.author.id == self.user.id:\n"
  "                return\n"
  "            if not isinstance(message.channel, discord.DMChannel):\n"
  "                return\n"
  "            await asyncio.to_thread(\n"
  "                notify_dm_sync, self.db_path, '' if self.account_id == '-' else self.account_id,\n"
  "                self.campaign_id, message.id, str(message.author), message.author.id,\n"
  "                message.content or '', str(self.user))\n"
  "        except Exception as e:\n"
  "            print(f'dm-webhook error: {e}', flush=True)\n\n"
  "    async def on_error(self, event_method, *args, **kwargs):\n        print(f\"Event error in {event_method}:\", flush=True)",
  "async def on_message"),
])

patch("dm_manager.py", [
 ("def main() -> int:\n    if not RESPONDER.exists():\n        print(f\"missing {RESPONDER}\", file=sys.stderr)\n        return 1\n    Manager().run()",
  "def _acquire_singleton_lock():\n"
  "    try:\n        import fcntl\n    except ImportError:\n        return True\n"
  "    fh = open(ROOT / \".dm_manager.lock\", \"w\")\n"
  "    try:\n        fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)\n    except OSError:\n        return False\n"
  "    fh.write(str(os.getpid())); fh.flush()\n    globals()[\"_LOCK_FH\"] = fh\n    return True\n\n\n"
  "def main() -> int:\n    if not RESPONDER.exists():\n        print(f\"missing {RESPONDER}\", file=sys.stderr)\n        return 1\n"
  "    if not _acquire_singleton_lock():\n        print(\"[dm-manager] another instance is already running - exiting.\", flush=True)\n        return 1\n    Manager().run()",
  "_acquire_singleton_lock"),
])
print("done")
