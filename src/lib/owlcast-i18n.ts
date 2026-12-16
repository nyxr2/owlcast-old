export const LANGUAGES = [
  { code: "en", short: "EN", label: "English" },
  { code: "ar", short: "AR", label: "العربية" },
  { code: "es", short: "ES", label: "Español" },
  { code: "fr", short: "FR", label: "Français" },
  { code: "bn", short: "BN", label: "বাংলা" },
];

const EN: Record<string, string> = {
  accountSafety: "Account Safety",
  active: "Active",
  activeCampaigns: "Active Campaigns",
  activityLogs: "Activity Logs",
  addAccount: "Add Account",
  campaignsDesc: "Create and manage your message campaigns.",
  campaignsTitle: "Campaigns",
  cooldown: "Cooldown",
  createCampaign: "Create Campaign",
  dashboard: "Dashboard",
  idle: "Idle",
  invalid: "Invalid",
  language: "Language",
  messagesSentToday: "Messages Sent Today",
  noAccounts: "No Discord accounts connected yet.",
  noCampaigns: "No campaigns yet.",
  noLogs: "No activity yet.",
  pause: "Pause",
  paused: "Paused",
  resetsIn: "Resets in",
  running: "Running",
  sent: "Sent",
  signOut: "Sign out",
  start: "Start",
  totalSent: "Total Sent",
  yourAccounts: "Your Accounts",
  yourAccountsDesc: "Connected Discord accounts.",
};

export function tr(_lang: string, key: string): string {
  if (EN[key]) return EN[key];
  const s = key.replace(/([A-Z])/g, " $1");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
