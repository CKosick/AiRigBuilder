// scripts/parts_daily.mjs
// Daily non-GPU parts price pull (report-only during initial 14-day soak).
// Fetches prices from registered merchant adapters (Amazon Creators API / Keepa fallback,
// Apple Store configurator), checks GPU-pipeline parts only for divergence against gpus.js,
// diffs price/availability/seller against the site, and writes PENDING_PARTS_REVIEW.md +
// a dated report-only snapshot in data/part_price_log.json. Never modifies src/data/builds.js.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as buildsMod from '../src/data/builds.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import {
  PART_STATUS,
  validateVariantTokens,
  selectAmazonAdapter,
  createAppleStoreAdapter,
  createGpuPipelineAdapter,
  createManualNoDataAdapter,
  createFixtureAdapter,
  resolveBundleReading
} from './parts_sources.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

/** Collects all unique priced parts across BUILDS_DATA and TIER_* templates in src/data/builds.js. */
export function collectBuildsParts(builds = buildsMod) {
  const { BUILDS_DATA, ...rest } = builds;
  const map = new Map();

  function recordTier(tier) {
    for (const p of tier?.parts || []) {
      if (!p || p.merchant === 'Included') continue;
      const existing = map.get(p.name);
      if (existing) {
        existing.occurrences += 1;
        existing.prices.add(p.price);
      } else {
        map.set(p.name, {
          name: p.name,
          category: p.category,
          merchant: p.merchant,
          condition: p.condition,
          price: p.price,
          url: p.url,
          occurrences: 1,
          prices: new Set([p.price])
        });
      }
    }
  }

  for (const sheet of Object.values(BUILDS_DATA || {})) {
    for (const tier of sheet?.tiers || []) recordTier(tier);
  }
  for (const [key, val] of Object.entries(rest)) {
    if (key.startsWith('TIER_') && val && Array.isArray(val.parts)) {
      recordTier(val);
    }
  }
  return map;
}

/** Verifies every builds.js priced part is present in data/part_sources.json (and vice versa). */
export function findRegistryGaps(buildsParts, registry) {
  const registryParts = registry?.parts || {};
  const missingFromRegistry = [];
  const staleInRegistry = [];

  for (const name of buildsParts.keys()) {
    if (!Object.prototype.hasOwnProperty.call(registryParts, name)) {
      missingFromRegistry.push(name);
    }
  }
  for (const name of Object.keys(registryParts)) {
    if (!buildsParts.has(name)) {
      staleInRegistry.push(name);
    }
  }
  return { missingFromRegistry, staleInRegistry };
}

/** Builds a realistic product title satisfying an entry's expectedTokens for fixture/dry runs. */
function canonicalFixtureTitle(name, expectedTokens = {}) {
  const req = expectedTokens?.required || [];
  const anyFirst = (expectedTokens?.anyOf || []).map(g => g[0]).filter(Boolean);
  if (req.length || anyFirst.length) {
    return [...new Set([...req, ...anyFirst])].join(' ');
  }
  return name;
}

/** Constructs deterministic fixture data matching the Phase 2 baseline for dry runs. */
export function buildBaselineFixtures(registry) {
  const amazonFixtures = {};
  const appleFixtures = {};

  for (const [name, entry] of Object.entries(registry.parts || {})) {
    if (entry.basis === 'bundle_component_sum') {
      for (const comp of entry.components || []) {
        const key = `${name}#${comp.asin}`;
        amazonFixtures[key] = {
          title: canonicalFixtureTitle(comp.label, comp.expectedTokens),
          measuredPrice: comp.baselineMeasuredPrice,
          status: PART_STATUS.IN_STOCK,
          seller: entry.baseline?.seller || 'Amazon',
          fulfillment: 'Amazon'
        };
      }
      continue;
    }

    if (entry.merchant === 'Amazon' && entry.asin) {
      const avail = entry.baseline?.availability || PART_STATUS.IN_STOCK;
      amazonFixtures[name] = {
        title: canonicalFixtureTitle(name, entry.expectedTokens),
        measuredPrice: entry.baseline?.measuredPrice ?? entry.baseline?.price,
        status: avail,
        seller: entry.baseline?.seller || 'Amazon.com',
        fulfillment: entry.baseline?.seller === 'Amazon.com' ? 'Amazon 1P' : '3P'
      };
      continue;
    }

    if (entry.basis === 'apple_store_configurator' && entry.sku) {
      appleFixtures[entry.sku] = {
        title: name,
        measuredPrice: entry.baseline?.measuredPrice ?? entry.baseline?.price,
        status: entry.baseline?.availability || PART_STATUS.IN_STOCK,
        seller: entry.baseline?.seller || 'Apple.com',
        fulfillment: 'Apple Direct'
      };
    }
  }

  return { amazonFixtures, appleFixtures };
}

function normalizePrevMap(previousLogEntry, registry) {
  const prevByName = new Map();
  for (const [name, entry] of Object.entries(registry.parts || {})) {
    prevByName.set(name, {
      price: entry.baseline?.price ?? null,
      availability: entry.baseline?.availability ?? null,
      seller: entry.baseline?.seller ?? null
    });
  }
  // Only carry availability/seller directly from prior daily report-only snapshots;
  // initial Phase 2 apply log records apply actions (e.g. UNAVAILABLE_SWAPPED), while
  // baseline holds the post-swap live availability state.
  if (previousLogEntry?.reportOnly) {
    for (const u of previousLogEntry.updates || []) {
      const key = u.name || u.newName;
      if (!key || !prevByName.has(key)) continue;
      prevByName.set(key, {
        price: u.newPrice ?? u.oldPrice ?? prevByName.get(key).price,
        availability: u.availability ?? u.status ?? prevByName.get(key).availability,
        seller: u.seller ?? prevByName.get(key).seller
      });
    }
  }
  return prevByName;
}

/** Diffs fetched readings against live builds.js prices and the prior snapshot's availability/seller. */
export function diffPartReadings({ registry, buildsParts, readings, previousLogEntry }) {
  const prevByName = normalizePrevMap(previousLogEntry, registry);
  const rows = [];

  for (const [name, entry] of Object.entries(registry.parts || {})) {
    const sitePart = buildsParts.get(name);
    const prev = prevByName.get(name) || {};
    const reading = readings.get(name) || {
      status: PART_STATUS.NO_DATA,
      availability: PART_STATUS.NO_DATA,
      title: name,
      measuredPrice: null,
      price: null,
      seller: null,
      fulfillment: null,
      note: 'No reading returned'
    };

    // Double-check variant safety on any non-GPU reading with a live title
    let finalStatus = reading.status;
    let finalNote = reading.note || null;
    if (
      entry.basis !== 'gpu_pipeline_divergence_only' &&
      entry.basis !== 'manual_no_data' &&
      finalStatus !== PART_STATUS.NO_DATA &&
      finalStatus !== PART_STATUS.UNAVAILABLE &&
      finalStatus !== PART_STATUS.VARIANT_SUSPECT &&
      entry.expectedTokens &&
      reading.title
    ) {
      const check = validateVariantTokens(reading.title, entry.expectedTokens);
      if (!check.ok) {
        finalStatus = PART_STATUS.VARIANT_SUSPECT;
        finalNote = check.reason;
      }
    }

    const oldPrice = sitePart?.price ?? entry.baseline?.price ?? null;
    const newAvailability = finalStatus;
    const oldAvailability = prev.availability ?? entry.baseline?.availability ?? null;
    const isBlocked =
      finalStatus === PART_STATUS.VARIANT_SUSPECT ||
      finalStatus === PART_STATUS.NO_DATA ||
      finalStatus === PART_STATUS.UNAVAILABLE;
    const isGpu =
      finalStatus === PART_STATUS.GPU_PIPELINE ||
      finalStatus === PART_STATUS.GPU_DIVERGENCE;

    const measuredPrice = isBlocked ? null : reading.measuredPrice;
    const newPrice = isBlocked ? null : reading.price;
    const diff = newPrice !== null && oldPrice !== null ? newPrice - oldPrice : null;
    const pctChange =
      diff !== null && oldPrice > 0 ? Number(((diff / oldPrice) * 100).toFixed(1)) : null;
    const movedOver15Pct = pctChange !== null && Math.abs(pctChange) > 15;
    const availabilityChanged =
      Boolean(oldAvailability) && Boolean(newAvailability) && oldAvailability !== newAvailability;

    const oldSeller = prev.seller ?? entry.baseline?.seller ?? null;
    const newSeller = reading.seller ?? null;
    const sellerChanged =
      !isBlocked && !isGpu && Boolean(oldSeller) && Boolean(newSeller) && oldSeller !== newSeller;

    const variantSuspect = finalStatus === PART_STATUS.VARIANT_SUSPECT;
    const gpuDivergence = finalStatus === PART_STATUS.GPU_DIVERGENCE;
    const applicable = !isBlocked && !isGpu && newPrice !== null;

    rows.push({
      name,
      category: entry.category,
      merchant: entry.merchant,
      basis: entry.basis,
      asin: entry.asin || null,
      sku: entry.sku || null,
      oldPrice,
      measuredPrice,
      newPrice,
      diff,
      pctChange,
      movedOver15Pct,
      oldAvailability,
      availability: newAvailability,
      availabilityChanged,
      oldSeller,
      seller: newSeller,
      fulfillment: reading.fulfillment || null,
      sellerChanged,
      variantSuspect,
      gpuDivergence,
      applicable,
      title: reading.title || null,
      note: finalNote
    });
  }

  const summary = {
    totalParts: rows.length,
    checkedWithPrice: rows.filter(r => r.applicable).length,
    inStock: rows.filter(r => r.availability === PART_STATUS.IN_STOCK).length,
    scarce: rows.filter(r => r.availability === PART_STATUS.SCARCE).length,
    unavailable: rows.filter(r => r.availability === PART_STATUS.UNAVAILABLE).length,
    noData: rows.filter(r => r.availability === PART_STATUS.NO_DATA).length,
    variantSuspect: rows.filter(r => r.variantSuspect).length,
    gpuPipeline: rows.filter(r => r.availability === PART_STATUS.GPU_PIPELINE).length,
    gpuDivergence: rows.filter(r => r.gpuDivergence).length,
    movedOver15Pct: rows.filter(r => r.movedOver15Pct).length,
    availabilityChanges: rows.filter(r => r.availabilityChanged).length,
    sellerChanges: rows.filter(r => r.sellerChanged).length
  };

  return { rows, summary };
}

const fmtMoney = (n) => (typeof n === 'number' ? `$${n.toLocaleString('en-US')}` : '—');
const fmtDiff = (d, pct) => {
  if (typeof d !== 'number') return '—';
  const sign = d >= 0 ? '+' : '-';
  const p = typeof pct === 'number' ? ` (${pct >= 0 ? '+' : ''}${pct}%)` : '';
  return `${sign}$${Math.abs(d).toLocaleString('en-US')}${p}`;
};

/** Renders the Markdown report for PENDING_PARTS_REVIEW.md and PR descriptions. */
export function renderPartsReviewMarkdown({ runDate, sourceSummary, diffResult, dryRun = false }) {
  const { rows, summary } = diffResult;
  const lines = [
    `# Daily Parts Price Report — ${runDate}`,
    '',
    `> **Mode:** Report-only${dryRun ? ' (dry run)' : ''} — \`src/data/builds.js\` is not modified during the 14-day soak.`,
    `> **Sources:** Amazon = \`${sourceSummary.amazon}\`, Apple = \`${sourceSummary.apple}\`, GPU Check = \`${sourceSummary.gpu}\`, B&H / eBay = \`MANUAL_NO_DATA\``,
    '',
    '## Summary',
    `- **Total tracked parts:** ${summary.totalParts}`,
    `- **In stock (new):** ${summary.inStock} | **Scarce (3P New only):** ${summary.scarce} | **Unavailable:** ${summary.unavailable}`,
    `- **GPU pipeline checked:** ${summary.gpuPipeline} match / **${summary.gpuDivergence} divergence** | **NO_DATA (B&H / eBay):** ${summary.noData}`,
    `- **Variant suspects (blocked):** ${summary.variantSuspect} | **Moved >15%:** ${summary.movedOver15Pct} | **Availability changes:** ${summary.availabilityChanges} | **Seller changes:** ${summary.sellerChanges}`,
    ''
  ];

  const suspects = rows.filter(r => r.variantSuspect);
  if (suspects.length) {
    lines.push('## Variant Suspects (Blocked — Never Apply)', '');
    lines.push('| Part | Basis | Reason |');
    lines.push('| :--- | :--- | :--- |');
    for (const r of suspects) {
      lines.push(`| ${r.name} | \`${r.basis}\` | ${r.note || 'Token mismatch'} |`);
    }
    lines.push('');
  }

  const div = rows.filter(r => r.gpuDivergence);
  if (div.length) {
    lines.push('## GPU Pipeline Divergence (`builds.js` vs `gpus.js`)', '');
    lines.push('| Part | Site Price | Tracker Expected | Note |');
    lines.push('| :--- | ---: | ---: | :--- |');
    for (const r of div) {
      lines.push(`| ${r.name} | ${fmtMoney(r.oldPrice)} | ${fmtMoney(r.newPrice)} | ${r.note} |`);
    }
    lines.push('');
  }

  const availChanges = rows.filter(r => r.availabilityChanged);
  if (availChanges.length) {
    lines.push('## Availability Changes', '');
    lines.push('| Part | Before | Now | Measured | Note |');
    lines.push('| :--- | :--- | :--- | ---: | :--- |');
    for (const r of availChanges) {
      lines.push(`| ${r.name} | \`${r.oldAvailability}\` | \`${r.availability}\` | ${fmtMoney(r.newPrice)} | ${r.note || ''} |`);
    }
    lines.push('');
  }

  const bigMovers = rows.filter(r => r.movedOver15Pct);
  if (bigMovers.length) {
    lines.push('## Price Moves Over 15%', '');
    lines.push('| Part | Site | Measured | Delta | Availability | Seller |');
    lines.push('| :--- | ---: | ---: | ---: | :--- | :--- |');
    for (const r of bigMovers) {
      lines.push(`| ${r.name} | ${fmtMoney(r.oldPrice)} | ${fmtMoney(r.newPrice)} | ${fmtDiff(r.diff, r.pctChange)} | \`${r.availability}\` | ${r.seller || '—'} |`);
    }
    lines.push('');
  }

  lines.push('## All 82 Tracked Parts', '');
  lines.push('| Part | Basis | Site | Measured | Delta | Availability | Seller |');
  lines.push('| :--- | :--- | ---: | ---: | ---: | :--- | :--- |');
  for (const r of rows) {
    const sellerLabel = r.seller ? `${r.seller}${r.fulfillment && r.fulfillment !== r.seller ? ` (${r.fulfillment})` : ''}` : '—';
    lines.push(
      `| ${r.name} | \`${r.basis}\` | ${fmtMoney(r.oldPrice)} | ${fmtMoney(r.newPrice)} | ${fmtDiff(r.diff, r.pctChange)} | \`${r.availability}\` | ${sellerLabel} |`
    );
  }
  lines.push('');
  return lines.join('\n');
}

/** Runs one complete daily parts check using configured or injected adapters. */
export async function runPartsDaily({
  dryRun = false,
  writeLog = false,
  baselineDryRun = false,
  fixtureData = null,
  env = process.env,
  fetchImpl = fetch,
  appleFetcher,
  runDate = new Date().toISOString().slice(0, 10),
  rootDir = DEFAULT_ROOT,
  builds = buildsMod,
  gpusData = GPUS_DATA
} = {}) {
  const registryPath = path.join(rootDir, 'data', 'part_sources.json');
  const logPath = path.join(rootDir, 'data', 'part_price_log.json');
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  const buildsParts = collectBuildsParts(builds);

  const gaps = findRegistryGaps(buildsParts, registry);
  if (gaps.missingFromRegistry.length || gaps.staleInRegistry.length) {
    throw new Error(
      `Registry mismatch: missing=[${gaps.missingFromRegistry.join(', ')}] stale=[${gaps.staleInRegistry.join(', ')}]`
    );
  }

  const log = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, 'utf8')) : [];
  const previousLogEntry = log.length > 0 ? log[log.length - 1] : null;

  let amazonAdapter = selectAmazonAdapter(env, { fetchImpl });
  let appleAdapter;
  let sourceSummary;

  if (baselineDryRun || fixtureData) {
    const fixtures = fixtureData || buildBaselineFixtures(registry);
    amazonAdapter = createFixtureAdapter(fixtures.amazonFixtures || {});
    appleAdapter = createAppleStoreAdapter({
      fetchApplePrices: async () => fixtures.appleFixtures || {}
    });
    sourceSummary = {
      amazon: baselineDryRun ? 'FIXTURE_BASELINE_DRY_RUN' : 'FIXTURE',
      apple: baselineDryRun ? 'FIXTURE_BASELINE_DRY_RUN' : 'FIXTURE',
      gpu: 'GPU_PIPELINE_CHECK'
    };
  } else {
    appleAdapter = createAppleStoreAdapter(appleFetcher ? { fetchApplePrices: appleFetcher } : {});
    sourceSummary = {
      amazon: amazonAdapter ? amazonAdapter.name : 'NONE_CONFIGURED',
      apple: 'APPLE_STORE',
      gpu: 'GPU_PIPELINE_CHECK'
    };
  }

  const gpuAdapter = createGpuPipelineAdapter({ gpusData, buildsPartsMap: buildsParts });
  const manualNoDataAdapter = createManualNoDataAdapter();

  const amazonAsinEntries = [];
  const bundleEntries = [];
  const appleEntries = [];
  const gpuEntries = [];
  const noDataEntries = [];

  for (const [name, entry] of Object.entries(registry.parts)) {
    if (entry.basis === 'gpu_pipeline_divergence_only') {
      gpuEntries.push({ name, ...entry });
    } else if (entry.basis === 'manual_no_data') {
      noDataEntries.push({ name, ...entry });
    } else if (entry.basis === 'apple_store_configurator') {
      appleEntries.push({ name, ...entry });
    } else if (entry.basis === 'bundle_component_sum') {
      bundleEntries.push({ name, ...entry });
      for (const comp of entry.components || []) {
        amazonAsinEntries.push({
          key: `${name}#${comp.asin}`,
          asin: comp.asin,
          basis: 'buybox_new_incl_shipping',
          expectedTokens: comp.expectedTokens
        });
      }
    } else if (entry.merchant === 'Amazon' && entry.asin) {
      amazonAsinEntries.push({
        key: name,
        asin: entry.asin,
        basis: entry.basis,
        expectedTokens: entry.expectedTokens
      });
    }
  }

  const readings = new Map();

  // 1. Amazon ASINs (single + bundle components)
  if (amazonAdapter && amazonAsinEntries.length) {
    const amazonResults = await amazonAdapter.fetchAsins(amazonAsinEntries);
    for (const [name, entry] of Object.entries(registry.parts)) {
      if (entry.merchant === 'Amazon' && entry.asin) {
        readings.set(name, amazonResults.get(name));
      }
    }
    for (const bundle of bundleEntries) {
      const compReadings = (bundle.components || []).map(c => amazonResults.get(`${bundle.name}#${c.asin}`));
      readings.set(bundle.name, resolveBundleReading(bundle, compReadings));
    }
  } else {
    for (const e of [...amazonAsinEntries, ...bundleEntries]) {
      if (!e.key && !e.name) continue;
      const targetName = e.name || e.key;
      if (targetName.includes('#')) continue;
      readings.set(targetName, {
        status: PART_STATUS.NO_DATA,
        availability: PART_STATUS.NO_DATA,
        title: targetName,
        measuredPrice: null,
        price: null,
        seller: null,
        fulfillment: null,
        note: 'No Amazon API credentials configured (Creators API / Keepa)'
      });
    }
  }

  // 2. Apple Store M5 Ultra configs
  const appleResults = await appleAdapter.fetchParts(appleEntries);
  for (const [k, v] of appleResults.entries()) readings.set(k, v);

  // 3. GPU pipeline divergence check
  const gpuResults = await gpuAdapter.fetchParts(gpuEntries);
  for (const [k, v] of gpuResults.entries()) readings.set(k, v);

  // 4. B&H / eBay manual NO_DATA markers
  const noDataResults = await manualNoDataAdapter.fetchParts(noDataEntries);
  for (const [k, v] of noDataResults.entries()) readings.set(k, v);

  const diffResult = diffPartReadings({ registry, buildsParts, readings, previousLogEntry });
  const markdown = renderPartsReviewMarkdown({
    runDate,
    sourceSummary,
    diffResult,
    dryRun: dryRun || baselineDryRun
  });

  if (writeLog && !dryRun) {
    const appliedAt = new Date().toISOString();
    const pendingJsonPath = path.join(rootDir, 'data', 'pending_parts_review.json');
    const pendingMdPath = path.join(rootDir, 'PENDING_PARTS_REVIEW.md');

    const snapshot = {
      appliedAt,
      measuredDate: runDate,
      asOf: buildsMod.PART_PRICES_AS_OF,
      reportOnly: true,
      sources: sourceSummary,
      summary: diffResult.summary,
      updates: diffResult.rows.map(r => ({
        name: r.name,
        category: r.category,
        basis: r.basis,
        oldPrice: r.oldPrice,
        measuredPrice: r.measuredPrice,
        newPrice: r.newPrice,
        diff: r.diff,
        pctChange: r.pctChange,
        status: r.availability,
        availability: r.availability,
        availabilityChanged: r.availabilityChanged,
        seller: r.seller,
        fulfillment: r.fulfillment,
        sellerChanged: r.sellerChanged,
        variantSuspect: r.variantSuspect,
        gpuDivergence: r.gpuDivergence,
        note: r.note
      }))
    };

    // Replace same-day report-only entry if re-run on the same UTC date, never removing earlier logs
    const existingSameDayIdx = log.findIndex(e => e.reportOnly && e.measuredDate === runDate);
    if (existingSameDayIdx >= 0) log[existingSameDayIdx] = snapshot;
    else log.push(snapshot);

    fs.writeFileSync(logPath, JSON.stringify(log, null, 2) + '\n', 'utf8');
    fs.writeFileSync(pendingJsonPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    fs.writeFileSync(pendingMdPath, markdown, 'utf8');
  }

  return { runDate, sourceSummary, diffResult, markdown };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const writeLog = args.has('--write-log');
  const baselineDryRun = args.has('--baseline-dry-run');

  let fixtureData = null;
  const fixtureArg = process.argv.find(a => a.startsWith('--fixture='));
  if (fixtureArg) {
    fixtureData = JSON.parse(fs.readFileSync(fixtureArg.slice('--fixture='.length), 'utf8'));
  }

  const res = await runPartsDaily({
    dryRun,
    writeLog,
    baselineDryRun,
    fixtureData
  });

  const s = res.diffResult.summary;
  console.log(
    `[parts_daily] date=${res.runDate} amazon=${res.sourceSummary.amazon} apple=${res.sourceSummary.apple} ` +
      `total=${s.totalParts} inStock=${s.inStock} scarce=${s.scarce} unavail=${s.unavailable} ` +
      `noData=${s.noData} variantSuspect=${s.variantSuspect} gpuDiv=${s.gpuDivergence} ` +
      `moved>15%=${s.movedOver15Pct} availChanged=${s.availabilityChanges} sellerChanged=${s.sellerChanges}`
  );
  if (s.variantSuspect > 0 || s.gpuDivergence > 0 || s.availabilityChanges > 0 || s.movedOver15Pct > 0) {
    console.log(res.markdown);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch(err => {
    console.error('❌ parts_daily failed:', err);
    process.exit(1);
  });
}
