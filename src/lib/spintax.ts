export function expandSpintax(input: string): string {
  let s = String(input ?? "");
  const group = /\{([^{}|]*(?:\|[^{}]*)+)\}/;
  for (let i = 0; i < 2000 && group.test(s); i++) {
    s = s.replace(group, (_m, body: string) => {
      const options = body.split("|");
      return options[Math.floor(Math.random() * options.length)];
    });
  }
  return s;
}

export function computeNextRunIso(delayValue: number, delayUnit: string, jitterPercent: number): string {
  const mult = delayUnit === "seconds" ? 1000 : delayUnit === "hours" ? 3_600_000 : 60_000;
  const base = Math.max(0, Number(delayValue) || 0) * mult;
  const jitter = Math.max(0, Number(jitterPercent) || 0) / 100;
  const delay = base * (1 + (Math.random() * 2 - 1) * jitter);
  return new Date(Date.now() + Math.max(0, delay)).toISOString();
}

export function maskToken(token: string): string {
  const t = String(token ?? "");
  if (t.length <= 12) return "•".repeat(t.length);
  return `${t.slice(0, 4)}${"•".repeat(10)}${t.slice(-4)}`;
}

export function defaultAvatarDataUri(name: string): string {
  const label = String(name ?? "?").trim() || "?";
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const initial = (label[0] || "?").toUpperCase().replace(/[<>&"']/g, "?");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="48" fill="hsl(${hue},60%,45%)"/><text x="48" y="62" font-family="Arial,sans-serif" font-size="44" font-weight="700" text-anchor="middle" fill="#fff">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
