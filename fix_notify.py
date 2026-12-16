#!/usr/bin/env python3
from pathlib import Path
import re

def rd(p): return Path(p).read_text()
def wr(p, s): Path(p).write_text(s)

def rep(path, old, new, tag, count=1):
    s = rd(path)
    if tag in s:
        print(f"{path}: {tag} already applied"); return
    assert old in s, f"{path}: anchor for '{tag}' not found"
    wr(path, s.replace(old, new, count)); print(f"{path}: {tag} applied")

# ============================ local_backend.py ============================
rep("local_backend.py",
    "('auto_reply_once','INTEGER DEFAULT 0')]:",
    "('auto_reply_once','INTEGER DEFAULT 0'),('dm_webhook_url',\"TEXT DEFAULT ''\"),('notify_only','INTEGER DEFAULT 0'),('notify_mode',\"TEXT DEFAULT 'all'\"),('notify_whitelist',\"TEXT DEFAULT '[]'\")]:",
    "'notify_only'")
rep("local_backend.py",
    " c.executescript(INDEXES)\n",
    " # one-time carry-over: a webhook that used to live on a campaign moves to its account\n"
    " c.execute(\"UPDATE discord_accounts SET dm_webhook_url=(SELECT dm_webhook_url FROM campaigns WHERE account_id=discord_accounts.id AND COALESCE(dm_webhook_url,'')<>'' LIMIT 1) WHERE COALESCE(dm_webhook_url,'')='' AND EXISTS(SELECT 1 FROM campaigns WHERE account_id=discord_accounts.id AND COALESCE(dm_webhook_url,'')<>'')\")  # notify_webhook_migrate\n"
    " c.executescript(INDEXES)\n",
    "notify_webhook_migrate")

# ============================ dm_manager.py ============================
rep("dm_manager.py",
    "COALESCE(auto_reply_once, 0) AS auto_reply_once\n            FROM discord_accounts\n            WHERE auto_reply_enabled = 1 AND status != 'invalid'",
    "COALESCE(auto_reply_once, 0) AS auto_reply_once,\n"
    "                   COALESCE(auto_reply_enabled, 0) AS auto_reply_enabled,\n"
    "                   COALESCE(dm_webhook_url, '') AS dm_webhook_url,\n"
    "                   COALESCE(notify_only, 0) AS notify_only\n"
    "            FROM discord_accounts\n"
    "            WHERE (auto_reply_enabled = 1 OR COALESCE(dm_webhook_url, '') <> '') AND status != 'invalid'",
    "AS notify_only")
rep("dm_manager.py",
    "    return f\"{mode}|{wl}|{msg}|{first}|{once}|{cd}\"",
    "    en = int(acc.get(\"auto_reply_enabled\") or 0)\n"
    "    no = int(acc.get(\"notify_only\") or 0)\n"
    "    return f\"{mode}|{wl}|{msg}|{first}|{once}|{cd}|{en}|{no}\"",
    "{en}|{no}")
rep("dm_manager.py",
    "        if True:  # always request invisible presence for safety",
    "        # listen-only: auto-reply off (webhook-only account) OR 'Only Notify' switched on\n"
    "        if int(acc.get(\"auto_reply_enabled\") or 0) != 1 or int(acc.get(\"notify_only\") or 0) == 1:\n"
    "            cmd.append(\"--notify-only\")\n"
    "        if True:  # always request invisible presence for safety",
    "\"--notify-only\"")

# ============================ dm_responder_safe.py ============================
R = "dm_responder_safe.py"
s = rd(R)
s = re.sub(r"            if self\.db_path is not None:\n                try:\n                    await asyncio\.to_thread\(\n                        notify_dm_sync.*?print\(f'dm-webhook error: \{e\}', flush=True\)\n", "", s, flags=re.S)
s = s.replace("from dm_webhook import claim, notify_dm_sync\n", "from dm_webhook import claim, load_notify_cfg, send_dm_embed\n")
wr(R, s)

rep(R, "import traceback\n", "import traceback\nfrom dm_webhook import claim, load_notify_cfg, send_dm_embed\n", "load_notify_cfg, send_dm_embed")
rep(R, "        self._send_lock = asyncio.Lock()\n",
    "        self._send_lock = asyncio.Lock()\n        self.db_path = None\n        self.account_id = ''\n        self._seen_ids: Set[int] = set()\n",
    "self._seen_ids")
rep(R, "    p.add_argument(\n        \"--account-id\",",
    "    p.add_argument(\n        \"--notify-only\",\n        action=\"store_true\",\n        default=False,\n        help=\"Never reply, only forward DMs to the account webhook.\",\n    )\n    p.add_argument(\n        \"--account-id\",",
    "\"--notify-only\"")
rep(R, "        self._send_lock = asyncio.Lock()\n",
    "        self._send_lock = asyncio.Lock()\n        self.notify_only = False\n", "self.notify_only = False")
rep(R, "    async def on_message(self, message: discord.Message):",
'''    async def _notify(self, message: discord.Message) -> None:
        """Forward this DM to the account webhook according to the dashboard filters."""
        if self.db_path is None or not self.account_id:
            return
        try:
            cfg = await asyncio.to_thread(load_notify_cfg, self.db_path, self.account_id)
            url = cfg["url"]
            if not url:
                return
            mode = cfg["mode"]
            peer_id = message.author.id
            content = message.content or ""
            if mode == "whitelist":
                low = content.lower()
                if not any(w in low for w in cfg["whitelist"]):
                    return
            elif mode == "new_user":
                if await self._ever_messaged_before(message.channel, peer_id):
                    return
                if not await asyncio.to_thread(claim, self.db_path, "notifynew:" + self.account_id, str(peer_id)):
                    return  # already notified about this new user
            await asyncio.to_thread(
                send_dm_embed, self.db_path, url, self.account_id, message.id,
                str(message.author), peer_id, content, str(self.user), mode)
        except Exception as e:
            print(f"dm-webhook error: {e}", flush=True)

    async def on_message(self, message: discord.Message):''',
    "async def _notify")
rep(R, "            if not self._should_reply(message):\n                return\n\n            peer_id = message.author.id\n",
    "            if message.id in self._seen_ids:\n                return\n            self._seen_ids.add(message.id)\n"
    "            if len(self._seen_ids) > 5000:\n                self._seen_ids.clear()\n"
    "            await self._notify(message)\n"
    "            if self.notify_only:\n                return\n"
    "            if not self._should_reply(message):\n                return\n\n            peer_id = message.author.id\n",
    "await self._notify(message)")
rep(R, "                try:\n                    await message.channel.send(self.reply_text)\n",
    "                if self.db_path is not None and not await asyncio.to_thread(\n"
    "                        claim, self.db_path, 'reply:' + self.account_id, str(message.id)):\n"
    "                    return  # another responder session already answered this exact message\n"
    "                try:\n                    await message.channel.send(self.reply_text)\n",
    "'reply:' + self.account_id")
if "client.db_path = db_path" in rd(R):
    rep(R, "    client.account_id = account_id\n    try:\n        client.run(token)",
        "    client.account_id = account_id\n    client.notify_only = bool(args.notify_only)\n    try:\n        client.run(token)",
        "client.notify_only = bool")
else:
    rep(R, "        history=history,\n    )\n    try:\n        client.run(token)",
        "        history=history,\n    )\n    client.db_path = db_path\n    client.account_id = account_id\n    client.notify_only = bool(args.notify_only)\n    try:\n        client.run(token)",
        "client.notify_only = bool")

# ============================ msg_sender.py: campaigns no longer log DMs ============================
M = "msg_sender.py"
t = rd(M)
t2 = re.sub(r"    async def on_message\(self, message\):\n        try:\n            if self\.once or self\.user is None.*?(?=    async def on_error)", "", t, flags=re.S)
t2 = t2.replace("import asyncio\nfrom dm_webhook import notify_dm_sync\n", "")
t2 = t2.replace("from dm_webhook import notify_dm_sync\n", "")
if t2 != t:
    wr(M, t2); print("msg_sender.py: campaign DM logging removed")
else:
    print("msg_sender.py: nothing to remove")

# ============================ src/server/dashboard.functions.ts ============================
F = "src/server/dashboard.functions.ts"
rep(F, "  dmWebhookUrl: string;\n  startImmediately", "  dmWebhookUrl?: string;\n  startImmediately", "dmWebhookUrl?: string")
s = rd(F)
if "notify_whitelist" not in s:
    s = s.replace("auto_reply_first_only, auto_reply_once\"", "auto_reply_first_only, auto_reply_once, dm_webhook_url, notify_only, notify_mode, notify_whitelist\"")
    for v in ("a", "row"):
        old = f"autoReplyOnce: Boolean({v}.auto_reply_once),\n"
        new = (old + f"{'      ' if v=='a' else '        '}dmWebhookUrl: String({v}.dm_webhook_url ?? \"\"),\n"
               f"{'      ' if v=='a' else '        '}notifyOnly: Boolean({v}.notify_only),\n"
               f"{'      ' if v=='a' else '        '}notifyMode: ({v}.notify_mode === \"new_user\" || {v}.notify_mode === \"whitelist\" ? {v}.notify_mode : \"all\"),\n"
               f"{'      ' if v=='a' else '        '}notifyWhitelist: Array.isArray({v}.notify_whitelist)\n"
               f"{'      ' if v=='a' else '        '}  ? {v}.notify_whitelist\n"
               f"{'      ' if v=='a' else '        '}  : (() => {{ try {{ return JSON.parse({v}.notify_whitelist || \"[]\"); }} catch {{ return []; }} }})(),\n")
        assert old in s, f"mapping for {v} not found"
        s = s.replace(old, new, 1)
    s += '''
export const updateAccountNotifyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      accountId: string;
      url?: string;
      notifyOnly?: boolean;
      mode?: "all" | "new_user" | "whitelist";
      whitelist?: string[];
    }) => {
      const mode: "all" | "new_user" | "whitelist" =
        input.mode === "new_user" || input.mode === "whitelist" ? input.mode : "all";
      const whitelist = Array.isArray(input.whitelist)
        ? input.whitelist.map((w) => String(w ?? "").trim()).filter(Boolean).slice(0, 30)
        : [];
      return {
        accountId: String(input.accountId ?? "").trim(),
        url: String(input.url ?? "").trim(),
        notifyOnly: Boolean(input.notifyOnly),
        mode,
        whitelist,
      };
    },
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    if (
      data.url &&
      !/^https:\\/\\/(discord|canary\\.discord|ptb\\.discord|discordapp)\\.com\\/api\\/webhooks\\/\\d+\\/[A-Za-z0-9_-]+/.test(data.url)
    ) {
      throw new Error("Webhook URL must be a valid Discord webhook URL.");
    }
    if (data.url && data.mode === "whitelist" && data.whitelist.length === 0) {
      throw new Error("Add at least one whitelist word for notifications, or choose another notify filter.");
    }
    const { error } = await context.supabase
      .from("discord_accounts")
      .update({
        dm_webhook_url: data.url,
        notify_only: data.notifyOnly ? 1 : 0,
        notify_mode: data.mode,
        notify_whitelist: data.whitelist,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.accountId)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
'''
    wr(F, s); print(f"{F}: notify fields + updateAccountNotifyFn applied")
else:
    print(f"{F}: already applied")

# ============================ src/components/owlcast/CampaignModal.tsx ============================
C = "src/components/owlcast/CampaignModal.tsx"
c = rd(C)
c0 = c
c = re.sub(r"            <div className=\"form-group\">\n              <div style=\{\{ display: \"flex\", alignItems: \"center\", gap: 6 \}\}>\n                <label className=\"form-label\">DM Logging.*?your webhook\.\n              </span>\n            </div>\n\n", "", c, flags=re.S)
c = re.sub(r"              \{dmWebhookUrl\.trim\(\) && \(\n                <span.*?<span>DM Logging</span>\n                </span>\n              \)\}\n", "", c, flags=re.S)
c = c.replace("      dmWebhookUrl: dmWebhookUrl.trim(),\n", "")
if c != c0:
    wr(C, c); print(f"{C}: webhook removed from campaign form")
else:
    print(f"{C}: nothing to remove")

# ============================ src/routes/_authenticated/dashboard.tsx ============================
D = "src/routes/_authenticated/dashboard.tsx"
rep(D, "  updateAccountAutoReplyFn,\n", "  updateAccountAutoReplyFn,\n  updateAccountNotifyFn,\n", "updateAccountNotifyFn,")
rep(D, "  const updateAutoReply = useServerFn(updateAccountAutoReplyFn);\n",
    "  const updateAutoReply = useServerFn(updateAccountAutoReplyFn);\n  const updateNotify = useServerFn(updateAccountNotifyFn);\n", "useServerFn(updateAccountNotifyFn)")
rep(D, "  const [autoReplyOnce, setAutoReplyOnce] = useState(false);\n",
    "  const [autoReplyOnce, setAutoReplyOnce] = useState(false);\n"
    "  const [notifyUrl, setNotifyUrl] = useState(\"\");\n"
    "  const [notifyOnly, setNotifyOnly] = useState(false);\n"
    "  const [notifyMode, setNotifyMode] = useState<\"all\" | \"new_user\" | \"whitelist\">(\"all\");\n"
    "  const [notifyWhitelist, setNotifyWhitelist] = useState<string[]>([\"\"]);\n"
    "  const [notifySaving, setNotifySaving] = useState(false);\n", "const [notifyUrl")
for v in ("first", "acc"):
    ind = "          " if v == "first" else "      "
    rep(D, f"{ind}setAutoReplyOnce(Boolean(({v} as any).autoReplyOnce));\n",
        f"{ind}setAutoReplyOnce(Boolean(({v} as any).autoReplyOnce));\n"
        + ind + f"setNotifyUrl(({v} as any).dmWebhookUrl || \"\");\n"
        + ind + f"setNotifyOnly(Boolean(({v} as any).notifyOnly));\n"
        + ind + f"setNotifyMode((({v} as any).notifyMode as any) || \"all\");\n"
        + ind + f"setNotifyWhitelist(({v} as any).notifyWhitelist?.length ? ({v} as any).notifyWhitelist : [\"\"]);\n",
        f"setNotifyUrl(({v} as any)")
rep(D, "  async function handleSaveAutoReply(e: FormEvent) {",
'''  async function handleSaveNotify() {
    if (!autoAccId) return;
    setNotifySaving(true);
    try {
      await updateNotify({
        data: {
          accountId: autoAccId,
          url: notifyUrl.trim(),
          notifyOnly,
          mode: notifyMode,
          whitelist: notifyWhitelist.map((w) => w.trim()).filter(Boolean),
        },
      });
      await refresh();
      showToast(notifyUrl.trim() ? "DM notifications saved" : "DM notifications saved (webhook empty = off)");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save notifications");
    } finally {
      setNotifySaving(false);
    }
  }

  async function handleSaveAutoReply(e: FormEvent) {''', "async function handleSaveNotify")
rep(D,
'''                          {camp.dmWebhookUrl && (
                            <div className="stat-chip" style={{ borderColor: "rgba(99, 102, 241, 0.35)", color: "#a5b4fc" }}>
                              <MessageSquare size={12} />
                              <span>DM Logging</span>
                            </div>
                          )}
''', "", "REMOVED_CAMP_CHIP")
NOTIFY_JSX = '''                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 10,
                              padding: "12px 14px",
                              borderRadius: 10,
                              border: "1px solid rgba(99,102,241,0.3)",
                              background: "rgba(99,102,241,0.06)",
                            }}
                          >
                            <label className="form-label" style={{ marginBottom: 0 }}>DM Notifications — Discord Webhook URL</label>
                            <input
                              type="url"
                              className="input mono"
                              placeholder="https://discord.com/api/webhooks/... (empty = no notifications)"
                              value={notifyUrl}
                              onChange={(e) => setNotifyUrl(e.target.value)}
                            />
                            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                              Discord: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL. Works even when auto-reply is off.
                            </span>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                              <input type="checkbox" checked={notifyOnly} onChange={(e) => setNotifyOnly(e.target.checked)} />
                              <span>Only Notify (never auto-reply, just send me the DM)</span>
                            </label>
                            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 18px" }}>
                              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                                <input type="radio" name="notifyMode" checked={notifyMode === "all"} onChange={() => setNotifyMode("all")} />
                                <span>Notify all DMs</span>
                              </label>
                              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                                <input type="radio" name="notifyMode" checked={notifyMode === "new_user"} onChange={() => setNotifyMode("new_user")} />
                                <span>New User Notify</span>
                              </label>
                              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                                <input type="radio" name="notifyMode" checked={notifyMode === "whitelist"} onChange={() => setNotifyMode("whitelist")} />
                                <span>Whitelist words</span>
                              </label>
                            </div>
                            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                              {notifyMode === "new_user"
                                ? "New User Notify: one notification the first time someone you have never messaged DMs you."
                                : notifyMode === "whitelist"
                                  ? "Whitelist: you are only notified when a DM contains one of these words/phrases."
                                  : "Every incoming 1-on-1 DM is forwarded to your webhook."}
                            </span>
                            {notifyMode === "whitelist" && (
                              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                {notifyWhitelist.map((w, idx) => (
                                  <input
                                    key={idx}
                                    className="input"
                                    value={w}
                                    placeholder={`Notify word ${idx + 1}`}
                                    onChange={(e) => {
                                      const next = [...notifyWhitelist];
                                      next[idx] = e.target.value;
                                      setNotifyWhitelist(next);
                                    }}
                                  />
                                ))}
                                {notifyWhitelist.length < 12 && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    style={{ alignSelf: "flex-start" }}
                                    onClick={() => setNotifyWhitelist((prev) => [...prev, ""])}
                                  >
                                    Add word
                                  </button>
                                )}
                              </div>
                            )}
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ alignSelf: "flex-start" }}
                              disabled={notifySaving}
                              onClick={() => void handleSaveNotify()}
                            >
                              {notifySaving ? "Saving…" : "Save Notifications"}
                            </button>
                          </div>

'''
rep(D,
 '                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>\n                            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>\n                              {autoLiveText',
 NOTIFY_JSX + '                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>\n                            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>\n                              {autoLiveText',
 "DM Notifications — Discord Webhook URL")
print("done")
