// GPU detail page (/gpu/:id): price, range, $/GB, history and build notes for one tracked GPU.
// Rendered at build time into a static page; in the browser the chart is drawn on top.
import { GPUS_DATA, GPUS_UPDATED_AT } from '../data/gpus.js';
import { formatAffiliateUrl, AFFILIATE_LINK_REL, syncEbayLinksInRoot, toActiveEbayUrl } from '../config/affiliates.js';
import { getActiveEbayLocale, renderEbayLocalePickerHtml, attachEbayLocalePicker } from '../utils/ebayLocale.js';
import { fillMonthGaps, historyGapBetween } from '../utils/priceHistory.js';
import { trendBadgeHtml } from '../utils/priceTrends.js';
import { formatBuyTimingVerdict } from '../utils/buyTimingVerdict.js';
import { formatPriceSampleLine } from '../utils/priceSampleLine.js';
import { gpuSummary } from '../utils/siteFacts.js';
import { gpuPath, shortGpuName } from '../routes.js';
import { getComparisonsForGpu, comparePath } from '../data/comparisons.js';
import { getVramBudgetsForGpu, vramPath } from '../data/vramBudgets.js';
import { drawPriceHistoryChart } from './priceHistoryChart.js';
import { renderBuyingChecklistHtml } from './buyingChecklist.js';
import { icon } from './icons.js';

const formatDate = (iso) => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** Pure HTML for one GPU's page, shared by the browser and scripts/prerender.js. */

function renderGpuComparisonsSection(gpu) {
  const pairs = getComparisonsForGpu(gpu.id);
  if (!pairs || pairs.length === 0) return '';
  const links = pairs.map(([a, b]) => {
    const otherId = a === gpu.id ? b : a;
    const other = GPUS_DATA.find(g => g.id === otherId);
    const otherName = other ? shortGpuName(other) : otherId;
    return `<li><a href="${comparePath(a, b)}">vs ${otherName}</a></li>`;
  }).join('');
  return `
      <section class="gpu-detail-card" aria-labelledby="gpu-comparisons-title">
        <h3 id="gpu-comparisons-title">Head-to-Head Comparisons</h3>
        <ul class="gpu-detail-others gpu-comparisons-list">
          ${links}
        </ul>
      </section>
  `;
}

/**
 * Selects the nearest alternative GPUs ordered by smallest absolute VRAM difference,
 * breaking ties by smallest absolute used-price difference (and ID deterministically).
 */
export function nearestAlternativeGpus(gpu, allGpus = GPUS_DATA, limit = 5) {
  if (!gpu || !Array.isArray(allGpus)) return [];
  return [...allGpus]
    .filter(g => g.id !== gpu.id)
    .sort((a, b) => {
      const vramDiff = Math.abs(a.vram - gpu.vram) - Math.abs(b.vram - gpu.vram);
      if (vramDiff !== 0) return vramDiff;
      const priceDiff = Math.abs(a.usedStreetPrice - gpu.usedStreetPrice) - Math.abs(b.usedStreetPrice - gpu.usedStreetPrice);
      if (priceDiff !== 0) return priceDiff;
      return a.id.localeCompare(b.id);
    })
    .slice(0, limit);
}

function renderGpuVramGuidesSection(gpu) {
  const budgets = getVramBudgetsForGpu(gpu);
  if (!budgets || budgets.length === 0) return '';
  const gpuShort = shortGpuName(gpu);
  const links = budgets.map(spec => {
    const label = spec.cardCount > 1
      ? `What Can I Run on ${spec.vramGb}GB VRAM? (${spec.cardCount}x ${gpuShort})`
      : `What Can I Run on ${spec.vramGb}GB VRAM?`;
    return `<li><a href="${vramPath(spec.vramGb)}">${label}</a> <span>${spec.vramGb} GB budget guide</span></li>`;
  }).join('');
  return `
      <section class="gpu-detail-card" aria-labelledby="gpu-vram-guides-title">
        <h3 id="gpu-vram-guides-title">What Can I Run on This VRAM?</h3>
        <ul class="gpu-detail-others">
          ${links}
        </ul>
      </section>
  `;
}

/** Slim sticky bar shown below the site header when the GPU price KPI scrolls out of view. */
export function renderGpuStickyPriceBarHtml(gpu) {
  return `
      <div class="gpu-sticky-price-bar" id="gpu-sticky-price-bar" data-gpu-id="${gpu.id}" hidden aria-hidden="true">
        <div class="gpu-sticky-price-bar-inner">
          <div class="gpu-sticky-price-meta">
            <span class="gpu-sticky-price-name">${gpu.name}</span>
            <span class="gpu-sticky-price-value">$${gpu.usedStreetPrice.toLocaleString('en-US')}</span>
          </div>
          <a href="/tracker" class="btn-secondary btn-text-sm gpu-sticky-alert-link">${icon('bell')}Set price alert →</a>
        </div>
      </div>`;
}

/** Price Trend KPI card: omits unavailable periods and hides the card if neither window exists. */
function renderPriceTrendKpiCard(gpu) {
  const has7d = typeof gpu.trend7d === 'number' && !Number.isNaN(gpu.trend7d);
  const has30d = typeof gpu.trend30d === 'number' && !Number.isNaN(gpu.trend30d);
  if (!has7d && !has30d) return '';
  if (has7d && has30d) {
    return `
        <div class="kpi-card">
          <div class="kpi-label">Price Trend</div>
          <div class="kpi-value kpi-value-sm">${trendBadgeHtml(gpu.trend7d)} <span class="kpi-sub">7d</span></div>
          <div class="kpi-sub">${trendBadgeHtml(gpu.trend30d)} 30d</div>
        </div>`;
  }
  const period = has7d ? '7d' : '30d';
  const pct = has7d ? gpu.trend7d : gpu.trend30d;
  return `
        <div class="kpi-card">
          <div class="kpi-label">Price Trend</div>
          <div class="kpi-value kpi-value-sm">${trendBadgeHtml(pct)} <span class="kpi-sub">${period}</span></div>
        </div>`;
}

export function renderGpuDetailHtml(gpu) {
  const { missingMonths } = fillMonthGaps(gpu.history);
  const verdict = formatBuyTimingVerdict(gpu);
  const sampleLine = formatPriceSampleLine(gpu);
  const activeEbayUrl = toActiveEbayUrl(gpu.ebaySoldUrl);
  const historyRows = [...gpu.history].reverse().map((h, i, rows) => {
    const prev = rows[i + 1];
    const change = prev ? h.price - prev.price : null;
    const gap = prev ? historyGapBetween(prev.date, h.date) : null;
    const gapRow = gap
      ? `
              <tr class="history-gap-row">
                <td colspan="3">No data: ${gap.start} – ${gap.end}</td>
              </tr>`
      : '';
    return `
              <tr>
                <td>${h.date}</td>
                <td class="part-price-cell">$${h.price.toLocaleString('en-US')}</td>
                <td>${change === null ? '<span class="text-dim">—</span>' : `${change > 0 ? '+' : change < 0 ? '−' : '±'}$${Math.abs(change)}`}</td>
              </tr>${gapRow}`;
  }).join('');
  const others = nearestAlternativeGpus(gpu, GPUS_DATA, 5);
  const trendCard = renderPriceTrendKpiCard(gpu);

  return `
    <article class="gpu-detail" aria-labelledby="gpu-detail-title">
      ${renderGpuStickyPriceBarHtml(gpu)}
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li><a href="/tracker">GPU Price Tracker</a></li>
          <li aria-current="page">${shortGpuName(gpu)}</li>
        </ol>
      </nav>

      <div class="tracker-header-row">
        <div class="tracker-title">
          <h1 id="gpu-detail-title">${gpu.name} Used Price</h1>
          <p>${gpu.aiRating} · ${gpu.vram} GB ${gpu.vramType} · Prices last updated ${formatDate(GPUS_UPDATED_AT)}</p>
        </div>
        <div class="tracker-header-actions">
          <div class="tracker-header-buttons">
            <a href="${formatAffiliateUrl(activeEbayUrl, 'eBay', `gpu-${gpu.id}`)}" data-ebay-base-url="${activeEbayUrl}" data-ebay-custom-id="gpu-${gpu.id}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-primary" data-click-merchant="eBay" data-click-id="gpu:${gpu.id}:ebay-active" data-gpu-id="${gpu.id}" data-link-kind="ebay-active">
              ${icon('cart')}Buy used on eBay →
            </a>
            ${gpu.amazonSearchUrl ? `
            <a href="${formatAffiliateUrl(gpu.amazonSearchUrl, 'Amazon', `gpu-${gpu.id}`)}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary" data-click-merchant="Amazon" data-click-id="gpu:${gpu.id}:amazon" data-gpu-id="${gpu.id}" data-link-kind="amazon">
              ${icon('cart')}Buy on Amazon →
            </a>` : ''}
          </div>
          <div class="ebay-secondary-row">
            <a href="${formatAffiliateUrl(gpu.ebaySoldUrl, 'eBay Sold', `gpu-${gpu.id}`)}" data-ebay-base-url="${gpu.ebaySoldUrl}" data-ebay-custom-id="gpu-${gpu.id}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="ebay-sold-sublink" data-click-merchant="eBay Sold" data-click-id="gpu:${gpu.id}:ebay-sold" data-gpu-id="${gpu.id}" data-link-kind="ebay-sold">See recent sold prices</a>
            ${renderEbayLocalePickerHtml({ id: 'gpu-ebay-locale-select' })}
          </div>
        </div>
      </div>

      <div class="kpi-row${trendCard ? '' : ' kpi-row-3'}">
        <div class="kpi-card hero-kpi">
          <div class="kpi-label">Used Street Price</div>
          <div class="kpi-value">$${gpu.usedStreetPrice.toLocaleString('en-US')}</div>
          <div class="kpi-sub">Median of sold eBay listings</div>
          ${sampleLine ? `<div class="kpi-sub gpu-price-sample">${sampleLine}</div>` : ''}
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Typical Range</div>
          <div class="kpi-value kpi-value-md">$${gpu.usedPriceLow.toLocaleString('en-US')}–$${gpu.usedPriceHigh.toLocaleString('en-US')}</div>
          <div class="kpi-sub">${gpu.newPrice ? `New: $${gpu.newPrice.toLocaleString('en-US')}` : (gpu.soldNew ? 'Sold new; new price not tracked' : 'No longer sold new')}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Price / GB VRAM</div>
          <div class="kpi-value is-good">$${gpu.pricePerGb.toFixed(2)}</div>
          <div class="kpi-sub">${gpu.vram} GB ${gpu.vramType}</div>
        </div>${trendCard}
      </div>
      ${verdict ? `<p class="gpu-price-verdict">${verdict}</p>` : ''}

      <p class="gpu-detail-summary">${gpuSummary(gpu)}</p>

      <section class="gpu-detail-card" aria-labelledby="gpu-chart-title">
        <h3 id="gpu-chart-title">Monthly Median Price</h3>
        <div class="gpu-detail-chart">
          <canvas id="gpu-detail-chart" role="img" aria-label="Monthly median price chart for ${gpu.name}. The same data is in the price history table below."></canvas>
        </div>
        ${missingMonths > 0 ? `<p class="gpu-detail-note">Gaps in the chart are months with no recorded price data (${missingMonths} months).</p>` : ''}
      </section>

      <div class="gpu-detail-grid">
        <section class="gpu-detail-card" aria-labelledby="gpu-specs-title">
          <h3 id="gpu-specs-title">Specs for Local AI</h3>
          <table class="gpu-detail-specs">
            <tbody>
              <tr><th scope="row">VRAM</th><td>${gpu.vram} GB ${gpu.vramType}</td></tr>
              <tr><th scope="row">Memory bandwidth</th><td>${gpu.bandwidth} GB/s</td></tr>
              <tr><th scope="row">TDP</th><td>${gpu.tdp} W</td></tr>
              <tr><th scope="row">Multi-GPU score</th><td>${gpu.multiGpuScore} / 10</td></tr>
              <tr><th scope="row">New price</th><td>${gpu.newPrice ? `$${gpu.newPrice.toLocaleString('en-US')}` : (gpu.soldNew ? 'Still sold new (not tracked)' : 'Discontinued')}</td></tr>
            </tbody>
          </table>
        </section>
        <section class="gpu-detail-card gpu-detail-pros" aria-labelledby="gpu-pros-title">
          <h3 id="gpu-pros-title">${icon('check')}AI Strengths</h3>
          <ul>${gpu.pros.map(p => `<li>${p}</li>`).join('')}</ul>
        </section>
        <section class="gpu-detail-card gpu-detail-cons" aria-labelledby="gpu-cons-title">
          <h3 id="gpu-cons-title">${icon('alert')}Build Gotchas</h3>
          <ul>${gpu.cons.map(c => `<li>${c}</li>`).join('')}</ul>
        </section>
      </div>

      ${renderBuyingChecklistHtml(gpu)}

      <section class="gpu-detail-card" aria-labelledby="gpu-history-title">
        <h3 id="gpu-history-title">${shortGpuName(gpu)} Price History</h3>
        <div class="parts-table-wrap">
          <table class="parts-table">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Median Price</th>
                <th scope="col">Change vs Previous Month on Record</th>
              </tr>
            </thead>
            <tbody>${historyRows}
            </tbody>
          </table>
        </div>
      </section>

      ${renderGpuComparisonsSection(gpu)}
      ${renderGpuVramGuidesSection(gpu)}

      <section class="gpu-detail-card" aria-labelledby="gpu-others-title">
        <h3 id="gpu-others-title">Other Tracked GPUs</h3>
        <ul class="gpu-detail-others">
          ${others.map(g => `<li><a href="${gpuPath(g.id)}">${g.name}</a> <span>$${g.usedStreetPrice.toLocaleString('en-US')} · $${g.pricePerGb.toFixed(2)}/GB</span></li>`).join('')}
        </ul>
        <p class="gpu-others-see-all">
          <a href="/tracker">See all ${GPUS_DATA.length} tracked GPUs →</a>
        </p>
        <p class="gpu-detail-back">
          <a href="/tracker" class="btn-secondary">← Compare all GPUs and set a price-drop alert</a>
          <a href="/badges?gpu=${gpu.id}" class="btn-secondary">Embed live price badge →</a>
        </p>
      </section>
    </article>
  `;
}

export function createGpuDetail(container) {
  let chart = null;
  let shownId = null;
  let loadToken = 0;
  let stickyObserver = null;
  let resizeHandler = null;

  function setStickyBarVisible(visible) {
    const bar = container.querySelector('#gpu-sticky-price-bar');
    if (!bar) return;
    bar.hidden = !visible;
    bar.setAttribute('aria-hidden', String(!visible));
    bar.classList.toggle('is-visible', visible);
  }

  function teardownStickyObserver() {
    if (stickyObserver) {
      stickyObserver.disconnect();
      stickyObserver = null;
    }
    if (resizeHandler && typeof window !== 'undefined') {
      window.removeEventListener('resize', resizeHandler);
      resizeHandler = null;
    }
  }

  function initStickyObserver() {
    teardownStickyObserver();
    setStickyBarVisible(false);
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const heroKpi = container.querySelector('.kpi-row .hero-kpi');
    const bar = container.querySelector('#gpu-sticky-price-bar');
    if (!heroKpi || !bar) return;

    const headerHeight = () => {
      const header = document.querySelector('.header-container');
      const h = header ? Math.round(header.getBoundingClientRect().height) : 0;
      document.documentElement.style.setProperty('--sticky-header-height', `${h}px`);
      return h;
    };

    const connect = () => {
      if (stickyObserver) stickyObserver.disconnect();
      const topOffset = headerHeight();
      stickyObserver = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const containerHidden = Boolean(container.hidden);
        const scrolledOut = !containerHidden && !entry.isIntersecting && entry.boundingClientRect.top < topOffset;
        setStickyBarVisible(scrolledOut);
      }, {
        root: null,
        rootMargin: `-${topOffset}px 0px 0px 0px`,
        threshold: 0
      });
      stickyObserver.observe(heroKpi);
    };

    connect();
    resizeHandler = () => connect();
    window.addEventListener('resize', resizeHandler);
  }

  function renderChartForGpu(gpu) {
    if (!gpu) return;
    if (chart) {
      chart.destroy();
      chart = null;
    }
    const currentToken = ++loadToken;
    const canvas = container.querySelector('#gpu-detail-chart');
    if (!canvas) return;
    const { chartPromise } = drawPriceHistoryChart(canvas, gpu);
    chartPromise.then(instance => {
      if (!instance) return;
      if (currentToken !== loadToken || !document.contains(canvas)) {
        instance.destroy();
        return;
      }
      chart = instance;
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('airigbuilder:theme-change', () => {
      if (shownId && !container.hidden) {
        const gpu = GPUS_DATA.find(g => g.id === shownId);
        if (gpu) renderChartForGpu(gpu);
      }
    });
  }

  return {
    hide() {
      teardownStickyObserver();
      setStickyBarVisible(false);
    },
    show(gpuId) {
      const gpu = GPUS_DATA.find(g => g.id === gpuId);
      if (!gpu) return;
      if (shownId !== gpuId) {
        container.innerHTML = renderGpuDetailHtml(gpu);
        shownId = gpuId;
        attachEbayLocalePicker(container, (nextLocale) => {
          syncEbayLinksInRoot(container, nextLocale);
        });
      }
      initStickyObserver();
      syncEbayLinksInRoot(container, getActiveEbayLocale());
      renderChartForGpu(gpu);
    }
  };
}
