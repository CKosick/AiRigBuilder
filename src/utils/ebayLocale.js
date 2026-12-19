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
 * Derives an active buyable eBay search URL from a sold-listings URL by removing
 * LH_Sold and LH_Complete while preserving the search keywords and other parameters.
 */
export function toActiveEbayUrl(soldUrl) {
  if (!soldUrl || typeof soldUrl !== 'string') return '';
  try {
    const parsed = new URL(soldUrl);
    parsed.searchParams.delete('LH_Sold');
    parsed.searchParams.delete('LH_Complete');
    return parsed.toString();
  } catch {
    return soldUrl
      .replace(/([?&])LH_(?:Sold|Complete)=[^&]*(&?)/gi, (_, lead, tail) => {
        if (lead === '?' && tail) return '?';
        if (lead === '&' && tail) return '&';
        return '';
      })
      .replace(/\?$/, '');
  }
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

/** Pure HTML for the compact inline region picker trigger and popover menu shown on tracker and GPU pages. */
export function renderEbayLocalePickerHtml({ id = 'ebay-locale-select', locale = getActiveEbayLocale() } = {}) {
  const active = normalizeEbayLocale(locale) || DEFAULT_EBAY_LOCALE;
  return `
    <div class="ebay-locale-picker" data-ebay-locale-picker data-locale="${active}">
      <button type="button" id="${id}" class="ebay-locale-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}-menu" aria-label="eBay marketplace region: ${active}. Change region">
        <span class="ebay-locale-status">eBay: <strong data-ebay-locale-code>${active}</strong></span>
        <span class="ebay-locale-sep" aria-hidden="true">·</span>
        <span class="ebay-locale-action">Change</span>
      </button>
      <div id="${id}-menu" class="ebay-locale-menu" role="menu" aria-label="eBay marketplace region" hidden>
        ${EBAY_LOCALE_CODES.map(code => {
          const cfg = EBAY_LOCALES[code];
          return `<button type="button" role="menuitemradio" class="ebay-locale-option${code === active ? ' is-selected' : ''}" data-ebay-locale-option="${code}" aria-checked="${code === active}">${cfg.shortLabel}</button>`;
        }).join('')}
      </div>
    </div>
  `.trim();
}

/**
 * Wires compact eBay locale popover pickers inside `root` with keyboard navigation,
 * Escape dismissal, outside-click dismissal, focusout closing, and localStorage persistence.
 */
export function attachEbayLocalePicker(root, onSelect) {
  if (!root || typeof root.querySelectorAll !== 'function') return;

  root.querySelectorAll('[data-ebay-locale-picker]').forEach(picker => {
    if (picker.dataset.bound === 'true') return;
    const trigger = picker.querySelector('.ebay-locale-trigger');
    const menu = picker.querySelector('.ebay-locale-menu');
    if (!trigger || !menu) return;
    picker.dataset.bound = 'true';

    const getOptions = () => [...menu.querySelectorAll('[data-ebay-locale-option]')];

    const setOpen = (open, { focusMenu = false } = {}) => {
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && focusMenu) {
        const opts = getOptions();
        const activeOpt = opts.find(o => o.getAttribute('aria-checked') === 'true') || opts[0];
        if (activeOpt) activeOpt.focus();
      }
    };

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpen(menu.hidden, { focusMenu: true });
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setOpen(true, { focusMenu: true });
      } else if (e.key === 'Escape' && !menu.hidden) {
        e.preventDefault();
        setOpen(false);
      }
    });

    menu.addEventListener('click', (e) => {
      const opt = e.target.closest('[data-ebay-locale-option]');
      if (!opt) return;
      const code = opt.getAttribute('data-ebay-locale-option');
      const nextLocale = setStoredEbayLocale(code);
      setOpen(false);
      trigger.focus();
      if (nextLocale && typeof onSelect === 'function') onSelect(nextLocale);
    });

    menu.addEventListener('keydown', (e) => {
      const opts = getOptions();
      if (!opts.length) return;
      const idx = opts.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        opts[(idx + 1) % opts.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        opts[(idx - 1 + opts.length) % opts.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        opts[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        opts[opts.length - 1].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        trigger.focus();
      }
    });

    picker.addEventListener('focusout', (e) => {
      if (!menu.hidden && (!e.relatedTarget || !picker.contains(e.relatedTarget))) {
        setOpen(false);
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('click', (e) => {
        if (!menu.hidden && !picker.contains(e.target)) {
          setOpen(false);
        }
      });
    }
  });
}
