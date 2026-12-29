// scripts/apply_prices.js
// Applies approved prices from data/pending_price_review.json to src/data/gpus.js and src/data/builds.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';
import { recordMonthlyPrice } from '../src/utils/priceHistory.js';
import { computePriceTrends } from '../src/utils/priceTrends.js';
import { selectApplicable } from './price_review.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const REVIEW_FILE = path.join(ROOT_DIR, 'data', 'pending_price_review.json');
const GPUS_FILE = path.join(ROOT_DIR, 'src', 'data', 'gpus.js');
const BUILDS_FILE = path.join(ROOT_DIR, 'src', 'data', 'builds.js');
const AUDIT_LOG_FILE = path.join(ROOT_DIR, 'data', 'price_history_log.json');

/**
 * Syncs dependent GPU and Compute Unit price literals in src/data/builds.js
 * against the approved GPU price updates. Exported so tests can verify every
 * tracked GPU row matches and stays in sync.
 */
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Persists usable sample count and earliest/latest sold-listing window dates onto a GPU record,
 * clearing stale metadata when the applied review update lacks valid values.
 */
export function applyCardSampleMetadata(gpu, update) {
  if (!gpu || typeof gpu !== 'object') return gpu;

  if (Number.isInteger(update?.sampleCount) && update.sampleCount > 0) {
    gpu.priceSampleCount = update.sampleCount;
  } else {
    delete gpu.priceSampleCount;
  }

  if (
    typeof update?.soldWindowStart === 'string' && ISO_DATE_RE.test(update.soldWindowStart) &&
    typeof update?.soldWindowEnd === 'string' && ISO_DATE_RE.test(update.soldWindowEnd)
  ) {
    gpu.priceWindowStart = update.soldWindowStart;
    gpu.priceWindowEnd = update.soldWindowEnd;
  } else {
    delete gpu.priceWindowStart;
    delete gpu.priceWindowEnd;
  }

  return gpu;
}

/**
 * True only when a review update represents a freshly scraped, approved observation.
 * Held cards and NO_DATA carry-forwards must never be applied or logged as trend baselines.
 */
export function isFreshlyScrapedUpdate(update) {
  return Boolean(
    update &&
    update.held !== true &&
    update.status === 'APPROVED' &&
    update.source !== 'NO_DATA' &&
    update.proposedPrice > 0
  );
}

/**
 * Applies only freshly scraped, approved cards to in-memory GPU records and returns the
 * audit-log updates array (tagged with status, source, and sampleCount).
 */
export function applyApprovedCardsToGpus(gpus, approvedCards) {
  const appliedSummary = [];

  gpus.forEach(gpu => {
    const update = (approvedCards || []).find(c => c.id === gpu.id);
    if (!isFreshlyScrapedUpdate(update)) return;

    const oldPrice = gpu.usedStreetPrice;
    const newPrice = update.proposedPrice;
    const diff = newPrice - oldPrice;

    gpu.usedStreetPrice = newPrice;
    gpu.usedPriceLow = update.priceLow;
    gpu.usedPriceHigh = update.priceHigh;
    gpu.pricePerGb = parseFloat((newPrice / gpu.vram).toFixed(2));

    // One history point per month: update this month's point, or start a new one
    gpu.history = recordMonthlyPrice(gpu.history || [], newPrice);
    applyCardSampleMetadata(gpu, update);

    appliedSummary.push({
      id: gpu.id,
      name: gpu.name,
      oldPrice,
      newPrice,
      diff,
      pricePerGb: gpu.pricePerGb,
      status: update.status,
      source: update.source || null,
      sampleCount: Number.isInteger(update.sampleCount) ? update.sampleCount : null
    });
  });

  return appliedSummary;
}

export function syncBuildsGpuPrices(buildsContent, approvedCards) {
  const byId = new Map(approvedCards.map(c => [c.id, c]));
  let content = buildsContent;
  let updated = false;

  const rtx3090 = byId.get('rtx-3090');
  if (rtx3090) {
    // Dual 3090 price = 2x single price
    const dual3090Price = rtx3090.proposedPrice * 2;
    // Replace dual 3090 prices and update comment in builds
    content = content.replace(
      /(name:\s*'2x NVIDIA GeForce RTX 3090 24GB'[\s\S]*?price:\s*)\d+(\s*,\s*\/\/\s*2x\s*\$)\d+/g,
      `$1${dual3090Price}$2${rtx3090.proposedPrice}`
    );
    content = content.replace(
      /(name:\s*'2x NVIDIA GeForce RTX 3090 24GB(?:\s*\(or 2x RTX A5000\))?'[\s\S]*?price:\s*)\d+/g,
      `$1${dual3090Price}`
    );
    // Replace single 3090 price
    content = content.replace(
      /(name:\s*'1x NVIDIA GeForce RTX 3090 24GB'[\s\S]*?price:\s*)\d+/g,
      `$1${rtx3090.proposedPrice}`
    );
    updated = true;
  }

  const singlePartRules = [
    ['rtx-4090', /(name:\s*'NVIDIA GeForce RTX 4090 24GB'[\s\S]*?price:\s*)\d+/g],
    ['rtx-4060-ti-16gb', /(name:\s*'NVIDIA GeForce RTX 4060 Ti 16GB'[\s\S]*?price:\s*)\d+/g],
    ['rtx-3060-12gb', /(name:\s*'NVIDIA GeForce RTX 3060 12GB'[\s\S]*?price:\s*)\d+/g],
    ['rtx-3080-10gb', /(name:\s*'NVIDIA GeForce RTX 3080 10GB'[\s\S]*?price:\s*)\d+/g],
    ['rtx-5090', /(name:\s*'NVIDIA GeForce RTX 5090 32GB'[\s\S]*?price:\s*)\d+/g],
    ['rtx-pro-6000-blackwell', /(name:\s*'NVIDIA RTX PRO 6000 Blackwell \(96GB\)'[\s\S]*?price:\s*)\d+/g],
    ['strix-halo-128gb', /(name:\s*'AMD Ryzen AI Max\+ 395 Mini PC \(128GB\)'[\s\S]*?price:\s*)\d+/g],
    ['mac-studio-m2-ultra', /(name:\s*'Apple Mac Studio M2 Ultra \(24-Core CPU, 60-Core GPU\)'[\s\S]*?price:\s*)\d+/g],
    ['mac-studio-m3-ultra', /(name:\s*'Apple Mac Studio M3 Ultra \(96GB\)'[\s\S]*?price:\s*)\d+/g],
  ];

  for (const [id, pattern] of singlePartRules) {
    const card = byId.get(id);
    if (!card) continue;
    content = content.replace(pattern, `$1${card.proposedPrice}`);
    updated = true;
  }

  return { content, updated };
}

export async function applyPrices() {
  console.log('====================================================');
  console.log('🚀 AI RIG BUILDER — APPLYING REVIEWED GPU PRICES');
  console.log('====================================================');

  if (!fs.existsSync(REVIEW_FILE)) {
    console.error(`❌ Review file not found: ${REVIEW_FILE}`);
    console.error('Run `npm run prices:fetch` first to generate a review file.');
    process.exit(1);
  }

  const reviewData = JSON.parse(fs.readFileSync(REVIEW_FILE, 'utf-8'));

  // 1. Current data, then only the cards that are safe to apply (see selectApplicable)
  const { GPUS_DATA } = await import(`file://${GPUS_FILE}?update=${Date.now()}`);
  const { apply: approvedCards, held } = selectApplicable(reviewData.cards, GPUS_DATA);
  const heldCards = held.map(h => h.card);

  if (held.length > 0) {
    console.log(`Holding ${held.length} card(s); they keep their current price:`);
    held.forEach(h => console.log(`  ⏸️ ${h.card.name}: ${h.reason}`));
  }
  if (approvedCards.length === 0) {
    console.warn('⚠️ No approved cards to apply.');
    process.exit(0);
  }
  console.log(`Applying ${approvedCards.length} approved GPU price update(s)...`);

  const currentDateLabel = new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }); // e.g. "Oct 2026"
  const appliedSummary = applyApprovedCardsToGpus(GPUS_DATA, approvedCards);

  // Add this run to the audit log, then recompute every GPU's 7d/30d trend from it
  // (null when the log has no price from about that long ago)
  const updatedAt = new Date().toISOString();
  let auditLogs = [];
  if (fs.existsSync(AUDIT_LOG_FILE)) {
    try {
      auditLogs = JSON.parse(fs.readFileSync(AUDIT_LOG_FILE, 'utf-8'));
    } catch (_) {}
  }
  auditLogs.push({
    appliedAt: updatedAt,
    updates: appliedSummary
  });
  GPUS_DATA.forEach(gpu => {
    Object.assign(gpu, computePriceTrends(auditLogs, gpu.id, gpu.usedStreetPrice));
  });

  // Write updated gpus.js
  const updatedGpusCode = `// The GPUs and AI systems tracked for local AI, with used prices set to medians of sold eBay listings from the weekly price run\n// Last updated: ${updatedAt}\nexport const GPUS_UPDATED_AT = '${updatedAt}';\nexport const GPUS_DATA = ${JSON.stringify(GPUS_DATA, null, 2)};\n`;
  fs.writeFileSync(GPUS_FILE, updatedGpusCode, 'utf-8');
  console.log(`✓ Updated: ${GPUS_FILE}`);

  // 2. Update builds.js if GPU prices changed
  const { content: buildsContent, updated: buildsUpdated } = syncBuildsGpuPrices(
    fs.readFileSync(BUILDS_FILE, 'utf-8'),
    approvedCards
  );

  if (buildsUpdated) {
    fs.writeFileSync(BUILDS_FILE, buildsContent, 'utf-8');
    console.log(`✓ Synced dependent GPU prices in: ${BUILDS_FILE}`);
  }

  // 3. Save the audit log (this run was added above)
  fs.writeFileSync(AUDIT_LOG_FILE, JSON.stringify(auditLogs, null, 2), 'utf-8');
  console.log(`✓ Audit log saved to: ${AUDIT_LOG_FILE}`);

  // 4. Update pending review file
  reviewData.reviewStatus = heldCards.length > 0 ? 'PARTIALLY_APPLIED' : 'APPLIED';
  reviewData.appliedAt = new Date().toISOString();
  reviewData.appliedCards = appliedSummary;
  fs.writeFileSync(REVIEW_FILE, JSON.stringify(reviewData, null, 2), 'utf-8');

  // Also update markdown review file
  const mdReviewPath = path.join(ROOT_DIR, 'PENDING_PRICE_REVIEW.md');
  if (fs.existsSync(mdReviewPath)) {
    const md = fs.readFileSync(mdReviewPath, 'utf-8');
    const status = heldCards.length > 0
      ? `> **Applied:** ${approvedCards.length} card(s). **Held:** ${held.map(h => `${h.card.name} (${h.reason})`).join('; ')}.`
      : `> **Applied:** all ${approvedCards.length} cards.`;
    // Insert the status under the title line
    const [title, ...rest] = md.split('\n');
    fs.writeFileSync(mdReviewPath, [title, '', status, ...rest].join('\n'), 'utf-8');
  }

  // 5. Price-drop alerts are not sent here: these prices are not live until they are reviewed,
  // merged and deployed. Alerts go out after deploy (or run `npm run alerts:check` by hand).

  // 6. Build validation
  console.log('\nValidating build with `npm run build`...');
  try {
    execSync('npm run build', { cwd: ROOT_DIR, stdio: 'inherit' });
    console.log('✓ Build successful!');
  } catch (err) {
    console.error('❌ Build failed after price update. Please check files.');
    process.exit(1);
  }

  console.log('\n====================================================');
  console.log('🎉 PRICE UPDATE SUCCESSFULLY APPLIED!');
  console.log('====================================================');
  console.table(appliedSummary.map(s => ({
    GPU: s.name,
    'Old Price': s.oldPrice === null ? 'new' : `$${s.oldPrice}`,
    'New Price': `$${s.newPrice}`,
    Change: s.oldPrice === null ? 'first price' : (s.diff >= 0 ? `+$${s.diff}` : `-$${Math.abs(s.diff)}`),
    '$/GB VRAM': `$${s.pricePerGb.toFixed(2)}`
  })));
  console.log('\nYou can now commit and push the updated prices:');
  console.log('git add . && git commit -m "chore: weekly used GPU price update" && git push\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  applyPrices();
}
