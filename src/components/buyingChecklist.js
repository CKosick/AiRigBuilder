// Per-GPU used buying checklist component (rendered on GPU detail pages only when gpu.buyingChecklist exists).
import { formatAffiliateUrl, AFFILIATE_LINK_REL } from '../config/affiliates.js';
import { icon } from './icons.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'item';
}

/**
 * Renders the buying checklist section for GPUs that define `gpu.buyingChecklist`.
 * Returns '' for any card without real checklist data (no generic filler).
 */
export function renderBuyingChecklistHtml(gpu) {
  const checklist = gpu?.buyingChecklist;
  if (!checklist || !Array.isArray(checklist.items) || checklist.items.length === 0) {
    return '';
  }

  const accessories = Array.isArray(checklist.accessories) ? checklist.accessories : [];

  return `
      <section class="gpu-detail-card gpu-buying-checklist" aria-labelledby="gpu-checklist-title">
        <div class="checklist-header">
          <h3 id="gpu-checklist-title">${icon('check')}Used Buying Checklist</h3>
          ${checklist.intro ? `<p class="checklist-intro">${escapeHtml(checklist.intro)}</p>` : ''}
        </div>
        <ul class="checklist-items">
          ${checklist.items.map(item => `
            <li class="checklist-item">
              <strong class="checklist-item-title">${escapeHtml(item.title)}</strong>
              <p class="checklist-item-detail">${escapeHtml(item.detail)}</p>
            </li>
          `).join('')}
        </ul>
        ${accessories.length > 0 ? `
        <div class="checklist-accessories">
          <span class="checklist-accessories-label">Common accessories &amp; upgrades:</span>
          <div class="checklist-accessory-links">
            ${accessories.map(acc => {
              const slug = slugify(acc.label);
              const href = formatAffiliateUrl(acc.url, acc.merchant, `gpu-${gpu.id}-checklist`);
              return `<a href="${escapeHtml(href)}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary btn-text-sm" data-click-merchant="${escapeHtml(acc.merchant)}" data-click-id="gpu:${escapeHtml(gpu.id)}:checklist-${escapeHtml(slug)}">${icon('cart')}${escapeHtml(acc.label)} →</a>`;
            }).join('')}
          </div>
        </div>` : ''}
      </section>
  `;
}
