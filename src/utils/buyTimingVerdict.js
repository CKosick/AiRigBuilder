// Pure factual buy-timing context line for GPU detail pages.
// Summarizes current range position (thirds) and 30d movement from stored fields only.
import { GPUS_UPDATED_AT } from '../data/gpus.js';
import { monthLabel } from './priceHistory.js';

/**
 * Formats a single factual sentence describing where a GPU's tracked price sits
 * within its tracked low-high range and how it moved over the last 30 days.
 * Returns null if any exclusion rule applies.
 */
export function formatBuyTimingVerdict(gpu, updatedAt = GPUS_UPDATED_AT) {
  if (!gpu || typeof gpu !== 'object') return null;

  const {
    usedStreetPrice,
    usedPriceLow,
    usedPriceHigh,
    trend7d,
    trend30d,
    history,
  } = gpu;

  if (
    typeof usedStreetPrice !== 'number' ||
    !Number.isFinite(usedStreetPrice) ||
    usedStreetPrice <= 0 ||
    typeof usedPriceLow !== 'number' ||
    !Number.isFinite(usedPriceLow) ||
    typeof usedPriceHigh !== 'number' ||
    !Number.isFinite(usedPriceHigh) ||
    usedPriceHigh <= usedPriceLow
  ) {
    return null;
  }

  // Option 1 hold guard: both trend windows must be numeric.
  if (
    typeof trend7d !== 'number' ||
    !Number.isFinite(trend7d) ||
    typeof trend30d !== 'number' ||
    !Number.isFinite(trend30d)
  ) {
    return null;
  }

  const range = usedPriceHigh - usedPriceLow;
  if (range < 0.1 * usedStreetPrice) return null;

  if (!Array.isArray(history) || history.length < 3) return null;

  const latestMonth = monthLabel(new Date(updatedAt));
  const newestPoint = history[history.length - 1];
  if (!newestPoint || newestPoint.date !== latestMonth) return null;

  const pos = (usedStreetPrice - usedPriceLow) / range;
  const lowLabel = usedPriceLow.toLocaleString('en-US');
  const highLabel = usedPriceHigh.toLocaleString('en-US');

  let positionPhrase;
  if (pos < 1 / 3) {
    positionPhrase = `Near the bottom of its tracked $${lowLabel}\u2013$${highLabel} range`;
  } else if (pos <= 2 / 3) {
    positionPhrase = `In the middle of its tracked $${lowLabel}\u2013$${highLabel} range`;
  } else {
    positionPhrase = `Near the top of its tracked $${lowLabel}\u2013$${highLabel} range`;
  }

  let directionPhrase;
  if (trend30d >= 5) {
    directionPhrase = `up ${Math.abs(trend30d)}% in the last 30 days`;
  } else if (trend30d <= -5) {
    directionPhrase = `down ${Math.abs(trend30d)}% in the last 30 days`;
  } else {
    directionPhrase = 'roughly flat over the last 30 days';
  }

  return `${positionPhrase}, and ${directionPhrase}.`;
}
