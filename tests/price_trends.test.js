import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { computePriceTrends, priceObservations, trendBadgeHtml, isHeldObservation } from '../src/utils/priceTrends.js';
import { tickerTrendHtml } from '../src/components/shell.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';
import { selectApplicable } from '../scripts/price_review.js';
import { applyApprovedCardsToGpus, isFreshlyScrapedUpdate } from '../scripts/apply_prices.js';
import { GPUS_DATA } from '../src/data/gpus.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDIT_LOG = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'data', 'price_history_log.json'), 'utf-8'));

const DAY = 24 * 60 * 60 * 1000;
const LATEST = Date.parse('2026-10-20T00:00:00Z');
// One apply run `daysAgo` before LATEST that set the given prices
const run = (daysAgo, prices) => ({
  appliedAt: new Date(LATEST - daysAgo * DAY).toISOString(),
  updates: Object.entries(prices).map(([id, newPrice]) => ({ id, newPrice }))
});

describe('7d / 30d price trends from the apply log', () => {
  it('is null for both windows when the log has no price from about a week or a month earlier', () => {
    const log = [run(0.1, { a: 700 }), run(0, { a: 720 })];
    assert.deepEqual(computePriceTrends(log, 'a', 720), { trend7d: null, trend30d: null });
    assert.deepEqual(computePriceTrends([], 'a', 720), { trend7d: null, trend30d: null });
    assert.deepEqual(computePriceTrends([run(0, { a: 720 })], 'a', 720), { trend7d: null, trend30d: null });
  });

  it('compares against the price from about 7 and about 30 days before the latest run', () => {
    const log = [run(30, { a: 800 }), run(7, { a: 750 }), run(0, { a: 720 })];
    assert.deepEqual(computePriceTrends(log, 'a', 720), { trend7d: -4, trend30d: -10 });
  });

  it('picks the observation closest to the target age inside the window', () => {
    const log = [run(9, { a: 600 }), run(6.5, { a: 650 }), run(0, { a: 700 })];
    // 6.5 days old is closer to 7 than 9 days old
    assert.equal(computePriceTrends(log, 'a', 700).trend7d, 7.7);
  });

  it('ignores prices outside each window instead of stretching it', () => {
    const log = [run(15, { a: 500 }), run(2, { a: 690 }), run(0, { a: 700 })];
    assert.deepEqual(computePriceTrends(log, 'a', 700), { trend7d: null, trend30d: null });
  });

  it('a later run on the same UTC day replaces an earlier one as the baseline', () => {
    // 30.5 and 30.45 days back are both on Sep 19 (12:00 and 13:12 UTC); the earlier price was corrected
    const log = [run(30.5, { a: 500 }), run(30.45, { a: 800 }), run(0, { a: 720 })];
    assert.deepEqual(priceObservations(log, 'a').map(p => p.price), [800, 720]);
    assert.equal(computePriceTrends(log, 'a', 720).trend30d, -10);
  });

  it('only uses observations for the requested GPU', () => {
    const log = [run(7, { b: 100 }), run(0, { a: 700, b: 200 })];
    assert.equal(computePriceTrends(log, 'a', 700).trend7d, null);
    assert.equal(computePriceTrends(log, 'b', 200).trend7d, 100);
    assert.deepEqual(priceObservations(log, 'a').map(p => p.price), [700]);
  });

  it('n/a resolves as weekly apply runs accumulate: 7d on the next weekly run, 30d on the 4th', () => {
    // Weekly runs starting from the committed log's state (three runs within one day)
    const start = Date.parse('2026-10-07T03:56:24.859Z');
    const log = AUDIT_LOG.filter(r => Date.parse(r.appliedAt) <= start).map(r => ({ ...r }));
    const seen = [];
    for (let week = 1; week <= 6; week++) {
      const price = 718 + week * 10;
      log.push({ appliedAt: new Date(start + week * 7 * DAY).toISOString(), updates: [{ id: 'rtx-3090', newPrice: price }] });
      seen.push(computePriceTrends(log, 'rtx-3090', price));
    }
    // week 1: 7 days after the Oct 7 runs; week 4: 28 days after (inside the 25-40 day window)
    assert.deepEqual(seen.map(t => t.trend7d !== null), [true, true, true, true, true, true]);
    assert.deepEqual(seen.map(t => t.trend30d !== null), [false, false, false, true, true, true]);
    assert.equal(seen[0].trend7d, 1.4, '728 vs 718');
    assert.equal(seen[3].trend30d, 5.6, '758 vs 718 four weeks earlier');

    // A skipped week leaves 7d n/a (14 days is outside 5-10) until the next weekly run
    const gap = [run(14, { a: 700 }), run(0, { a: 720 })];
    assert.equal(computePriceTrends(gap, 'a', 720).trend7d, null);
  });

  it('gpus.js trends match what the committed apply log supports', () => {
    const noNegZero = (v) => (Object.is(v, -0) ? 0 : v);
    for (const gpu of GPUS_DATA) {
      const computed = computePriceTrends(AUDIT_LOG, gpu.id, gpu.usedStreetPrice);
      assert.deepEqual(
        { trend7d: gpu.trend7d, trend30d: gpu.trend30d },
        { trend7d: noNegZero(computed.trend7d), trend30d: noNegZero(computed.trend30d) },
        `${gpu.id} trends must come from data/price_history_log.json (null when there is no ~7/30-day gap)`
      );
    }
  });

  it('apply_prices.js recomputes trends instead of copying the scraper\'s change vs current price', () => {
    const apply = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'apply_prices.js'), 'utf-8');
    assert.ok(!/update\.trend7d/.test(apply), 'the scraper delta is not a 7-day trend');
    assert.ok(apply.includes('computePriceTrends('), 'trends come from the audit log');
  });

  it('suppresses unavailable trends and renders an arrow badge for a number (No change at 0%)', () => {
    assert.equal(trendBadgeHtml(null), '');
    assert.equal(trendBadgeHtml(undefined), '');
    assert.equal(trendBadgeHtml(Number.NaN), '');
    assert.match(trendBadgeHtml(-2.5), /trend-down">▼ 2\.5%/);
    assert.equal(trendBadgeHtml(0), '<span class="trend-badge trend-flat">No change</span>');
    assert.equal(trendBadgeHtml(-0), '<span class="trend-badge trend-flat">No change</span>');
    assert.match(trendBadgeHtml(3.1), /trend-up">▲ 3\.1%/);
  });

  it('renders No change without arrow or up/down color at 0% in header ticker (7d and 30d paths)', () => {
    assert.equal(tickerTrendHtml(0, -5.5), '<span class="ticker-trend is-flat">No change (7d)</span>');
    assert.equal(tickerTrendHtml(-0, -5.5), '<span class="ticker-trend is-flat">No change (7d)</span>');
    assert.equal(tickerTrendHtml(null, 0), '<span class="ticker-trend is-flat">No change (30d)</span>');
    assert.equal(tickerTrendHtml(null, -0), '<span class="ticker-trend is-flat">No change (30d)</span>');

    for (const flatHtml of [tickerTrendHtml(0, -5.5), tickerTrendHtml(null, 0)]) {
      assert.equal(/[▲▼]/.test(flatHtml), false);
      assert.equal(/is-up|is-down/.test(flatHtml), false);
    }

    assert.equal(tickerTrendHtml(2.5, 1), '<span class="ticker-trend is-up">▲ 2.5% (7d)</span>');
    assert.equal(tickerTrendHtml(-2.5, 1), '<span class="ticker-trend is-down">▼ 2.5% (7d)</span>');
    assert.equal(tickerTrendHtml(null, 4.1), '<span class="ticker-trend is-up">▲ 4.1% (30d)</span>');
    assert.equal(tickerTrendHtml(null, -4.1), '<span class="ticker-trend is-down">▼ 4.1% (30d)</span>');
    assert.equal(tickerTrendHtml(null, null), '');

    // GPU detail page and tracker table render neutral "No change" at 0%
    const rtx3090 = GPUS_DATA.find(g => g.id === 'rtx-3090');
    const detailHtml = renderGpuDetailHtml({ ...rtx3090, trend7d: 0, trend30d: -5.5 });
    assert.ok(detailHtml.includes('<span class="trend-badge trend-flat">No change</span> <span class="kpi-sub">7d</span>'));
    assert.equal(detailHtml.includes('▼ 0%'), false);
    assert.equal(detailHtml.includes('▲ 0%'), false);

    const trackerHtml = renderPriceTrackerHtml();
    assert.ok(trackerHtml.includes('<span class="trend-badge trend-flat">No change</span>'));
    assert.equal(/[▲▼]\s*0%/.test(trackerHtml), false);
  });

  it('never uses held or NO_DATA prices as trend baselines (A5000 sequence)', () => {
    // Sequence A: tagged held points sit inside both the 7d and 30d windows before a fresh higher price
    const logWithHeld = [
      {
        appliedAt: new Date(LATEST - 45 * DAY).toISOString(),
        updates: [{ id: 'rtx-a5000', newPrice: 1505, status: 'APPROVED', source: 'REAL_EBAY_SOLD', sampleCount: 12 }]
      },
      {
        appliedAt: new Date(LATEST - 30 * DAY).toISOString(),
        updates: [{ id: 'rtx-a5000', newPrice: 1505, status: 'NO_DATA', source: 'NO_DATA', sampleCount: 0 }]
      },
      {
        appliedAt: new Date(LATEST - 22 * DAY).toISOString(),
        updates: [{ id: 'rtx-a5000', newPrice: 1505, status: 'FLAGGED_SWING', source: 'REAL_EBAY_SOLD', sampleCount: 20 }]
      },
      {
        appliedAt: new Date(LATEST - 15 * DAY).toISOString(),
        updates: [{ id: 'rtx-a5000', newPrice: 1505, held: true, status: 'APPROVED', source: 'REAL_EBAY_SOLD', sampleCount: 10 }]
      },
      {
        appliedAt: new Date(LATEST - 7 * DAY).toISOString(),
        updates: [{ id: 'rtx-a5000', newPrice: 1505, status: 'APPROVED', source: 'NO_DATA', sampleCount: 1 }]
      },
      {
        appliedAt: new Date(LATEST).toISOString(),
        updates: [{ id: 'rtx-a5000', newPrice: 2200, status: 'APPROVED', source: 'REAL_EBAY_SOLD', sampleCount: 103 }]
      }
    ];

    assert.equal(isHeldObservation(logWithHeld[0].updates[0]), false);
    assert.equal(isHeldObservation(logWithHeld[1].updates[0]), true);
    assert.equal(isHeldObservation(logWithHeld[2].updates[0]), true);
    assert.equal(isHeldObservation(logWithHeld[3].updates[0]), true);
    assert.equal(isHeldObservation(logWithHeld[4].updates[0]), true);
    assert.equal(isHeldObservation(logWithHeld[5].updates[0]), false);

    assert.deepEqual(priceObservations(logWithHeld, 'rtx-a5000').map(p => p.price), [1505, 2200]);
    assert.deepEqual(computePriceTrends(logWithHeld, 'rtx-a5000', 2200), { trend7d: null, trend30d: null });

    // Sequence B: end-to-end through selectApplicable -> applyApprovedCardsToGpus -> computePriceTrends
    const gpus = [{
      id: 'rtx-a5000',
      name: 'NVIDIA RTX A5000 24GB',
      vram: 24,
      usedStreetPrice: 1505,
      usedPriceLow: 1400,
      usedPriceHigh: 1600,
      history: []
    }];
    const auditLog = [];
    const runApply = (daysAgo, cards) => {
      const { apply } = selectApplicable(cards, gpus);
      const updates = applyApprovedCardsToGpus(gpus, apply);
      auditLog.push({ appliedAt: new Date(LATEST - daysAgo * DAY).toISOString(), updates });
      return updates;
    };

    // Run 1: fresh $1,505
    const u1 = runApply(45, [{
      id: 'rtx-a5000', currentPrice: 1505, proposedPrice: 1505, priceLow: 1400, priceHigh: 1600,
      status: 'APPROVED', source: 'REAL_EBAY_SOLD', sampleCount: 15,
      soldWindowStart: '2026-08-01', soldWindowEnd: '2026-09-05'
    }]);
    assert.equal(u1.length, 1);
    assert.equal(u1[0].status, 'APPROVED');
    assert.equal(u1[0].source, 'REAL_EBAY_SOLD');
    assert.equal(u1[0].sampleCount, 15);

    // Runs 2, 3, 4: held (NO_DATA, FLAGGED_SWING, and even forced APPROVED with source: 'NO_DATA')
    assert.deepEqual(runApply(30, [{
      id: 'rtx-a5000', currentPrice: 1505, proposedPrice: 1505, priceLow: 1400, priceHigh: 1600,
      status: 'NO_DATA', source: 'NO_DATA', sampleCount: 0
    }]), []);
    assert.deepEqual(runApply(18, [{
      id: 'rtx-a5000', currentPrice: 1505, proposedPrice: 2199, priceLow: 2000, priceHigh: 2350,
      status: 'FLAGGED_SWING', source: 'REAL_EBAY_SOLD', sampleCount: 50
    }]), []);
    const forcedNoData = {
      id: 'rtx-a5000', currentPrice: 1505, proposedPrice: 1505, priceLow: 1400, priceHigh: 1600,
      status: 'APPROVED', source: 'NO_DATA', sampleCount: 0
    };
    assert.equal(isFreshlyScrapedUpdate(forcedNoData), false);
    assert.deepEqual(runApply(7, [forcedNoData]), []);
    assert.deepEqual(applyApprovedCardsToGpus(gpus, [forcedNoData]), []);

    // Run 5: fresh higher price $2,200 (45d after Run 1, 7d after held Run 4)
    const u5 = runApply(0, [{
      id: 'rtx-a5000', currentPrice: 1505, proposedPrice: 2200, priceLow: 2000, priceHigh: 2350,
      status: 'APPROVED', source: 'REAL_EBAY_SOLD', sampleCount: 103,
      soldWindowStart: '2026-09-01', soldWindowEnd: '2026-10-20'
    }]);
    assert.equal(u5.length, 1);
    assert.equal(u5[0].newPrice, 2200);

    // No held point was logged or used as a baseline
    assert.deepEqual(priceObservations(auditLog, 'rtx-a5000').map(p => p.price), [1505, 2200]);
    assert.deepEqual(computePriceTrends(auditLog, 'rtx-a5000', 2200), { trend7d: null, trend30d: null });
  });
});
