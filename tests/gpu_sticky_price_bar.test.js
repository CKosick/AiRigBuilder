import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPUS_DATA } from '../src/data/gpus.js';
import { renderPage } from '../scripts/prerender.js';
import { parseRoute } from '../src/routes.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'src', 'style.css'), 'utf-8');

describe('GPU detail sticky price bar', () => {
  it('renders sticky price bar markup on all 19 GPU detail pages with name, price, and /tracker alert link', () => {
    for (const gpu of GPUS_DATA) {
      const html = renderPage(TEMPLATE, parseRoute(`/gpu/${gpu.id}`));
      assert.ok(html.includes('id="gpu-sticky-price-bar"'), `${gpu.id} has sticky bar element`);
      assert.ok(html.includes(`data-gpu-id="${gpu.id}" hidden aria-hidden="true"`), `${gpu.id} bar starts hidden`);
      assert.ok(html.includes(`<span class="gpu-sticky-price-name">${gpu.name}</span>`), `${gpu.id} bar shows name`);
      assert.ok(
        html.includes(`<span class="gpu-sticky-price-value">$${gpu.usedStreetPrice.toLocaleString('en-US')}</span>`),
        `${gpu.id} bar shows current price`,
      );
      assert.ok(
        html.includes('href="/tracker" class="btn-secondary btn-text-sm gpu-sticky-alert-link"'),
        `${gpu.id} bar links to /tracker`,
      );
    }
  });

  it('omits sticky price bar from all non-GPU pages', () => {
    for (const routePath of ['/', '/tracker', '/builds/llama-3.3-70b', '/compare/rtx-3090-vs-rtx-4090', '/badges', '/vram/24gb', '/guide', '/calculator']) {
      const html = renderPage(TEMPLATE, parseRoute(routePath));
      assert.equal(html.includes('id="gpu-sticky-price-bar"'), false, `${routePath} must not include sticky bar`);
    }
  });

  it('defines instant sticky positioning with no transition or animation in style.css', () => {
    const start = CSS.indexOf('.gpu-sticky-price-bar {');
    assert.ok(start >= 0);
    const rule = CSS.slice(start, CSS.indexOf('}', start));
    assert.match(rule, /position:\s*fixed/);
    assert.equal(/transition|animation/i.test(rule), false, 'sticky bar uses instant visibility with no animation');
  });
});
