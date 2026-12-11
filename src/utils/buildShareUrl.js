// URL query state serialization & parsing for build sheets (/ and /builds/:model)
// Uses lowercase query param keys consistent with /calculator?cost=...&watts=...
import { SITE_URL, buildPath } from '../routes.js';

export const CONTEXT_STEPS = [8, 16, 32, 64, 128];
export const KV_PRECISION_OPTIONS = ['FP16', 'FP8', 'Q4'];
export const MAX_OWNED_PART_INDEX = 50;

export const BUILD_URL_DEFAULTS = {
  activeTierId: null,
  contextK: 8,
  kvPrecision: 'FP16',
  salesTaxRate: 7,
  dailyUsageHours: 4,
  kwhRate: 0.14,
  ownedParts: []
};

/**
 * Normalizes a list or Set of owned part indices into sorted unique valid indices.
 */
export function normalizeOwnedParts(rawList, { partCount } = {}) {
  if (!Array.isArray(rawList) && !(rawList instanceof Set)) return [];
  const upperBound = typeof partCount === 'number' && Number.isInteger(partCount) && partCount >= 0
    ? partCount
    : MAX_OWNED_PART_INDEX;
  const valid = new Set();
  for (const item of rawList) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < upperBound) {
      valid.add(item);
    }
  }
  return [...valid].sort((a, b) => a - b);
}

export const BUILD_URL_LIMITS = {
  tax: { min: 0, max: 12, step: 0.5 },
  hours: { min: 1, max: 24, step: 1 },
  kwh: { min: 0.06, max: 0.38, step: 0.01 }
};

function parseFiniteInRange(raw, { min, max }) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  if (num < min || num > max) return null;
  return num;
}

/**
 * Parses URL search params into validated build-sheet state, falling back to
 * BUILD_URL_DEFAULTS for missing, unparseable, or out-of-range values while
 * preserving any valid sibling parameters.
 *
 * @param {string} search
 * @param {{ validTierIds?: string[] | Set<string>, partCount?: number }} [options]
 */
export function parseBuildSearchParams(search, { validTierIds, partCount } = {}) {
  const out = { ...BUILD_URL_DEFAULTS, ownedParts: [] };
  if (!search || typeof search !== 'string') return out;

  const params = new URLSearchParams(search);

  // tier
  if (params.has('tier')) {
    const rawTier = (params.get('tier') || '').trim();
    const validSet = validTierIds
      ? (validTierIds instanceof Set ? validTierIds : new Set(validTierIds))
      : null;
    if (rawTier && (!validSet || validSet.has(rawTier))) {
      out.activeTierId = rawTier;
    }
  }

  // context (must match supported step in CONTEXT_STEPS)
  if (params.has('context')) {
    const rawCtx = (params.get('context') || '').trim();
    if (/^\d+$/.test(rawCtx)) {
      const ctxNum = Number(rawCtx);
      if (CONTEXT_STEPS.includes(ctxNum)) {
        out.contextK = ctxNum;
      }
    }
  }

  // kv precision (case-insensitive FP16 | FP8 | Q4)
  if (params.has('kv')) {
    const rawKv = (params.get('kv') || '').trim().toUpperCase();
    if (KV_PRECISION_OPTIONS.includes(rawKv)) {
      out.kvPrecision = rawKv;
    }
  }

  // sales tax rate (0..12, snapped to 0.5 step)
  if (params.has('tax')) {
    const taxNum = parseFiniteInRange(params.get('tax'), BUILD_URL_LIMITS.tax);
    if (taxNum !== null) {
      out.salesTaxRate = Math.round(taxNum * 2) / 2;
    }
  }

  // daily usage hours (integer 1..24)
  if (params.has('hours')) {
    const hoursNum = parseFiniteInRange(params.get('hours'), BUILD_URL_LIMITS.hours);
    if (hoursNum !== null && Number.isInteger(hoursNum)) {
      out.dailyUsageHours = hoursNum;
    }
  }

  // electricity rate ($/kWh, 0.06..0.38, rounded to 2 decimals)
  if (params.has('kwh')) {
    const kwhNum = parseFiniteInRange(params.get('kwh'), BUILD_URL_LIMITS.kwh);
    if (kwhNum !== null) {
      out.kwhRate = Math.round(kwhNum * 100) / 100;
    }
  }

  // already-owned part indices (comma-separated non-negative integers, e.g. ?own=0,2)
  if (params.has('own')) {
    const upperBound = typeof partCount === 'number' && Number.isInteger(partCount) && partCount >= 0
      ? partCount
      : MAX_OWNED_PART_INDEX;
    const validOwned = new Set();
    const tokens = (params.get('own') || '').split(',');
    for (const rawToken of tokens) {
      const trimmed = rawToken.trim();
      if (!/^\d+$/.test(trimmed)) continue;
      const idx = Number(trimmed);
      if (Number.isSafeInteger(idx) && idx >= 0 && idx < upperBound) {
        validOwned.add(idx);
      }
    }
    out.ownedParts = [...validOwned].sort((a, b) => a - b);
  }

  return out;
}

/**
 * Serializes build-sheet state into a query string ('' when everything is at defaults).
 * Parameter order: tier, context, kv, tax, hours, kwh, own.
 *
 * @param {object} state
 * @param {{ defaultTierId?: string | null, partCount?: number }} [options]
 * @returns {string}
 */
export function serializeBuildSearchParams(state = {}, { defaultTierId = null, partCount } = {}) {
  const s = { ...BUILD_URL_DEFAULTS, ...state };
  const params = new URLSearchParams();

  if (s.activeTierId && s.activeTierId !== defaultTierId) {
    params.set('tier', s.activeTierId);
  }
  if (s.contextK !== BUILD_URL_DEFAULTS.contextK && CONTEXT_STEPS.includes(s.contextK)) {
    params.set('context', String(s.contextK));
  }
  if (typeof s.kvPrecision === 'string') {
    const upper = s.kvPrecision.toUpperCase();
    if (upper !== BUILD_URL_DEFAULTS.kvPrecision && KV_PRECISION_OPTIONS.includes(upper)) {
      params.set('kv', upper.toLowerCase());
    }
  }
  if (
    typeof s.salesTaxRate === 'number' &&
    Number.isFinite(s.salesTaxRate) &&
    s.salesTaxRate !== BUILD_URL_DEFAULTS.salesTaxRate
  ) {
    const snapped = Math.round(s.salesTaxRate * 2) / 2;
    if (snapped >= BUILD_URL_LIMITS.tax.min && snapped <= BUILD_URL_LIMITS.tax.max && snapped !== BUILD_URL_DEFAULTS.salesTaxRate) {
      params.set('tax', String(snapped));
    }
  }
  if (
    typeof s.dailyUsageHours === 'number' &&
    Number.isInteger(s.dailyUsageHours) &&
    s.dailyUsageHours >= BUILD_URL_LIMITS.hours.min &&
    s.dailyUsageHours <= BUILD_URL_LIMITS.hours.max &&
    s.dailyUsageHours !== BUILD_URL_DEFAULTS.dailyUsageHours
  ) {
    params.set('hours', String(s.dailyUsageHours));
  }
  if (
    typeof s.kwhRate === 'number' &&
    Number.isFinite(s.kwhRate) &&
    Math.abs(s.kwhRate - BUILD_URL_DEFAULTS.kwhRate) > 1e-6
  ) {
    const rounded = Math.round(s.kwhRate * 100) / 100;
    if (rounded >= BUILD_URL_LIMITS.kwh.min && rounded <= BUILD_URL_LIMITS.kwh.max && Math.abs(rounded - BUILD_URL_DEFAULTS.kwhRate) > 1e-6) {
      params.set('kwh', rounded.toFixed(2));
    }
  }

  const owned = normalizeOwnedParts(s.ownedParts, { partCount });
  if (owned.length > 0) {
    params.set('own', owned.join(','));
  }

  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

/**
 * Builds the full shareable URL for a model build sheet + state.
 */
export function buildShareableBuildUrl(modelId, state = {}, { origin = SITE_URL, defaultTierId = null, partCount } = {}) {
  const search = serializeBuildSearchParams(state, { defaultTierId, partCount });
  return `${origin}${buildPath(modelId)}${search}`;
}
