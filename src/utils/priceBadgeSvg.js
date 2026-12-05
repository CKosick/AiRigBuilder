// Pure SVG badge generator and embed snippet builder for tracked GPUs.
// Links back to each GPU's tracked price page on airigbuilder.com.
import { SITE_URL, gpuPath, shortGpuName } from '../routes.js';

export const BADGE_SITE_LABEL = 'airigbuilder.com';

const CHAR_WIDTH = 7.1;

function estimateWidth(text) {
  let width = 0;
  for (const ch of String(text || '')) {
    if (ch === 'i' || ch === 'l' || ch === 'I' || ch === '.' || ch === ' ') width += 3.6;
    else if (ch === 'W' || ch === 'M' || ch === 'm' || ch === 'w') width += 9.5;
    else if (/[A-Z0-9$]/.test(ch)) width += 7.5;
    else width += CHAR_WIDTH;
  }
  return Math.ceil(width);
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function badgeUrlFor(gpuId) {
  return `${SITE_URL}/api/badge/${encodeURIComponent(gpuId)}.svg`;
}

/**
 * Generates a flat 24px-tall SVG price badge showing the site name on the left
 * and "<GPU short name> · $<usedStreetPrice> used" on the right.
 *
 * @param {object} gpu
 * @returns {string}
 */
export function renderGpuBadgeSvg(gpu) {
  const leftText = BADGE_SITE_LABEL;
  const rightText = `${shortGpuName(gpu)} · $${Number(gpu.usedStreetPrice).toLocaleString('en-US')} used`;

  const padX = 10;
  const leftWidth = estimateWidth(leftText) + padX * 2;
  const rightWidth = estimateWidth(rightText) + padX * 2;
  const totalWidth = leftWidth + rightWidth;
  const height = 24;
  const titleText = `${gpu.name} tracked used price: $${Number(gpu.usedStreetPrice).toLocaleString('en-US')} on ${BADGE_SITE_LABEL}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${height}" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="${escapeXml(titleText)}">
  <title>${escapeXml(titleText)}</title>
  <clipPath id="badge-clip">
    <rect width="${totalWidth}" height="${height}" rx="4"/>
  </clipPath>
  <g clip-path="url(#badge-clip)">
    <rect width="${leftWidth}" height="${height}" fill="#1e293b"/>
    <rect x="${leftWidth}" width="${rightWidth}" height="${height}" fill="#059669"/>
  </g>
  <g fill="#f8fafc" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" font-weight="600" text-anchor="middle">
    <text x="${Math.round(leftWidth / 2)}" y="16">${escapeXml(leftText)}</text>
    <text x="${Math.round(leftWidth + rightWidth / 2)}" y="16" font-weight="700">${escapeXml(rightText)}</text>
  </g>
</svg>`;
}

/**
 * Builds copy-paste Markdown, HTML, and image URL embed snippets linking back to /gpu/:id.
 */
export function badgeSnippetsFor(gpu) {
  const badgeUrl = badgeUrlFor(gpu.id);
  const gpuUrl = `${SITE_URL}${gpuPath(gpu.id)}`;
  const alt = `${shortGpuName(gpu)} used street price on ${BADGE_SITE_LABEL}`;
  return {
    badgeUrl,
    gpuUrl,
    markdown: `[![${alt}](${badgeUrl})](${gpuUrl})`,
    html: `<a href="${gpuUrl}" target="_blank" rel="noopener"><img src="${badgeUrl}" alt="${alt}" /></a>`
  };
}
