import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GPUS_DATA } from '../src/data/gpus.js';
import { MODELS_DATA } from '../src/data/models.js';
import { VRAM_BUDGETS, getVramBudgetSpec, getVramBudgetsForGpu, vramPath } from '../src/data/vramBudgets.js';
import { evaluateVramBudget, renderVramGuideHtml } from '../src/components/vramGuide.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';
import { tierFit, RUNTIME_OVERHEAD_GB, MIN_CONTEXT_K } from '../src/utils/tierFit.js';
import { estimateSpeedToks } from '../src/utils/speedEstimate.js';
import { parseRoute, buildPath, gpuPath } from '../src/routes.js';
import { renderPage } from '../scripts/prerender.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const template = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

describe('What Can I Run (/vram/:gb) pages', () => {
  it('covers the exact existing VRAM budget set [12, 16, 24, 32, 48, 96, 192]', () => {
    assert.deepEqual(VRAM_BUDGETS, [12, 16, 24, 32, 48, 96, 192]);
    for (const gb of VRAM_BUDGETS) {
      const route = parseRoute(vramPath(gb));
      assert.ok(route, `route for ${gb}GB should resolve`);
      assert.equal(route.view, 'vram');
      assert.equal(route.vramGb, gb);
    }
  });

  it('grounds each VRAM budget on a tracked GPUS_DATA card and computes largest fitting quant + speed via tierFit and speedEstimate', () => {
    for (const gb of VRAM_BUDGETS) {
      const spec = getVramBudgetSpec(gb);
      assert.ok(spec, `spec exists for ${gb}GB`);
      const gpu = GPUS_DATA.find(g => g.id === spec.gpuId);
      assert.ok(gpu, `reference card ${spec.gpuId} exists in GPUS_DATA`);
      assert.equal(gpu.vram * spec.cardCount, gb, `${gb}GB equals ${spec.cardCount}x ${gpu.vram}GB`);

      const evalResult = evaluateVramBudget(gb);
      assert.ok(evalResult && evalResult.models.length > 0, `${gb}GB has fitting models`);

      const usable = gb - RUNTIME_OVERHEAD_GB;
      const expectedModels = [];
      for (const m of MODELS_DATA) {
        const fit = tierFit(m, { memoryGb: gb }, { contextK: MIN_CONTEXT_K, kvScale: 1 });
        if (fit.status !== 'none') expectedModels.push({ model: m, fit });
      }
      assert.equal(evalResult.models.length, expectedModels.length, `${gb}GB count matches tierFit`);

      for (const row of evalResult.models) {
        const perK = (row.model.contextCostPer8k || 0) / 8;
        const expectedLargest = [...row.model.quants]
          .sort((a, b) => b.vram - a.vram)
          .find(q => q.vram + perK * MIN_CONTEXT_K <= usable);
        assert.ok(expectedLargest, `${row.model.id} should have a fitting quant`);
        assert.equal(row.largestQuant.name, expectedLargest.name, `${gb}GB ${row.model.id} must use largest fitting quant`);

        const expectedSpeed = estimateSpeedToks(row.model, expectedLargest, gpu.bandwidth);
        assert.deepEqual(row.speed, expectedSpeed, `${gb}GB ${row.model.id} speed must come from estimateSpeedToks`);
        assert.equal(row.speedStr, `~${expectedSpeed.low}-${expectedSpeed.high} tok/s`);
      }

      for (let i = 1; i < evalResult.models.length; i++) {
        const prev = evalResult.models[i - 1];
        const curr = evalResult.models[i];
        const prevHi = prev.speed?.high || 0;
        const currHi = curr.speed?.high || 0;
        assert.ok(
          prevHi > currHi || (prevHi === currHi && (prev.speed?.low || 0) >= (curr.speed?.low || 0)),
          `${gb}GB table must be sorted descending by speed (${prev.model.id} ${prev.speedStr} vs ${curr.model.id} ${curr.speedStr})`
        );
      }
    }
  });

  it('links to model build sheets and reference GPU page, states bandwidth-bound estimate basis, and includes honesty notes for 48 GB and 192 GB', () => {
    for (const gb of VRAM_BUDGETS) {
      const html = renderVramGuideHtml(gb);
      const evalResult = evaluateVramBudget(gb);
      assert.ok(html.includes(`<h1>`) || html.includes(`<h1 id="vram-guide-title">What Can I Run on ${gb}GB VRAM?</h1>`));
      assert.ok(html.includes(`href="${gpuPath(evalResult.gpu.id)}"`), `${gb}GB links to reference GPU ${evalResult.gpu.id}`);
      assert.match(html, /bandwidth-bound estimates/i, `${gb}GB states bandwidth-bound estimate basis`);
      assert.match(html, /not hardware benchmarks/i, `${gb}GB clarifies not hardware benchmarks`);

      for (const row of evalResult.models.slice(0, 5)) {
        assert.ok(html.includes(`href="${buildPath(row.model.id)}"`), `${gb}GB links to ${row.model.id} build sheet`);
      }
    }

    const html48 = renderVramGuideHtml(48);
    assert.ok(html48.includes('Hardware Grounding Note:'), '48GB carries explicit honesty note');
    assert.ok(html48.includes('No single 48 GB discrete GPU is currently tracked'), '48GB explains dual-3090 grounding');

    const html192 = renderVramGuideHtml(192);
    assert.ok(html192.includes('Hardware Grounding Note:'), '192GB carries explicit honesty note');
    assert.ok(html192.includes('No single 192 GB GPU or tracked 192 GB system is currently in the GPU price tracker'), '192GB explains dual-RTX-PRO-6000 grounding');
  });

  it('emits WebPage and BreadcrumbList JSON-LD only on all /vram/:gb pages', () => {
    for (const gb of VRAM_BUDGETS) {
      const route = parseRoute(vramPath(gb));
      const html = renderPage(template, route);
      const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      assert.ok(match, `${route.path} has JSON-LD`);
      const parsed = JSON.parse(match[1]);
      const types = parsed['@graph'].map(n => n['@type']);
      assert.deepEqual(types, ['WebPage', 'BreadcrumbList'], `${route.path} JSON-LD must be WebPage + BreadcrumbList only`);
    }
  });

  it('links back from tracked GPU detail pages to their corresponding VRAM guide pages', () => {
    const rtx3090 = GPUS_DATA.find(g => g.id === 'rtx-3090');
    const html3090 = renderGpuDetailHtml(rtx3090);
    assert.ok(html3090.includes('href="/vram/24gb"'), 'RTX 3090 detail links to /vram/24gb');
    assert.ok(html3090.includes('href="/vram/48gb"'), 'RTX 3090 detail links to /vram/48gb');

    const blackwell = GPUS_DATA.find(g => g.id === 'rtx-pro-6000-blackwell');
    const htmlBlackwell = renderGpuDetailHtml(blackwell);
    assert.ok(htmlBlackwell.includes('href="/vram/96gb"'), 'RTX PRO 6000 detail links to /vram/96gb');
    assert.ok(htmlBlackwell.includes('href="/vram/192gb"'), 'RTX PRO 6000 detail links to /vram/192gb');

    const rtx3060 = GPUS_DATA.find(g => g.id === 'rtx-3060-12gb');
    assert.ok(renderGpuDetailHtml(rtx3060).includes('href="/vram/12gb"'), 'RTX 3060 12GB links to /vram/12gb');

    const rtx4060Ti = GPUS_DATA.find(g => g.id === 'rtx-4060-ti-16gb');
    assert.ok(renderGpuDetailHtml(rtx4060Ti).includes('href="/vram/16gb"'), 'RTX 4060 Ti 16GB links to /vram/16gb');

    const rtx5090 = GPUS_DATA.find(g => g.id === 'rtx-5090');
    assert.ok(renderGpuDetailHtml(rtx5090).includes('href="/vram/32gb"'), 'RTX 5090 links to /vram/32gb');

    assert.equal(getVramBudgetsForGpu(GPUS_DATA.find(g => g.id === 'rtx-3080-10gb')).length, 0);
  });
});
