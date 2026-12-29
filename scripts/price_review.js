// Shared logic for the weekly price review: what to search for, which listings count, how a
// proposed price is worked out, and the review files that `npm run prices:apply` reads.
// Every fetcher (browser scraper, eBay API) hands its listings to priceCard() so the rules
// live in one place.
import fs from 'fs';
import path from 'path';
import { GPUS_DATA } from '../src/data/gpus.js';

/** A card needs at least this many usable listings, or it gets no proposed change. */
export const MIN_LISTINGS = 3;
/** Proposals that move the price more than this (vs the live site price) are held for review. */
export const SWING_LIMIT_PCT = 15;
/** Active Buy-It-Now asking prices sit above what cards sell for; this spread is taken off. */
export const ASKING_TO_SOLD = 0.96;

export const STATUS = {
  APPROVED: 'APPROVED',          // applied by prices:apply
  FLAGGED_SWING: 'FLAGGED_SWING', // big move: held until someone approves it
  FLAGGED_FIRST_PRICE: 'FLAGGED_FIRST_PRICE', // newly tracked GPU, no price yet: held until someone approves it
  NO_DATA: 'NO_DATA'              // not enough listings: no change proposed, never applied
};

/** A newly added GPU row has no price until its first approved review. */
const hasPrice = (price) => typeof price === 'number' && price > 0;

// Terms that mark a listing as not a working card, whatever the GPU
export const GLOBAL_EXCLUDE_TERMS = [
  'not working', 'defective', 'no post', 'failed', 'partially works',
  'for parts', 'for part', 'parts only', 'for repair', 'part/repair', 'parts/repair',
  'read description', 'read desc', 'read discription', 'read',
  'as is', 'as-is', 'as/is', 'broken', 'water damage', 'damaged',
  'non-working', 'non working', 'non-functional', 'non functional',
  'dead', 'no video', 'does not boot', 'overheating', 'rust',
  'board only', 'cooler only', 'box only', 'heatsink only', 'shroud only',
  'nvlink', 'bridge', 'untested',
  'gaming pc', 'gaming desktop', 'custom pc', 'desktop pc',
  'lot of' // multi-card lots: the price covers several cards
];

// Terms that match as whole words only (\b...\b), so "Trusted Seller" does not trip "rust"
// and "VR Ready" / "Threadripper" do not trip "read"
export const GLOBAL_EXCLUDE_WORDS = new Set(['dead', 'rust', 'read']);

export function matchesExcludeTerm(title, term) {
  if (GLOBAL_EXCLUDE_WORDS.has(term)) {
    return new RegExp(`\\b${term}\\b`, 'i').test(title);
  }
  return title.includes(term);
}

// eBay search terms and sanity bounds per tracked GPU. A listing only counts if its title matches the
// target's titlePattern (case-insensitive regex), i.e. names the card: eBay mixes unrelated sold
// listings into results (Apple Mac minis turned up in the RTX A5000 search) and those can sit inside
// the price bounds without tripping any exclude keyword. Names, VRAM and the current price come
// from src/data/gpus.js, so there is no second copy of the price here to go stale.
export const SEARCH_TARGETS = [
  // The tracked card is the base 3090: the 3090 Ti is excluded in the query and by rejectPattern
  { id: 'rtx-3090', titlePattern: '3090', rejectPattern: String.raw`3090\s*-?\s*ti\b`, rejectSystems: true, category: '27386', query: 'RTX 3090 -ti', queries: ['RTX 3090 -ti'], pageSize: 240, pages: 2, minSensiblePrice: 450, maxSensiblePrice: 1000, excludeKeywords: ['parts', 'box only', 'broken', 'cooler only', 'shroud', 'waterblock', 'damaged', 'read description', 'for repair', 'board for', 'no fans', 'heatsink only'] },
  { id: 'rtx-4090', titlePattern: '4090', rejectPattern: String.raw`\b(3090|4080|4070|3080|5090|5080)\b|not\s*4090`, rejectSystems: true, category: '27386', query: 'RTX 4090 24GB -(box,cooler,broken,parts,shroud,waterblock,damaged,read)', queries: ['RTX 4090 24GB -(box,cooler,broken,parts,shroud,waterblock,damaged,read)'], pageSize: 240, pages: 2, minSensiblePrice: 1100, maxSensiblePrice: 2200, excludeKeywords: ['parts', 'box only', 'broken', 'cooler only', 'shroud', 'waterblock', 'damaged', 'read description', 'for repair'] },
  { id: 'rx-7900-xtx', titlePattern: '7900\\s*xtx', category: '27386', query: 'RX 7900 XTX 24GB -(box,cooler,broken,parts,shroud,waterblock,damaged,pc,desktop)', minSensiblePrice: 550, maxSensiblePrice: 1400, excludeKeywords: ['parts', 'box only', 'broken', 'cooler only', 'shroud', 'waterblock', 'xt ', '7900 xt -xtx'] },
  { id: 'rtx-4060-ti-16gb', titlePattern: '4060\\s*ti', category: '27386', query: 'RTX 4060 Ti 16GB -(8GB,box,broken,parts)', minSensiblePrice: 280, maxSensiblePrice: 520, excludeKeywords: ['8gb', '8 gb', 'parts', 'box only', 'broken'] },
  { id: 'rtx-3060-12gb', titlePattern: '3060', category: '27386', query: 'RTX 3060 12GB -(8GB,box,cooler,broken,parts)', minSensiblePrice: 150, maxSensiblePrice: 400, excludeKeywords: ['8gb', '8 gb', 'parts', 'box only', 'broken'] },
  { id: 'tesla-p40', titlePattern: 'p40', category: '27386', query: 'Tesla P40 24GB -(cooler,fan,bracket,shroud,parts,heatsink)', minSensiblePrice: 120, maxSensiblePrice: 400, excludeKeywords: ['fan only', 'shroud only', 'bracket', 'parts only', 'heatsink', 'cooler only', 'p4 ', 'k80', 'm40', 'p100', '8gb', '16gb'] },
  { id: 'rtx-4080-super', titlePattern: '4080', category: '27386', query: 'RTX 4080 Super 16GB -(box,cooler,broken,parts)', minSensiblePrice: 650, maxSensiblePrice: 1400, excludeKeywords: ['parts', 'box only', 'broken', 'cooler only'] },
  { id: 'rtx-3080-10gb', titlePattern: '3080', category: '27386', query: 'RTX 3080 10GB -(12GB,box,cooler,broken,parts)', minSensiblePrice: 260, maxSensiblePrice: 500, excludeKeywords: ['12gb', '12 gb', 'parts', 'box only', 'broken'] },
  { id: 'rtx-a5000', titlePattern: 'a5000', rejectSystems: true, category: '27386', query: 'RTX A5000 24GB -(box,cooler,broken,parts,laptop,mobile)', pageSize: 240, minSensiblePrice: 850, maxSensiblePrice: 3000, excludeKeywords: ['16gb', '16 gb', 'laptop', 'mobile', 'parts', 'box only', 'broken'] },
  // The row prices the 64GB configuration, so larger-memory listings are excluded
  { id: 'mac-studio-m2-ultra', titlePattern: 'm2\\s*ultra', category: '', query: 'Mac Studio M2 Ultra 64GB -(Max,128GB,192GB,broken,parts,box,m1,m3)', minSensiblePrice: 1900, maxSensiblePrice: 4200, excludeKeywords: ['m2 max', 'm1 max', '128gb', '128 gb', '192gb', '192 gb', 'parts only', 'box only', 'broken', 'accessory'] },
  // Catalog refresh batch 1 (2026-10-16). Unpriced until their first price is approved.
  // Sensible-price bounds are deliberately wide; the first review is checked by hand.
  { id: 'rtx-5090', titlePattern: '5090', category: '27386', query: 'RTX 5090 32GB -(box,cooler,broken,parts,waterblock,damaged,read,pc,desktop,system,laptop)', minSensiblePrice: 1500, maxSensiblePrice: 9000, excludeKeywords: ['parts', 'box only', 'broken', 'cooler only', 'shroud', 'waterblock', 'damaged', 'read description', 'for repair', 'laptop'] },
  { id: 'rtx-5080', titlePattern: '5080', category: '27386', query: 'RTX 5080 16GB -(box,cooler,broken,parts,pc,desktop,system,laptop)', minSensiblePrice: 700, maxSensiblePrice: 2600, excludeKeywords: ['parts', 'box only', 'broken', 'cooler only', 'laptop', '5070', '5090'] },
  { id: 'rtx-5060-ti-16gb', titlePattern: '5060\\s*ti', category: '27386', query: 'RTX 5060 Ti 16GB -(8GB,box,broken,parts,laptop)', minSensiblePrice: 300, maxSensiblePrice: 1300, excludeKeywords: ['8gb', '8 gb', 'parts', 'box only', 'broken', 'laptop'] },
  { id: 'rtx-pro-6000-blackwell', titlePattern: 'pro\\s*6000', rejectSystems: true, category: '27386', query: 'RTX PRO 6000 Blackwell 96GB -(Max-Q,server,box,broken,parts)', minSensiblePrice: 5000, maxSensiblePrice: 22000, excludeKeywords: ['max-q', 'max q', 'server edition', 'ada', 'parts', 'box only', 'broken'] },
  { id: 'arc-pro-b60', titlePattern: 'b60', category: '27386', query: 'Arc Pro B60 24GB -(dual,48GB,B50,box,broken,parts)', minSensiblePrice: 350, maxSensiblePrice: 1500, excludeKeywords: ['dual', '48gb', '48 gb', 'b50', 'b580', 'b70', 'parts', 'box only', 'broken'] },
  { id: 'radeon-ai-pro-r9700', titlePattern: 'r9700', category: '27386', query: 'Radeon AI PRO R9700 32GB -(box,broken,parts)', minSensiblePrice: 900, maxSensiblePrice: 2800, excludeKeywords: ['parts', 'box only', 'broken', '9070'] },
  { id: 'strix-halo-128gb', titlePattern: 'max\\+?\\s*395', category: '', query: 'Ryzen AI Max+ 395 128GB mini PC -(64GB,32GB,laptop,tablet,parts,broken)', minSensiblePrice: 1300, maxSensiblePrice: 4500, excludeKeywords: ['64gb', '64 gb', '32gb', '32 gb', 'laptop', 'tablet', 'z13', 'flow', 'barebone', 'parts', 'broken'] },
  { id: 'dgx-spark', titlePattern: 'spark|gn100', category: '', query: 'NVIDIA DGX Spark 128GB -(parts,broken,box)', minSensiblePrice: 2500, maxSensiblePrice: 9000, excludeKeywords: ['parts', 'box only', 'broken', 'cable', 'ascent', 'gx10'] },
  { id: 'mac-studio-m3-ultra', titlePattern: 'm3\\s*ultra', category: '', query: 'Mac Studio M3 Ultra 96GB -(256GB,512GB,M4,M2,M1,broken,parts,box)', minSensiblePrice: 2500, maxSensiblePrice: 6500, excludeKeywords: ['256gb', '256 gb', '512gb', '512 gb', 'm4 max', 'm2', 'm1', 'parts only', 'box only', 'broken'] }
];

/** Search targets joined with the live name, VRAM and current price from gpus.js. */
export function reviewTargets(gpus = GPUS_DATA) {
  return SEARCH_TARGETS.map(t => {
    const gpu = gpus.find(g => g.id === t.id);
    if (!gpu) throw new Error(`price review: ${t.id} is not in GPUS_DATA`);
    return { ...t, name: gpu.name, vram: gpu.vram, currentPrice: gpu.usedStreetPrice };
  });
}

// Complete computers that merely contain the card: prebuilt/gaming/workstation PCs, a CPU model,
// a system drive in the title, or a named workstation line. Only applied to targets with
// rejectSystems (a graphics card tracked on its own).
export const SYSTEM_TITLE_PATTERN = String.raw`\b(gaming|desktop|workstation|tower|full)\s+(pc|computer)\b|\bprebuilt\b|\bi[3579][- ]\d{4,5}|\bryzen\s*[3579]\s*\d{4}|\bthreadripper\b|\bxeon\b|\b\d+\s*(tb|gb)\s*(ssd|nvme|hdd)\b|\bprecision\s*\d{4}\b|\bthinkstation\b|\bhp\s*z\d\b|\bz[2468]\s*g\d\b|\baurora\s*r\d+\b`;
const SYSTEM_TITLE_RE = new RegExp(SYSTEM_TITLE_PATTERN, 'i');
// System RAM ("32GB DDR5", "64GB RAM") also marks a complete system, except when the amount is the
// card's own VRAM: GPU sellers often write "24gb RAM" for the card's memory (an Oct 16 RTX 4090
// listing did), while a system advertising exactly that much RAM is rare.
const SYSTEM_RAM_RE = /\b(\d{1,4})\s*gb\s*(ddr[345]|ram)\b/gi;

/** True when the title describes a complete computer rather than the card on its own. */
export function looksLikeSystem(title, target) {
  if (SYSTEM_TITLE_RE.test(title)) return true;
  return [...title.matchAll(SYSTEM_RAM_RE)].some(m => Number(m[1]) !== target.vram);
}

// Clear multi-card lot/pair phrasing for single-card GPU targets (category === '27386').
// Avoids false positives on GPU cooler names ("Ventus 2X", "Shadow 2X", "Ventus 3X", "Inspire 3X")
// and port specs ("4x DisplayPort").
export const MULTI_CARD_LOT_PATTERN = String.raw`\bmatched\s+pair\b|\bpair\s+of\b|\b(?:set|bundle)\s+of\s+[2-9]\b|\bqty[:\s]*[2-9]\b|^(?:new\s+listing\s*)?\(?[2-9]\s*x\b|\b[2-9]\s*x\s+(?:pair|matched|cards|gpus|units)\b|\b(?:pair|matched)\b.*\b[2-9]\s*x\b`;
const MULTI_CARD_LOT_RE = new RegExp(MULTI_CARD_LOT_PATTERN, 'i');

/** True when the title describes a multi-card lot or pair rather than a single GPU. */
export function looksLikeMultiCardLot(title) {
  return MULTI_CARD_LOT_RE.test(title);
}

/**
 * Why a listing does not count for a target, or null if it is usable. Reasons, in the order
 * they are checked: invalid, excluded-term (global), excluded-keyword (target), title-mismatch
 * (does not name the card), wrong-variant (target's rejectPattern, e.g. 3090 Ti), complete-system
 * (targets with rejectSystems), multi-card-lot (single-card targets in category 27386),
 * out-of-range (outside the sensible price bounds).
 */
export function listingRejection(listing, target) {
  const title = String(listing.title || '').replace(/opens in a new window.*/i, '').trim().toLowerCase();
  const price = Number(listing.price);
  if (!title || !Number.isFinite(price) || title.includes('shop on ebay')) return 'invalid';
  if (GLOBAL_EXCLUDE_TERMS.some(term => matchesExcludeTerm(title, term))) return 'excluded-term';
  if (target.excludeKeywords.some(kw => title.includes(kw.toLowerCase()))) return 'excluded-keyword';
  if (!new RegExp(target.titlePattern, 'i').test(title)) return 'title-mismatch'; // the title must name the card
  if (target.rejectPattern && new RegExp(target.rejectPattern, 'i').test(title)) return 'wrong-variant';
  if (target.rejectSystems && looksLikeSystem(title, target)) return 'complete-system';
  if (target.category === '27386' && looksLikeMultiCardLot(title)) return 'multi-card-lot';
  if (price < target.minSensiblePrice || price > target.maxSensiblePrice) return 'out-of-range';
  return null;
}

/** True when a listing looks like a working card of this target within its sensible price range. */
export function isUsableListing(listing, target) {
  return listingRejection(listing, target) === null;
}

/**
 * One entry per eBay item: the same sale can come back from several query variants or pages.
 * Only the item ID is trusted; two real sales can share a title and price, so listings without
 * an ID are always kept.
 */
export function dedupeListings(listings) {
  const seen = new Set();
  return (listings || []).filter(l => {
    if (!l.itemId) return true;
    if (seen.has(l.itemId)) return false;
    seen.add(l.itemId);
    return true;
  });
}

const pick = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];

/**
 * Computes earliest and latest sold dates (YYYY-MM-DD, UTC) from a list of usable listings.
 * Returns { soldWindowStart: null, soldWindowEnd: null } when no listing carries a parseable soldDate.
 */
export function computeSoldWindow(listings) {
  const timestamps = (listings || [])
    .map(l => {
      if (!l || !l.soldDate) return NaN;
      const cleaned = String(l.soldDate).replace(/^(?:Sold|Ended)\s+/i, '').trim();
      return cleaned ? Date.parse(`${cleaned} UTC`) : NaN;
    })
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  if (timestamps.length === 0) {
    return { soldWindowStart: null, soldWindowEnd: null };
  }
  return {
    soldWindowStart: new Date(timestamps[0]).toISOString().slice(0, 10),
    soldWindowEnd: new Date(timestamps[timestamps.length - 1]).toISOString().slice(0, 10)
  };
}

/**
 * The review card for one GPU.
 * source: 'REAL_EBAY_SOLD' (sold prices, used as they are) or an active-listings source
 * ('EBAY_BROWSE_API', 'REAL_EBAY_ACTIVE_COMPS'), whose asking prices get the ASKING_TO_SOLD spread.
 * Fewer than MIN_LISTINGS usable listings gives a NO_DATA card that proposes no change.
 */
export function priceCard(target, rawListings, source, { error } = {}) {
  const listings = dedupeListings(rawListings).filter(l => isUsableListing(l, target));
  const base = { id: target.id, name: target.name, vram: target.vram, currentPrice: target.currentPrice, sampleCount: listings.length };

  if (listings.length < MIN_LISTINGS) {
    return {
      ...base,
      proposedPrice: target.currentPrice,
      priceLow: null,
      priceHigh: null,
      changePct: 0,
      status: STATUS.NO_DATA,
      source: 'NO_DATA',
      soldWindowStart: null,
      soldWindowEnd: null,
      notes: `Only ${listings.length} usable listing${listings.length === 1 ? '' : 's'}${error ? ` (${error})` : ''}; no change proposed. Needs at least ${MIN_LISTINGS}.`,
      recentSamples: listings.slice(0, 5)
    };
  }

  const sorted = listings.map(l => Number(l.price)).sort((a, b) => a - b);
  const spread = source === 'REAL_EBAY_SOLD' ? 1 : ASKING_TO_SOLD;
  const median = pick(sorted, 0.5);
  const proposedPrice = Math.round(median * spread);
  const priceLow = Math.round(pick(sorted, 0.15) * spread);
  const priceHigh = Math.round(pick(sorted, 0.85) * spread);
  // vs the live site price; a first price has nothing to compare against, so it is always held
  const firstPrice = !hasPrice(target.currentPrice);
  const changePct = firstPrice ? null : parseFloat((((proposedPrice - target.currentPrice) / target.currentPrice) * 100).toFixed(1));
  let status;
  if (firstPrice) status = STATUS.FLAGGED_FIRST_PRICE;
  else status = Math.abs(changePct) > SWING_LIMIT_PCT ? STATUS.FLAGGED_SWING : STATUS.APPROVED;

  return {
    ...base,
    proposedPrice,
    priceLow,
    priceHigh,
    changePct,
    status,
    source,
    ...computeSoldWindow(listings),
    notes: spread === 1
      ? `${listings.length} sold listings (median $${median}).`
      : `${listings.length} active Buy-It-Now listings (median asking $${median}, -${Math.round((1 - ASKING_TO_SOLD) * 100)}% to estimate sold price).`,
    recentSamples: listings.slice(0, 5)
  };
}

const SOURCE_LABEL = { REAL_EBAY_SOLD: 'Sold listings', REAL_EBAY_ACTIVE_COMPS: 'Active listings (scraped)', EBAY_BROWSE_API: 'Active listings (eBay API)', NO_DATA: 'No data' };
const STATUS_LABEL = { APPROVED: 'Approved', FLAGGED_SWING: `Held: moves more than ${SWING_LIMIT_PCT}%`, FLAGGED_FIRST_PRICE: 'Held: first price, needs approval', NO_DATA: 'No change: not enough listings' };
const money = (n) => (n === null || n === undefined ? '—' : `$${Number(n).toLocaleString('en-US')}`);

/** Markdown summary of a review, for PENDING_PRICE_REVIEW.md and pull request descriptions. */
export function reviewMarkdown(cards, date = new Date()) {
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const lines = [
    `# Weekly Used GPU Price Review — ${day}`,
    '',
    `Approved cards are applied by \`npm run prices:apply\`. Cards held for a big move, or for a newly tracked GPU's first price, are not applied until their status is changed to APPROVED in \`data/pending_price_review.json\`. Cards with no data keep their current price.`,
    '',
    '| GPU | Current | Proposed | Change | Range | Listings | Source | Status |',
    '| :--- | ---: | ---: | ---: | :--- | ---: | :--- | :--- |'
  ];
  for (const c of cards) {
    const diff = c.proposedPrice - c.currentPrice;
    let change;
    if (c.status === STATUS.NO_DATA) change = '—';
    else if (c.changePct === null) change = 'first price';
    else change = `${diff >= 0 ? '+' : '-'}$${Math.abs(diff)} (${c.changePct >= 0 ? '+' : ''}${c.changePct}%)`;
    const range = c.priceLow === null ? '—' : `${money(c.priceLow)} – ${money(c.priceHigh)}`;
    lines.push(`| ${c.name} | ${money(c.currentPrice)} | ${c.status === STATUS.NO_DATA ? '—' : `**${money(c.proposedPrice)}**`} | ${change} | ${range} | ${c.sampleCount} | ${SOURCE_LABEL[c.source] || c.source} | ${STATUS_LABEL[c.status] || c.status} |`);
  }
  lines.push('', '### Sample listings');
  for (const c of cards) {
    if (!c.recentSamples || c.recentSamples.length === 0) continue;
    lines.push('', `- **${c.name}**`);
    for (const s of c.recentSamples) lines.push(`  - ${money(s.price)} — ${String(s.title).replace(/\|/g, '/')}`);
  }
  return lines.join('\n') + '\n';
}

/** Writes data/pending_price_review.json and PENDING_PRICE_REVIEW.md. */
export function writeReview(cards, { rootDir, date = new Date(), fetchedWith } = {}) {
  const payload = {
    scrapedAt: date.toISOString(),
    reviewStatus: 'PENDING_REVIEW',
    fetchedWith,
    note: 'Check this file before applying. Change a held card to APPROVED (or edit proposedPrice) to apply it. Then run: npm run prices:apply',
    cards
  };
  fs.mkdirSync(path.join(rootDir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, 'data', 'pending_price_review.json'), JSON.stringify(payload, null, 2) + '\n', 'utf-8');
  fs.writeFileSync(path.join(rootDir, 'PENDING_PRICE_REVIEW.md'), reviewMarkdown(cards, date), 'utf-8');
  return payload;
}

/**
 * Splits review cards into the ones prices:apply may apply and the ones it must hold, with the
 * reason. A card is applied only if it is APPROVED, has a sane price and range, and was priced
 * against the price the site shows now (a review file left over from before another update is
 * stale and must not overwrite newer prices).
 */
export function selectApplicable(cards, gpus = GPUS_DATA) {
  const apply = [];
  const held = [];
  for (const card of cards) {
    const gpu = gpus.find(g => g.id === card.id);
    let reason = null;
    if (!gpu) reason = 'unknown GPU';
    else if (card.status !== STATUS.APPROVED) reason = card.status;
    else if (card.source === 'NO_DATA') reason = STATUS.NO_DATA;
    else if (card.currentPrice !== gpu.usedStreetPrice) reason = `stale review: priced against $${card.currentPrice}, site is now $${gpu.usedStreetPrice}`;
    else if (!(card.proposedPrice > 0) || !(card.priceLow > 0) || !(card.priceHigh >= card.priceLow)) reason = 'invalid price or range';
    if (reason) held.push({ card, reason });
    else apply.push(card);
  }
  return { apply, held };
}
