// Formats the sold-listing provenance line shown beside a GPU's tracked used street price.

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatShortMonthDay(iso) {
  if (typeof iso !== 'string' || !ISO_DATE_RE.test(iso)) return null;
  const parsed = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * Formats `"Based on N sold listings, <Mon D> to <Mon D>"` from stored GPU sample metadata,
 * or returns null when no positive integer `priceSampleCount` is stored.
 */
export function formatPriceSampleLine(gpu) {
  if (!gpu || !Number.isInteger(gpu.priceSampleCount) || gpu.priceSampleCount <= 0) {
    return null;
  }
  const noun = gpu.priceSampleCount === 1 ? 'sold listing' : 'sold listings';
  const start = formatShortMonthDay(gpu.priceWindowStart);
  const end = formatShortMonthDay(gpu.priceWindowEnd);
  if (start && end) {
    return `Based on ${gpu.priceSampleCount} ${noun}, ${start} to ${end}`;
  }
  return `Based on ${gpu.priceSampleCount} ${noun}`;
}
