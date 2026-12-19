import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { FileClickStore, RedisClickStore, getClickStore, formatCounterKey } from '../src/services/clickStore.js';
import { createClickHandler, validateClickPayload } from '../api/click.js';
import { buildClickPayload, initOutboundClickTracking } from '../src/utils/clickTracker.js';
import { renderModelPickerHtml } from '../src/components/modelPicker.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';
import { renderBestGpuHtml } from '../src/components/bestGpu.js';
import { renderGpuComparisonHtml } from '../src/components/gpuComparison.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';
import { renderBreakEvenHtml } from '../src/components/breakEvenCalc.js';
import { AFFILIATE_LINK_REL, RUNPOD_REFERRAL_URL, VAST_REFERRAL_URL } from '../src/config/affiliates.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import { MODELS_DATA } from '../src/data/models.js';

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      this.ended = true;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    }
  };
}

describe('First-Party Outbound Click Tracking', () => {
  let tmpDir;
  let storeFile;
  let store;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airig-clicks-'));
    storeFile = path.join(tmpDir, 'clicks.json');
    store = new FileClickStore(storeFile);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('Payload validation (validateClickPayload)', () => {
    it('accepts valid build and GPU click payloads', () => {
      const buildRes = validateClickPayload({
        path: '/builds/llama-3.3-70b',
        merchant: 'Amazon',
        linkId: 'build:llama-3.3-70b:tier-budget-used:AMD Ryzen 7 5700X (8C / 16T)'
      });
      assert.equal(buildRes.valid, true);

      const gpuRes = validateClickPayload({
        path: '/gpu/rtx-3090',
        merchant: 'eBay Sold',
        linkId: 'gpu:rtx-3090:ebay-sold'
      });
      assert.equal(gpuRes.valid, true);

      const gpuAmazonRes = validateClickPayload({
        path: '/gpu/rtx-3090',
        merchant: 'Amazon',
        linkId: 'gpu:rtx-3090:amazon'
      });
      assert.equal(gpuAmazonRes.valid, true);

      assert.equal(
        validateClickPayload({
          path: '/builds/llama-3.3-70b',
          merchant: 'RunPod',
          linkId: 'runpod-dual-3090'
        }).valid,
        true
      );
      assert.equal(
        validateClickPayload({
          path: '/builds/llama-3.3-70b',
          merchant: 'Vast',
          linkId: 'vast-single-4090'
        }).valid,
        true
      );
      assert.equal(
        validateClickPayload({
          path: '/calculator',
          merchant: 'RunPod',
          linkId: 'calculator-runpod'
        }).valid,
        true
      );
      assert.equal(
        validateClickPayload({
          path: '/calculator',
          merchant: 'Vast',
          linkId: 'calculator-vast'
        }).valid,
        true
      );
    });

    it('rejects missing fields, unexpected fields, unknown merchants, and overlong strings', () => {
      assert.equal(validateClickPayload(null).valid, false);
      assert.equal(validateClickPayload('not-json').valid, false);
      assert.equal(validateClickPayload({}).valid, false);

      // Unexpected field (e.g. IP or userAgent)
      const withExtra = validateClickPayload({
        path: '/',
        merchant: 'Amazon',
        linkId: 'build:llama-3.3-70b:tier-budget-used:CPU',
        ip: '1.2.3.4'
      });
      assert.equal(withExtra.valid, false);
      assert.match(withExtra.error, /Unexpected or missing fields/);

      // Unknown merchant
      const badMerchant = validateClickPayload({
        path: '/',
        merchant: 'Newegg',
        linkId: 'build:llama-3.3-70b:tier-budget-used:CPU'
      });
      assert.equal(badMerchant.valid, false);

      // Bad path (must start with /)
      const badPath = validateClickPayload({
        path: 'https://evil.example/',
        merchant: 'Amazon',
        linkId: 'build:llama-3.3-70b:tier-budget-used:CPU'
      });
      assert.equal(badPath.valid, false);

      // Bad linkId prefix
      const badLinkId = validateClickPayload({
        path: '/',
        merchant: 'Amazon',
        linkId: 'other:something'
      });
      assert.equal(badLinkId.valid, false);

      // Pipe delimiter in linkId is rejected so counter keys cannot be forged
      const pipeInLinkId = validateClickPayload({
        path: '/',
        merchant: 'Amazon',
        linkId: 'build:llama|injected'
      });
      assert.equal(pipeInLinkId.valid, false);

      // Overlong linkId
      const overlong = validateClickPayload({
        path: '/',
        merchant: 'Amazon',
        linkId: 'build:' + 'a'.repeat(250)
      });
      assert.equal(overlong.valid, false);
    });
  });

  describe('POST /api/click & GET /api/click handler', () => {
    it('rejects bad POST payloads with 400 and does not write to the store', async () => {
      const handler = createClickHandler({
        store,
        now: () => new Date('2026-10-29T12:00:00Z')
      });

      const badPayloads = [
        null,
        '{bad json',
        { path: '/', merchant: 'UnknownMerchant', linkId: 'build:m:t:p' },
        { path: '/', merchant: 'Amazon', linkId: 'build:m:t:p', userAgent: 'Mozilla/5.0' },
        { path: 'no-slash', merchant: 'Amazon', linkId: 'build:m:t:p' },
        { path: '/', merchant: 'Amazon', linkId: '' }
      ];

      for (const body of badPayloads) {
        const res = createMockRes();
        await handler({ method: 'POST', body }, res);
        assert.equal(res.statusCode, 400);
      }

      const raw = await store.all();
      assert.deepEqual(raw.counts, {});
    });

    it('increments a single counter per (day, linkId, merchant), stores no personal data, and returns 204', async () => {
      const handler = createClickHandler({
        store,
        now: () => new Date('2026-10-29T15:30:00Z')
      });

      const payload = {
        path: '/builds/llama-3.3-70b',
        merchant: 'Amazon',
        linkId: 'build:llama-3.3-70b:tier-budget-used:AMD Ryzen 7 5700X (8C / 16T)'
      };

      const res1 = createMockRes();
      await handler(
        {
          method: 'POST',
          // sendBeacon sends a string body when given JSON.stringify(...)
          body: JSON.stringify(payload),
          headers: {
            'x-forwarded-for': '203.0.113.99',
            'user-agent': 'SecretBrowser/1.0'
          }
        },
        res1
      );
      assert.equal(res1.statusCode, 204);
      assert.equal(res1.ended, true);

      const res2 = createMockRes();
      await handler({ method: 'POST', body: payload }, res2);
      assert.equal(res2.statusCode, 204);

      const raw = await store.all();
      const expectedKey = '2026-10-29|build:llama-3.3-70b:tier-budget-used:AMD Ryzen 7 5700X (8C / 16T)|Amazon';
      assert.deepEqual(raw.counts, { [expectedKey]: 2 });

      // Inspect raw file on disk to guarantee no IP, no UA, and no full timestamp are stored
      const diskText = fs.readFileSync(storeFile, 'utf-8');
      assert.ok(!diskText.includes('203.0.113.99'), 'No IP stored');
      assert.ok(!diskText.includes('SecretBrowser'), 'No UA stored');
      assert.ok(!diskText.includes('15:30:00'), 'No full timestamp stored');
    });

    it('returns 404 on GET /api/click without key, with wrong key, or when CLICK_STATS_KEY is unset', async () => {
      const unsetHandler = createClickHandler({
        store,
        env: {}
      });
      const resUnset = createMockRes();
      await unsetHandler({ method: 'GET', query: { key: 'anything' } }, resUnset);
      assert.equal(resUnset.statusCode, 404);

      const handler = createClickHandler({
        store,
        env: { CLICK_STATS_KEY: 'secret-stats-key-123' }
      });

      const resMissing = createMockRes();
      await handler({ method: 'GET', query: {} }, resMissing);
      assert.equal(resMissing.statusCode, 404);

      const resWrong = createMockRes();
      await handler({ method: 'GET', query: { key: 'wrong-key' } }, resWrong);
      assert.equal(resWrong.statusCode, 404);
    });

    it('returns 200 with JSON counters on GET /api/click when ?key= matches CLICK_STATS_KEY', async () => {
      const handler = createClickHandler({
        store,
        now: () => new Date('2026-10-29T18:00:00Z'),
        env: { CLICK_STATS_KEY: 'secret-stats-key-123' }
      });

      await handler(
        {
          method: 'POST',
          body: {
            path: '/gpu/rtx-3090',
            merchant: 'eBay Sold',
            linkId: 'gpu:rtx-3090:ebay-sold'
          }
        },
        createMockRes()
      );

      const resOk = createMockRes();
      await handler({ method: 'GET', query: { key: 'secret-stats-key-123' } }, resOk);
      assert.equal(resOk.statusCode, 200);
      assert.deepEqual(resOk.body.counts, {
        '2026-10-29|gpu:rtx-3090:ebay-sold|eBay Sold': 1
      });
      assert.deepEqual(resOk.body.entries, [
        {
          day: '2026-10-29',
          linkId: 'gpu:rtx-3090:ebay-sold',
          merchant: 'eBay Sold',
          count: 1
        }
      ]);
    });

    it('supports Upstash Redis via HINCRBY and HGETALL in production', async () => {
      const hash = {};
      const redisStore = new RedisClickStore(
        'https://fake-upstash.example.com',
        'fake-token',
        async (_url, opts) => {
          const cmd = JSON.parse(opts.body);
          if (cmd[0] === 'HINCRBY') {
            const [, , field, delta] = cmd;
            hash[field] = (hash[field] || 0) + Number(delta);
            return { ok: true, status: 200, json: async () => ({ result: hash[field] }) };
          }
          if (cmd[0] === 'HGETALL') {
            const flat = [];
            for (const [k, v] of Object.entries(hash)) flat.push(k, String(v));
            return { ok: true, status: 200, json: async () => ({ result: flat }) };
          }
          throw new Error(`Unexpected command ${cmd[0]}`);
        }
      );

      await redisStore.increment('2026-10-29', 'gpu:rtx-3090:ebay-sold', 'eBay Sold');
      await redisStore.increment('2026-10-29', 'gpu:rtx-3090:ebay-sold', 'eBay Sold');
      const key = formatCounterKey('2026-10-29', 'gpu:rtx-3090:ebay-sold', 'eBay Sold');
      assert.deepEqual((await redisStore.all()).counts, { [key]: 2 });

      // getClickStore selects Redis when credentials are provided
      const selected = getClickStore({ env: { KV_REST_API_URL: 'https://u.example.com', KV_REST_API_TOKEN: 'tok' } });
      assert.ok(selected instanceof RedisClickStore);
    });
  });

  describe('Client-side delegated listener & component markup', () => {
    it('renders data-click-merchant, data-click-id, and EPN customid on build and GPU merchant links', () => {
      const pickerHtml = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b', activeTierId: 'tier-budget-used' });
      assert.match(pickerHtml, /data-click-merchant="eBay Sold"/);
      assert.match(pickerHtml, /data-click-id="build:llama-3\.3-70b:tier-budget-used:2x NVIDIA GeForce RTX 3090 24GB"/);
      assert.match(pickerHtml, /customid=build-llama-3\.3-70b-tier-budget-used/);

      const gpu = GPUS_DATA.find(g => g.id === 'rtx-3090');
      const gpuHtml = renderGpuDetailHtml(gpu);
      assert.match(gpuHtml, /data-click-merchant="eBay"/);
      assert.match(gpuHtml, /data-click-id="gpu:rtx-3090:ebay-active"/);
      assert.match(gpuHtml, /data-click-merchant="eBay Sold"/);
      assert.match(gpuHtml, /data-click-id="gpu:rtx-3090:ebay-sold"/);
      assert.match(gpuHtml, /customid=gpu-rtx-3090/);

      const trackerHtml = renderPriceTrackerHtml();
      assert.match(trackerHtml, /id="modal-ebay-link"[^>]*data-click-merchant="eBay"[^>]*data-link-kind="ebay-active"/);
      assert.match(trackerHtml, /id="modal-ebay-sold-link"[^>]*data-click-merchant="eBay Sold"[^>]*data-link-kind="ebay-sold"/);
      assert.match(gpuHtml, /data-click-merchant="Amazon"/);
      assert.match(gpuHtml, /data-click-id="gpu:rtx-3090:amazon"/);
      assert.match(gpuHtml, /tag=airigbuilder-20/);
      assert.match(trackerHtml, /id="modal-amazon-link"[^>]*data-click-merchant="Amazon"/);

      const calcHtml = renderBreakEvenHtml();
      assert.ok(
        calcHtml.includes(
          `<a href="${RUNPOD_REFERRAL_URL}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary btn-text-sm" data-click-merchant="RunPod" data-click-id="calculator-runpod">Rent on RunPod</a>`
        )
      );
      assert.ok(
        calcHtml.includes(
          `<a href="${VAST_REFERRAL_URL}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary btn-text-sm" data-click-merchant="Vast" data-click-id="calculator-vast">Rent on Vast.ai</a>`
        )
      );

      // Cloud Alternative badge referral links: single-provider and dual-provider models
      const badgeSlice = (modelId) => {
        const html = renderModelPickerHtml({ activeModelId: modelId });
        return html.slice(html.indexOf('Cloud Alternative'), html.indexOf('class="quant-options"'));
      };

      const llamaBadge = badgeSlice('llama-3.3-70b');
      assert.ok(
        llamaBadge.includes(
          `<a href="${RUNPOD_REFERRAL_URL}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary btn-text-sm" data-click-merchant="RunPod" data-click-id="runpod-dual-3090">Rent on RunPod</a>`
        )
      );
      assert.ok(!llamaBadge.includes('Rent on Vast.ai'));

      const r1FullBadge = badgeSlice('deepseek-r1-full');
      assert.ok(
        r1FullBadge.includes(
          `<a href="${VAST_REFERRAL_URL}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary btn-text-sm" data-click-merchant="Vast" data-click-id="vast-8x-h100">Rent on Vast.ai</a>`
        )
      );
      assert.ok(!r1FullBadge.includes('Rent on RunPod'));

      const gpt20Badge = badgeSlice('gpt-oss-20b');
      assert.ok(
        gpt20Badge.includes(
          `<a href="${RUNPOD_REFERRAL_URL}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary btn-text-sm" data-click-merchant="RunPod" data-click-id="runpod-single-3090">Rent on RunPod</a>`
        )
      );
      assert.ok(
        gpt20Badge.includes(
          `<a href="${VAST_REFERRAL_URL}" target="_blank" rel="${AFFILIATE_LINK_REL}" class="btn-secondary btn-text-sm" data-click-merchant="Vast" data-click-id="vast-single-3090">Rent on Vast.ai</a>`
        )
      );

      // Every model's badge link(s) pass validateClickPayload
      for (const model of MODELS_DATA) {
        const badge = badgeSlice(model.id);
        const matches = [...badge.matchAll(/<a href="([^"]+)"[^>]*rel="([^"]+)"[^>]*data-click-merchant="([^"]+)" data-click-id="([^"]+)">/g)];
        assert.ok(matches.length >= 1, `${model.id} renders at least one Cloud Alternative link`);
        for (const [, , rel, merchant, linkId] of matches) {
          assert.equal(rel, AFFILIATE_LINK_REL);
          assert.equal(validateClickPayload({ path: `/builds/${model.id}`, merchant, linkId }).valid, true);
        }
      }

      // Best-GPU discrete pick card Amazon actions carry rel + valid click payload
      const bestGpuHtml = renderBestGpuHtml('llama-3.3-70b');
      const bestGpuAmazonMatches = [...bestGpuHtml.matchAll(/<a href="([^"]+)"[^>]*rel="([^"]+)"[^>]*data-click-merchant="([^"]+)" data-click-id="([^"]+)"[^>]*data-link-kind="amazon">/g)];
      assert.equal(bestGpuAmazonMatches.length, 2, 'llama-3.3-70b has 2 discrete pick cards with Amazon buy actions');
      for (const [tagHtml, href, rel, merchant, linkId] of bestGpuAmazonMatches) {
        assert.ok(href.includes('tag=airigbuilder-20'), `expected Amazon tag in ${tagHtml}`);
        assert.equal(rel, AFFILIATE_LINK_REL);
        assert.equal(merchant, 'Amazon');
        assert.equal(validateClickPayload({ path: '/best-gpu/llama-3.3-70b', merchant, linkId }).valid, true);
      }

      // Compare page Check Prices actions match gpuDetail click tracking
      const compareHtml = renderGpuComparisonHtml('rtx-3090', 'rtx-4090');
      const compareActionMatches = [...compareHtml.matchAll(/<a href="([^"]+)"[^>]*rel="([^"]+)"[^>]*data-click-merchant="([^"]+)" data-click-id="([^"]+)" data-gpu-id="([^"]+)" data-link-kind="([^"]+)">/g)];
      assert.equal(compareActionMatches.length, 6, 'rtx-3090 vs rtx-4090 renders 6 actions (eBay active + Amazon + eBay Sold per GPU)');
      for (const [, href, rel, merchant, linkId, gpuId, linkKind] of compareActionMatches) {
        assert.equal(rel, AFFILIATE_LINK_REL);
        if (linkKind === 'ebay-active') {
          assert.equal(merchant, 'eBay');
          assert.equal(linkId, `gpu:${gpuId}:ebay-active`);
          assert.ok(href.includes('campid=5339219563') && href.includes(`customid=gpu-${gpuId}`));
          assert.equal(href.includes('LH_Sold'), false);
        } else if (linkKind === 'ebay-sold') {
          assert.equal(merchant, 'eBay Sold');
          assert.equal(linkId, `gpu:${gpuId}:ebay-sold`);
          assert.ok(href.includes('campid=5339219563') && href.includes(`customid=gpu-${gpuId}`));
          assert.ok(href.includes('LH_Sold=1'));
        } else {
          assert.equal(linkKind, 'amazon');
          assert.equal(merchant, 'Amazon');
          assert.equal(linkId, `gpu:${gpuId}:amazon`);
          assert.ok(href.includes('tag=airigbuilder-20'));
        }
        assert.equal(validateClickPayload({ path: '/compare/rtx-3090-vs-rtx-4090', merchant, linkId }).valid, true);
      }
    });

    it('fires navigator.sendBeacon("/api/click", ...) on sponsored link click without blocking navigation', () => {
      let listener = null;
      const root = {
        addEventListener(type, fn) {
          if (type === 'click') listener = fn;
        },
        removeEventListener() {}
      };

      const beacons = [];
      initOutboundClickTracking(root, {
        getPath: () => '/builds/llama-3.3-70b',
        sendBeacon: (url, body) => {
          beacons.push({ url, body: JSON.parse(body) });
          return true;
        }
      });

      assert.equal(typeof listener, 'function');

      const fakeAnchor = {
        getAttribute(name) {
          const attrs = {
            href: 'https://www.amazon.com/dp/B09VCHQHZ6?tag=airigbuilder-20',
            rel: 'sponsored noopener noreferrer',
            'data-click-merchant': 'Amazon',
            'data-click-id': 'build:llama-3.3-70b:tier-budget-used:AMD Ryzen 7 5700X (8C / 16T)'
          };
          return attrs[name] ?? null;
        }
      };

      let defaultPrevented = false;
      listener({
        button: 0,
        target: {
          closest(selector) {
            return selector === 'a[rel~="sponsored"]' ? fakeAnchor : null;
          }
        },
        preventDefault() {
          defaultPrevented = true;
        }
      });

      assert.equal(defaultPrevented, false, 'Click tracker must never block or delay navigation');
      assert.equal(beacons.length, 1);
      assert.equal(beacons[0].url, '/api/click');
      assert.deepEqual(beacons[0].body, {
        path: '/builds/llama-3.3-70b',
        merchant: 'Amazon',
        linkId: 'build:llama-3.3-70b:tier-budget-used:AMD Ryzen 7 5700X (8C / 16T)'
      });
    });

    it('buildClickPayload returns null for placeholder (#) links', () => {
      const placeholderAnchor = {
        getAttribute(name) {
          return name === 'href' ? '#' : 'eBay Sold';
        }
      };
      assert.equal(buildClickPayload(placeholderAnchor, '/tracker'), null);
    });
  });
});
