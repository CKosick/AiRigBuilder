import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';
import { sparklineSvg } from '../src/utils/sparkline.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import { COMPARISON_PAIRS, comparePath } from '../src/data/comparisons.js';
import { shortGpuName } from '../src/routes.js';

/** Runs fn with every GPU's trends temporarily replaced (by value or per-GPU callback). */
function withTrends(trend7dVal, trend30dVal, fn) {
  const saved = GPUS_DATA.map(g => ({ trend7d: g.trend7d, trend30d: g.trend30d }));
  GPUS_DATA.forEach((g, i) => {
    g.trend7d = typeof trend7dVal === 'function' ? trend7dVal(g, i) : trend7dVal;
    g.trend30d = typeof trend30dVal === 'function' ? trend30dVal(g, i) : trend30dVal;
  });
  try { return fn(); } finally {
    GPUS_DATA.forEach((g, i) => {
      g.trend7d = saved[i].trend7d;
      g.trend30d = saved[i].trend30d;
    });
  }
}

describe('Tracker ranking', () => {
  it('shows 7d Trend when available, falls back to 30d Trend when 7d is null, and hides empty trend cells without n/a', () => {
    const none = withTrends(null, null, () => renderPriceTrackerHtml());
    assert.ok(!none.includes('7d Trend'), 'no 7d header when both are null');
    assert.ok(!none.includes('30d Trend'), 'no 30d header when both are null');
    assert.ok(!none.includes('data-label="7d trend"') && !none.includes('data-label="30d trend"'), 'no trend cells');
    assert.ok(!/>n\/a<|trend-na/.test(none));

    const only30d = withTrends(null, 4.1, () => renderPriceTrackerHtml());
    assert.ok(!only30d.includes('7d Trend'), 'no 7d header when all trend7d are null');
    assert.ok(only30d.includes('<th scope="col">30d Trend</th>'), 'shows 30d Trend column instead of 7d n/a');
    assert.equal((only30d.match(/data-label="30d trend"/g) || []).length, GPUS_DATA.length, 'one 30d trend cell per GPU');
    assert.ok(only30d.includes('▲ 4.1%'));
    assert.ok(!/>n\/a<|trend-na/.test(only30d));

    const mixed7d = withTrends(
      (_g, i) => (i === 0 ? -2.5 : null),
      (_g, i) => (i === 1 ? 6.2 : null),
      () => renderPriceTrackerHtml()
    );
    assert.ok(mixed7d.includes('<th scope="col">7d Trend</th>'));
    assert.equal((mixed7d.match(/data-label="7d trend"/g) || []).length, GPUS_DATA.length, 'one trend cell per GPU');
    assert.ok(mixed7d.includes('▼ 2.5%'));
    assert.ok(mixed7d.includes('▲ 6.2%</span> <span class="cell-sub">30d</span>'), 'row missing 7d falls back to 30d');
    assert.ok(mixed7d.includes('<td data-label="7d trend"></td>'), 'row missing both renders empty without n/a');
    assert.ok(!/>n\/a<|trend-na/.test(mixed7d));
  });

  it('marks the lowest price per GB as best value, whatever the sort', () => {
    const best = [...GPUS_DATA].sort((a, b) => a.pricePerGb - b.pricePerGb)[0];
    for (const sortBy of ['pricePerGb', 'price', 'vram', 'bandwidth']) {
      const html = renderPriceTrackerHtml({ sortBy, sortAsc: false });
      assert.equal((html.match(/class="is-best-value"/g) || []).length, 1, `${sortBy}: one best-value row`);
      const row = html.match(/<tr class="is-best-value">[\s\S]*?<\/tr>/)[0];
      assert.ok(row.includes(`>${best.name}</a>`), `${sortBy}: best value is ${best.name}`);
      assert.ok(row.includes('Best value per GB'));
    }
  });

  it('shows a price history line for every GPU', () => {
    const html = renderPriceTrackerHtml();
    assert.equal((html.match(/<svg class="sparkline"/g) || []).length, GPUS_DATA.length);
    assert.equal((html.match(/data-label="Price history"/g) || []).length, GPUS_DATA.length);
  });

  it('puts the price-alert form after the price table', () => {
    const html = renderPriceTrackerHtml();
    assert.ok(html.indexOf('class="gpu-table-card"') < html.indexOf('class="price-alert-banner"'));
  });

  it('renders Popular Head-to-Head Comparisons strip below the tracker table with all 12 curated links', () => {
    const html = renderPriceTrackerHtml();
    const tableIdx = html.indexOf('class="gpu-table-card"');
    const stripIdx = html.indexOf('Popular Head-to-Head Comparisons');
    const alertIdx = html.indexOf('class="price-alert-banner"');
    assert.ok(tableIdx < stripIdx && stripIdx < alertIdx, 'comparisons strip sits between table and price alert banner');

    const strip = html.slice(html.indexOf('tracker-comparisons'), alertIdx);
    const links = [...strip.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)];
    assert.equal(links.length, COMPARISON_PAIRS.length);
    for (const [a, b] of COMPARISON_PAIRS) {
      const gpuA = GPUS_DATA.find(g => g.id === a);
      const gpuB = GPUS_DATA.find(g => g.id === b);
      assert.ok(
        strip.includes(`<a href="${comparePath(a, b)}">${shortGpuName(gpuA)} vs ${shortGpuName(gpuB)}</a>`),
        `tracker strip must include ${comparePath(a, b)}`
      );
    }
  });
});

describe('Price history sparkline', () => {
  it('draws one line per run of months and a dashed join across missing months', () => {
    const svg = sparklineSvg([
      { date: 'Jan 2025', price: 700 },
      { date: 'Feb 2025', price: 690 },
      { date: 'May 2025', price: 720 },
      { date: 'Jun 2025', price: 710 }
    ]);
    assert.equal((svg.match(/<g class="sparkline-line"><path/g) || []).length, 1);
    assert.equal((svg.match(/<path /g) || []).length, 3, 'two solid runs and one dashed join');
    assert.match(svg, /<g class="sparkline-gap"><path d="M[\d.]+ [\d.]+ L[\d.]+ [\d.]+" \/><\/g>/);
    assert.match(svg, /aria-label="Monthly price history: Jan 2025 \$700 to Jun 2025 \$710, 2 months without data"/);
  });

  it('puts the highest price at the top and the lowest at the bottom', () => {
    const svg = sparklineSvg([{ date: 'Jan 2025', price: 100 }, { date: 'Feb 2025', price: 200 }], { width: 100, height: 30, pad: 0 });
    assert.match(svg, /<path d="M0 30 L100 0" \/>/);
  });

  it('draws a lone month as a dot, and nothing for no data', () => {
    const svg = sparklineSvg([{ date: 'Jan 2025', price: 500 }]);
    assert.ok(!svg.includes('<path'));
    assert.match(svg, /<circle cx="[\d.]+" cy="[\d.]+" r="1.6" \/>/);
    assert.equal(sparklineSvg([]), '');
  });
});
