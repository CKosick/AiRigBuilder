// Regional eBay marketplace & EPN attribution config (US default, UK, DE, CA, AU).
// Pure utility with no internal app imports; Node/SSR builds stay deterministic on US unless explicitly overridden.

export const EBAY_LOCALE_STORAGE_KEY = 'airigbuilder:ebay-locale';
export const DEFAULT_EBAY_LOCALE = 'US';

export const EBAY_LOCALES = {
  US: {
    code: 'US',
    label: 'United States',
    shortLabel: 'US (ebay.com)',
    domain: 'www.ebay.com',
    mkrid: '711-53200-19255-0',
    siteid: '0'
  },
  UK: {
    code: 'UK',
    label: 'United Kingdom',
    shortLabel: 'UK (ebay.co.uk)',
    domain: 'www.ebay.co.uk',
    mkrid: '710-53481-19255-0',
    siteid: '3'
  },
  DE: {
    code: 'DE',
    label: 'Germany',
    shortLabel: 'DE (ebay.de)',
    domain: 'www.ebay.de',
    mkrid: '707-53477-19255-0',
    siteid: '77'
  },
  CA: {
    code: 'CA',
    label: 'Canada',
    shortLabel: 'CA (ebay.ca)',
    domain: 'www.ebay.ca',
    mkrid: '706-53473-19255-0',
    siteid: '2'
  },
  AU: {
    code: 'AU',
    label: 'Australia',
    shortLabel: 'AU (ebay.com.au)',
    domain: 'www.ebay.com.au',
    mkrid: '705-53470-19255-0',
    siteid: '15'
  }
};

export const EBAY_LOCALE_CODES = Object.keys(EBAY_LOCALES);

const EBAY_HOST_RE = /^(?:www\.)?ebay\.(com|co\.uk|de|ca|com\.au)$/i;

export function isEbayHost(hostname) {
  return typeof hostname === 'string' && EBAY_HOST_RE.test(hostname.trim());
}

/**
 * Normalizes a region/locale code to one of US, UK, DE, CA, AU, or returns null.
 * Accepts common ISO alias 'GB' -> 'UK'.
 */
export function normalizeEbayLocale(value) {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  if (upper === 'GB') return 'UK';
  return EBAY_LOCALES[upper] ? upper : null;
}

/**
 * Infers the best matching supported eBay locale from BCP-47 language tags
 * (e.g. navigator.languages). Falls back to DEFAULT_EBAY_LOCALE ('US').
 */
export function detectEbayLocaleFromLanguages(languages) {
  const list = Array.isArray(languages) ? languages : (typeof languages === 'string' ? [languages] : []);
  for (const tag of list) {
    if (typeof tag !== 'string' || !tag.trim()) continue;
    const parts = tag.trim().split(/[-_]/);
    const region = parts.slice(1).find(p => /^[A-Za-z]{2}$/.test(p));
    if (region) {
      const r = region.toUpperCase();
      if (r === 'GB' || r === 'UK') return 'UK';
      if (r === 'DE' || r === 'AT' || r === 'CH') return 'DE';
      if (r === 'CA') return 'CA';
      if (r === 'AU') return 'AU';
      if (r === 'US') return 'US';
    }
    if (parts[0].toLowerCase() === 'de') return 'DE';
  }
  return DEFAULT_EBAY_LOCALE;
}

export function getStoredEbayLocale(storage) {
  const store = storage || (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (!store) return null;
  try {
    return normalizeEbayLocale(store.getItem(EBAY_LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function setStoredEbayLocale(code, storage) {
  const normalized = normalizeEbayLocale(code);
  if (!normalized) return null;
  const store = storage || (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (store) {
    try {
      store.setItem(EBAY_LOCALE_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }
  if (!storage && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('airigbuilder:ebay-locale-change', { detail: { locale: normalized } }));
  }
  return normalized;
}

/**
 * Resolves the active eBay locale:
 * 1. Stored user preference in localStorage (if valid)
 * 2. Browser navigator language/region detection
 * 3. US default
 *
 * In Node/SSR builds (where window/document do not exist and no explicit storage/languages
 * are passed), deterministically returns DEFAULT_EBAY_LOCALE ('US').
 */
export function getActiveEbayLocale({ storage, languages } = {}) {
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (!isBrowser && !storage && !languages) {
    return DEFAULT_EBAY_LOCALE;
  }

  const stored = getStoredEbayLocale(storage);
  if (stored) return stored;

  const detectedList = languages || (
    typeof navigator !== 'undefined'
      ? (Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language])
      : []
  );
  return detectEbayLocaleFromLanguages(detectedList);
}

export function getEbayLocaleConfig(code) {
  const normalized = normalizeEbayLocale(code) || DEFAULT_EBAY_LOCALE;
  return EBAY_LOCALES[normalized];
}

/** Pure HTML for the compact region selector shown on the tracker and GPU pages. */
export function renderEbayLocalePickerHtml({ id = 'ebay-locale-select', locale = getActiveEbayLocale() } = {}) {
  const active = normalizeEbayLocale(locale) || DEFAULT_EBAY_LOCALE;
  return `
    <div class="ebay-locale-picker">
      <label class="ebay-locale-label" for="${id}">eBay Region</label>
      <select id="${id}" class="ebay-locale-select" data-ebay-locale-picker aria-label="eBay marketplace region">
        ${EBAY_LOCALE_CODES.map(code => {
          const cfg = EBAY_LOCALES[code];
          return `<option value="${code}"${code === active ? ' selected' : ''}>${cfg.shortLabel}</option>`;
        }).join('')}
      </select>
    </div>
  `.trim();
}
