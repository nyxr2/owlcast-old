// Shared (client + server) types for the Quest Completer.

export type QuestUiStatus =
  | "available" // not started
  | "running" // server worker is actively sending progress to Discord
  | "waiting" // worker is waiting out a Discord rate limit, will resume by itself
  | "stalled" // marked running but the worker has not picked it up yet
  | "paused" // stopped by the user
  | "completed"; // Discord reports it as completed

export type LiveQuestItem = {
  id: string;
  name: string;
  taskName: string;
  targetSeconds: number;
  /** Progress as last reported BY DISCORD (never a client-side estimate). */
  progressSeconds: number;
  applicationId: string | null;
  expiresAt: string | null;
  status: QuestUiStatus;
  enrolled: boolean;
  /** ISO time of the last successful progress call the worker made to Discord. */
  lastActivityAt: string | null;
  /** ISO time until which the worker is waiting because Discord rate limited us. */
  retryUntil: string | null;
  lastError: string;
  /** "discord" = fresh from Discord, "db" = Discord unreachable, last stored values. */
  source: "discord" | "db";
};

export type QuestListResult = {
  quests: LiveQuestItem[];
  engine: { alive: boolean; runners: number };
  discordError: string | null;
  serverTime: string;
};
