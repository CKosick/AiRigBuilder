import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GPUS_DATA } from '../src/data/gpus.js';
import { getComparisonsForGpu, comparePath } from '../src/data/comparisons.js';
import { shortGpuName } from '../src/routes.js';
import { nearestAlternativeGpus, renderGpuDetailHtml } from '../src/components/gpuDetail.js';

describe('GPU Detail Page Polish', () => {
  it('shortens head-to-head comparison links to "vs <shortGpuName>" form across all GPUs', () => {
    for (const gpu of GPUS_DATA) {
      const pairs = getComparisonsForGpu(gpu.id);
      const html = renderGpuDetailHtml(gpu);
      if (!pairs.length) {
        assert.equal(html.includes('id="gpu-comparisons-title"'), false);
        continue;
      }

      const start = html.indexOf('aria-labelledby="gpu-comparisons-title"');
      const end = html.indexOf('</section>', start);
      const section = html.slice(start, end);

      for (const [a, b] of pairs) {
        const otherId = a === gpu.id ? b : a;
        const other = GPUS_DATA.find(g => g.id === otherId);
        const expectedLabel = `vs ${shortGpuName(other)}`;
        assert.ok(
          section.includes(`<a href="${comparePath(a, b)}">${expectedLabel}</a>`),
          `${gpu.id} renders "${expectedLabel}"`
        );
      }
      assert.equal(
        section.includes(`${gpu.name} vs `),
        false,
        `${gpu.id} does not repeat full GPU name inside Head-to-Head Comparisons`
      );
    }
  });

  it('orders nearestAlternativeGpus by smallest absolute VRAM difference, then smallest used-price difference', () => {
    const sample = [
      { id: 'base', vram: 24, usedStreetPrice: 1000 },
      { id: 'far-vram-cheap', vram: 48, usedStreetPrice: 1000 },
      { id: 'same-vram-far-price', vram: 24, usedStreetPrice: 2500 },
      { id: 'same-vram-near-price', vram: 24, usedStreetPrice: 1100 },
      { id: 'close-vram-exact-price', vram: 16, usedStreetPrice: 1000 },
      { id: 'close-vram-diff-price', vram: 32, usedStreetPrice: 1500 },
      { id: 'extra', vram: 12, usedStreetPrice: 400 }
    ];

    const nearest = nearestAlternativeGpus(sample[0], sample, 5);
    assert.deepEqual(
      nearest.map(g => g.id),
      [
        'same-vram-near-price',   // |24-24|=0, |1100-1000|=100
        'same-vram-far-price',    // |24-24|=0, |2500-1000|=1500
        'close-vram-exact-price', // |16-24|=8, |1000-1000|=0
        'close-vram-diff-price',  // |32-24|=8, |1500-1000|=500
        'extra'                   // |12-24|=12
      ]
    );
  });

  it('cuts "Other Tracked GPUs" to the 5 nearest alternatives plus a see-all link to /tracker on all 19 GPU pages', () => {
    for (const gpu of GPUS_DATA) {
      const html = renderGpuDetailHtml(gpu);
      const start = html.indexOf('aria-labelledby="gpu-others-title"');
      const end = html.indexOf('</section>', start);
      const section = html.slice(start, end);

      const expectedNearest = nearestAlternativeGpus(gpu, GPUS_DATA, 5);
      assert.equal(expectedNearest.length, 5);

      const ulHtml = section.match(/<ul class="gpu-detail-others">[\s\S]*?<\/ul>/)[0];
      const itemHrefs = [...ulHtml.matchAll(/href="\/gpu\/([^"]+)"/g)].map(m => m[1]);
      assert.deepEqual(itemHrefs, expectedNearest.map(g => g.id), `${gpu.id} renders exact 5 nearest GPUs`);
      assert.equal(itemHrefs.includes(gpu.id), false, `${gpu.id} excludes itself`);
      assert.ok(
        section.includes(`<p class="gpu-others-see-all">\n          <a href="/tracker">See all ${GPUS_DATA.length} tracked GPUs →</a>`),
        `${gpu.id} includes See all link to /tracker`
      );
    }
  });
});
