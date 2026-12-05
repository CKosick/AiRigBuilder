// Embeddable Used GPU Price Badges page (/badges)
// Pure HTML shared by browser router and scripts/prerender.js.
import { GPUS_DATA } from '../data/gpus.js';
import { renderGpuBadgeSvg, badgeSnippetsFor } from '../utils/priceBadgeSvg.js';
import { gpuPath, shortGpuName } from '../routes.js';
import { icon } from './icons.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function parseBadgeGpuParam(search) {
  if (!search || typeof search !== 'string') return null;
  const raw = new URLSearchParams(search).get('gpu');
  if (!raw) return null;
  return GPUS_DATA.some(g => g.id === raw) ? raw : null;
}

/** Pure HTML for /badges embed snippet page. */
export function renderPriceBadgesHtml({ selectedGpuId = 'rtx-3090' } = {}) {
  const activeGpu = GPUS_DATA.find(g => g.id === selectedGpuId) || GPUS_DATA[0];
  const snippets = badgeSnippetsFor(activeGpu);

  return `
    <article class="badges-page" aria-labelledby="badges-page-title">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li><a href="/tracker">GPU Price Tracker</a></li>
          <li aria-current="page">Price Badges</li>
        </ol>
      </nav>

      <div class="tracker-header-row">
        <div class="tracker-title">
          <h1 id="badges-page-title">Embeddable Used GPU Price Badges</h1>
          <p>Drop a live SVG badge into GitHub READMEs, build logs, or hardware guides. Every badge reflects our latest tracked used price and links back to the GPU's full history page.</p>
        </div>
        <a href="/tracker" class="btn-secondary">${icon('chart')}View GPU Price Tracker →</a>
      </div>

      <section class="compare-card badge-builder-card" aria-labelledby="badge-builder-title">
        <div class="badge-builder-top">
          <div>
            <h2 id="badge-builder-title" class="section-title">Generate an Embed Snippet</h2>
            <p class="section-desc">Choose any tracked GPU to preview its live badge and copy the Markdown or HTML snippet.</p>
          </div>
          <div class="badge-select-wrap">
            <label for="badge-gpu-select" class="badge-select-label">Tracked GPU</label>
            <select id="badge-gpu-select" class="badge-gpu-select">
              ${GPUS_DATA.map(g => `<option value="${escapeHtml(g.id)}"${g.id === activeGpu.id ? ' selected' : ''}>${escapeHtml(g.name)} ($${g.usedStreetPrice.toLocaleString('en-US')})</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="badge-preview-box">
          <span class="badge-preview-label">Live preview</span>
          <a href="${gpuPath(activeGpu.id)}" id="badge-preview-link" aria-label="${escapeHtml(activeGpu.name)} tracked price page">
            <span id="badge-preview-svg">${renderGpuBadgeSvg(activeGpu)}</span>
          </a>
        </div>

        <div class="badge-snippets-grid">
          <div class="badge-snippet-card">
            <div class="badge-snippet-head">
              <strong>Markdown (GitHub / README)</strong>
              <button type="button" class="btn-secondary btn-sm badge-copy-btn" id="btn-copy-badge-md" data-copy-target="badge-code-md">
                ${icon('copy')}<span>Copy Markdown</span>
              </button>
            </div>
            <pre class="badge-code-block"><code id="badge-code-md">${escapeHtml(snippets.markdown)}</code></pre>
          </div>

          <div class="badge-snippet-card">
            <div class="badge-snippet-head">
              <strong>HTML Embed</strong>
              <button type="button" class="btn-secondary btn-sm badge-copy-btn" id="btn-copy-badge-html" data-copy-target="badge-code-html">
                ${icon('copy')}<span>Copy HTML</span>
              </button>
            </div>
            <pre class="badge-code-block"><code id="badge-code-html">${escapeHtml(snippets.html)}</code></pre>
          </div>

          <div class="badge-snippet-card">
            <div class="badge-snippet-head">
              <strong>Direct SVG URL</strong>
              <button type="button" class="btn-secondary btn-sm badge-copy-btn" id="btn-copy-badge-url" data-copy-target="badge-code-url">
                ${icon('link')}<span>Copy SVG URL</span>
              </button>
            </div>
            <pre class="badge-code-block"><code id="badge-code-url">${escapeHtml(snippets.badgeUrl)}</code></pre>
          </div>
        </div>
      </section>

      <section class="compare-card" aria-labelledby="badge-gallery-title">
        <h2 id="badge-gallery-title" class="section-title">All ${GPUS_DATA.length} Tracked GPU Price Badges</h2>
        <div class="parts-table-wrap">
          <table class="parts-table stack-table">
            <thead>
              <tr>
                <th scope="col">GPU</th>
                <th scope="col">Live Badge Preview</th>
                <th scope="col">Tracked Price</th>
                <th scope="col" class="col-link">Embed</th>
              </tr>
            </thead>
            <tbody>
              ${GPUS_DATA.map(gpu => `
                <tr data-gpu-id="${escapeHtml(gpu.id)}">
                  <td class="stack-head">
                    <strong><a href="${gpuPath(gpu.id)}">${escapeHtml(shortGpuName(gpu))}</a></strong>
                    <div class="part-spec-sub">${gpu.vram} GB ${escapeHtml(gpu.vramType)}</div>
                  </td>
                  <td data-label="Live Badge">${renderGpuBadgeSvg(gpu)}</td>
                  <td class="part-price-cell" data-label="Tracked Price">$${gpu.usedStreetPrice.toLocaleString('en-US')}</td>
                  <td class="stack-action col-link" data-label="Embed">
                    <button type="button" class="btn-secondary btn-sm badge-pick-btn" data-pick-gpu="${escapeHtml(gpu.id)}">Use Snippet</button>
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

export function createPriceBadges(container, { initialSearch = '' } = {}) {
  if (!container) return null;

  let activeGpuId = parseBadgeGpuParam(initialSearch) || 'rtx-3090';

  function copyCode(text, btn, idleHtml) {
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // ignore
      }
      return Promise.resolve();
    };
    const promise = (navigator.clipboard && navigator.clipboard.writeText)
      ? navigator.clipboard.writeText(text).catch(fallback)
      : fallback();
    Promise.resolve(promise).finally(() => {
      btn.innerHTML = `${icon('check')}<span>Copied</span>`;
      setTimeout(() => {
        if (btn && document.contains(btn)) btn.innerHTML = idleHtml;
      }, 1800);
    });
  }

  function updateSelectedGpu(gpuId) {
    const gpu = GPUS_DATA.find(g => g.id === gpuId) || GPUS_DATA[0];
    activeGpuId = gpu.id;
    const snippets = badgeSnippetsFor(gpu);

    const selectEl = container.querySelector('#badge-gpu-select');
    if (selectEl && selectEl.value !== gpu.id) selectEl.value = gpu.id;

    const previewSvg = container.querySelector('#badge-preview-svg');
    if (previewSvg) previewSvg.innerHTML = renderGpuBadgeSvg(gpu);

    const previewLink = container.querySelector('#badge-preview-link');
    if (previewLink) {
      previewLink.setAttribute('href', gpuPath(gpu.id));
      previewLink.setAttribute('aria-label', `${gpu.name} tracked price page`);
    }

    const mdEl = container.querySelector('#badge-code-md');
    if (mdEl) mdEl.textContent = snippets.markdown;

    const htmlEl = container.querySelector('#badge-code-html');
    if (htmlEl) htmlEl.textContent = snippets.html;

    const urlEl = container.querySelector('#badge-code-url');
    if (urlEl) urlEl.textContent = snippets.badgeUrl;
  }

  function render() {
    container.innerHTML = renderPriceBadgesHtml({ selectedGpuId: activeGpuId });
    attachEvents();
  }

  function attachEvents() {
    const selectEl = container.querySelector('#badge-gpu-select');
    if (selectEl) {
      selectEl.addEventListener('change', (e) => updateSelectedGpu(e.target.value));
    }

    container.querySelectorAll('.badge-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        updateSelectedGpu(btn.getAttribute('data-pick-gpu'));
        container.querySelector('#badge-gpu-select')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    container.querySelectorAll('.badge-copy-btn').forEach(btn => {
      const idleHtml = btn.innerHTML;
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-copy-target');
        const codeEl = targetId ? container.querySelector(`#${targetId}`) : null;
        if (codeEl) copyCode(codeEl.textContent || '', btn, idleHtml);
      });
    });
  }

  render();

  return {
    show(search = '') {
      const paramGpu = parseBadgeGpuParam(search);
      if (paramGpu && paramGpu !== activeGpuId) {
        updateSelectedGpu(paramGpu);
      }
    }
  };
}
