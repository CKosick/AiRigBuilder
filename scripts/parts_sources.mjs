// Source adapters and variant identity guards for the daily non-GPU parts check.
// Supports Amazon Creators API (OAuth2 LWA + catalog/v1/getItems), Keepa API fallback,
// Apple Store headless Chromium reader, GPU pipeline divergence checks, and manual NO_DATA markers.

export const CREATORS_TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
export const CREATORS_GET_ITEMS_URL = 'https://creatorsapi.amazon/catalog/v1/getItems';
export const KEEPA_PRODUCT_URL = 'https://api.keepa.com/product';
export const APPLE_MAC_STUDIO_URL = 'https://www.apple.com/shop/buy-mac/mac-studio';

export const PART_STATUS = {
  IN_STOCK: 'IN_STOCK',
  SCARCE: 'SCARCE',
  UNAVAILABLE: 'UNAVAILABLE',
  NO_DATA: 'NO_DATA',
  VARIANT_SUSPECT: 'VARIANT_SUSPECT',
  GPU_PIPELINE: 'GPU_PIPELINE',
  GPU_DIVERGENCE: 'GPU_DIVERGENCE'
};

export const CREATORS_DEFAULT_RESOURCES = [
  'itemInfo.title',
  'itemInfo.byLineInfo',
  'offersV2.listings.price',
  'offersV2.listings.availability',
  'offersV2.listings.condition',
  'offersV2.listings.merchantInfo',
  'offersV2.listings.deliveryInfo',
  'offersV2.listings.isBuyBoxWinner'
];

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeTitle(raw) {
  return String(raw || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/×/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Matches an expected or forbidden token against a normalized title.
 * Handles boundaries for numeric specs (capacity, wattage, model numbers) and skips
 * per-DIMM kit multipliers like "2x32GB" when checking forbidden single-kit sizes.
 */
export function matchesToken(rawTitle, token, { isForbidden = false } = {}) {
  const title = normalizeTitle(rawTitle);
  const tok = normalizeTitle(token);
  if (!title || !tok) return false;

  // Capacity token (e.g. "32GB", "16GB", "2TB", "48GB")
  const capMatch = tok.match(/^(\d+)\s*(GB|TB)$/i);
  if (capMatch) {
    const [, num, unit] = capMatch;
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(num)}\\s*${unit}(?![a-z0-9])`, 'gi');
    if (!isForbidden) return re.test(title);
    for (const m of title.matchAll(re)) {
      const before = title.slice(0, m.index + (m[0].length - `${num}${unit}`.length));
      // Ignore DIMM/stick layout prefixes such as "(2x32GB)" or "4 x 48GB"
      if (/\b[248]\s*x\s*$/i.test(before)) continue;
      return true;
    }
    return false;
  }

  // Wattage token (e.g. "1000W", "650W")
  const wattMatch = tok.match(/^(\d+)\s*W$/i);
  if (wattMatch) {
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(wattMatch[1])}\\s*W(?![a-z0-9])`, 'i');
    return re.test(title);
  }

  // Numeric/alphanumeric model token (e.g. "5600", "5600X", "DDR4", "B550", "X870E")
  if (/^[a-z0-9.-]+$/i.test(tok)) {
    const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(tok)}(?![a-z0-9])`, 'i');
    return re.test(title);
  }

  // Multi-word phrase with optional flexible spacing around punctuation
  const phrasePattern = escapeRegex(tok).replace(/\\ /g, '\\s+');
  const re = new RegExp(`(?:^|[^a-z0-9])${phrasePattern}(?![a-z0-9])`, 'i');
  return re.test(title);
}

/**
 * Checks a live product title/label against a registry entry's expectedTokens.
 * Returns { ok, missing, forbiddenHits, reason }.
 */
export function validateVariantTokens(rawTitle, expectedTokens = {}) {
  const title = normalizeTitle(rawTitle);
  if (!title) {
    return { ok: false, missing: ['<title>'], forbiddenHits: [], reason: 'Missing title' };
  }

  const required = expectedTokens?.required || [];
  const anyOf = expectedTokens?.anyOf || [];
  const forbidden = expectedTokens?.forbidden || [];

  const missing = [];
  for (const tok of required) {
    if (!matchesToken(title, tok, { isForbidden: false })) {
      missing.push(tok);
    }
  }
  for (const group of anyOf) {
    if (Array.isArray(group) && group.length > 0 && !group.some(t => matchesToken(title, t, { isForbidden: false }))) {
      missing.push(`oneOf(${group.join('|')})`);
    }
  }

  const forbiddenHits = [];
  for (const tok of forbidden) {
    if (matchesToken(title, tok, { isForbidden: true })) {
      forbiddenHits.push(tok);
    }
  }

  const ok = missing.length === 0 && forbiddenHits.length === 0;
  const parts = [];
  if (missing.length) parts.push(`missing [${missing.join(', ')}]`);
  if (forbiddenHits.length) parts.push(`unexpected [${forbiddenHits.join(', ')}]`);
  return {
    ok,
    missing,
    forbiddenHits,
    reason: ok ? null : `Title "${title}" mismatch: ${parts.join('; ')}`
  };
}

function roundWholeDollar(amount) {
  return typeof amount === 'number' && Number.isFinite(amount) ? Math.round(amount) : null;
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// ============================================================================
// Amazon Creators API Adapter (PA-API 5.0 replacement via LWA OAuth2 + GetItems)
// ============================================================================

export async function getCreatorsAccessToken({
  credentialId,
  credentialSecret,
  fetchImpl = fetch,
  tokenUrl = CREATORS_TOKEN_URL
}) {
  if (!credentialId || !credentialSecret) {
    throw new Error('Missing AMAZON_CREATORS_CREDENTIAL_ID or AMAZON_CREATORS_CREDENTIAL_SECRET');
  }
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: credentialId,
    client_secret: credentialSecret,
    scope: 'creators:catalog:readonly'
  }).toString();

  const res = await fetchImpl(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload.access_token) {
    const detail = payload.error_description || payload.error || `HTTP ${res.status}`;
    throw new Error(`Creators API OAuth2 failed (${res.status}): ${detail}`);
  }
  return payload.access_token;
}

function extractMoneyAmount(money) {
  if (!money) return null;
  if (typeof money.amount === 'number' && Number.isFinite(money.amount)) return money.amount;
  if (typeof money.value === 'number' && Number.isFinite(money.value)) return money.value;
  if (typeof money.displayAmount === 'string') {
    const n = Number(money.displayAmount.replace(/[^0-9.]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function extractListingPriceInclShipping(listing) {
  const base = extractMoneyAmount(listing?.price?.money || listing?.price);
  if (base === null || base <= 0) return null;
  const ship = extractMoneyAmount(listing?.deliveryInfo?.shippingCost?.money || listing?.deliveryInfo?.shippingCost) ?? 0;
  return Number((base + Math.max(0, ship)).toFixed(2));
}

function listingConditionIsNew(listing) {
  const val = String(listing?.condition?.value || listing?.condition?.displayValue || 'New').toLowerCase();
  return !val || val === 'new' || val.includes('new');
}

function listingInStock(listing) {
  const type = String(listing?.availability?.type || listing?.availability?.message || '').toLowerCase();
  if (/out[_\s-]*of[_\s-]*stock|unavailable/.test(type)) return false;
  return true;
}

function formatCreatorsFulfillment(listing) {
  const name = listing?.merchantInfo?.name || 'Unknown';
  const isAmz = /^amazon(\.com)?$/i.test(name.trim());
  if (isAmz) return { seller: 'Amazon.com', fulfillment: 'Amazon 1P', is1P: true };
  const isFba = Boolean(listing?.deliveryInfo?.isAmazonFulfilled);
  return {
    seller: name,
    fulfillment: isFba ? 'FBA' : '3P FBM',
    is1P: false
  };
}

/** Parses one Amazon Creators API `item` according to the registry entry's basis. */
export function parseCreatorsItem(item, registryEntry) {
  const title = item?.itemInfo?.title?.displayValue || item?.title || '';
  const variant = validateVariantTokens(title, registryEntry?.expectedTokens);
  if (title && !variant.ok) {
    return {
      status: PART_STATUS.VARIANT_SUSPECT,
      availability: PART_STATUS.VARIANT_SUSPECT,
      title,
      measuredPrice: null,
      price: null,
      seller: null,
      fulfillment: null,
      note: variant.reason
    };
  }

  const listings = (item?.offersV2?.listings || []).filter(l => listingConditionIsNew(l) && listingInStock(l));
  const priced = listings
    .map(l => ({ listing: l, total: extractListingPriceInclShipping(l) }))
    .filter(x => x.total !== null)
    .sort((a, b) => a.total - b.total);

  if (priced.length === 0) {
    return {
      status: PART_STATUS.UNAVAILABLE,
      availability: PART_STATUS.UNAVAILABLE,
      title,
      measuredPrice: null,
      price: null,
      seller: null,
      fulfillment: null,
      note: 'No active New offer in Creators API OffersV2'
    };
  }

  const buyBox = priced.find(x => x.listing?.isBuyBoxWinner) || priced[0];
  const lowest = priced[0];
  const buyBoxMeta = formatCreatorsFulfillment(buyBox.listing);
  const lowestMeta = formatCreatorsFulfillment(lowest.listing);

  // If part is configured as SCARCE (or only 3P offers remain), follow Phase 2 SCARCE rule
  const has1POffer = priced.some(x => formatCreatorsFulfillment(x.listing).is1P);
  if (registryEntry?.basis === 'lowest_credible_new' || !has1POffer) {
    const chosen = registryEntry?.basis === 'lowest_credible_new' ? lowest : buyBox;
    const meta = registryEntry?.basis === 'lowest_credible_new' ? lowestMeta : buyBoxMeta;
    const status = has1POffer && registryEntry?.basis !== 'lowest_credible_new'
      ? PART_STATUS.IN_STOCK
      : PART_STATUS.SCARCE;
    return {
      status,
      availability: status,
      title,
      measuredPrice: chosen.total,
      price: roundWholeDollar(chosen.total),
      seller: meta.seller,
      fulfillment: meta.fulfillment,
      note: status === PART_STATUS.SCARCE ? '1P OOS or SCARCE basis; lowest credible New offer' : null
    };
  }

  return {
    status: PART_STATUS.IN_STOCK,
    availability: PART_STATUS.IN_STOCK,
    title,
    measuredPrice: buyBox.total,
    price: roundWholeDollar(buyBox.total),
    seller: buyBoxMeta.seller,
    fulfillment: buyBoxMeta.fulfillment,
    note: null
  };
}

export function createAmazonCreatorsAdapter({
  credentialId,
  credentialSecret,
  partnerTag = 'airigbuilder-20',
  marketplace = 'www.amazon.com',
  locale = 'en_US',
  fetchImpl = fetch,
  tokenUrl = CREATORS_TOKEN_URL,
  getItemsUrl = CREATORS_GET_ITEMS_URL
} = {}) {
  return {
    name: 'AMAZON_CREATORS_API',
    async fetchAsins(asinEntries) {
      const uniqueAsins = [...new Set(asinEntries.map(e => e.asin).filter(Boolean))];
      const results = new Map();
      if (uniqueAsins.length === 0) return results;

      const token = await getCreatorsAccessToken({ credentialId, credentialSecret, fetchImpl, tokenUrl });
      const itemsByAsin = new Map();

      for (const batch of chunk(uniqueAsins, 10)) {
        const res = await fetchImpl(getItemsUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'x-marketplace': marketplace
          },
          body: JSON.stringify({
            itemIds: batch,
            itemIdType: 'ASIN',
            locale,
            partnerTag,
            partnerType: 'Associates',
            resources: CREATORS_DEFAULT_RESOURCES
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data?.errors?.[0]?.message || data?.message || `HTTP ${res.status}`;
          for (const asin of batch) {
            itemsByAsin.set(asin, { error: `Creators API error (${res.status}): ${msg}` });
          }
          continue;
        }
        for (const item of data?.itemsResult?.items || []) {
          if (item?.asin) itemsByAsin.set(item.asin, { item });
        }
      }

      for (const entry of asinEntries) {
        const record = itemsByAsin.get(entry.asin);
        if (!record) {
          results.set(entry.key, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: null,
            measuredPrice: null,
            price: null,
            seller: null,
            fulfillment: null,
            note: `ASIN ${entry.asin} omitted by Creators API response`
          });
        } else if (record.error) {
          results.set(entry.key, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: null,
            measuredPrice: null,
            price: null,
            seller: null,
            fulfillment: null,
            note: record.error
          });
        } else {
          results.set(entry.key, parseCreatorsItem(record.item, entry));
        }
      }
      return results;
    }
  };
}

// ============================================================================
// Keepa API Fallback Adapter (EUR 49/mo if Creators API ineligible)
// ============================================================================

function centsToUsd(cents) {
  if (typeof cents !== 'number' || !Number.isFinite(cents) || cents < 0) return null;
  return Number((cents / 100).toFixed(2));
}

function latestCsvValue(arr) {
  if (!Array.isArray(arr) || arr.length < 2) return null;
  return arr[arr.length - 1];
}

/** Parses a Keepa product object into a standardized reading matching Phase 2 basis rules. */
export function parseKeepaProduct(product, registryEntry) {
  const title = product?.title || '';
  const variant = validateVariantTokens(title, registryEntry?.expectedTokens);
  if (title && !variant.ok) {
    return {
      status: PART_STATUS.VARIANT_SUSPECT,
      availability: PART_STATUS.VARIANT_SUSPECT,
      title,
      measuredPrice: null,
      price: null,
      seller: null,
      fulfillment: null,
      note: variant.reason
    };
  }

  const stats = product?.stats || {};
  const buyBoxBase = centsToUsd(stats.buyBoxPrice);
  const buyBoxShip = centsToUsd(stats.buyBoxShipping) ?? 0;
  const buyBoxTotal = buyBoxBase !== null && buyBoxBase > 0 ? Number((buyBoxBase + buyBoxShip).toFixed(2)) : null;

  // Keepa `offers`: condition 1 = New
  const newOffers = (product?.offers || [])
    .filter(o => o && (o.condition === undefined || o.condition === 1))
    .map(o => {
      // offerCSV packs [keepaTime, priceCents, shippingCents]
      let baseCents = -1;
      let shipCents = 0;
      if (Array.isArray(o.offerCSV) && o.offerCSV.length >= 3) {
        baseCents = o.offerCSV[o.offerCSV.length - 2];
        shipCents = Math.max(0, o.offerCSV[o.offerCSV.length - 1] ?? 0);
      } else if (typeof o.price === 'number') {
        baseCents = o.price;
        shipCents = Math.max(0, o.shipping ?? 0);
      }
      const total = baseCents > 0 ? Number(((baseCents + shipCents) / 100).toFixed(2)) : null;
      return { offer: o, total };
    })
    .filter(x => x.total !== null)
    .sort((a, b) => a.total - b.total);

  // Also check stats.current[0] (Amazon 1P) & stats.current[1] (3P New) when offers omitted
  const currentAmz = Array.isArray(stats.current) ? centsToUsd(stats.current[0]) : null;
  const currentNew = Array.isArray(stats.current) ? centsToUsd(stats.current[1]) : null;

  const is1PBuyBox = Boolean(stats.buyBoxIsAmazon);
  const buyBoxSeller = is1PBuyBox
    ? 'Amazon.com'
    : (stats.buyBoxSellerId || (stats.buyBoxIsFBA ? '3P FBA Seller' : '3P Seller'));
  const buyBoxFulfillment = is1PBuyBox ? 'Amazon 1P' : (stats.buyBoxIsFBA ? 'FBA' : '3P FBM');

  if (registryEntry?.basis === 'lowest_credible_new') {
    const lowest = newOffers[0];
    const measured = lowest ? lowest.total : (currentNew ?? buyBoxTotal);
    if (measured === null) {
      return {
        status: PART_STATUS.UNAVAILABLE,
        availability: PART_STATUS.UNAVAILABLE,
        title,
        measuredPrice: null,
        price: null,
        seller: null,
        fulfillment: null,
        note: 'Keepa reports no New offers available'
      };
    }
    const isAmz = lowest?.offer?.isAmazon || (!lowest && currentAmz === measured);
    const isFba = lowest?.offer?.isFBA ?? stats.buyBoxIsFBA;
    const seller = isAmz ? 'Amazon.com' : (lowest?.offer?.sellerId || buyBoxSeller);
    const fulfillment = isAmz ? 'Amazon 1P' : (isFba ? 'FBA' : '3P FBM');
    return {
      status: isAmz ? PART_STATUS.IN_STOCK : PART_STATUS.SCARCE,
      availability: isAmz ? PART_STATUS.IN_STOCK : PART_STATUS.SCARCE,
      title,
      measuredPrice: measured,
      price: roundWholeDollar(measured),
      seller,
      fulfillment,
      note: isAmz ? null : 'Keepa lowest credible 3P New offer'
    };
  }

  // Normal Buy Box New incl. shipping
  if (buyBoxTotal === null) {
    // Check if 3P new offers exist when Buy Box is suppressed/empty
    const lowest = newOffers[0];
    const fallbackNew = lowest?.total ?? currentNew ?? latestCsvValue(product?.csv?.[1]);
    if (fallbackNew !== null && fallbackNew > 0) {
      const normalized = fallbackNew > 2000 && !product?.offers && currentNew === null ? centsToUsd(fallbackNew) : fallbackNew;
      if (normalized !== null) {
        const isAmz = lowest?.offer?.isAmazon || false;
        return {
          status: isAmz ? PART_STATUS.IN_STOCK : PART_STATUS.SCARCE,
          availability: isAmz ? PART_STATUS.IN_STOCK : PART_STATUS.SCARCE,
          title,
          measuredPrice: normalized,
          price: roundWholeDollar(normalized),
          seller: lowest?.offer?.sellerId || '3P Seller',
          fulfillment: lowest?.offer?.isFBA ? 'FBA' : '3P FBM',
          note: 'Buy Box empty; Keepa lowest credible New offer'
        };
      }
    }
    return {
      status: PART_STATUS.UNAVAILABLE,
      availability: PART_STATUS.UNAVAILABLE,
      title,
      measuredPrice: null,
      price: null,
      seller: null,
      fulfillment: null,
      note: 'Keepa buyBoxPrice and New offers unavailable (-1)'
    };
  }

  // Buy Box present: confirm whether Buy Box condition is Used-only when Keepa flags buyBoxIsUsed
  if (stats.buyBoxIsUsed) {
    const lowest = newOffers[0];
    if (!lowest) {
      return {
        status: PART_STATUS.UNAVAILABLE,
        availability: PART_STATUS.UNAVAILABLE,
        title,
        measuredPrice: null,
        price: null,
        seller: buyBoxSeller,
        fulfillment: buyBoxFulfillment,
        note: 'Buy Box is Used-only with no New offers'
      };
    }
    return {
      status: PART_STATUS.SCARCE,
      availability: PART_STATUS.SCARCE,
      title,
      measuredPrice: lowest.total,
      price: roundWholeDollar(lowest.total),
      seller: lowest.offer?.sellerId || '3P Seller',
      fulfillment: lowest.offer?.isFBA ? 'FBA' : '3P FBM',
      note: 'Buy Box is Used; using lowest credible New offer'
    };
  }

  return {
    status: is1PBuyBox ? PART_STATUS.IN_STOCK : PART_STATUS.IN_STOCK,
    availability: PART_STATUS.IN_STOCK,
    title,
    measuredPrice: buyBoxTotal,
    price: roundWholeDollar(buyBoxTotal),
    seller: buyBoxSeller,
    fulfillment: buyBoxFulfillment,
    note: null
  };
}

export function createKeepaAdapter({
  apiKey,
  domain = 1,
  fetchImpl = fetch,
  productUrl = KEEPA_PRODUCT_URL
} = {}) {
  if (!apiKey) throw new Error('Missing KEEPA_API_KEY');
  return {
    name: 'KEEPA_API',
    async fetchAsins(asinEntries) {
      const uniqueAsins = [...new Set(asinEntries.map(e => e.asin).filter(Boolean))];
      const results = new Map();
      if (uniqueAsins.length === 0) return results;

      const productsByAsin = new Map();
      for (const batch of chunk(uniqueAsins, 100)) {
        const url = `${productUrl}?key=${encodeURIComponent(apiKey)}&domain=${domain}&asin=${encodeURIComponent(batch.join(','))}&stats=1&buybox=1&offers=20`;
        const res = await fetchImpl(url, { method: 'GET' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data?.error?.message || `HTTP ${res.status}`;
          for (const asin of batch) {
            productsByAsin.set(asin, { error: `Keepa API error (${res.status}): ${msg}` });
          }
          continue;
        }
        for (const p of data?.products || []) {
          if (p?.asin) productsByAsin.set(p.asin, { product: p });
        }
      }

      for (const entry of asinEntries) {
        const rec = productsByAsin.get(entry.asin);
        if (!rec) {
          results.set(entry.key, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: null,
            measuredPrice: null,
            price: null,
            seller: null,
            fulfillment: null,
            note: `ASIN ${entry.asin} omitted by Keepa API response`
          });
        } else if (rec.error) {
          results.set(entry.key, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: null,
            measuredPrice: null,
            price: null,
            seller: null,
            fulfillment: null,
            note: rec.error
          });
        } else {
          results.set(entry.key, parseKeepaProduct(rec.product, entry));
        }
      }
      return results;
    }
  };
}

// ============================================================================
// Apple Store Headless Adapter (M5 Ultra 256GB & 512GB)
// ============================================================================

export async function fetchLiveAppleMacStudioPrices() {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: 'en-US'
  });

  const out = {};
  try {
    const page = await context.newPage();
    await page.goto(APPLE_MAC_STUDIO_URL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1200);

    await page.locator('input[value="m5ultra"]').click({ force: true });
    await page.waitForTimeout(900);

    // 256GB (30-core CPU, 64-core GPU + 256GB + 1TB SSD)
    await page.locator('input[value="m5ultra-30-64"]').click({ force: true });
    await page.waitForTimeout(700);
    await page.locator('input[name="memory-dimensionMemory"][value="256gb"]').click({ force: true });
    await page.waitForTimeout(700);
    const price256Text = await page.locator('.rc-prices-fullprice, [data-autom="price"]').first().innerText();
    const m256 = price256Text.replace(/,/g, '').match(/\$(\d+(?:\.\d{2})?)/);

    // 512GB (36-core CPU, 80-core GPU + 512GB + 1TB SSD: check option delta + summary)
    await page.locator('input[value="m5ultra-36-80"]').click({ force: true });
    await page.waitForTimeout(700);
    const label512 = await page.locator('label').filter({ hasText: /512GB/i }).first().innerText();
    const base36Text = await page.locator('.rc-prices-fullprice, [data-autom="price"]').first().innerText();
    const mBase36 = base36Text.replace(/,/g, '').match(/\$(\d+(?:\.\d{2})?)/);
    const mDelta512 = label512.replace(/,/g, '').match(/\+\s*\$(\d+(?:\.\d{2})?)/);

    if (m256) {
      out['m5ultra-30-64-256gb-1tb'] = {
        title: 'Apple Mac Studio M5 Ultra (256GB)',
        measuredPrice: Number(m256[1]),
        status: PART_STATUS.IN_STOCK,
        seller: 'Apple.com',
        fulfillment: 'Apple Direct'
      };
    }
    if (mBase36 && mDelta512) {
      out['m5ultra-36-80-512gb-1tb'] = {
        title: 'Apple Mac Studio M5 Ultra (512GB)',
        measuredPrice: Number(mBase36[1]) + Number(mDelta512[1]),
        status: PART_STATUS.IN_STOCK,
        seller: 'Apple.com',
        fulfillment: 'Apple Direct'
      };
    }
  } finally {
    await browser.close();
  }
  return out;
}

export function createAppleStoreAdapter({ fetchApplePrices = fetchLiveAppleMacStudioPrices } = {}) {
  return {
    name: 'APPLE_STORE',
    async fetchParts(entries) {
      const results = new Map();
      if (!entries.length) return results;
      let liveMap;
      try {
        liveMap = await fetchApplePrices(entries);
      } catch (err) {
        for (const entry of entries) {
          results.set(entry.name, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: entry.name,
            measuredPrice: null,
            price: null,
            seller: null,
            fulfillment: null,
            note: `Apple Store read error: ${err.message}`
          });
        }
        return results;
      }

      for (const entry of entries) {
        const hit = liveMap?.[entry.sku];
        if (!hit || typeof hit.measuredPrice !== 'number') {
          results.set(entry.name, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: entry.name,
            measuredPrice: null,
            price: null,
            seller: null,
            fulfillment: null,
            note: `Missing Apple Store SKU ${entry.sku}`
          });
          continue;
        }
        const variant = validateVariantTokens(hit.title || entry.name, entry.expectedTokens);
        if (!variant.ok) {
          results.set(entry.name, {
            status: PART_STATUS.VARIANT_SUSPECT,
            availability: PART_STATUS.VARIANT_SUSPECT,
            title: hit.title,
            measuredPrice: null,
            price: null,
            seller: hit.seller || 'Apple.com',
            fulfillment: hit.fulfillment || 'Apple Direct',
            note: variant.reason
          });
          continue;
        }
        results.set(entry.name, {
          status: hit.status || PART_STATUS.IN_STOCK,
          availability: hit.status || PART_STATUS.IN_STOCK,
          title: hit.title,
          measuredPrice: hit.measuredPrice,
          price: roundWholeDollar(hit.measuredPrice),
          seller: hit.seller || 'Apple.com',
          fulfillment: hit.fulfillment || 'Apple Direct',
          note: null
        });
      }
      return results;
    }
  };
}

// ============================================================================
// GPU Pipeline Divergence Adapter, Manual NO_DATA, Bundles & Source Selection
// ============================================================================

export function createGpuPipelineAdapter({ gpusData, buildsPartsMap }) {
  const gpuById = new Map((gpusData || []).map(g => [g.id, g]));
  return {
    name: 'GPU_PIPELINE_CHECK',
    async fetchParts(entries) {
      const results = new Map();
      for (const entry of entries) {
        const gpu = gpuById.get(entry.gpuId);
        const mult = entry.gpuMultiplier || 1;
        const sitePart = buildsPartsMap.get(entry.name);
        if (!gpu) {
          results.set(entry.name, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: entry.name,
            measuredPrice: null,
            price: null,
            seller: 'gpus.js',
            fulfillment: 'GPU Pipeline',
            note: `Unknown gpuId: ${entry.gpuId}`
          });
          continue;
        }
        const expected = gpu.usedStreetPrice * mult;
        const sitePrice = sitePart?.price ?? entry.baseline?.price;
        const diverged = sitePrice !== expected;
        results.set(entry.name, {
          status: diverged ? PART_STATUS.GPU_DIVERGENCE : PART_STATUS.GPU_PIPELINE,
          availability: diverged ? PART_STATUS.GPU_DIVERGENCE : PART_STATUS.GPU_PIPELINE,
          title: gpu.name,
          measuredPrice: expected,
          price: expected,
          seller: `gpus.js (${entry.gpuId})`,
          fulfillment: 'GPU Pipeline',
          gpuDivergence: diverged,
          note: diverged
            ? `Divergence: builds.js has $${sitePrice} vs gpus.js $${expected} (${mult}x $${gpu.usedStreetPrice})`
            : `Matches gpus.js (${entry.gpuId})`
        });
      }
      return results;
    }
  };
}

export function createManualNoDataAdapter() {
  return {
    name: 'MANUAL_NO_DATA',
    async fetchParts(entries) {
      const results = new Map();
      for (const entry of entries) {
        results.set(entry.name, {
          status: PART_STATUS.NO_DATA,
          availability: PART_STATUS.NO_DATA,
          title: entry.name,
          measuredPrice: null,
          price: null,
          seller: entry.merchant || null,
          fulfillment: null,
          note: entry.noDataReason || 'Merchant not readable in automated daily pass'
        });
      }
      return results;
    }
  };
}

export function createFixtureAdapter(fixtureMap = {}) {
  return {
    name: 'FIXTURE',
    async fetchAsins(asinEntries) {
      const results = new Map();
      for (const entry of asinEntries) {
        const hit = fixtureMap[entry.key] || fixtureMap[entry.asin];
        if (!hit) {
          results.set(entry.key, {
            status: PART_STATUS.NO_DATA,
            availability: PART_STATUS.NO_DATA,
            title: null,
            measuredPrice: null,
            price: null,
            seller: null,
            fulfillment: null,
            note: `Missing fixture for ${entry.asin}`
          });
          continue;
        }
        const title = hit.title || '';
        const variant = validateVariantTokens(title, entry.expectedTokens);
        if (title && !variant.ok) {
          results.set(entry.key, {
            status: PART_STATUS.VARIANT_SUSPECT,
            availability: PART_STATUS.VARIANT_SUSPECT,
            title,
            measuredPrice: null,
            price: null,
            seller: hit.seller || null,
            fulfillment: hit.fulfillment || null,
            note: variant.reason
          });
          continue;
        }
        results.set(entry.key, {
          status: hit.status || PART_STATUS.IN_STOCK,
          availability: hit.status || PART_STATUS.IN_STOCK,
          title,
          measuredPrice: hit.measuredPrice ?? hit.price ?? null,
          price: roundWholeDollar(hit.measuredPrice ?? hit.price ?? null),
          seller: hit.seller || null,
          fulfillment: hit.fulfillment || null,
          note: hit.note || null
        });
      }
      return results;
    }
  };
}

export function resolveBundleReading(entry, componentReadings) {
  const suspect = componentReadings.find(r => r.status === PART_STATUS.VARIANT_SUSPECT);
  if (suspect) {
    return {
      status: PART_STATUS.VARIANT_SUSPECT,
      availability: PART_STATUS.VARIANT_SUSPECT,
      title: entry.name,
      measuredPrice: null,
      price: null,
      seller: null,
      fulfillment: null,
      note: suspect.note
    };
  }
  const unavailable = componentReadings.find(r => r.status === PART_STATUS.UNAVAILABLE);
  if (unavailable) {
    return {
      status: PART_STATUS.UNAVAILABLE,
      availability: PART_STATUS.UNAVAILABLE,
      title: entry.name,
      measuredPrice: null,
      price: null,
      seller: unavailable.seller,
      fulfillment: unavailable.fulfillment,
      note: `Bundle component unavailable: ${unavailable.note || unavailable.title}`
    };
  }
  const noData = componentReadings.find(r => r.status === PART_STATUS.NO_DATA || r.measuredPrice === null);
  if (noData) {
    return {
      status: PART_STATUS.NO_DATA,
      availability: PART_STATUS.NO_DATA,
      title: entry.name,
      measuredPrice: null,
      price: null,
      seller: null,
      fulfillment: null,
      note: noData.note || 'Missing bundle component reading'
    };
  }

  let measuredSum = 0;
  for (let i = 0; i < (entry.components || []).length; i++) {
    const qty = entry.components[i].qty || 1;
    measuredSum += qty * componentReadings[i].measuredPrice;
  }
  measuredSum = Number(measuredSum.toFixed(2));
  const anyScarce = componentReadings.some(r => r.status === PART_STATUS.SCARCE);
  const status = anyScarce ? PART_STATUS.SCARCE : PART_STATUS.IN_STOCK;
  const sellers = [...new Set(componentReadings.map(r => r.seller).filter(Boolean))];
  return {
    status,
    availability: status,
    title: entry.name,
    measuredPrice: measuredSum,
    price: roundWholeDollar(measuredSum),
    seller: sellers.join(' + ') || 'Amazon',
    fulfillment: componentReadings.map(r => r.fulfillment).filter(Boolean).join(' + ') || null,
    note: `Sum of ${componentReadings.length} components`
  };
}

/** Picks Creators API (primary) -> Keepa API (fallback) -> null. */
export function selectAmazonAdapter(env = process.env, { fetchImpl = fetch } = {}) {
  if (env?.AMAZON_CREATORS_CREDENTIAL_ID && env?.AMAZON_CREATORS_CREDENTIAL_SECRET) {
    return createAmazonCreatorsAdapter({
      credentialId: env.AMAZON_CREATORS_CREDENTIAL_ID,
      credentialSecret: env.AMAZON_CREATORS_CREDENTIAL_SECRET,
      partnerTag: env.AMAZON_PARTNER_TAG || 'airigbuilder-20',
      fetchImpl
    });
  }
  if (env?.KEEPA_API_KEY) {
    return createKeepaAdapter({
      apiKey: env.KEEPA_API_KEY,
      fetchImpl
    });
  }
  return null;
}
