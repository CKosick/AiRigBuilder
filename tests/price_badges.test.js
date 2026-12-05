import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GPUS_DATA } from '../src/data/gpus.js';
import { BADGE_SITE_LABEL, badgeUrlFor, renderGpuBadgeSvg, badgeSnippetsFor } from '../src/utils/priceBadgeSvg.js';
import { createBadgeHandler } from '../api/badge/[gpuId].js';
import { renderPriceBadgesHtml, parseBadgeGpuParam } from '../src/components/priceBadges.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';
import { parseRoute, gpuPath, shortGpuName, SITE_URL } from '../src/routes.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
    send(payload) { this.body = payload; return this; },
    end() { this.ended = true; return this; }
  };
  return res;
}

describe('GPU Price Badges (/api/badge/:gpuId and /badges)', () => {
  it('renders a valid SVG price badge showing site name, GPU name, and tracked used price for every GPU', () => {
    for (const gpu of GPUS_DATA) {
      const svg = renderGpuBadgeSvg(gpu);
      assert.ok(svg.startsWith('<svg '), `${gpu.id} SVG starts with <svg`);
      assert.ok(svg.includes(BADGE_SITE_LABEL), `${gpu.id} badge includes site name`);
      assert.ok(svg.includes(shortGpuName(gpu)), `${gpu.id} badge includes GPU name`);
      assert.ok(svg.includes(`$${gpu.usedStreetPrice.toLocaleString('en-US')}`), `${gpu.id} badge includes tracked price`);

      const snippets = badgeSnippetsFor(gpu);
      assert.equal(snippets.badgeUrl, `${SITE_URL}/api/badge/${gpu.id}.svg`);
      assert.equal(snippets.gpuUrl, `${SITE_URL}${gpuPath(gpu.id)}`);
      assert.ok(snippets.markdown.includes(`](${snippets.gpuUrl})`), `${gpu.id} Markdown links back to GPU page`);
      assert.ok(snippets.markdown.includes(`![${shortGpuName(gpu)}`), `${gpu.id} Markdown embeds SVG badge`);
      assert.ok(snippets.html.includes(`href="${snippets.gpuUrl}"`), `${gpu.id} HTML links back to GPU page`);
      assert.ok(snippets.html.includes(`src="${snippets.badgeUrl}"`), `${gpu.id} HTML embeds SVG badge`);
    }
  });

  it('serves dynamic SVG responses and error statuses cleanly via api/badge/[gpuId].js', () => {
    const handler = createBadgeHandler();

    // Direct .svg path resolution
    const resSvg = createMockRes();
    handler({ method: 'GET', url: '/api/badge/rtx-3090.svg', query: {} }, resSvg);
    assert.equal(resSvg.statusCode, 200);
    assert.equal(resSvg.headers['Content-Type'], 'image/svg+xml; charset=utf-8');
    assert.equal(resSvg.headers['Access-Control-Allow-Origin'], '*');
    assert.match(resSvg.headers['Cache-Control'], /s-maxage=3600/);
    assert.ok(typeof resSvg.body === 'string' && resSvg.body.includes('$895'));

    // Dynamic Next/Vercel param without .svg
    const resQuery = createMockRes();
    handler({ method: 'GET', url: '/api/badge/rtx-5090', query: { gpuId: 'rtx-5090' } }, resQuery);
    assert.equal(resQuery.statusCode, 200);
    assert.ok(resQuery.body.includes('$6,250'));

    // HEAD request
    const resHead = createMockRes();
    handler({ method: 'HEAD', url: '/api/badge/rtx-3090.svg', query: { gpuId: 'rtx-3090.svg' } }, resHead);
    assert.equal(resHead.statusCode, 200);
    assert.equal(resHead.ended, true);
    assert.equal(resHead.body, null);

    // Unknown GPU -> 404
    const resMissing = createMockRes();
    handler({ method: 'GET', url: '/api/badge/not-a-gpu.svg', query: {} }, resMissing);
    assert.equal(resMissing.statusCode, 404);

    // Disallowed method -> 405
    const resPost = createMockRes();
    handler({ method: 'POST', url: '/api/badge/rtx-3090.svg', query: {} }, resPost);
    assert.equal(resPost.statusCode, 405);
  });

  it('renders /badges page with all 19 GPU previews, copy buttons, back-links from GPU pages, and no CSV download', () => {
    const route = parseRoute('/badges');
    assert.deepEqual(route, { view: 'badges', path: '/badges' });
    assert.equal(parseBadgeGpuParam('?gpu=rtx-5090'), 'rtx-5090');
    assert.equal(parseBadgeGpuParam('?gpu=does-not-exist'), null);

    const html = renderPriceBadgesHtml({ selectedGpuId: 'rtx-4090' });
    assert.ok(html.includes('<h1 id="badges-page-title">Embeddable Used GPU Price Badges</h1>'));
    assert.ok(html.includes('value="rtx-4090" selected'));
    assert.ok(html.includes(badgeUrlFor('rtx-4090')));
    assert.ok(html.includes('id="btn-copy-badge-md"'));
    assert.ok(html.includes('id="btn-copy-badge-html"'));
    assert.ok(html.includes('id="btn-copy-badge-url"'));
    assert.ok(!/\.csv\b|download CSV/i.test(html), 'must not contain any CSV download');

    for (const gpu of GPUS_DATA) {
      assert.ok(html.includes(`data-gpu-id="${gpu.id}"`), `/badges gallery includes ${gpu.id}`);
      const gpuHtml = renderGpuDetailHtml(gpu);
      assert.ok(gpuHtml.includes(`href="/badges?gpu=${gpu.id}"`), `${gpu.id} page links to its embed badge snippet`);
    }
  });
});
