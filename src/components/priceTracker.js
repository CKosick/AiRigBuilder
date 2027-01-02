// Used GPU Price Tracker Component (airigbuilder.com)
// The SEO moat tracking street prices for the GPUs and AI systems that matter for local AI
import { GPUS_DATA } from '../data/gpus.js';
import { COMPARISON_PAIRS, comparePath } from '../data/comparisons.js';
import { formatAffiliateUrl, AFFILIATE_LINK_REL, syncEbayLinksInRoot, toActiveEbayUrl } from '../config/affiliates.js';
import { getActiveEbayLocale, renderEbayLocalePickerHtml, attachEbayLocalePicker } from '../utils/ebayLocale.js';
import { preserveFocus } from '../utils/focus.js';
import { gpuPath, shortGpuName } from '../routes.js';

const gpuById = new Map(GPUS_DATA.map(g => [g.id, g]));
import { drawPriceHistoryChart } from './priceHistoryChart.js';
import { trendBadgeHtml } from '../utils/priceTrends.js';
import { sparklineSvg } from '../utils/sparkline.js';
import { gpuSummary } from '../utils/siteFacts.js';
import { icon } from './icons.js';

export const MAX_ALERT_TARGET_PRICE = 25000;

export function suggestedAlertTargetPrice(gpuOrPrice) {
  const price = typeof gpuOrPrice === 'number' ? gpuOrPrice : Number(gpuOrPrice?.usedStreetPrice);
  if (!Number.isFinite(price) || price <= 0) return 100;
  return Math.max(10, Math.round((price * 0.9) / 10) * 10);
}

function sortGpus(sortBy, sortAsc) {
  return [...GPUS_DATA].sort((a, b) => {
    let valA, valB;
    if (sortBy === 'pricePerGb') {
      valA = a.pricePerGb;
      valB = b.pricePerGb;
    } else if (sortBy === 'price') {
      valA = a.usedStreetPrice;
      valB = b.usedStreetPrice;
    } else if (sortBy === 'vram') {
      valA = a.vram;
      valB = b.vram;
    } else if (sortBy === 'bandwidth') {
      valA = a.bandwidth;
      valB = b.bandwidth;
    }

    if (sortAsc) return valA - valB;
    return valB - valA;
  });
}

/**
 * Pure HTML for the tracker. The component renders it in the browser and
 * scripts/prerender.js renders it at build time, so both produce the same markup.
 */
export function renderPriceTrackerHtml({ sortBy = 'pricePerGb', sortAsc = true } = {}) {
    const gpus = sortGpus(sortBy, sortAsc);
    // Prefer 7d when available, or fall back to 30d when 7d is unavailable; omit if neither exists
    const has7dTrend = GPUS_DATA.some(g => typeof g.trend7d === 'number');
    const has30dTrend = GPUS_DATA.some(g => typeof g.trend30d === 'number');
    const showTrend = has7dTrend || has30dTrend;
    const trendHeader = has7dTrend ? '<th scope="col">7d Trend</th>' : (has30dTrend ? '<th scope="col">30d Trend</th>' : '');
    const renderTrendCell = (gpu) => {
      if (has7dTrend) {
        const inner = typeof gpu.trend7d === 'number'
          ? trendBadgeHtml(gpu.trend7d)
          : (typeof gpu.trend30d === 'number' ? `${trendBadgeHtml(gpu.trend30d)} <span class="cell-sub">30d</span>` : '');
        return `<td data-label="7d trend">${inner}</td>`;
      }
      if (has30dTrend) {
        return `<td data-label="30d trend">${trendBadgeHtml(gpu.trend30d)}</td>`;
      }
      return '';
    };
    // Best value is the lowest price per GB of VRAM, whatever the current sort
    const bestValueId = [...GPUS_DATA].sort((a, b) => a.pricePerGb - b.pricePerGb)[0].id;

    return `
      <div class="tracker-header-row">
        <div class="tracker-title">
          <h1>Used GPU Price Tracker for Local AI</h1>
          <p>Estimated weekly from sold eBay listings. Sorted by the metric that actually matters: <strong>Price per GB of VRAM</strong>.</p>
        </div>
        <div class="tracker-controls">
          <div class="tracker-filter-group">
            <span class="filter-label">Sort by:</span>
            <button class="filter-btn ${sortBy === 'pricePerGb' ? 'active' : ''}" data-sort="pricePerGb" aria-pressed="${sortBy === 'pricePerGb'}">
              $/GB VRAM ${sortBy === 'pricePerGb' ? (sortAsc ? '▲' : '▼') : ''}
            </button>
            <button class="filter-btn ${sortBy === 'price' ? 'active' : ''}" data-sort="price" aria-pressed="${sortBy === 'price'}">
              Street Price ${sortBy === 'price' ? (sortAsc ? '▲' : '▼') : ''}
            </button>
            <button class="filter-btn ${sortBy === 'vram' ? 'active' : ''}" data-sort="vram" aria-pressed="${sortBy === 'vram'}">
              VRAM ${sortBy === 'vram' ? (sortAsc ? '▲' : '▼') : ''}
            </button>
            <button class="filter-btn ${sortBy === 'bandwidth' ? 'active' : ''}" data-sort="bandwidth" aria-pressed="${sortBy === 'bandwidth'}">
              Bandwidth ${sortBy === 'bandwidth' ? (sortAsc ? '▲' : '▼') : ''}
            </button>
          </div>
          ${renderEbayLocalePickerHtml({ id: 'tracker-ebay-locale-select' })}
        </div>
      </div>

      <div class="gpu-table-card">
        <table class="gpu-table stack-table">
          <thead>
            <tr>
              <th scope="col">GPU & AI Suitability</th>
              <th scope="col">VRAM & Bus</th>
              <th scope="col">Bandwidth</th>
              <th scope="col">Used Street Price</th>
              <th scope="col">Price / GB</th>
              <th scope="col">Price History</th>
              ${trendHeader}
              <th scope="col" class="col-actions">Action</th>
            </tr>
          </thead>
          <tbody>
            ${gpus.map(gpu => `
                <tr${gpu.id === bestValueId ? ' class="is-best-value"' : ''}>
                  <td class="gpu-name-cell stack-head">
                    ${gpu.id === bestValueId ? '<span class="best-value-badge">Best value per GB</span>' : ''}
                    <strong><a href="${gpuPath(gpu.id)}" class="gpu-page-link">${gpu.name}</a></strong>
                    <div class="gpu-rating">
                      ${gpu.aiRating}
                    </div>
                  </td>
                  <td data-label="VRAM">
                    <span class="gpu-vram-pill">${gpu.vram} GB ${gpu.vramType}</span>
                    <div class="cell-sub">TDP: ${gpu.tdp}W</div>
                  </td>
                  <td data-label="Bandwidth">
                    <strong class="cell-figure">${gpu.bandwidth} GB/s</strong>
                    <div class="cell-sub cell-sub-flush">Memory Bus</div>
                  </td>
                  <td data-label="Used price">
                    <div class="price-main">$${gpu.usedStreetPrice.toLocaleString()}</div>
                    <div class="price-range-sub">Range: $${gpu.usedPriceLow.toLocaleString('en-US')} - $${gpu.usedPriceHigh.toLocaleString('en-US')}</div>
                  </td>
                  <td data-label="Price / GB">
                    <div class="price-per-gb-badge">
                      <span>$${gpu.pricePerGb.toFixed(2)}</span>
                      <span class="unit">/ GB</span>
                    </div>
                  </td>
                  <td data-label="Price history">
                    ${sparklineSvg(gpu.history)}
                  </td>
                  ${renderTrendCell(gpu)}
                  <td class="stack-action col-actions">
                    <button class="btn-secondary btn-sm btn-view-history" data-gpu-id="${gpu.id}" aria-label="Price history for ${gpu.name}">
                      ${icon('history')}History
                    </button>
                  </td>
                </tr>
              `).join('')}
          </tbody>
        </table>
      </div>

      <!-- Popular Head-to-Head Comparisons -->
      <section class="gpu-detail-card tracker-comparisons" aria-labelledby="tracker-comparisons-title">
        <h2 id="tracker-comparisons-title">Popular Head-to-Head Comparisons</h2>
        <ul class="gpu-detail-others">
          ${COMPARISON_PAIRS.map(([a, b]) => {
            const gpuA = gpuById.get(a);
            const gpuB = gpuById.get(b);
            const labelA = gpuA ? shortGpuName(gpuA) : a;
            const labelB = gpuB ? shortGpuName(gpuB) : b;
            return `<li><a href="${comparePath(a, b)}">${labelA} vs ${labelB}</a></li>`;
          }).join('')}
        </ul>
      </section>

      <!-- Price Drop Email Alerts Banner -->
      <div class="price-alert-banner">
        <div class="price-alert-content">
          <div class="price-alert-header">
            <div class="price-alert-badge">${icon('bell')}Price-drop alerts</div>
            <h3>Get notified when a GPU hits your target price</h3>
            <p>Select any tracked GPU and your target price. When our weekly price estimate drops to or below your target, we'll send a one-time notification email (alerts are checked daily). Resend double opt-in, zero spam, instant unsubscribe.</p>
          </div>
          <form class="price-alert-form" id="tracker-alert-form">
            <div class="alert-input-group">
              <label for="alert-gpu-select">Target GPU</label>
              <select id="alert-gpu-select" class="alert-select">
                ${GPUS_DATA.map(g => `<option value="${g.id}" ${g.id === 'rtx-3090' ? 'selected' : ''}>${g.name} (${g.vram}GB) — Now: $${g.usedStreetPrice}</option>`).join('')}
              </select>
            </div>
            <div class="alert-input-group alert-price-group">
              <label for="alert-price-input">Target Price ($)</label>
              <div class="input-prefix-wrapper">
                <span class="currency-prefix">$</span>
                <input type="number" id="alert-price-input" min="50" max="${MAX_ALERT_TARGET_PRICE}" step="10" value="${suggestedAlertTargetPrice(GPUS_DATA.find(g => g.id === 'rtx-3090') || GPUS_DATA[0])}" required placeholder="${suggestedAlertTargetPrice(GPUS_DATA.find(g => g.id === 'rtx-3090') || GPUS_DATA[0])}" class="alert-input">
              </div>
            </div>
            <div class="alert-input-group alert-email-group">
              <label for="alert-email-input">Your Email</label>
              <input type="email" id="alert-email-input" autocomplete="email" required placeholder="you@example.com" class="alert-input">
            </div>
            <div class="alert-action-group">
              <button type="submit" class="btn-primary btn-alert-submit" id="btn-submit-tracker-alert">
                ${icon('bell')}Set Price Alert
              </button>
            </div>
          </form>
          <p class="alert-privacy-note">We only use your email to confirm and send this one-time alert. Read our <a href="/privacy">Privacy Policy</a>.</p>
          <div class="alert-status-msg" id="alert-status-msg" role="status" aria-live="polite" hidden></div>
        </div>
      </div>

      <!-- Price History Modal -->
      <div class="modal-backdrop" id="gpu-modal-backdrop" hidden>
        <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="modal-gpu-title" aria-describedby="modal-gpu-subtitle">
          <div class="modal-header">
            <div>
              <h3 id="modal-gpu-title" class="modal-title"></h3>
              <p id="modal-gpu-subtitle" class="modal-subtitle"></p>
            </div>
            <button class="modal-close-btn" id="modal-close-btn" aria-label="Close price history">&times;</button>
          </div>
          <div class="modal-body">
            <div class="modal-summary" id="modal-gpu-summary"></div>

            <div class="modal-chart">
              <canvas id="modal-history-chart" role="img" aria-label="Monthly median price chart"></canvas>
            </div>

            <!-- Pros & Cons -->
            <div class="proscons-grid">
              <div class="proscons-card proscons-pros">
                <strong class="proscons-title">${icon('check')}AI Strengths</strong>
                <ul id="modal-pros-list" class="proscons-list"></ul>
              </div>
              <div class="proscons-card proscons-cons">
                <strong class="proscons-title">${icon('alert')}Build Gotchas</strong>
                <ul id="modal-cons-list" class="proscons-list"></ul>
              </div>
            </div>

            <!-- Alert Capture Box -->
            <div class="modal-alert-box">
              <div>
                <strong class="modal-alert-title">${icon('bell')}Price Drop Notification</strong>
                <span class="modal-alert-desc" id="modal-alert-desc">Alert me when this GPU drops below target price</span>
                <a href="/privacy" class="modal-privacy-link">Privacy Policy</a>
              </div>
              <div class="modal-alert-controls">
                <div class="modal-price-field">
                  <span class="modal-price-prefix">$</span>
                  <input type="number" id="modal-target-price-input" aria-label="Target price in dollars" class="modal-price-input" placeholder="Target">
                </div>
                <input type="email" id="modal-email-input" aria-label="Your email" autocomplete="email" placeholder="you@domain.com" class="modal-email-input">
                <button class="btn-primary btn-sm-primary" id="btn-save-alert">
                  Set Alert
                </button>
              </div>
            </div>

            <div class="modal-footer-actions">
              <div class="modal-footer-buttons">
                <a href="#" target="_blank" rel="${AFFILIATE_LINK_REL}" id="modal-ebay-link" class="btn-primary btn-text-sm" data-click-merchant="eBay" data-link-kind="ebay-active">
                  ${icon('cart')}Buy used on eBay →
                </a>
                <a href="#" target="_blank" rel="${AFFILIATE_LINK_REL}" id="modal-amazon-link" class="btn-secondary btn-text-sm" data-click-merchant="Amazon" data-link-kind="modal-amazon">
                  ${icon('cart')}Buy on Amazon →
                </a>
              </div>
              <a href="#" target="_blank" rel="${AFFILIATE_LINK_REL}" id="modal-ebay-sold-link" class="ebay-sold-sublink" data-click-merchant="eBay Sold" data-link-kind="ebay-sold">See recent sold prices</a>
            </div>
          </div>
        </div>
      </div>
    `;
}

export function createPriceTracker(container) {
  let sortBy = 'pricePerGb'; // 'pricePerGb', 'price', 'vram', 'bandwidth'
  let sortAsc = true; // default ascending for pricePerGb ($/GB cheapest first)
  let activeModalGpu = null;
  let modalChartInstance = null;
  let modalReturnFocus = null;
  let modalChartLoadToken = 0;

  function render() {
    const restoreFocus = preserveFocus(container);
    container.innerHTML = renderPriceTrackerHtml({ sortBy, sortAsc });

    attachEvents();
    restoreFocus();
  }

  function attachEvents() {
    attachEbayLocalePicker(container, (nextLocale) => {
      syncEbayLinksInRoot(container, nextLocale);
    });

    // Sort buttons
    container.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const field = btn.getAttribute('data-sort');
        if (sortBy === field) {
          sortAsc = !sortAsc;
        } else {
          sortBy = field;
          // default directions
          sortAsc = field === 'pricePerGb' || field === 'price';
        }
        render();
      });
    });

    // View History Modal
    container.querySelectorAll('.btn-view-history').forEach(btn => {
      btn.addEventListener('click', () => {
        const gpuId = btn.getAttribute('data-gpu-id');
        openHistoryModal(gpuId);
      });
    });

    // Close Modal
    const backdrop = container.querySelector('#gpu-modal-backdrop');
    const closeBtn = container.querySelector('#modal-close-btn');
    if (closeBtn && backdrop) {
      closeBtn.addEventListener('click', closeHistoryModal);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeHistoryModal();
      });
      backdrop.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeHistoryModal();
        } else if (e.key === 'Tab') {
          trapFocus(e, backdrop);
        }
      });
    }

    // Tracker Alert Form Submission
    const alertForm = container.querySelector('#tracker-alert-form');
    const alertGpuSelect = container.querySelector('#alert-gpu-select');
    const alertPriceInput = container.querySelector('#alert-price-input');
    const alertStatus = container.querySelector('#alert-status-msg');
    const submitBtn = container.querySelector('#btn-submit-tracker-alert');

    if (alertGpuSelect && alertPriceInput) {
      alertGpuSelect.addEventListener('change', () => {
        const selectedGpu = GPUS_DATA.find(g => g.id === alertGpuSelect.value);
        if (!selectedGpu) return;
        const suggested = String(suggestedAlertTargetPrice(selectedGpu));
        alertPriceInput.value = suggested;
        alertPriceInput.placeholder = suggested;
      });
    }

    if (alertForm) {
      alertForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const gpuSelect = container.querySelector('#alert-gpu-select');
        const priceInput = container.querySelector('#alert-price-input');
        const emailInput = container.querySelector('#alert-email-input');

        const gpuId = gpuSelect?.value;
        const targetPrice = Number(priceInput?.value);
        const email = emailInput?.value?.trim();

        if (!email || !email.includes('@')) {
          showToast('Please enter a valid email address.', 'error');
          return;
        }

        if (!targetPrice || targetPrice <= 0) {
          showToast('Please enter a valid target price.', 'error');
          return;
        }

        const originalBtnText = submitBtn.innerHTML;
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>⏳ Sending...</span>';

        try {
          const res = await fetch('/api/alerts/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, gpuId, targetPrice })
          });
          const data = await res.json();

          if (res.ok && data.success) {
            alertStatus.className = 'alert-status-msg success';
            alertStatus.textContent = data.message || `Confirmation email dispatched to ${email}! Check your inbox to activate your alert.`;
            alertStatus.hidden = false;
            showToast('Double opt-in confirmation sent!');
            emailInput.value = '';
          } else {
            alertStatus.className = 'alert-status-msg error';
            alertStatus.textContent = data.error || 'Failed to create alert. Please check your inputs.';
            alertStatus.hidden = false;
          }
        } catch (err) {
          alertStatus.className = 'alert-status-msg error';
          alertStatus.textContent = 'Could not reach the alert service. Your alert was not saved. Please try again in a moment.';
          alertStatus.hidden = false;
        } finally {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnText;
        }
      });
    }

    // Modal Quick Alert Button
    const btnSaveAlert = container.querySelector('#btn-save-alert');
    if (btnSaveAlert) {
      btnSaveAlert.addEventListener('click', async () => {
        const emailInput = container.querySelector('#modal-email-input');
        const targetPriceInput = container.querySelector('#modal-target-price-input');
        const email = emailInput?.value?.trim();
        const targetPrice = Number(targetPriceInput?.value) || activeModalGpu?.usedPriceLow || activeModalGpu?.usedStreetPrice;

        if (!email || !email.includes('@')) {
          showToast('Please enter a valid email address.', 'error');
          return;
        }

        btnSaveAlert.disabled = true;
        btnSaveAlert.textContent = 'Sending...';

        try {
          const res = await fetch('/api/alerts/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, gpuId: activeModalGpu?.id, targetPrice })
          });
          const data = await res.json();

          if (res.ok && data.success) {
            showToast(`Confirmation link sent to ${email}!`);
            emailInput.value = '';
          } else {
            showToast(data.error || 'Failed to create alert.', 'error');
          }
        } catch (_) {
          showToast('Could not reach the alert service. Your alert was not saved.', 'error');
        } finally {
          btnSaveAlert.disabled = false;
          btnSaveAlert.textContent = 'Set Alert';
        }
      });
    }

    const modalPrivacyLink = container.querySelector('.modal-privacy-link');
    if (modalPrivacyLink) {
      modalPrivacyLink.addEventListener('click', () => {
        closeHistoryModal();
      });
    }
  }

  function closeHistoryModal() {
    activeModalGpu = null;
    modalChartLoadToken++;
    if (modalChartInstance) {
      modalChartInstance.destroy();
      modalChartInstance = null;
    }
    const backdrop = container.querySelector('#gpu-modal-backdrop');
    if (!backdrop || backdrop.hidden) return;
    backdrop.classList.remove('open');
    // Fully hide after the fade so the dialog's fields leave the tab order
    setTimeout(() => {
      if (!backdrop.classList.contains('open')) backdrop.hidden = true;
    }, 200);
    if (modalReturnFocus && document.contains(modalReturnFocus)) modalReturnFocus.focus();
    modalReturnFocus = null;
  }

  // Keeps Tab / Shift+Tab cycling inside the open dialog
  function trapFocus(e, root) {
    const focusables = [...root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter(el => !el.disabled && el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function openHistoryModal(gpuId) {
    const gpu = GPUS_DATA.find(g => g.id === gpuId);
    if (!gpu) return;

    activeModalGpu = gpu;
    const backdrop = container.querySelector('#gpu-modal-backdrop');
    if (!backdrop) return;

    container.querySelector('#modal-gpu-title').textContent = `${gpu.name} (${gpu.vram}GB)`;
    container.querySelector('#modal-gpu-subtitle').textContent = `Tracked median: $${gpu.usedStreetPrice} ($${gpu.pricePerGb.toFixed(2)} / GB VRAM)`;
    container.querySelector('#modal-gpu-summary').textContent = gpuSummary(gpu);
    container.querySelector('#modal-alert-desc').textContent = `Alert me when ${gpu.name} drops below $${gpu.usedPriceLow.toLocaleString('en-US')}`;
    const targetInput = container.querySelector('#modal-target-price-input');
    if (targetInput) targetInput.value = gpu.usedPriceLow;

    // Pros
    const prosList = container.querySelector('#modal-pros-list');
    prosList.innerHTML = gpu.pros.map(p => `<li>${p}</li>`).join('');

    // Cons
    const consList = container.querySelector('#modal-cons-list');
    consList.innerHTML = gpu.cons.map(c => `<li>${c}</li>`).join('');

    // eBay Links (active listings primary button + sold listings sublink)
    const activeEbayUrl = toActiveEbayUrl(gpu.ebaySoldUrl);
    const activeLocale = getActiveEbayLocale();
    const ebayLink = container.querySelector('#modal-ebay-link');
    ebayLink.setAttribute('data-ebay-base-url', activeEbayUrl);
    ebayLink.setAttribute('data-ebay-custom-id', `gpu-${gpu.id}`);
    ebayLink.href = formatAffiliateUrl(activeEbayUrl, 'eBay', `gpu-${gpu.id}`, { locale: activeLocale });
    ebayLink.setAttribute('data-click-id', `gpu:${gpu.id}:ebay-active`);
    ebayLink.setAttribute('data-gpu-id', gpu.id);

    const ebaySoldLink = container.querySelector('#modal-ebay-sold-link');
    if (ebaySoldLink) {
      ebaySoldLink.setAttribute('data-ebay-base-url', gpu.ebaySoldUrl);
      ebaySoldLink.setAttribute('data-ebay-custom-id', `gpu-${gpu.id}`);
      ebaySoldLink.href = formatAffiliateUrl(gpu.ebaySoldUrl, 'eBay Sold', `gpu-${gpu.id}`, { locale: activeLocale });
      ebaySoldLink.setAttribute('data-click-id', `gpu:${gpu.id}:ebay-sold`);
      ebaySoldLink.setAttribute('data-gpu-id', gpu.id);
    }

    // Amazon Link
    const amazonLink = container.querySelector('#modal-amazon-link');
    if (amazonLink) {
      if (gpu.amazonSearchUrl) {
        amazonLink.href = formatAffiliateUrl(gpu.amazonSearchUrl, 'Amazon', `gpu-${gpu.id}`);
        amazonLink.setAttribute('data-click-id', `gpu:${gpu.id}:modal-amazon`);
        amazonLink.setAttribute('data-gpu-id', gpu.id);
        amazonLink.hidden = false;
      } else {
        amazonLink.href = '#';
        amazonLink.hidden = true;
      }
    }

    // Remember what opened the dialog so focus can return there on close
    modalReturnFocus = document.activeElement;
    backdrop.hidden = false;
    void backdrop.offsetWidth; // let the fade-in transition start from the hidden state
    backdrop.classList.add('open');
    container.querySelector('#modal-close-btn').focus();

    // Render chart
    setTimeout(() => {
      renderModalChart(gpu);
    }, 50);
  }

  function renderModalChart(gpu) {
    const canvas = container.querySelector('#modal-history-chart');
    if (!canvas) return;

    if (modalChartInstance) {
      modalChartInstance.destroy();
      modalChartInstance = null;
    }

    const currentToken = ++modalChartLoadToken;
    const { chartPromise, missingMonths } = drawPriceHistoryChart(canvas, gpu);

    const summaryEl = container.querySelector('#modal-gpu-summary');
    if (summaryEl) {
      summaryEl.textContent = missingMonths > 0
        ? `${gpuSummary(gpu)} Gaps in the chart are months with no recorded price data (${missingMonths} months).`
        : gpuSummary(gpu);
    }

    chartPromise.then(instance => {
      if (!instance) return;
      const backdrop = container.querySelector('#gpu-modal-backdrop');
      if (currentToken !== modalChartLoadToken || !activeModalGpu || activeModalGpu.id !== gpu.id || !backdrop || backdrop.hidden || !document.contains(canvas)) {
        instance.destroy();
        return;
      }
      modalChartInstance = instance;
    });
  }

  function showToast(msg, variant = 'success') {
    const existing = document.querySelector('.toast-container');
    if (existing) existing.remove();

    const isError = variant === 'error';
    const toastBox = document.createElement('div');
    toastBox.className = 'toast-container';
    toastBox.setAttribute('role', 'status');
    toastBox.innerHTML = `
      <div class="toast${isError ? ' toast-error' : ''}">
        ${icon(isError ? 'alert' : 'check')}
        <span>${msg}</span>
      </div>
    `;
    document.body.appendChild(toastBox);
    setTimeout(() => {
      toastBox.remove();
    }, 3200);
  }

  render();

  if (typeof window !== 'undefined') {
    window.addEventListener('airigbuilder:theme-change', () => {
      const backdrop = container.querySelector('#gpu-modal-backdrop');
      if (activeModalGpu && backdrop && !backdrop.hidden) {
        renderModalChart(activeModalGpu);
      }
    });
  }
}
