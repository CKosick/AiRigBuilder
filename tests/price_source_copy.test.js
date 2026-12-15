import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderAllPages } from '../scripts/prerender.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT_DIR, p), 'utf-8');

// Tracked prices are weekly medians of sold eBay listings, not asking-price estimates or averages.
const FORBIDDEN_PAGE_COPY = /current eBay listings|asking prices, adjusted down|Avg Used Street Price|Average Used Street Price|Monthly Average Price|Monthly average price chart|\bAvg Price\b|average used eBay|RTX 3090 24GB Avg:|7d trend n\/a|trend-na/i;
const FORBIDDEN_SOURCE_COPY = /current eBay listings|asking prices|Current Market Avg|New Average Street Price|Average: \$|\bAvg Price\b/i;

describe('Copy describes prices truthfully as weekly medians of sold eBay listings', () => {
  it('no rendered page claims current eBay estimates, asking prices, Average price labels, or n/a trends', () => {
    for (const { route, html } of renderAllPages(read('index.html'))) {
      const text = html.replace(/<script[\s\S]*?<\/script>/g, '');
      const hit = text.match(FORBIDDEN_PAGE_COPY);
      assert.equal(hit, null, `${route.path}: "${hit && text.slice(Math.max(0, hit.index - 60), hit.index + 60)}"`);
    }
  });

  it('browser-side scripts, alert emails, data header, and apply script use sold median wording', () => {
    for (const file of [
      'src/components/priceTracker.js',
      'src/components/priceHistoryChart.js',
      'src/services/alertService.js',
      'api/alerts/confirm.js',
      'src/data/gpus.js',
      'scripts/apply_prices.js'
    ]) {
      const hit = read(file).match(FORBIDDEN_SOURCE_COPY);
      assert.equal(hit, null, `${file}: ${hit && hit[0]}`);
    }
  });

  it('states the weekly sold-listing median method across home, tracker, GPU pages, alerts, and data files', () => {
    const pages = renderAllPages(read('index.html'));
    const home = pages.find(p => p.route.home).html;
    const tracker = pages.find(p => p.route.path === '/tracker').html;
    const rtx3090 = pages.find(p => p.route.path === '/gpu/rtx-3090').html;

    assert.match(home, /Used prices estimated weekly from sold eBay listings, last updated/);
    assert.match(home, /Used GPU prices are medians of sold eBay listings from the weekly price run\./);
    assert.match(tracker, /Estimated weekly from sold eBay listings\./);
    assert.match(rtx3090, /Median of sold eBay listings/);
    assert.match(rtx3090, /Monthly Median Price/);
    assert.match(rtx3090, /<th scope="col">Median Price<\/th>/);
    assert.match(rtx3090, /Based on \d+ sold listings?, [A-Z][a-z]{2} \d{1,2} to [A-Z][a-z]{2} \d{1,2}/);

    assert.match(read('api/alerts/confirm.js'), /from sold eBay listings/);
    assert.match(read('api/alerts/confirm.js'), /Alerts are checked daily\./);
    assert.match(read('src/data/gpus.js').split(/\r?\n/)[0], /medians of sold eBay listings from the weekly price run/);
    assert.match(read('scripts/apply_prices.js'), /medians of sold eBay listings from the weekly price run/);
  });
});
