// "What Can I Run on XGB VRAM?" indexable guide component (/vram/:gb)
// Pure HTML shared by browser router and scripts/prerender.js.
import { GPUS_DATA } from '../data/gpus.js';
import { MODELS_DATA } from '../data/models.js';
import { VRAM_BUDGETS, getVramBudgetSpec, vramPath } from '../data/vramBudgets.js';
import { INTEGRATED_SYSTEM_IDS } from './rigPlayground.js';
import { tierFit, RUNTIME_OVERHEAD_GB, MIN_CONTEXT_K } from '../utils/tierFit.js';
import { estimateSpeedToks } from '../utils/speedEstimate.js';
import { formatAffiliateUrl, AFFILIATE_LINK_REL, toActiveEbayUrl, syncEbayLinksInRoot } from '../config/affiliates.js';
import { getActiveEbayLocale } from '../utils/ebayLocale.js';
import { buildPath, gpuPath, shortGpuName } from '../routes.js';
import { icon } from './icons.js';

/**
 * Returns up to `maxCards` tracked cards (or dual-card pairs for multi-card tiers)
 * matching the VRAM tier, sorted cheapest first.
 *
 * @param {number} vramGb
 * @param {number} [maxCards=3]
 */
export function getSuggestedCardsForVramTier(vramGb, maxCards = 3) {
  const spec = getVramBudgetSpec(vramGb);
  if (!spec) return [];

  if (spec.cardCount === 1) {
    return GPUS_DATA
      .filter(g => g.vram === spec.vramGb)
      .sort((a, b) => (
        a.usedStreetPrice - b.usedStreetPrice ||
        b.bandwidth - a.bandwidth ||
        a.name.localeCompare(b.name)
      ))
      .slice(0, maxCards)
      .map(gpu => ({
        gpu,
        cardCount: 1,
        label: gpu.name,
        totalPrice: gpu.usedStreetPrice
      }));
  }

  return GPUS_DATA
    .filter(g => !INTEGRATED_SYSTEM_IDS.includes(g.id) && g.vram * spec.cardCount === spec.vramGb)
    .sort((a, b) => (
      (a.usedStreetPrice * spec.cardCount) - (b.usedStreetPrice * spec.cardCount) ||
      b.bandwidth - a.bandwidth ||
      a.name.localeCompare(b.name)
    ))
    .slice(0, maxCards)
    .map(gpu => ({
      gpu,
      cardCount: spec.cardCount,
      label: `${spec.cardCount}x ${gpu.name}`,
      totalPrice: gpu.usedStreetPrice * spec.cardCount
    }));
}

function renderSuggestedCardBuyActions(gpu) {
  if (!gpu) return '';
  const activeUrl = gpu.ebaySoldUrl ? toActiveEbayUrl(gpu.ebaySoldUrl) : null;
  return `
      <div class="vram-suggested-actions">
        ${activeUrl ? `
        <a href="${formatAffiliateUrl(activeUrl, 'eBay', `gpu-${gpu.id}`)}" data-ebay-base-url="${activeUrl}" data-ebay-custom-id="gpu-${gpu.id}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-primary" data-click-merchant="eBay" data-click-id="gpu:${gpu.id}:ebay-active" data-gpu-id="${gpu.id}" data-link-kind="ebay-active">
          ${icon('cart')}Buy used on eBay →
        </a>` : ''}
        ${gpu.amazonSearchUrl ? `
        <a href="${formatAffiliateUrl(gpu.amazonSearchUrl, 'Amazon', `gpu-${gpu.id}`)}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary" data-click-merchant="Amazon" data-click-id="gpu:${gpu.id}:amazon" data-gpu-id="${gpu.id}" data-link-kind="amazon">
          ${icon('cart')}Buy on Amazon →
        </a>` : ''}
        ${gpu.ebaySoldUrl ? `
        <a href="${formatAffiliateUrl(gpu.ebaySoldUrl, 'eBay Sold', `gpu-${gpu.id}`)}" data-ebay-base-url="${gpu.ebaySoldUrl}" data-ebay-custom-id="gpu-${gpu.id}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="ebay-sold-sublink" data-click-merchant="eBay Sold" data-click-id="gpu:${gpu.id}:ebay-sold" data-gpu-id="${gpu.id}" data-link-kind="ebay-sold">See recent sold prices</a>` : ''}
      </div>`;
}

function statusBadge(fit) {
  if (!fit || fit.status === 'none') {
    return '<span class="status-badge badge-nofit">Won\'t fit</span>';
  }
  if (fit.status === 'reduced') {
    return '<span class="status-badge badge-reduced">Reduced</span>';
  }
  return '<span class="status-badge badge-fits">Fits</span>';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Evaluates every model in MODELS_DATA against one VRAM budget using the site's
 * canonical fit rules (tierFit at 8K context, FP16 KV cache, 1 GB runtime overhead)
 * and computes bandwidth-bound speed at the reference card's memory bandwidth for
 * each fitting model's largest fitting quant.
 *
 * @param {number} vramGb
 */
export function evaluateVramBudget(vramGb) {
  const spec = getVramBudgetSpec(vramGb);
  if (!spec) return null;

  const gpu = GPUS_DATA.find(g => g.id === spec.gpuId);
  if (!gpu) return null;

  const shortCard = shortGpuName(gpu);
  const referenceLabel = spec.cardCount > 1 ? `${spec.cardCount}x ${gpu.name}` : gpu.name;
  const shortReferenceLabel = spec.cardCount > 1 ? `${spec.cardCount}x ${shortCard}` : shortCard;
  const referencePrice = gpu.usedStreetPrice * spec.cardCount;
  const bandwidthGbs = gpu.bandwidth;

  const usable = spec.vramGb - RUNTIME_OVERHEAD_GB;
  const rows = [];

  for (const model of MODELS_DATA) {
    const fit = tierFit(model, { memoryGb: spec.vramGb }, { contextK: MIN_CONTEXT_K, kvScale: 1 });
    if (fit.status === 'none') continue;

    const perK = (model.contextCostPer8k || 0) / 8;
    const sortedQuants = [...model.quants].sort((a, b) => b.vram - a.vram);
    const largestQuant = sortedQuants.find(q => q.vram + perK * MIN_CONTEXT_K <= usable);
    if (!largestQuant) continue;

    const remainingK = perK > 0 ? Math.floor((usable - largestQuant.vram) / perK / 8) * 8 : 32;
    const contextLabel = remainingK >= 32 ? '32K+' : `~${remainingK}K`;
    const speed = estimateSpeedToks(model, largestQuant, bandwidthGbs);
    const speedStr = speed ? `~${speed.low}-${speed.high} tok/s` : '—';

    rows.push({
      model,
      fit,
      largestQuant,
      largestQuantShort: largestQuant.name.split(' ')[0],
      largestQuantVram: largestQuant.vram,
      contextLabel,
      speed,
      speedStr
    });
  }

  rows.sort((a, b) => (
    (b.speed?.high || 0) - (a.speed?.high || 0) ||
    (b.speed?.low || 0) - (a.speed?.low || 0) ||
    a.model.name.localeCompare(b.model.name)
  ));

  const fullFitCount = rows.filter(r => r.fit.status === 'fits').length;
  const reducedFitCount = rows.filter(r => r.fit.status === 'reduced').length;

  return {
    vramGb: spec.vramGb,
    spec,
    gpu,
    suggestedCards: getSuggestedCardsForVramTier(spec.vramGb, 3),
    referenceLabel,
    shortReferenceLabel,
    referencePrice,
    bandwidthGbs,
    models: rows,
    totalCatalogModels: MODELS_DATA.length,
    fullFitCount,
    reducedFitCount
  };
}

/** Pure HTML for one VRAM budget page (/vram/:gb). */
export function renderVramGuideHtml(vramGb) {
  const evalResult = evaluateVramBudget(vramGb);
  if (!evalResult) return '';

  const {
    spec,
    gpu,
    suggestedCards,
    referenceLabel,
    shortReferenceLabel,
    referencePrice,
    bandwidthGbs,
    models,
    totalCatalogModels,
    fullFitCount,
    reducedFitCount
  } = evalResult;

  const fastestRow = models[0] || null;
  const fastestSummary = fastestRow ? `${fastestRow.model.name} (${fastestRow.speedStr})` : '—';

  return `
    <article class="vram-guide" aria-labelledby="vram-guide-title">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li><a href="/builds">Build Sheets</a></li>
          <li aria-current="page">${spec.vramGb}GB VRAM</li>
        </ol>
      </nav>

      <div class="tracker-header-row">
        <div class="tracker-title">
          <h1 id="vram-guide-title">What Can I Run on ${spec.vramGb}GB VRAM?</h1>
          <p>
            Models from our ${totalCatalogModels}-LLM catalog that fit inside ${spec.vramGb} GB VRAM using our standard fit rules (8K context, FP16 KV cache, 1 GB runtime overhead), ranked fastest first on the tracked reference card:
            <a href="${gpuPath(gpu.id)}"><strong>${escapeHtml(referenceLabel)}</strong></a> (${bandwidthGbs.toLocaleString('en-US')} GB/s, est. $${referencePrice.toLocaleString('en-US')} used).
          </p>
        </div>
        <div class="compare-header-links">
          <a href="${gpuPath(gpu.id)}" class="btn-primary">
            ${icon('chart')}View ${escapeHtml(shortGpuName(gpu))} Page →
          </a>
        </div>
      </div>

      <nav class="vram-nav-pills" aria-label="VRAM budget pages">
        <span class="filter-label">VRAM budgets:</span>
        ${VRAM_BUDGETS.map(gb => {
          const isActive = gb === spec.vramGb;
          return `<a href="${vramPath(gb)}" class="vram-pill${isActive ? ' active' : ''}"${isActive ? ' aria-current="page"' : ''}>${gb} GB</a>`;
        }).join('')}
      </nav>

      ${spec.honestyNote ? `
      <aside class="integrated-system-note vram-honesty-note" aria-label="Hardware grounding note">
        ${icon('alert')}
        <div>
          <strong>Hardware Grounding Note:</strong>
          ${escapeHtml(spec.honestyNote)}
        </div>
      </aside>` : ''}

      ${suggestedCards.length > 0 ? `
      <section class="vram-suggested-section" aria-labelledby="vram-suggested-title">
        <h2 id="vram-suggested-title" class="section-title">Tracked ${spec.vramGb}GB ${spec.cardCount > 1 ? 'Dual-Card ' : ''}options</h2>
        <div class="vram-suggested-grid">
          ${suggestedCards.map(item => `
          <div class="vram-suggested-card" data-gpu-id="${escapeHtml(item.gpu.id)}">
            <h3 class="vram-suggested-name"><a href="${gpuPath(item.gpu.id)}">${escapeHtml(item.label)}</a></h3>
            <div class="vram-suggested-price">$${item.totalPrice.toLocaleString('en-US')}${item.cardCount > 1 ? `<span class="vram-suggested-unit"> ($${item.gpu.usedStreetPrice.toLocaleString('en-US')} each)</span>` : ''}</div>
            <div class="vram-suggested-meta">${item.gpu.vram * item.cardCount} GB ${escapeHtml(item.gpu.vramType)} · ${item.gpu.bandwidth.toLocaleString('en-US')} GB/s</div>
            ${renderSuggestedCardBuyActions(item.gpu)}
          </div>`).join('')}
        </div>
      </section>` : ''}

      <aside class="vram-basis-note" aria-label="Speed estimation basis">
        ${icon('bulb')}
        <div>
          <strong>Estimate Basis (Not Benchmarks):</strong>
          Speeds below are theoretical bandwidth-bound estimates computed from each model's active parameters, its largest fitting quant weight size in ${spec.vramGb} GB VRAM, and the ${escapeHtml(referenceLabel)}'s memory bandwidth (${bandwidthGbs.toLocaleString('en-US')} GB/s). These are analytical memory-bandwidth estimates, not hardware benchmarks.
        </div>
      </aside>

      <div class="kpi-row">
        <div class="kpi-card hero-kpi">
          <div class="kpi-label">Models That Fit</div>
          <div class="kpi-value">${models.length} / ${totalCatalogModels}</div>
          <div class="kpi-sub">${fullFitCount} full recommended fits · ${reducedFitCount} reduced quants</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Reference Card</div>
          <div class="kpi-value kpi-value-sm"><a href="${gpuPath(gpu.id)}">${escapeHtml(shortReferenceLabel)}</a></div>
          <div class="kpi-sub">Est. $${referencePrice.toLocaleString('en-US')} used</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Memory Bandwidth</div>
          <div class="kpi-value kpi-value-md">${bandwidthGbs.toLocaleString('en-US')} GB/s</div>
          <div class="kpi-sub">Speed basis for all rows below</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Fastest Est. Model</div>
          <div class="kpi-value kpi-value-sm">${fastestRow ? escapeHtml(fastestRow.speedStr) : '—'}</div>
          <div class="kpi-sub">${escapeHtml(fastestSummary)}</div>
        </div>
      </div>

      <section class="compare-card" aria-labelledby="vram-models-table-title">
        <h2 id="vram-models-table-title" class="section-title">${models.length} Models That Fit in ${spec.vramGb}GB VRAM</h2>
        <p class="section-desc">Ordered fastest to slowest using bandwidth-bound estimates at each model's largest fitting quant for ${escapeHtml(shortReferenceLabel)} (${bandwidthGbs.toLocaleString('en-US')} GB/s).</p>
        <div class="parts-table-wrap">
          <table class="parts-table stack-table">
            <thead>
              <tr>
                <th scope="col" class="col-model">Model</th>
                <th scope="col">Fit Status</th>
                <th scope="col">Largest Fitting Quant</th>
                <th scope="col">Max Context</th>
                <th scope="col">Est. Speed (${escapeHtml(shortReferenceLabel)})</th>
                <th scope="col" class="col-link">Build Sheet</th>
              </tr>
            </thead>
            <tbody>
              ${models.map(row => `
                <tr class="row-fit" data-model-id="${escapeHtml(row.model.id)}">
                  <td class="part-name-cell stack-head">
                    <strong><a href="${buildPath(row.model.id)}">${escapeHtml(row.model.name)}</a></strong>
                    <div class="part-spec-sub">${escapeHtml(row.model.creator)} · ${escapeHtml(row.model.parameters)}</div>
                  </td>
                  <td data-label="Fit Status">${statusBadge(row.fit)}</td>
                  <td class="part-price-cell" data-label="Largest Fitting Quant">${escapeHtml(row.largestQuantShort)} (${row.largestQuantVram} GB)</td>
                  <td data-label="Max Context">${escapeHtml(row.contextLabel)}</td>
                  <td class="part-price-cell" data-label="Est. Speed">${escapeHtml(row.speedStr)}</td>
                  <td class="stack-action col-link" data-label="Build Sheet">
                    <a href="${buildPath(row.model.id)}" class="table-link">View Build →</a>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </article>
  `;
}

export function createVramGuide(container) {
  let shownVramGb = null;
  return {
    show(vramGb) {
      if (!container) return;
      if (shownVramGb !== vramGb) {
        container.innerHTML = renderVramGuideHtml(vramGb);
        syncEbayLinksInRoot(container, getActiveEbayLocale());
        shownVramGb = vramGb;
      }
    }
  };
}
