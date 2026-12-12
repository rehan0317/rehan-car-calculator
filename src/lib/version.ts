// Build stamp: baked at build time by vite.config.ts (__BUILD_TIME__ is an
// ISO string). Shown in More > About so the owner can tell which build his
// phone is actually running — the static "1.0.1" never changed between
// deploys, which is a big reason updates "felt" invisible.
declare const __BUILD_TIME__: string | undefined;

export function buildTimeISO(): string {
  try {
    return typeof __BUILD_TIME__ !== "undefined" && __BUILD_TIME__ ? __BUILD_TIME__ : "";
  } catch {
    return "";
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-23T15:47:00.000Z" -> "23 Nov 2026 · 20:47 PKT" (Asia/Karachi, UTC+5, no DST). */
export function formatBuildStamp(iso: string): string {
  if (!iso) return "Build time unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Build time unknown";
  // PKT = UTC+5, no DST: shift then read the UTC fields.
  const pkt = new Date(d.getTime() + 5 * 60 * 60 * 1000);
  const day = pkt.getUTCDate();
  const mon = MONTHS[pkt.getUTCMonth()];
  const year = pkt.getUTCFullYear();
  const hh = String(pkt.getUTCHours()).padStart(2, "0");
  const mm = String(pkt.getUTCMinutes()).padStart(2, "0");
  return `${day} ${mon} ${year} · ${hh}:${mm} PKT`;
}
