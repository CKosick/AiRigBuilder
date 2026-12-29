// 7-day and 30-day price trends from the apply audit log (data/price_history_log.json).
// A trend is only reported when the log holds a price observed roughly that long before the
// latest one; otherwise it is null, and unavailable trends are suppressed on display.

const DAY_MS = 24 * 60 * 60 * 1000;

// Accepted age (in days) of the comparison price for each trend window
export const TREND_WINDOWS = {
  trend7d: { days: 7, minDays: 5, maxDays: 10 },
  trend30d: { days: 30, minDays: 25, maxDays: 40 }
};

/**
 * Prices applied for one GPU, oldest first: [{ at: ms, price }]. A later run on the same UTC
 * day replaces earlier ones (re-runs correct a bad scrape; the superseded price is not a baseline).
 */
export function priceObservations(auditLog, gpuId) {
  const byDay = new Map();
  for (const p of allObservations(auditLog, gpuId)) byDay.set(new Date(p.at).toISOString().slice(0, 10), p);
  return [...byDay.values()];
}

/**
 * True when an audit-log update represents a held or NO_DATA carry-forward rather than a
 * freshly scraped price. Legacy entries without status/source/sampleCount remain valid.
 */
export function isHeldObservation(update) {
  if (!update) return true;
  if (update.held === true) return true;
  if (typeof update.status === 'string' && update.status !== 'APPROVED') return true;
  if (update.source === 'NO_DATA') return true;
  if (typeof update.sampleCount === 'number' && update.sampleCount === 0) return true;
  return false;
}

function allObservations(auditLog, gpuId) {
  const points = [];
  for (const run of auditLog || []) {
    const at = Date.parse(run.appliedAt);
    if (Number.isNaN(at)) continue;
    for (const u of run.updates || []) {
      if (isHeldObservation(u)) continue;
      if (u.id === gpuId && typeof u.newPrice === 'number') points.push({ at, price: u.newPrice });
    }
  }
  return points.sort((a, b) => a.at - b.at);
}

function pctChange(from, to) {
  return parseFloat((((to - from) / from) * 100).toFixed(1));
}

/**
 * { trend7d, trend30d } for one GPU: percent change from the observation closest to N days
 * before the latest one (within that window's accepted range) to currentPrice, or null.
 */
export function computePriceTrends(auditLog, gpuId, currentPrice) {
  const points = priceObservations(auditLog, gpuId);
  const result = Object.fromEntries(Object.keys(TREND_WINDOWS).map(key => [key, null]));
  if (points.length < 2) return result;

  const latestAt = points[points.length - 1].at;
  for (const [key, w] of Object.entries(TREND_WINDOWS)) {
    let best = null;
    for (const p of points) {
      const ageDays = (latestAt - p.at) / DAY_MS;
      if (ageDays < w.minDays || ageDays > w.maxDays) continue;
      if (!best || Math.abs(ageDays - w.days) < Math.abs(best.ageDays - w.days)) best = { ...p, ageDays };
    }
    if (best && best.price > 0) result[key] = pctChange(best.price, currentPrice);
  }
  return result;
}

/** Trend badge HTML for the tracker and GPU pages; empty when the trend is unavailable. */
export function trendBadgeHtml(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) {
    return '';
  }
  if (pct === 0) {
    return '<span class="trend-badge trend-flat">No change</span>';
  }
  const down = pct < 0;
  return `<span class="trend-badge ${down ? 'trend-down' : 'trend-up'}">${down ? '▼' : '▲'} ${Math.abs(pct)}%</span>`;
}
