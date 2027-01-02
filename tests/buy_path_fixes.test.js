import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GPUS_DATA } from '../src/data/gpus.js';
import { MODELS_DATA } from '../src/data/models.js';
import { COMPARISON_PAIRS } from '../src/data/comparisons.js';
import { VRAM_BUDGETS } from '../src/data/vramBudgets.js';
import { renderBestGpuHtml } from '../src/components/bestGpu.js';
import { getSuggestedCardsForVramTier, renderVramGuideHtml } from '../src/components/vramGuide.js';
import { renderGpuComparisonHtml } from '../src/components/gpuComparison.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';
import { sendPriceDropNotificationEmail } from '../src/services/alertService.js';
import {
  buildComparisonVerdict,
  DEFAULT_PICK_MIN_SAVINGS,
  DEFAULT_PICK_MAX_SPEED_LOSS_RATIO
} from '../src/utils/comparisonVerdict.js';
import { AFFILIATE_LINK_REL } from '../src/config/affiliates.js';
import { renderAllPages } from '../scripts/prerender.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

function stripScripts(html) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

describe('feat/buy-path-fixes', () => {
  describe('Item 1: Best-GPU pick card buy buttons', () => {
    it('renders eBay active primary, Amazon secondary, and eBay sold sublink on discrete pick cards', () => {
      const html = renderBestGpuHtml('llama-3.3-70b');
      const picksSection = html.slice(html.indexOf('class="best-gpu-picks-grid"'), html.indexOf('class="integrated-system-note"'));

      for (const gpuId of ['tesla-p40', 'rtx-5090']) {
        assert.match(
          picksSection,
          new RegExp(`href="https://www\\.ebay\\.com/sch/[^"]*"[^>]*data-ebay-base-url="([^"]*)"[^>]*data-ebay-custom-id="gpu-${gpuId}"[^>]*rel="${AFFILIATE_LINK_REL}" class="btn-primary" data-click-merchant="eBay" data-click-id="gpu:${gpuId}:ebay-active" data-gpu-id="${gpuId}" data-link-kind="ebay-active">`),
          `discrete pick ${gpuId} has primary active eBay button`
        );
        const activeMatch = picksSection.match(new RegExp(`href="([^"]*)"[^>]*data-click-id="gpu:${gpuId}:ebay-active"`));
        assert.ok(activeMatch, `active eBay link present for ${gpuId}`);
        assert.ok(!activeMatch[1].includes('LH_Sold'), `active eBay link for ${gpuId} omits LH_Sold`);
        assert.ok(activeMatch[1].includes('campid='), `active eBay link for ${gpuId} keeps EPN campid`);

        assert.ok(
          picksSection.includes(`rel="${AFFILIATE_LINK_REL}" class="btn-secondary" data-click-merchant="Amazon" data-click-id="gpu:${gpuId}:amazon" data-gpu-id="${gpuId}" data-link-kind="amazon"`),
          `discrete pick ${gpuId} has secondary Amazon button`
        );

        const soldMatch = picksSection.match(new RegExp(`href="([^"]*)"[^>]*data-click-id="gpu:${gpuId}:ebay-sold"[^>]*data-link-kind="ebay-sold">See recent sold prices</a>`));
        assert.ok(soldMatch, `secondary sold link present for ${gpuId}`);
        assert.ok(soldMatch[1].includes('LH_Sold=1'), `secondary sold link for ${gpuId} keeps LH_Sold=1`);
        assert.ok(soldMatch[1].includes('campid='), `secondary sold link for ${gpuId} keeps EPN campid`);
      }
    });

    it('renders eBay/Amazon/sold buy buttons on tracked unified pick cards and omits them on untracked M5 Ultra tiers', () => {
      for (const [modelId, systemId] of [
        ['gpt-oss-120b', 'strix-halo-128gb'],
        ['command-r-plus', 'mac-studio-m2-ultra']
      ]) {
        const html = renderBestGpuHtml(modelId);
        const unifiedStart = html.indexOf('pick-unified');
        assert.ok(unifiedStart >= 0, `${modelId} renders unified pick card`);
        const unifiedCard = html.slice(unifiedStart, html.indexOf('</section>', unifiedStart));
        assert.ok(unifiedCard.includes(`data-click-id="gpu:${systemId}:ebay-active"`), `${modelId} unified card has eBay active button`);
        assert.ok(unifiedCard.includes(`data-click-id="gpu:${systemId}:amazon"`), `${modelId} unified card has Amazon button`);
        assert.ok(unifiedCard.includes(`data-click-id="gpu:${systemId}:ebay-sold"`), `${modelId} unified card has sold sublink`);
        assert.ok(unifiedCard.includes('View ' + MODELS_DATA.find(m => m.id === modelId).name + ' Build Sheet'), `${modelId} unified card keeps build sheet link`);
      }

      const glmHtml = renderBestGpuHtml('glm-5.3');
      const glmPicks = glmHtml.slice(glmHtml.indexOf('class="best-gpu-picks-grid"'), glmHtml.indexOf('class="compare-card"'));
      assert.ok(!glmPicks.includes('Buy used on eBay'), 'untracked M5 Ultra tier has no eBay button');
      assert.ok(!glmPicks.includes('Buy on Amazon'), 'untracked M5 Ultra tier has no Amazon button');
      assert.ok(!glmPicks.includes('See recent sold prices'), 'untracked M5 Ultra tier has no sold sublink');
    });
  });

  describe('Item 2: Comma formatting for usedPriceLow and usedPriceHigh', () => {
    it('leaves zero unformatted 4+ digit dollar ranges across every prerendered page', () => {
      const pages = renderAllPages(TEMPLATE);
      const unformattedRangeRe = /\$\d{4,}\s*[–-]\s*\$|\$\d[\d,]*\s*[–-]\s*\$\d{4,}/;
      for (const { route, html } of pages) {
        const visible = stripScripts(html);
        const bad = visible.match(unformattedRangeRe);
        assert.equal(bad, null, `${route.path} contains unformatted range: ${bad?.[0]}`);
      }

      const a5000 = stripScripts(pages.find(p => p.route.path === '/gpu/rtx-a5000').html);
      assert.ok(a5000.includes('$2,000–$2,350'), 'A5000 detail page formats range with commas');
      assert.ok(!a5000.includes('$2000'), 'A5000 detail page never renders $2000');

      const cmp = renderGpuComparisonHtml('rtx-a5000', 'rtx-3090');
      assert.ok(cmp.includes('$2,000–$2,350'), 'comparison table formats range with commas');
      assert.ok(!cmp.includes('$2000'), 'comparison table never renders $2000');

      const tracker = renderPriceTrackerHtml();
      assert.ok(tracker.includes('Range: $2,000 - $2,350'), 'tracker formats range with commas');
      assert.ok(!tracker.includes('$2000 - $2350'), 'tracker never renders unformatted A5000 range');
    });

    it('formats usedPriceLow and usedPriceHigh with commas in price-drop alert email HTML', async () => {
      const prevEnv = { NODE_ENV: process.env.NODE_ENV, RESEND_API_KEY: process.env.RESEND_API_KEY };
      const prevFetch = globalThis.fetch;
      let capturedHtml = '';
      process.env.NODE_ENV = 'production';
      process.env.RESEND_API_KEY = 're_test_key';
      globalThis.fetch = async (_url, init) => {
        capturedHtml = JSON.parse(init.body).html;
        return { ok: true, status: 200, json: async () => ({ id: 'mail_1' }) };
      };
      try {
        const a5000 = GPUS_DATA.find(g => g.id === 'rtx-a5000');
        await sendPriceDropNotificationEmail(
          { email: 'test@example.com', gpuName: a5000.name, targetPrice: 2000, unsubscribeToken: 'tok-1' },
          a5000,
          'https://airigbuilder.com'
        );
        assert.ok(capturedHtml.includes('$2,000 - $2,350'), 'email formats A5000 range with commas');
        assert.ok(!capturedHtml.includes('$2000 - $2350'), 'email does not omit commas');
      } finally {
        globalThis.fetch = prevFetch;
        if (prevEnv.NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv.NODE_ENV;
        if (prevEnv.RESEND_API_KEY === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = prevEnv.RESEND_API_KEY;
      }
    });
  });

  describe('Item 3: VRAM guide page suggested cards and buy links', () => {
    it('selects up to 3 tracked cards cheapest-first across all 7 VRAM tiers', () => {
      const expectedCounts = { 12: 1, 16: 3, 24: 3, 32: 2, 48: 3, 96: 2, 192: 1 };
      for (const gb of VRAM_BUDGETS) {
        const cards = getSuggestedCardsForVramTier(gb, 3);
        assert.equal(cards.length, expectedCounts[gb], `${gb}GB suggested card count`);
        for (let i = 1; i < cards.length; i++) {
          assert.ok(
            cards[i].totalPrice >= cards[i - 1].totalPrice,
            `${gb}GB cards sorted cheapest first (${cards[i - 1].totalPrice} <= ${cards[i].totalPrice})`
          );
        }
      }
    });

    it('renders the suggested-cards block near the top with active eBay, Amazon, and sold links', () => {
      for (const gb of VRAM_BUDGETS) {
        const html = renderVramGuideHtml(gb);
        const blockIdx = html.indexOf('class="vram-suggested-section"');
        const tableIdx = html.indexOf('id="vram-models-table-title"');
        assert.ok(blockIdx >= 0 && blockIdx < tableIdx, `${gb}GB suggested cards appear near the top before the models table`);

        const blockHtml = html.slice(blockIdx, html.indexOf('</section>', blockIdx));
        for (const item of getSuggestedCardsForVramTier(gb, 3)) {
          assert.ok(blockHtml.includes(`$${item.totalPrice.toLocaleString('en-US')}`), `${gb}GB shows tracked price for ${item.gpu.id}`);
          assert.ok(blockHtml.includes(`data-click-id="gpu:${item.gpu.id}:ebay-active"`), `${gb}GB has active eBay button for ${item.gpu.id}`);
          assert.ok(blockHtml.includes(`data-click-id="gpu:${item.gpu.id}:amazon"`), `${gb}GB has Amazon button for ${item.gpu.id}`);
          assert.ok(blockHtml.includes(`data-click-id="gpu:${item.gpu.id}:ebay-sold"`), `${gb}GB has sold sublink for ${item.gpu.id}`);
          assert.ok(blockHtml.includes('Buy used on eBay →'), `${gb}GB uses canonical eBay CTA label`);
          assert.ok(blockHtml.includes('See recent sold prices'), `${gb}GB keeps sold sublink label`);
        }
      }
    });
  });

  describe('Item 4: Data-driven comparison verdict line', () => {
    const byId = (id) => GPUS_DATA.find(g => g.id === id);

    it('names RTX 3090 as the default pick over RTX 4090 with data-derived figures', () => {
      const result = buildComparisonVerdict(byId('rtx-3090'), byId('rtx-4090'));
      assert.equal(result.defaultPickId, 'rtx-3090');
      assert.match(result.verdict, /^Default pick: RTX 3090 /);
      assert.ok(result.verdict.includes('$860 vs $2,000'));
      assert.ok(result.verdict.includes('37 of 70'));
      assert.ok(result.verdict.includes('57%'));
      assert.ok(result.verdict.includes('8%'));
    });

    it('names RTX 3090 as default pick over RTX A5000 (cheaper and faster)', () => {
      const result = buildComparisonVerdict(byId('rtx-a5000'), byId('rtx-3090'));
      assert.equal(result.defaultPickId, 'rtx-3090');
      assert.match(result.verdict, /^Default pick: RTX 3090 /);
      assert.match(result.verdict, /faster on shared models/);
    });

    it('emits factual tradeoffs without recommendation words when speed or model fit diverges', () => {
      for (const [idA, idB] of [['tesla-p40', 'rtx-3090'], ['rtx-3090', 'rtx-5090'], ['rtx-3080-10gb', 'rtx-4060-ti-16gb']]) {
        const result = buildComparisonVerdict(byId(idA), byId(idB));
        assert.equal(result.defaultPickId, null, `${idA} vs ${idB} must not declare a default pick`);
        assert.match(result.verdict, /^Tradeoff:/);
        assert.doesNotMatch(result.verdict, /\b(Default pick|buy|recommend|winner)\b/i);
      }
    });

    it('enforces the exact 25% savings, 15% speed loss, and model-fit boundary rules', () => {
      const base = byId('rtx-3090');
      const models = MODELS_DATA;
      // 24% cheaper -> tradeoff; 25% cheaper -> default pick
      const gpu24 = { ...base, id: 'gpu-24', name: 'NVIDIA Test 24', usedStreetPrice: 760 };
      const gpuRef = { ...base, id: 'gpu-ref', name: 'NVIDIA Test Ref', usedStreetPrice: 1000 };
      assert.equal(DEFAULT_PICK_MIN_SAVINGS, 0.25);
      assert.equal(DEFAULT_PICK_MAX_SPEED_LOSS_RATIO, 1.15);
      assert.equal(buildComparisonVerdict(gpu24, gpuRef, models).defaultPickId, null);

      const gpu25 = { ...base, id: 'gpu-25', name: 'NVIDIA Test 25', usedStreetPrice: 750 };
      assert.equal(buildComparisonVerdict(gpu25, gpuRef, models).defaultPickId, 'gpu-25');

      // 16% slower (ratio 1.16) -> tradeoff; 14% slower (ratio 1.14) -> default pick
      const gpuFast = { ...base, id: 'gpu-fast', name: 'NVIDIA Test Fast', usedStreetPrice: 1000, bandwidth: 1160 };
      const gpuCheap = { ...base, id: 'gpu-cheap', name: 'NVIDIA Test Cheap', usedStreetPrice: 600, bandwidth: 1000 };
      assert.equal(buildComparisonVerdict(gpuCheap, gpuFast, models).defaultPickId, null);

      const gpuFast14 = { ...base, id: 'gpu-fast-14', name: 'NVIDIA Test Fast 14', usedStreetPrice: 1000, bandwidth: 1140 };
      assert.equal(buildComparisonVerdict(gpuCheap, gpuFast14, models).defaultPickId, 'gpu-cheap');

      // Cheaper card runs fewer models -> tradeoff even with equal speed
      const gpuSmall = { ...base, id: 'gpu-small', name: 'NVIDIA Test Small', vram: 16, usedStreetPrice: 500 };
      assert.equal(buildComparisonVerdict(gpuSmall, gpuRef, models).defaultPickId, null);
    });

    it('renders the verdict banner near the top of every comparison page before the specs table', () => {
      for (const [a, b] of COMPARISON_PAIRS) {
        const html = renderGpuComparisonHtml(a, b);
        const bannerIdx = html.indexOf('class="compare-verdict-banner');
        const specsIdx = html.indexOf('id="compare-specs-title"');
        assert.ok(bannerIdx >= 0 && bannerIdx < specsIdx, `${a}-vs-${b} renders verdict before specs`);
      }
    });
  });
});
