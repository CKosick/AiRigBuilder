import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPUS_DATA, GPUS_UPDATED_AT } from '../src/data/gpus.js';
import { buildHomeMarketSnapshot, renderHomeMarketSnapshotHtml } from '../src/components/homeMarketSnapshot.js';
import { renderPage } from '../scripts/prerender.js';
import { parseRoute, gpuPath } from '../src/routes.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

describe('Home 30-day market snapshot strip', () => {
  it('picks the 3 largest absolute 30d movers, lowest $/GB card, and run date provenance', () => {
    const snap = buildHomeMarketSnapshot(GPUS_DATA, GPUS_UPDATED_AT);
    assert.ok(snap);
    assert.equal(snap.movers.length, 3);

    const expectedMoverIds = [...GPUS_DATA]
      .filter(g => typeof g.trend30d === 'number')
      .sort((a, b) => Math.abs(b.trend30d) - Math.abs(a.trend30d) || a.id.localeCompare(b.id))
      .slice(0, 3)
      .map(g => g.id);
    assert.deepEqual(snap.movers.map(m => m.id), expectedMoverIds);

    const expectedLowest = [...GPUS_DATA].sort((a, b) => a.pricePerGb - b.pricePerGb)[0];
    assert.equal(snap.bestValue.id, expectedLowest.id);
    assert.equal(snap.bestValue.path, gpuPath(expectedLowest.id));
    assert.match(snap.provenance, /^From the [A-Z][a-z]{2} \d{1,2} price run$/);
  });

  it('renders nothing when every trend30d is null', () => {
    const nullTrendGpus = GPUS_DATA.map(g => ({ ...g, trend30d: null }));
    assert.equal(buildHomeMarketSnapshot(nullTrendGpus, GPUS_UPDATED_AT), null);
    assert.equal(renderHomeMarketSnapshotHtml(nullTrendGpus, GPUS_UPDATED_AT), '');
  });

  it('contains links to mover/value GPU pages and avoids "live" or "today" wording', () => {
    const html = renderHomeMarketSnapshotHtml();
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    assert.equal(/\b(live|today)\b/i.test(text), false, `snapshot must avoid "live" or "today": ${text}`);
    assert.equal(/\b(live|today)\b/i.test(html), false, 'HTML attributes/copy avoid "live" or "today"');

    const snap = buildHomeMarketSnapshot();
    for (const m of snap.movers) {
      assert.ok(html.includes(`href="${m.path}"`), `links to mover ${m.id}`);
    }
    assert.ok(html.includes(`href="${snap.bestValue.path}"`), `links to lowest $/GB ${snap.bestValue.id}`);
    assert.ok(html.includes(snap.provenance), 'includes run date provenance');
  });

  it('renders on the home page only and keeps a hidden empty slot elsewhere', () => {
    const home = renderPage(TEMPLATE, parseRoute('/'));
    assert.match(home, /<div id="home-market-snapshot-root">\s*<section class="market-snapshot"/);

    for (const p of ['/tracker', '/calculator', '/guide', '/builds', '/builds/llama-3.1-8b', '/gpu/rtx-3090']) {
      const html = renderPage(TEMPLATE, parseRoute(p));
      assert.equal(html.includes('class="market-snapshot"'), false, `${p} must not render market snapshot`);
      assert.match(html, /<div id="home-market-snapshot-root" hidden><\/div>/, `${p} keeps hidden slot`);
    }
  });
});
