// Website rule: one earnings withdrawal per rolling 24 hours.
// The contract itself only enforces a per-UTC-day amount, so this is a website limit.
const DAY = 86_400;

export type ActivityRow = { event_name: string; block_timestamp: string };

/**
 * Unix second at which the next withdrawal is allowed (a past value means "now").
 * Returns undefined while the on-chain record has not loaded, so callers must keep the button disabled.
 */
export function withdrawalUnlockAt({ dayIndex, rows, confirmedAt = 0, now, pageSize = 50 }: {
  /** dailyWithdrawals(user).dayIndex: UTC day of the latest withdrawal, 0 if none. */
  dayIndex?: number;
  /** Latest activity from the indexer, newest first; undefined if unavailable. */
  rows?: ActivityRow[];
  /** Unix second of a withdrawal confirmed in this session. */
  confirmedAt?: number;
  now: number;
  pageSize?: number;
}): number | undefined {
  if (dayIndex === undefined) return undefined;
  const local = confirmedAt ? confirmedAt + DAY : 0;
  // Anything before yesterday (UTC) is already more than 24 hours old.
  if (dayIndex < Math.floor(now / DAY) - 1) return local;

  const seconds = (row: ActivityRow) => Math.floor(Date.parse(row.block_timestamp) / 1000);
  const times = (rows ?? []).filter(row => row.event_name === "EarningsWithdrawn").map(seconds)
    .filter(time => Math.floor(time / DAY) === dayIndex);
  if (times.length) return Math.max(local, Math.max(...times) + DAY);
  if (confirmedAt && Math.floor(confirmedAt / DAY) === dayIndex) return local;

  // Exact time unknown: use the latest time it could have happened, so the limit never opens early.
  let latest = (dayIndex + 1) * DAY - 1;
  if (rows && rows.length >= pageSize) {
    // A full page without the withdrawal means it is older than the oldest row shown.
    const oldest = seconds(rows[rows.length - 1]);
    if (Math.floor(oldest / DAY) >= dayIndex) latest = Math.min(latest, oldest);
  }
  return Math.max(local, latest + DAY);
}
