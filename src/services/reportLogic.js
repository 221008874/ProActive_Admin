// Pure report maths. No Firebase import, so it is unit tested.
//
// `stats_daily` is written by the Store's nightly rollup cron
// (server/cron/rollup.js): one document per Egypt day keyed `yyyy-mm-dd`, with
// orders, cancelled, revenue, items and couponUses. The panel only reads it.

/** `yyyy-mm-dd` key -> local Date, or null for anything else. */
export function statsKeyToDate(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ""));
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Newest day first. */
export function sortStats(rows = []) {
  return [...rows].sort((a, b) => String(b.key ?? "").localeCompare(String(a.key ?? "")));
}

/** Keep the last `days` days; falsy `days` means everything. */
export function withinDays(rows = [], days, now = Date.now()) {
  if (!days) return rows;
  const cutoff = now - Number(days) * 86400000;
  return rows.filter((row) => {
    const date = statsKeyToDate(row.key);
    return date ? date.getTime() >= cutoff : false;
  });
}

/** The four totals every report shows, and the average order value. */
export function summarize(rows = []) {
  const totals = rows.reduce(
    (acc, row) => {
      acc.orders += Number(row.orders ?? 0) || 0;
      acc.cancelled += Number(row.cancelled ?? 0) || 0;
      acc.revenue += Number(row.revenue ?? 0) || 0;
      acc.items += Number(row.items ?? 0) || 0;
      return acc;
    },
    { orders: 0, cancelled: 0, revenue: 0, items: 0 }
  );
  const netOrders = totals.orders - totals.cancelled;
  return { ...totals, averageOrder: netOrders > 0 ? totals.revenue / netOrders : 0 };
}

/** Coupon code -> total redemptions across the selected days. */
export function couponTotals(rows = []) {
  const uses = new Map();
  for (const row of rows) {
    for (const [code, count] of Object.entries(row.couponUses ?? {})) {
      uses.set(code, (uses.get(code) ?? 0) + (Number(count) || 0));
    }
  }
  return [...uses.entries()]
    .map(([code, redemptions]) => ({ code, redemptions }))
    .sort((a, b) => b.redemptions - a.redemptions);
}

/** One CSV cell: quote when it contains a separator, quote or newline. */
export function csvCell(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The daily table as CSV: a header row plus one row per day. */
export function statsToCsv(rows = []) {
  const header = ["date", "orders", "cancelled", "revenue", "items"];
  const lines = rows.map((row) => [
    row.key,
    Number(row.orders ?? 0) || 0,
    Number(row.cancelled ?? 0) || 0,
    Number(row.revenue ?? 0) || 0,
    Number(row.items ?? 0) || 0
  ]);
  return [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\n");
}
