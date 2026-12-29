// Home page market snapshot strip: 3 largest 30-day movers, lowest $/GB card, and run date provenance.
// Computed purely from stored GPUS_DATA and GPUS_UPDATED_AT at build/render time.
import { GPUS_DATA, GPUS_UPDATED_AT } from '../data/gpus.js';
import { gpuPath, shortGpuName } from '../routes.js';

function formatRunMonthDay(iso) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatSignedPct(pct) {
  const sign = pct > 0 ? '+' : pct < 0 ? '-' : '';
  return `${sign}${Math.abs(pct)}%`;
}

/**
 * Computes the home-page market snapshot from stored GPU data only.
 * Returns null if no GPU has a finite numeric `trend30d`.
 */
export function buildHomeMarketSnapshot(gpus = GPUS_DATA, updatedAt = GPUS_UPDATED_AT) {
  if (!Array.isArray(gpus) || gpus.length === 0) return null;

  const withTrend30d = gpus.filter(g => typeof g?.trend30d === 'number' && Number.isFinite(g.trend30d));
  if (withTrend30d.length === 0) return null;

  const movers = [...withTrend30d]
    .sort((a, b) => {
      const diff = Math.abs(b.trend30d) - Math.abs(a.trend30d);
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    })
    .slice(0, 3)
    .map(g => ({
      id: g.id,
      name: shortGpuName(g),
      fullName: g.name,
      price: g.usedStreetPrice,
      trend30d: g.trend30d,
      path: gpuPath(g.id),
    }));

  const pricedGpus = gpus.filter(g => typeof g?.pricePerGb === 'number' && Number.isFinite(g.pricePerGb) && g.pricePerGb > 0);
  const bestGpu = [...pricedGpus].sort((a, b) => {
    const diff = a.pricePerGb - b.pricePerGb;
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  })[0] || null;

  const bestValue = bestGpu
    ? {
        id: bestGpu.id,
        name: shortGpuName(bestGpu),
        fullName: bestGpu.name,
        price: bestGpu.usedStreetPrice,
        pricePerGb: bestGpu.pricePerGb,
        vram: bestGpu.vram,
        path: gpuPath(bestGpu.id),
      }
    : null;

  const monthDay = formatRunMonthDay(updatedAt);
  const provenance = monthDay ? `From the ${monthDay} price run` : '';

  return { movers, bestValue, provenance };
}

/** Renders the home market snapshot strip HTML, or '' if every trend30d is null. */
export function renderHomeMarketSnapshotHtml(gpus = GPUS_DATA, updatedAt = GPUS_UPDATED_AT) {
  const snapshot = buildHomeMarketSnapshot(gpus, updatedAt);
  if (!snapshot) return '';

  const moverCards = snapshot.movers.map(m => {
    const dirClass = m.trend30d > 0 ? 'is-up' : m.trend30d < 0 ? 'is-down' : 'is-flat';
    return `
          <a href="${m.path}" class="market-snapshot-card">
            <span class="market-snapshot-label">30d Mover</span>
            <strong class="market-snapshot-name">${m.name}</strong>
            <span class="market-snapshot-metrics">
              <span class="market-snapshot-price">$${m.price.toLocaleString('en-US')}</span>
              <span class="market-snapshot-move ${dirClass}">${formatSignedPct(m.trend30d)}</span>
            </span>
          </a>`;
  }).join('');

  const bestCard = snapshot.bestValue
    ? `
          <a href="${snapshot.bestValue.path}" class="market-snapshot-card market-snapshot-value">
            <span class="market-snapshot-label">Lowest $/GB VRAM</span>
            <strong class="market-snapshot-name">${snapshot.bestValue.name}</strong>
            <span class="market-snapshot-metrics">
              <span class="market-snapshot-price">$${snapshot.bestValue.price.toLocaleString('en-US')}</span>
              <span class="market-snapshot-unit">$${snapshot.bestValue.pricePerGb.toFixed(2)}/GB</span>
            </span>
          </a>`
    : '';

  return `
    <section class="market-snapshot" aria-labelledby="market-snapshot-title">
      <div class="market-snapshot-header">
        <h2 class="market-snapshot-title" id="market-snapshot-title">30-Day Market Snapshot</h2>
        ${snapshot.provenance ? `<span class="market-snapshot-provenance">${snapshot.provenance}</span>` : ''}
      </div>
      <div class="market-snapshot-grid">${moverCards}${bestCard}
      </div>
    </section>
  `;
}
