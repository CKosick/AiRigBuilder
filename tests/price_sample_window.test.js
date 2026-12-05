import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GPUS_DATA } from '../src/data/gpus.js';
import { applyCardSampleMetadata } from '../scripts/apply_prices.js';
import { formatPriceSampleLine } from '../src/utils/priceSampleLine.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';

describe('Sold-listing sample count and window persistence & rendering', () => {
  it('applyCardSampleMetadata persists valid sampleCount and window dates and clears stale values', () => {
    const gpu = { id: 'rtx-3090', priceSampleCount: 99, priceWindowStart: '2026-01-01', priceWindowEnd: '2026-01-02' };

    applyCardSampleMetadata(gpu, {
      sampleCount: 15,
      soldWindowStart: '2026-05-17',
      soldWindowEnd: '2026-12-02',
    });
    assert.equal(gpu.priceSampleCount, 15);
    assert.equal(gpu.priceWindowStart, '2026-05-17');
    assert.equal(gpu.priceWindowEnd, '2026-12-02');

    // Missing or invalid metadata clears previously stored values instead of leaving stale numbers
    applyCardSampleMetadata(gpu, { sampleCount: 0, soldWindowStart: null, soldWindowEnd: null });
    assert.equal(gpu.priceSampleCount, undefined);
    assert.equal(gpu.priceWindowStart, undefined);
    assert.equal(gpu.priceWindowEnd, undefined);
  });

  it('persists positive sampleCount and valid YYYY-MM-DD sold windows on all 19 GPUS_DATA entries', () => {
    assert.equal(GPUS_DATA.length, 19);
    for (const gpu of GPUS_DATA) {
      assert.ok(Number.isInteger(gpu.priceSampleCount) && gpu.priceSampleCount > 0, `${gpu.id} priceSampleCount`);
      assert.match(gpu.priceWindowStart, /^\d{4}-\d{2}-\d{2}$/, `${gpu.id} priceWindowStart`);
      assert.match(gpu.priceWindowEnd, /^\d{4}-\d{2}-\d{2}$/, `${gpu.id} priceWindowEnd`);
      assert.ok(gpu.priceWindowStart <= gpu.priceWindowEnd, `${gpu.id} window chronological`);
    }
  });

  it('formatPriceSampleLine formats count and short month-day window, and returns null when absent', () => {
    assert.equal(
      formatPriceSampleLine({ priceSampleCount: 15, priceWindowStart: '2026-05-17', priceWindowEnd: '2026-12-02' }),
      'Based on 15 sold listings, May 17 to Dec 2',
    );
    assert.equal(
      formatPriceSampleLine({ priceSampleCount: 51, priceWindowStart: '2026-11-30', priceWindowEnd: '2026-12-03' }),
      'Based on 51 sold listings, Nov 30 to Dec 3',
    );
    assert.equal(
      formatPriceSampleLine({ priceSampleCount: 1, priceWindowStart: '2026-12-01', priceWindowEnd: '2026-12-03' }),
      'Based on 1 sold listing, Dec 1 to Dec 3',
    );
    assert.equal(formatPriceSampleLine({ priceSampleCount: 12 }), 'Based on 12 sold listings');

    for (const absent of [undefined, null, {}, { priceSampleCount: null }, { priceSampleCount: 0 }, { priceSampleCount: -3 }, { priceSampleCount: 1.5 }]) {
      assert.equal(formatPriceSampleLine(absent), null);
    }
  });

  it('renders the sample window line beside the price on GPU detail pages and omits it when count is absent', () => {
    const rtx3090 = GPUS_DATA.find(g => g.id === 'rtx-3090');
    const html3090 = renderGpuDetailHtml(rtx3090);
    assert.ok(
      html3090.includes('<div class="kpi-sub gpu-price-sample">Based on 15 sold listings, May 17 to Dec 2</div>'),
      'RTX 3090 renders provenance line beside price',
    );

    const rtx3080 = GPUS_DATA.find(g => g.id === 'rtx-3080-10gb');
    const html3080 = renderGpuDetailHtml(rtx3080);
    assert.ok(
      html3080.includes('<div class="kpi-sub gpu-price-sample">Based on 51 sold listings, Nov 30 to Dec 3</div>'),
      'RTX 3080 renders short Nov 30 to Dec 3 provenance line',
    );

    const noSampleGpu = { ...rtx3090, priceSampleCount: undefined, priceWindowStart: undefined, priceWindowEnd: undefined };
    const htmlAbsent = renderGpuDetailHtml(noSampleGpu);
    assert.equal(htmlAbsent.includes('gpu-price-sample'), false, 'Absent sample count omits element');
    assert.equal(htmlAbsent.includes('Based on '), false, 'Absent sample count omits copy');
  });
});
