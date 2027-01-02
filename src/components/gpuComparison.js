// Head-to-head GPU comparison component (/compare/:a-vs-:b)
// Pure HTML shared by browser router and scripts/prerender.js.
import { GPUS_DATA } from '../data/gpus.js';
import { MODELS_DATA } from '../data/models.js';
import { tierFit } from '../utils/tierFit.js';
import { estimateSpeedToks } from '../utils/speedEstimate.js';
import { formatAffiliateUrl, AFFILIATE_LINK_REL, toActiveEbayUrl, syncEbayLinksInRoot } from '../config/affiliates.js';
import { getActiveEbayLocale } from '../utils/ebayLocale.js';
import { buildComparisonVerdict } from '../utils/comparisonVerdict.js';
import { preserveFocus } from '../utils/focus.js';
import { gpuPath, buildPath, shortGpuName } from '../routes.js';
import { icon } from './icons.js';

function renderGpuBuyActions(gpu) {
  const activeUrl = toActiveEbayUrl(gpu.ebaySoldUrl);
  return `
    <div class="compare-gpu-actions">
      <a href="${formatAffiliateUrl(activeUrl, 'eBay', `gpu-${gpu.id}`)}" data-ebay-base-url="${activeUrl}" data-ebay-custom-id="gpu-${gpu.id}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-primary" data-click-merchant="eBay" data-click-id="gpu:${gpu.id}:ebay-active" data-gpu-id="${gpu.id}" data-link-kind="ebay-active">
        ${icon('cart')}Buy used on eBay →
      </a>
      ${gpu.amazonSearchUrl ? `
      <a href="${formatAffiliateUrl(gpu.amazonSearchUrl, 'Amazon', `gpu-${gpu.id}`)}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary" data-click-merchant="Amazon" data-click-id="gpu:${gpu.id}:amazon" data-gpu-id="${gpu.id}" data-link-kind="amazon">
        ${icon('cart')}Buy on Amazon →
      </a>` : ''}
      <a href="${formatAffiliateUrl(gpu.ebaySoldUrl, 'eBay Sold', `gpu-${gpu.id}`)}" data-ebay-base-url="${gpu.ebaySoldUrl}" data-ebay-custom-id="gpu-${gpu.id}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="ebay-sold-sublink" data-click-merchant="eBay Sold" data-click-id="gpu:${gpu.id}:ebay-sold" data-gpu-id="${gpu.id}" data-link-kind="ebay-sold">See recent sold prices</a>
    </div>
  `;
}

function formatToksSpeed(model, quantName, bandwidthGbs) {
  if (!quantName || !bandwidthGbs) return '—';
  const quantObj = model.quants?.find(q => q.name.split(' ')[0] === quantName);
  if (!quantObj) return '—';
  const speed = estimateSpeedToks(model, quantObj, bandwidthGbs);
  if (!speed) return '—';
  return `~${speed.low}-${speed.high} tok/s`;
}

function statusBadge(fit) {
  if (!fit || fit.status === 'none') {
    return '<span class="status-badge badge-nofit">Won\'t fit</span>';
  }
  if (fit.status === 'reduced') {
    return `<span class="status-badge badge-reduced">Reduced (${fit.quant})</span>`;
  }
  return `<span class="status-badge badge-fits">Fits (${fit.quant})</span>`;
}

/** Pure HTML for one GPU vs GPU comparison page. */
export function renderGpuComparisonHtml(gpuIdA, gpuIdB, { cardCount = 1, differencesOnly = false } = {}) {
  const gpuA = GPUS_DATA.find(g => g.id === gpuIdA);
  const gpuB = GPUS_DATA.find(g => g.id === gpuIdB);
  if (!gpuA || !gpuB) return '';

  const activeCount = cardCount === 2 ? 2 : 1;
  const nameA = shortGpuName(gpuA);
  const nameB = shortGpuName(gpuB);
  const colA = activeCount === 2 ? `2x ${nameA}` : nameA;
  const colB = activeCount === 2 ? `2x ${nameB}` : nameB;

  // Compute model support metrics
  let singleA = 0;
  let singleB = 0;
  let dualA = 0;
  let dualB = 0;
  let onlyOneRuns = 0;

  const modelRows = MODELS_DATA.map(model => {
    const fitA = tierFit(model, { memoryGb: gpuA.vram }, { contextK: 8, kvScale: 1 });
    const fitB = tierFit(model, { memoryGb: gpuB.vram }, { contextK: 8, kvScale: 1 });
    const fitDualA = tierFit(model, { memoryGb: gpuA.vram * 2 }, { contextK: 8, kvScale: 1 });
    const fitDualB = tierFit(model, { memoryGb: gpuB.vram * 2 }, { contextK: 8, kvScale: 1 });

    const runsA = fitA.status !== 'none';
    const runsB = fitB.status !== 'none';
    if (runsA) singleA++;
    if (runsB) singleB++;
    if (fitDualA.status !== 'none') dualA++;
    if (fitDualB.status !== 'none') dualB++;
    if (runsA !== runsB) onlyOneRuns++;

    const activeFitA = activeCount === 2 ? fitDualA : fitA;
    const activeFitB = activeCount === 2 ? fitDualB : fitB;
    const isDifferent = (activeFitA.status !== activeFitB.status) || (activeFitA.quant !== activeFitB.quant);

    const speedA = formatToksSpeed(model, activeFitA.quant, gpuA.bandwidth);
    const speedB = formatToksSpeed(model, activeFitB.quant, gpuB.bandwidth);
    const hasAnyDiff = isDifferent || (speedA !== speedB);

    return {
      model,
      fitA: activeFitA,
      fitB: activeFitB,
      speedA,
      speedB,
      isDifferent,
      hasAnyDiff
    };
  });

  const visibleRows = differencesOnly ? modelRows.filter(r => r.hasAnyDiff) : modelRows;
  const { verdict, defaultPickId } = buildComparisonVerdict(gpuA, gpuB, MODELS_DATA);

  return `
    <article class="compare-detail" aria-labelledby="compare-detail-title">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li><a href="/tracker">GPU Price Tracker</a></li>
          <li aria-current="page">${nameA} vs ${nameB}</li>
        </ol>
      </nav>

      <div class="tracker-header-row">
        <div class="tracker-title">
          <h1 id="compare-detail-title">${gpuA.name} vs ${gpuB.name}</h1>
          <p>Head-to-head comparison for local LLM inference: specs, used prices, and model fit speeds across all ${MODELS_DATA.length} models.</p>
        </div>
        <div class="compare-header-links">
          <a href="${gpuPath(gpuA.id)}" class="btn-secondary">
            ${icon('monitor')}View ${nameA} Page →
          </a>
          <a href="${gpuPath(gpuB.id)}" class="btn-secondary">
            ${icon('monitor')}View ${nameB} Page →
          </a>
        </div>
      </div>

      <aside class="compare-verdict-banner${defaultPickId ? ' has-default-pick' : ''}" aria-label="Comparison verdict">
        <p class="compare-verdict-text">${verdict}</p>
      </aside>

      <!-- Spec Comparison Table -->
      <section class="compare-card" aria-labelledby="compare-specs-title">
        <h2 id="compare-specs-title" class="section-title">Hardware Specifications &amp; Pricing</h2>
        <div class="parts-table-wrap">
          <table class="parts-table stack-table">
            <thead>
              <tr>
                <th scope="col" class="col-spec">Specification</th>
                <th scope="col" class="col-gpu">${nameA}</th>
                <th scope="col" class="col-gpu">${nameB}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="stack-head"><strong>VRAM</strong></td>
                <td class="part-price-cell" data-label="${nameA}">${gpuA.vram} GB ${gpuA.vramType}</td>
                <td class="part-price-cell" data-label="${nameB}">${gpuB.vram} GB ${gpuB.vramType}</td>
              </tr>
              <tr>
                <td class="stack-head"><strong>Memory Bandwidth</strong></td>
                <td class="part-price-cell" data-label="${nameA}">${gpuA.bandwidth} GB/s</td>
                <td class="part-price-cell" data-label="${nameB}">${gpuB.bandwidth} GB/s</td>
              </tr>
              <tr>
                <td class="stack-head"><strong>TDP / Power Draw</strong></td>
                <td class="part-price-cell" data-label="${nameA}">${gpuA.tdp}W</td>
                <td class="part-price-cell" data-label="${nameB}">${gpuB.tdp}W</td>
              </tr>
              <tr>
                <td class="stack-head"><strong>Median Used Street Price</strong></td>
                <td class="part-price-cell" data-label="${nameA}">$${gpuA.usedStreetPrice.toLocaleString('en-US')}</td>
                <td class="part-price-cell" data-label="${nameB}">$${gpuB.usedStreetPrice.toLocaleString('en-US')}</td>
              </tr>
              <tr>
                <td class="stack-head"><strong>Used Price Range (eBay)</strong></td>
                <td class="part-price-cell" data-label="${nameA}">$${gpuA.usedPriceLow.toLocaleString('en-US')}–$${gpuA.usedPriceHigh.toLocaleString('en-US')}</td>
                <td class="part-price-cell" data-label="${nameB}">$${gpuB.usedPriceLow.toLocaleString('en-US')}–$${gpuB.usedPriceHigh.toLocaleString('en-US')}</td>
              </tr>
              <tr>
                <td class="stack-head"><strong>Price per GB VRAM</strong></td>
                <td class="part-price-cell" data-label="${nameA}">$${gpuA.pricePerGb.toFixed(2)} / GB</td>
                <td class="part-price-cell" data-label="${nameB}">$${gpuB.pricePerGb.toFixed(2)} / GB</td>
              </tr>
              <tr>
                <td class="stack-head"><strong>Multi-GPU Score</strong></td>
                <td class="part-price-cell" data-label="${nameA}">${gpuA.multiGpuScore !== undefined ? `${gpuA.multiGpuScore}/10` : '—'}</td>
                <td class="part-price-cell" data-label="${nameB}">${gpuB.multiGpuScore !== undefined ? `${gpuB.multiGpuScore}/10` : '—'}</td>
              </tr>
              <tr>
                <td class="stack-head"><strong>Check Prices</strong></td>
                <td class="stack-wide" data-label="${nameA}">${renderGpuBuyActions(gpuA)}</td>
                <td class="stack-wide" data-label="${nameB}">${renderGpuBuyActions(gpuB)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Summary Model Counts KPI Grid -->
      <section class="compare-card" aria-labelledby="compare-summary-title">
        <h2 id="compare-summary-title" class="section-title">Model Support Summary (8K Context, FP16 KV)</h2>
        <div class="kpi-row compare-kpi-row">
          <div class="kpi-card">
            <div class="kpi-label">${nameA} (Single-GPU)</div>
            <div class="kpi-value kpi-value-md">${singleA} of ${MODELS_DATA.length}</div>
            <div class="kpi-sub">Models runnable in ${gpuA.vram}GB VRAM</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">${nameB} (Single-GPU)</div>
            <div class="kpi-value kpi-value-md">${singleB} of ${MODELS_DATA.length}</div>
            <div class="kpi-sub">Models runnable in ${gpuB.vram}GB VRAM</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">${nameA} (Dual-GPU, 2x)</div>
            <div class="kpi-value kpi-value-md">${dualA} of ${MODELS_DATA.length}</div>
            <div class="kpi-sub">Models runnable in ${gpuA.vram * 2}GB VRAM</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">${nameB} (Dual-GPU, 2x)</div>
            <div class="kpi-value kpi-value-md">${dualB} of ${MODELS_DATA.length}</div>
            <div class="kpi-sub">Models runnable in ${gpuB.vram * 2}GB VRAM</div>
          </div>
        </div>
        <p class="compare-diff-callout">
          <strong>Single-card difference:</strong> ${onlyOneRuns} of ${MODELS_DATA.length} catalog models run on only one of these two cards at default 8K context.
        </p>
      </section>

      <!-- Full Per-Model Comparison Table -->
      <section class="compare-card" aria-labelledby="compare-models-title">
        <h2 id="compare-models-title" class="section-title">Per-Model Fit &amp; Speed Comparison</h2>
        <p class="section-desc">Evaluated at default 8K context and FP16 KV cache precision. Highlighted rows indicate models where the two cards produce different fit statuses or quantization tiers.</p>
        <div class="compare-table-controls" role="group" aria-label="Comparison table filters">
          <div class="count-filter compare-mode-toggle" role="group" aria-label="GPU configuration count">
            <span class="model-filter-label">Cards</span>
            <button type="button" class="filter-btn compare-count-btn ${activeCount === 1 ? 'active' : ''}" data-compare-count="1" aria-pressed="${activeCount === 1}">1x Single-GPU</button>
            <button type="button" class="filter-btn compare-count-btn ${activeCount === 2 ? 'active' : ''}" data-compare-count="2" aria-pressed="${activeCount === 2}">2x Dual-GPU</button>
          </div>
          <div class="count-filter compare-diff-wrap">
            <button type="button" class="filter-btn compare-diff-toggle ${differencesOnly ? 'active' : ''}" id="btn-compare-diff-only" aria-pressed="${differencesOnly}">Differences only</button>
          </div>
        </div>
        <div class="parts-table-wrap">
          <table class="parts-table stack-table">
            <thead>
              <tr>
                <th scope="col" class="col-model">Model</th>
                <th scope="col" class="col-fit">${colA} Fit</th>
                <th scope="col" class="col-speed">${colA} Speed</th>
                <th scope="col" class="col-fit">${colB} Fit</th>
                <th scope="col" class="col-speed">${colB} Speed</th>
              </tr>
            </thead>
            <tbody>
              ${visibleRows.length === 0 ? `
                <tr><td colspan="5" class="text-dim">All ${MODELS_DATA.length} models have identical fit status and speed in ${activeCount}x mode.</td></tr>
              ` : visibleRows.map(row => `
                <tr data-model-id="${row.model.id}" class="${row.isDifferent ? 'row-different' : ''}">
                  <td class="stack-head"><a href="${buildPath(row.model.id)}">${row.model.name}</a></td>
                  <td data-label="${colA} Fit">${statusBadge(row.fitA)}</td>
                  <td class="part-price-cell" data-label="${colA} Speed">${row.speedA}</td>
                  <td data-label="${colB} Fit">${statusBadge(row.fitB)}</td>
                  <td class="part-price-cell" data-label="${colB} Speed">${row.speedB}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </article>
  `;
}

export function createGpuComparison(container) {
  let shownSlug = null;
  let activeGpuIdA = null;
  let activeGpuIdB = null;
  let cardCount = 1;
  let differencesOnly = false;

  function render() {
    if (!activeGpuIdA || !activeGpuIdB) return;
    const restoreFocus = preserveFocus(container);
    container.innerHTML = renderGpuComparisonHtml(activeGpuIdA, activeGpuIdB, { cardCount, differencesOnly });
    syncEbayLinksInRoot(container, getActiveEbayLocale());
    attachEvents();
    restoreFocus();
  }

  function attachEvents() {
    container.querySelectorAll('.compare-count-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextCount = Number(btn.getAttribute('data-compare-count')) === 2 ? 2 : 1;
        if (nextCount !== cardCount) {
          cardCount = nextCount;
          render();
        }
      });
    });

    const diffBtn = container.querySelector('#btn-compare-diff-only');
    if (diffBtn) {
      diffBtn.addEventListener('click', () => {
        differencesOnly = !differencesOnly;
        render();
      });
    }
  }

  return {
    show(gpuIdA, gpuIdB) {
      const slug = `${gpuIdA}-vs-${gpuIdB}`;
      if (shownSlug !== slug) {
        shownSlug = slug;
        activeGpuIdA = gpuIdA;
        activeGpuIdB = gpuIdB;
        cardCount = 1;
        differencesOnly = false;
        render();
      }
    }
  };
}
