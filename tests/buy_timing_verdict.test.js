import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GPUS_DATA, GPUS_UPDATED_AT } from '../src/data/gpus.js';
import { formatBuyTimingVerdict } from '../src/utils/buyTimingVerdict.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';

const UPDATED_AT = '2026-11-23T01:52:44.592Z';

function makeGpu(overrides = {}) {
  return {
    id: 'test-gpu',
    usedStreetPrice: 800,
    usedPriceLow: 600,
    usedPriceHigh: 1000,
    trend7d: 1.2,
    trend30d: 0,
    history: [
      { date: 'Sep 2026', price: 780 },
      { date: 'Oct 2026', price: 800 },
      { date: 'Nov 2026', price: 800 },
    ],
    ...overrides,
  };
}

describe('formatBuyTimingVerdict', () => {
  it('maps position thirds accurately', () => {
    // Bottom third: pos < 1/3
    const bottom = formatBuyTimingVerdict(
      makeGpu({ usedStreetPrice: 700, usedPriceLow: 600, usedPriceHigh: 1000 }),
      UPDATED_AT,
    );
    assert.equal(
      bottom,
      'Near the bottom of its tracked $600\u2013$1,000 range, and roughly flat over the last 30 days.',
    );

    // Exact 1/3 boundary -> middle third (pos = 100/300 = 1/3)
    const lowerMid = formatBuyTimingVerdict(
      makeGpu({ usedStreetPrice: 800, usedPriceLow: 700, usedPriceHigh: 1000 }),
      UPDATED_AT,
    );
    assert.equal(
      lowerMid,
      'In the middle of its tracked $700\u2013$1,000 range, and roughly flat over the last 30 days.',
    );

    // Exact 2/3 boundary -> middle third (pos = 200/300 = 2/3)
    const upperMid = formatBuyTimingVerdict(
      makeGpu({ usedStreetPrice: 900, usedPriceLow: 700, usedPriceHigh: 1000 }),
      UPDATED_AT,
    );
    assert.equal(
      upperMid,
      'In the middle of its tracked $700\u2013$1,000 range, and roughly flat over the last 30 days.',
    );

    // Above 2/3 -> top third
    const top = formatBuyTimingVerdict(
      makeGpu({ usedStreetPrice: 901, usedPriceLow: 700, usedPriceHigh: 1000 }),
      UPDATED_AT,
    );
    assert.equal(
      top,
      'Near the top of its tracked $700\u2013$1,000 range, and roughly flat over the last 30 days.',
    );
  });

  it('maps trend30d direction thresholds at +5% and -5%', () => {
    assert.match(
      formatBuyTimingVerdict(makeGpu({ trend30d: 5 }), UPDATED_AT),
      /, and up 5% in the last 30 days\.$/,
    );
    assert.match(
      formatBuyTimingVerdict(makeGpu({ trend30d: 4.9 }), UPDATED_AT),
      /, and roughly flat over the last 30 days\.$/,
    );
    assert.match(
      formatBuyTimingVerdict(makeGpu({ trend30d: -4.9 }), UPDATED_AT),
      /, and roughly flat over the last 30 days\.$/,
    );
    assert.match(
      formatBuyTimingVerdict(makeGpu({ trend30d: -5 }), UPDATED_AT),
      /, and down 5% in the last 30 days\.$/,
    );
    assert.match(
      formatBuyTimingVerdict(makeGpu({ trend30d: -6 }), UPDATED_AT),
      /, and down 6% in the last 30 days\.$/,
    );
  });

  it('returns null for all five exclusion rules', () => {
    // 1. High <= low
    assert.equal(formatBuyTimingVerdict(makeGpu({ usedPriceLow: 900, usedPriceHigh: 900 }), UPDATED_AT), null);
    assert.equal(formatBuyTimingVerdict(makeGpu({ usedPriceLow: 1000, usedPriceHigh: 900 }), UPDATED_AT), null);

    // 2. Range narrower than 10% of price
    assert.equal(
      formatBuyTimingVerdict(makeGpu({ usedStreetPrice: 1000, usedPriceLow: 960, usedPriceHigh: 1050 }), UPDATED_AT),
      null,
    );
    assert.ok(
      formatBuyTimingVerdict(makeGpu({ usedStreetPrice: 1000, usedPriceLow: 950, usedPriceHigh: 1050 }), UPDATED_AT),
    );

    // 3. History fewer than 3 points
    assert.equal(
      formatBuyTimingVerdict(
        makeGpu({
          history: [
            { date: 'Oct 2026', price: 800 },
            { date: 'Nov 2026', price: 800 },
          ],
        }),
        UPDATED_AT,
      ),
      null,
    );

    // 4. Newest history point not from latest update month
    assert.equal(
      formatBuyTimingVerdict(
        makeGpu({
          history: [
            { date: 'Aug 2026', price: 780 },
            { date: 'Sep 2026', price: 790 },
            { date: 'Oct 2026', price: 800 },
          ],
        }),
        UPDATED_AT,
      ),
      null,
    );

    // 5. Option 1: trend7d or trend30d non-numeric / null
    assert.equal(formatBuyTimingVerdict(makeGpu({ trend7d: null }), UPDATED_AT), null);
    assert.equal(formatBuyTimingVerdict(makeGpu({ trend30d: null }), UPDATED_AT), null);
    assert.equal(formatBuyTimingVerdict(makeGpu({ trend7d: undefined }), UPDATED_AT), null);
  });

  it('enforces the wording fence with no action recommendations', () => {
    const src = fs.readFileSync(new URL('../src/utils/buyTimingVerdict.js', import.meta.url), 'utf8');
    const forbidden = /\b(buy now|waiting may pay off|good deal|wait to buy|wait before buying|worth buying|pull the trigger|act fast|bargain|steal)\b/i;
    assert.equal(forbidden.test(src), false, 'helper source must not contain action recommendations');

    for (const gpu of GPUS_DATA) {
      const verdict = formatBuyTimingVerdict(gpu, GPUS_UPDATED_AT);
      if (verdict) {
        assert.equal(forbidden.test(verdict), false, `verdict for ${gpu.id} violated wording fence: ${verdict}`);
      }
    }
  });

  it('matches live GPU expectations for all 19 tracked GPUs', () => {
    const qualifying = [];
    const excluded = [];
    for (const gpu of GPUS_DATA) {
      const verdict = formatBuyTimingVerdict(gpu, GPUS_UPDATED_AT);
      if (verdict) qualifying.push([gpu.id, verdict]);
      else excluded.push(gpu.id);
    }

    // Run 8 landed 9 days after Run 7 (within the 5-10 day 7d trend window), so all 19 GPUs qualify
    assert.equal(qualifying.length, 19);
    assert.equal(excluded.length, 0);
    for (const gpu of GPUS_DATA) {
      assert.equal(typeof gpu.trend7d, 'number', `${gpu.id} trend7d is numeric after 9-day gap`);
    }

    const rtx3090 = GPUS_DATA.find((g) => g.id === 'rtx-3090');
    assert.equal(
      formatBuyTimingVerdict(rtx3090, GPUS_UPDATED_AT),
      'In the middle of its tracked $700\u2013$1,000 range, and down 5.8% in the last 30 days.',
    );
    assert.equal(formatBuyTimingVerdict({ ...rtx3090, trend7d: null }, GPUS_UPDATED_AT), null);

    const rtxA5000 = GPUS_DATA.find((g) => g.id === 'rtx-a5000');
    assert.equal(
      formatBuyTimingVerdict(rtxA5000, GPUS_UPDATED_AT),
      'In the middle of its tracked $2,000\u2013$2,350 range, and up 46.2% in the last 30 days.',
    );
    assert.equal(formatBuyTimingVerdict({ ...rtxA5000, trend7d: null }, GPUS_UPDATED_AT), null);
  });

  it('renders on qualifying GPU detail pages only and stays off tracker', () => {
    const rtx3090 = GPUS_DATA.find((g) => g.id === 'rtx-3090');
    const rtxA5000 = GPUS_DATA.find((g) => g.id === 'rtx-a5000');

    const html3090 = renderGpuDetailHtml(rtx3090);
    assert.ok(
      html3090.includes(
        '<p class="gpu-price-verdict">In the middle of its tracked $700\u2013$1,000 range, and down 5.8% in the last 30 days.</p>',
      ),
    );

    assert.equal(renderGpuDetailHtml({ ...rtx3090, trend7d: null }).includes('gpu-price-verdict'), false);
    assert.equal(renderGpuDetailHtml(rtxA5000).includes('gpu-price-verdict'), true);
    assert.equal(renderGpuDetailHtml({ ...rtxA5000, trend7d: null }).includes('gpu-price-verdict'), false);

    const trackerHtml = renderPriceTrackerHtml();
    assert.equal(trackerHtml.includes('gpu-price-verdict'), false);
  });
});
