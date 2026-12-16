// Nyxhost DM Responder Engine — SAFE MODE with auto-start (v18.1)
//
// No Discord Gateway is opened from Node. When the dashboard switch is turned
// on, settings are written to SQLite. A Python manager (dm_manager.py), started
// by app.py, polls the DB and launches dm_responder_safe.py per enabled account.
//
// Status is read from .dm_manager_status.json written by the manager.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type DmResponderAccountStatus = {
  state: string;
  lastError: string;
};

export type DmResponderStatus = {
  available: boolean;
  reason: string;
  accounts: Record<string, DmResponderAccountStatus>;
};

const STATUS_PATH = join(process.cwd(), ".dm_manager_status.json");

/** No-op from Node — the Python manager reconciles on its own poll. */
export function requestDmResponderSync() {
  // manager watches SQLite every few seconds; nothing to do here
}

export async function dmResponderStatus(_userId?: string): Promise<DmResponderStatus> {
  try {
    const raw = await readFile(STATUS_PATH, "utf8");
    const j = JSON.parse(raw) as {
      available?: boolean;
      reason?: string;
      accounts?: Record<string, { state?: string; lastError?: string }>;
      updated_at?: number;
    };
    const age = j.updated_at ? Date.now() / 1000 - j.updated_at : 999;
    if (age > 30) {
      return {
        available: false,
        reason: "DM manager not running (stale status). Restart with: python app.py",
        accounts: {},
      };
    }
    const accounts: Record<string, DmResponderAccountStatus> = {};
    for (const [id, a] of Object.entries(j.accounts || {})) {
      accounts[id] = {
        state: a.state || "unknown",
        lastError: a.lastError || "",
      };
    }
    return {
      available: Boolean(j.available),
      reason: j.reason || "",
      accounts,
    };
  } catch {
    return {
      available: false,
      reason:
        "DM manager not running. Start the site with python app.py (it launches dm_manager.py automatically).",
      accounts: {},
    };
  }
}

export async function bootDmResponderEngine() {
  console.log(
    "[dm-responder] SAFE MODE — Node Gateway disabled. Python dm_manager.py handles auto-reply when enabled."
  );
}
