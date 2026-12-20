import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as buildsMod from '../src/data/builds.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import {
  CREATORS_TOKEN_URL,
  CREATORS_GET_ITEMS_URL,
  KEEPA_PRODUCT_URL,
  PART_STATUS,
  validateVariantTokens,
  createAmazonCreatorsAdapter,
  createKeepaAdapter,
  createAppleStoreAdapter,
  createGpuPipelineAdapter,
  resolveBundleReading,
  selectAmazonAdapter
} from '../scripts/parts_sources.mjs';
import {
  collectBuildsParts,
  findRegistryGaps,
  diffPartReadings,
  renderPartsReviewMarkdown,
  runPartsDaily
} from '../scripts/parts_daily.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
const jsonRes = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('Daily parts registry & collector architecture (fixture-only)', () => {
  const registry = JSON.parse(read('data/part_sources.json'));
  const buildsParts = collectBuildsParts(buildsMod);

  it('registry covers every priced part in builds.js (BUILDS_DATA + TIER_* templates) with no gaps or stale entries', () => {
    assert.equal(buildsParts.size, 80, 'Expected 80 unique live priced parts after Phase 2 and Run 8 consolidation');
    const { missingFromRegistry, staleInRegistry } = findRegistryGaps(buildsParts, registry);
    assert.deepEqual(missingFromRegistry, [], 'Every builds.js part must have a data/part_sources.json entry');
    assert.deepEqual(staleInRegistry, [], 'No stale entries in data/part_sources.json');

    for (const [name, sitePart] of buildsParts.entries()) {
      const entry = registry.parts[name];
      assert.ok(entry.basis, `${name} must declare a price basis`);
      assert.ok(entry.baseline && typeof entry.baseline.price === 'number', `${name} must record baseline price`);
      if (sitePart.url.includes('amazon.com/dp/')) {
        const dpAsin = sitePart.url.match(/\/dp\/(B0[A-Z0-9]{8})/)?.[1];
        assert.equal(entry.asin, dpAsin, `${name} ASIN matches builds.js URL`);
        assert.ok(entry.expectedTokens, `${name} has expectedTokens variant guard`);
      }
      if (entry.basis === 'bundle_component_sum') {
        assert.ok(Array.isArray(entry.components) && entry.components.length >= 2, `${name} has bundle components`);
      }
      if (entry.basis === 'gpu_pipeline_divergence_only') {
        assert.ok(GPUS_DATA.some(g => g.id === entry.gpuId), `${name} references valid gpus.js ID ${entry.gpuId}`);
      }
    }
  });

  it('validateVariantTokens accepts real kit titles and rejects capacity, DDR gen, wattage, and form factor mismatches', () => {
    const ddr5Entry = registry.parts['G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30'];
    assert.equal(
      validateVariantTokens(
        'G.SKILL Flare X5 Series DDR5 RAM (AMD EXPO) 64GB (2x32GB) Up to 6000MT/s* CL30-40-40-96',
        ddr5Entry.expectedTokens
      ).ok,
      true
    );
    // Capacity mismatch (32GB instead of 64GB)
    assert.equal(
      validateVariantTokens('G.SKILL Flare X5 Series DDR5 RAM 32GB (2x16GB) 6000MT/s', ddr5Entry.expectedTokens).ok,
      false
    );
    // DDR generation mismatch
    assert.equal(
      validateVariantTokens('G.SKILL Flare X DDR4 RAM 64GB (2x32GB) 3200MHz', ddr5Entry.expectedTokens).ok,
      false
    );

    // Wattage mismatch
    const psuEntry = registry.parts['Corsair RM1000x 1000W 80+ Gold (ATX 3.0)'];
    assert.equal(validateVariantTokens('CORSAIR RM1000x ATX 3.1 PCIe 5.1 1000W Power Supply', psuEntry.expectedTokens).ok, true);
    assert.equal(validateVariantTokens('CORSAIR RM850x ATX 3.1 850W Power Supply', psuEntry.expectedTokens).ok, false);

    // Form factor mismatch (Meshify 2 Compact vs full Meshify 2)
    const caseEntry = registry.parts['Fractal Design Meshify 2 Black'];
    assert.equal(validateVariantTokens('Fractal Design Meshify 2 Black ATX Mid Tower Case', caseEntry.expectedTokens).ok, true);
    assert.equal(validateVariantTokens('Fractal Design Meshify 2 Compact Black Dark Tinted', caseEntry.expectedTokens).ok, false);
  });

  it('Amazon Creators API adapter authenticates via LWA, includes shipping in Buy Box, handles SCARCE/UNAVAILABLE/VARIANT_SUSPECT', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      if (url === CREATORS_TOKEN_URL) {
        return jsonRes(200, { access_token: 'cr_tok', expires_in: 3600 });
      }
      if (url === CREATORS_GET_ITEMS_URL) {
        return jsonRes(200, {
          itemsResult: {
            items: [
              {
                asin: 'B0BHJJ9Y77',
                itemInfo: { title: { displayValue: 'Samsung SSD 990 PRO 2TB, PCIe 4.0 M.2 2280' } },
                offersV2: {
                  listings: [
                    {
                      isBuyBoxWinner: true,
                      condition: { value: 'New' },
                      availability: { type: 'Now' },
                      price: { money: { amount: 379.99, currency: 'USD' } },
                      deliveryInfo: { isAmazonFulfilled: true, shippingCost: { money: { amount: 5.0, currency: 'USD' } } },
                      merchantInfo: { name: 'Amazon.com' }
                    }
                  ]
                }
              },
              {
                asin: 'B0CK2TC9XQ',
                itemInfo: { title: { displayValue: 'Crucial T500 PCIe Gen4 NVMe 2TB SSD' } },
                offersV2: {
                  listings: [
                    {
                      isBuyBoxWinner: true,
                      condition: { value: 'New' },
                      availability: { type: 'Now' },
                      price: { money: { amount: 510.0, currency: 'USD' } },
                      merchantInfo: { name: 'Expensive3P' }
                    },
                    {
                      isBuyBoxWinner: false,
                      condition: { value: 'New' },
                      availability: { type: 'Now' },
                      price: { money: { amount: 475.25, currency: 'USD' } },
                      deliveryInfo: { isAmazonFulfilled: true },
                      merchantInfo: { name: "Bow's Outlet" }
                    }
                  ]
                }
              },
              {
                asin: 'B0B9Y3DB2K',
                itemInfo: { title: { displayValue: 'TEAMGROUP MP44L 2TB NVMe M.2 SSD' } },
                offersV2: {
                  listings: [
                    {
                      isBuyBoxWinner: true,
                      condition: { value: 'New' },
                      price: { money: { amount: 259.99 } },
                      merchantInfo: { name: 'TEAMGROUP Inc.' }
                    }
                  ]
                }
              }
            ]
          }
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    };

    const adapter = selectAmazonAdapter(
      { AMAZON_CREATORS_CREDENTIAL_ID: 'cid', AMAZON_CREATORS_CREDENTIAL_SECRET: 'csec', AMAZON_PARTNER_TAG: 'tag-20' },
      { fetchImpl }
    );
    assert.equal(adapter.name, 'AMAZON_CREATORS_API');

    const res = await adapter.fetchAsins([
      { key: 'Samsung 990 Pro 2TB NVMe PCIe 4.0', ...registry.parts['Samsung 990 Pro 2TB NVMe PCIe 4.0'] },
      { key: 'Crucial T500 2TB NVMe M.2 SSD', ...registry.parts['Crucial T500 2TB NVMe M.2 SSD'] },
      { key: 'Teamgroup MP44L 1TB NVMe M.2 SSD', ...registry.parts['Teamgroup MP44L 1TB NVMe M.2 SSD'] }
    ]);

    assert.equal(calls.length, 2);
    assert.equal(calls[1].opts.headers['x-marketplace'], 'www.amazon.com');

    const samsung = res.get('Samsung 990 Pro 2TB NVMe PCIe 4.0');
    assert.equal(samsung.status, PART_STATUS.IN_STOCK);
    assert.equal(samsung.measuredPrice, 384.99);
    assert.equal(samsung.price, 385);
    assert.equal(samsung.seller, 'Amazon.com');
    assert.equal(samsung.fulfillment, 'Amazon 1P');

    const t500 = res.get('Crucial T500 2TB NVMe M.2 SSD');
    assert.equal(t500.status, PART_STATUS.SCARCE);
    assert.equal(t500.measuredPrice, 475.25);
    assert.equal(t500.price, 475);
    assert.equal(t500.seller, "Bow's Outlet");
    assert.equal(t500.fulfillment, 'FBA');

    const wrongCap = res.get('Teamgroup MP44L 1TB NVMe M.2 SSD');
    assert.equal(wrongCap.status, PART_STATUS.VARIANT_SUSPECT);
    assert.equal(wrongCap.price, null);
  });

  it('Keepa fallback adapter selects when Creators keys are absent and parses Buy Box, SCARCE, and OOS cleanly', async () => {
    const fetchImpl = async (url) => {
      assert.ok(url.startsWith(KEEPA_PRODUCT_URL));
      assert.ok(url.includes('domain=1') && url.includes('buybox=1') && url.includes('offers=20'));
      return jsonRes(200, {
        products: [
          {
            asin: 'B09VCHQHZ6',
            title: 'AMD Ryzen 7 5700X 8-Core, 16-Thread Unlocked Desktop Processor',
            stats: { buyBoxPrice: 19000, buyBoxShipping: 610, buyBoxIsAmazon: false, buyBoxIsFBA: true, buyBoxSellerId: 'S123' }
          },
          {
            asin: 'B0CGQ3KS8X',
            title: 'G.SKILL Flare X5 Series DDR5 RAM 64GB (2x32GB) 6000MT/s',
            stats: { buyBoxPrice: 135000, buyBoxShipping: 0, buyBoxIsAmazon: false, buyBoxIsFBA: false },
            offers: [
              { condition: 1, sellerId: 'SquareFour', isFBA: true, isAmazon: false, offerCSV: [100, 128477, 0] },
              { condition: 1, sellerId: 'Other3P', isFBA: false, isAmazon: false, offerCSV: [100, 135000, 0] }
            ]
          },
          {
            asin: 'B089D1YG11',
            title: 'MSI B550M PRO-VDH WiFi ProSeries Motherboard',
            stats: { buyBoxPrice: -1, buyBoxShipping: -1, current: [-1, -1] },
            offers: []
          }
        ]
      });
    };

    const adapter = selectAmazonAdapter({ KEEPA_API_KEY: 'keepa_tok' }, { fetchImpl });
    assert.equal(adapter.name, 'KEEPA_API');

    const res = await adapter.fetchAsins([
      { key: 'AMD Ryzen 7 5700X (8C / 16T)', ...registry.parts['AMD Ryzen 7 5700X (8C / 16T)'] },
      { key: 'G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30', ...registry.parts['G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30'] },
      { key: 'MSI B550M PRO-VDH WiFi', ...registry.parts['MSI B550M PRO-VDH WiFi'] }
    ]);

    assert.equal(res.get('AMD Ryzen 7 5700X (8C / 16T)').measuredPrice, 196.1);
    assert.equal(res.get('AMD Ryzen 7 5700X (8C / 16T)').price, 196);
    assert.equal(res.get('AMD Ryzen 7 5700X (8C / 16T)').fulfillment, 'FBA');

    assert.equal(res.get('G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30').status, PART_STATUS.SCARCE);
    assert.equal(res.get('G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30').price, 1285);
    assert.equal(res.get('G.Skill Flare X5 64GB (2x32GB) DDR5-6000 CL30').seller, 'SquareFour');

    assert.equal(res.get('MSI B550M PRO-VDH WiFi').status, PART_STATUS.UNAVAILABLE);
    assert.equal(res.get('MSI B550M PRO-VDH WiFi').price, null);
  });

  it('handles Apple Store, GPU divergence, bundle summation, diffs >15%, and full baseline dry-run with zero live calls', async () => {
    // 1. Apple Store adapter
    const appleAdapter = createAppleStoreAdapter({
      fetchApplePrices: async () => ({
        'm5ultra-30-64-256gb-1tb': { title: 'Apple Mac Studio M5 Ultra (256GB)', measuredPrice: 9499, seller: 'Apple.com' },
        'm5ultra-36-80-512gb-1tb': { title: 'Apple Mac Studio M5 Ultra (512GB)', measuredPrice: 22299, seller: 'Apple.com' }
      })
    });
    const appleEntries = Object.entries(registry.parts)
      .filter(([, e]) => e.basis === 'apple_store_configurator')
      .map(([name, e]) => ({ name, ...e }));
    const appleRes = await appleAdapter.fetchParts(appleEntries);
    assert.equal(appleRes.get('Apple Mac Studio M5 Ultra (256GB)').price, 9499);
    assert.equal(appleRes.get('Apple Mac Studio M5 Ultra (512GB)').price, 22299);

    // 2. GPU divergence check
    const fakeGpus = GPUS_DATA.map(g => (g.id === 'rtx-4090' ? { ...g, usedStreetPrice: 1850 } : g));
    const gpuAdapter = createGpuPipelineAdapter({ gpusData: fakeGpus, buildsPartsMap: buildsParts });
    const gpuEntries = Object.entries(registry.parts)
      .filter(([, e]) => e.basis === 'gpu_pipeline_divergence_only')
      .map(([name, e]) => ({ name, ...e }));
    const gpuRes = await gpuAdapter.fetchParts(gpuEntries);
    assert.equal(gpuRes.get('NVIDIA GeForce RTX 4090 24GB').status, PART_STATUS.GPU_DIVERGENCE);
    assert.equal(gpuRes.get('NVIDIA GeForce RTX 3060 12GB').status, PART_STATUS.GPU_PIPELINE);

    // 3. Bundle sum & VARIANT_SUSPECT propagation
    const lfBundle = { name: 'Arctic Liquid Freezer III 360 AIO + 3x P12 PWM Max Fans', ...registry.parts['Arctic Liquid Freezer III 360 AIO + 3x P12 PWM Max Fans'] };
    const cleanBundle = resolveBundleReading(lfBundle, [
      { status: PART_STATUS.IN_STOCK, measuredPrice: 65.99, seller: 'ARCTIC Inc', fulfillment: '3P' },
      { status: PART_STATUS.IN_STOCK, measuredPrice: 6.39, seller: 'ARCTIC Inc', fulfillment: '3P' }
    ]);
    assert.equal(cleanBundle.measuredPrice, 85.16);
    assert.equal(cleanBundle.price, 85);
    const badBundle = resolveBundleReading(lfBundle, [
      { status: PART_STATUS.VARIANT_SUSPECT, measuredPrice: null, note: '240mm mismatch' },
      { status: PART_STATUS.IN_STOCK, measuredPrice: 6.39 }
    ]);
    assert.equal(badBundle.status, PART_STATUS.VARIANT_SUSPECT);

    // 4. End-to-end baseline dry-run (0 diffs, 0 suspect, 0 GPU divergence, no disk writes)
    const dryRes = await runPartsDaily({ dryRun: true, baselineDryRun: true, runDate: '2026-11-30' });
    assert.equal(dryRes.diffResult.summary.totalParts, 80);
    assert.equal(dryRes.diffResult.summary.inStock, 52);
    assert.equal(dryRes.diffResult.summary.scarce, 14);
    assert.equal(dryRes.diffResult.summary.unavailable, 0);
    assert.equal(dryRes.diffResult.summary.noData, 2);
    assert.equal(dryRes.diffResult.summary.variantSuspect, 0);
    assert.equal(dryRes.diffResult.summary.gpuDivergence, 0);
    assert.equal(dryRes.diffResult.summary.movedOver15Pct, 0);
    assert.equal(dryRes.diffResult.summary.availabilityChanges, 0);
    assert.equal(dryRes.diffResult.summary.sellerChanges, 0);

    // 5. Diff report highlights >15% moves
    const syntheticReadings = new Map(dryRes.diffResult.rows.map(r => [r.name, { status: r.availability, title: r.title, measuredPrice: r.measuredPrice, price: r.newPrice, seller: r.seller, fulfillment: r.fulfillment }]));
    syntheticReadings.set('AMD Ryzen 7 5700X (8C / 16T)', {
      status: PART_STATUS.SCARCE,
      title: 'AMD Ryzen 7 5700X 8-Core',
      measuredPrice: 250.0,
      price: 250,
      seller: 'AltSeller',
      fulfillment: '3P FBM'
    });
    const movedDiff = diffPartReadings({ registry, buildsParts, readings: syntheticReadings, previousLogEntry: null });
    assert.equal(movedDiff.summary.movedOver15Pct, 1);
    assert.equal(movedDiff.summary.availabilityChanges, 1);
    assert.equal(movedDiff.summary.sellerChanges, 1);
    const md = renderPartsReviewMarkdown({ runDate: '2026-12-01', sourceSummary: { amazon: 'KEEPA_API', apple: 'APPLE_STORE', gpu: 'GPU_PIPELINE_CHECK' }, diffResult: movedDiff });
    assert.ok(md.includes('## Price Moves Over 15%'));
    assert.ok(md.includes('## Availability Changes'));
    assert.ok(md.includes('Report-only'));
  });

  it('daily GitHub workflow matches schedule, key-skip guard, report-only staging, and superseded PR cleanup', () => {
    const wf = read('.github/workflows/daily-parts-prices.yml').replace(/\r\n/g, '\n');
    assert.match(wf, /- cron: '0 11 \* \* \*'/);
    assert.match(wf, /workflow_dispatch:/);

    const steps = wf.split(/\n      - /).slice(1);
    assert.match(steps[0], /^name: Check for Amazon source keys\n\s+id: keys/);
    assert.match(steps[0], /ready=false/);
    assert.ok(!/exit 1/.test(steps[0]));
    for (const step of steps.slice(1)) {
      assert.match(step, /\n\s+if: steps\.keys\.outputs\.ready == 'true'\n/);
    }

    assert.ok(wf.includes('node scripts/parts_daily.mjs --write-log'));
    assert.ok(wf.includes('git add PENDING_PARTS_REVIEW.md data/pending_parts_review.json data/part_price_log.json'));
    assert.equal(wf.includes('git add .'), false, 'Workflow must never stage src/data/builds.js');
    assert.equal(/git push[^\n]*\bmain\b/.test(wf), false, 'Never pushes directly to main');
    assert.ok(wf.includes('branch="parts/${day}-run${{ github.run_number }}"'));
    assert.ok(wf.includes('gh pr create --base main'));
    assert.ok(wf.includes('startswith("parts/")'));
    assert.ok(!/RESEND|KV_REST|CRON_SECRET/.test(wf), 'Keeps alert/email secrets out of GitHub');
  });
});
