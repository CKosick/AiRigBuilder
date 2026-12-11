import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderAllPages } from '../scripts/prerender.js';
import { allRoutes, SITE_URL, gpuPath, buildPath } from '../src/routes.js';
import { BEST_GPU_MODELS, COMPARISON_PAIRS, comparePath } from '../src/data/comparisons.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import { MODELS_DATA } from '../src/data/models.js';
import { evaluateBestGpu } from '../src/components/bestGpu.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const template = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');
const pages = renderAllPages(template);
const byPath = Object.fromEntries(pages.map(p => [p.route.path, p.html]));

function extractJsonLd(html) {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'page must include JSON-LD script block');
  return { raw: match[1], parsed: JSON.parse(match[1]) };
}

function collectKeysAndTypes(node, keys = new Set(), types = new Set()) {
  if (!node || typeof node !== 'object') return { keys, types };
  if (Array.isArray(node)) {
    for (const item of node) collectKeysAndTypes(item, keys, types);
    return { keys, types };
  }
  for (const [k, v] of Object.entries(node)) {
    keys.add(k);
    if (k === '@type') {
      if (Array.isArray(v)) v.forEach(t => types.add(t));
      else types.add(v);
    }
    collectKeysAndTypes(v, keys, types);
  }
  return { keys, types };
}

describe('Best-GPU ItemList JSON-LD', () => {
  it('emits valid ItemList structured data across all 18 best-GPU pages matching ranked fitting GPUs', () => {
    for (const modelId of BEST_GPU_MODELS) {
      const model = MODELS_DATA.find(m => m.id === modelId);
      const { parsed } = extractJsonLd(byPath[`/best-gpu/${modelId}`]);
      const graph = parsed['@graph'];

      assert.ok(graph.some(n => n['@type'] === 'WebPage'), `${modelId} has WebPage`);
      assert.ok(graph.some(n => n['@type'] === 'BreadcrumbList'), `${modelId} has BreadcrumbList`);

      const itemLists = graph.filter(n => n['@type'] === 'ItemList');
      assert.equal(itemLists.length, 1, `${modelId} has exactly one ItemList node`);
      const list = itemLists[0];

      assert.equal(list['@id'], `${SITE_URL}/best-gpu/${modelId}#itemlist`);
      assert.equal(list.name, `Best GPUs for ${model.name}`);
      assert.equal(list.itemListOrder, 'https://schema.org/ItemListOrderAscending');
      assert.ok(Array.isArray(list.itemListElement));
      assert.ok(list.itemListElement.length >= 1, `${modelId} ItemList must be non-empty`);
      assert.equal(list.numberOfItems, list.itemListElement.length);

      const ev = evaluateBestGpu(modelId);
      const fittingRows = ev.gpuRows.filter(r => r.fit.status !== 'none');

      if (fittingRows.length > 0) {
        assert.equal(list.numberOfItems, fittingRows.length, `${modelId} count matches fitting discrete rows`);
        list.itemListElement.forEach((item, idx) => {
          const expected = fittingRows[idx];
          assert.deepEqual(item, {
            '@type': 'ListItem',
            position: idx + 1,
            name: expected.fullName,
            url: `${SITE_URL}${gpuPath(expected.gpu.id)}`
          });
        });
      } else {
        assert.ok(ev.showUnifiedPick && ev.unifiedPick, `${modelId} falls back to unified pick`);
        assert.equal(list.numberOfItems, 1);
        assert.deepEqual(list.itemListElement, [{
          '@type': 'ListItem',
          position: 1,
          name: ev.unifiedPick.fullName,
          url: `${SITE_URL}${buildPath(modelId)}`
        }]);
      }

      const urls = list.itemListElement.map(item => item.url);
      assert.equal(new Set(urls).size, urls.length, `${modelId} ItemList URLs are unique`);
    }
  });

  it('spot-checks discrete-fit ordering and unified-only flagship fallback', () => {
    const llamaList = extractJsonLd(byPath['/best-gpu/llama-3.3-70b']).parsed['@graph'].find(n => n['@type'] === 'ItemList');
    assert.equal(llamaList.numberOfItems, 9);
    assert.deepEqual(llamaList.itemListElement[0], {
      '@type': 'ListItem',
      position: 1,
      name: '2x NVIDIA Tesla P40 24GB',
      url: `${SITE_URL}/gpu/tesla-p40`
    });
    assert.equal(llamaList.itemListElement.at(-1).name, '1x NVIDIA RTX PRO 6000 Blackwell (96GB)');

    const codestralList = extractJsonLd(byPath['/best-gpu/codestral-22b']).parsed['@graph'].find(n => n['@type'] === 'ItemList');
    assert.equal(codestralList.numberOfItems, 15);

    const commandRList = extractJsonLd(byPath['/best-gpu/command-r-plus']).parsed['@graph'].find(n => n['@type'] === 'ItemList');
    assert.equal(commandRList.numberOfItems, 3);

    for (const modelId of ['glm-5.3', 'kimi-k2.7-code', 'mistral-large-4-1t-a52b']) {
      const list = extractJsonLd(byPath[`/best-gpu/${modelId}`]).parsed['@graph'].find(n => n['@type'] === 'ItemList');
      assert.equal(list.numberOfItems, 1, `${modelId} lists only unified pick`);
      assert.equal(list.itemListElement[0].name, 'Apple Mac Studio M5 Ultra (512GB Unified)');
      assert.equal(list.itemListElement[0].url, `${SITE_URL}${buildPath(modelId)}`);
    }
  });

  it('enforces structured data fences: no review, aggregateRating, offerCount, or aiRating', () => {
    const forbiddenKeys = new Set(['review', 'reviews', 'aggregateRating', 'offerCount', 'aiRating']);
    const forbiddenTypes = new Set(['Review', 'AggregateRating']);
    const aiRatings = GPUS_DATA.map(g => g.aiRating).filter(Boolean);

    for (const modelId of BEST_GPU_MODELS) {
      const { raw, parsed } = extractJsonLd(byPath[`/best-gpu/${modelId}`]);
      const { keys, types } = collectKeysAndTypes(parsed);

      for (const k of forbiddenKeys) {
        assert.equal(keys.has(k), false, `${modelId} JSON-LD must not emit property "${k}"`);
      }
      for (const t of forbiddenTypes) {
        assert.equal(types.has(t), false, `${modelId} JSON-LD must not emit @type "${t}"`);
      }
      for (const rating of aiRatings) {
        assert.equal(raw.includes(rating), false, `${modelId} JSON-LD must not emit aiRating string "${rating}"`);
      }
    }
  });

  it('leaves compare pages untouched (WebPage + BreadcrumbList only) and emits ItemList nowhere outside best-gpu', () => {
    for (const [a, b] of COMPARISON_PAIRS) {
      const { parsed } = extractJsonLd(byPath[comparePath(a, b)]);
      const types = parsed['@graph'].map(n => n['@type']);
      assert.deepEqual(types, ['WebPage', 'BreadcrumbList'], `${a}-vs-${b} JSON-LD remains unchanged`);
    }

    for (const route of allRoutes()) {
      if (route.view === 'best-gpu') continue;
      const { parsed } = extractJsonLd(byPath[route.path]);
      const { types } = collectKeysAndTypes(parsed);
      assert.equal(types.has('ItemList'), false, `${route.path} must not emit ItemList`);
    }
  });
});
