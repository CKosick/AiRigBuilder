// src/config/affiliates.js
// Affiliate program configuration and link attribution utilities
import {
  DEFAULT_EBAY_LOCALE,
  getActiveEbayLocale,
  getEbayLocaleConfig,
  isEbayHost,
  toActiveEbayUrl
} from '../utils/ebayLocale.js';

export { toActiveEbayUrl };

/**
 * Resolves an environment variable across browser/Vite (import.meta.env)
 * and Node/test/serverless environments (process.env).
 */
const getEnv = (key, fallback = '') => {
  // Check Vite client-side bundle / browser environment
  try {
    if (typeof import.meta !== 'undefined' && import.meta && import.meta.env) {
      if (import.meta.env[key] !== undefined && import.meta.env[key] !== '') {
        return import.meta.env[key];
      }
    }
  } catch {
    // Ignore in non-Vite environments
  }

  // Check Node.js process.env (scripts, tests, SSR)
  try {
    if (typeof process !== 'undefined' && process && process.env) {
      if (process.env[key] !== undefined && process.env[key] !== '') {
        return process.env[key];
      }
    }
  } catch {
    // Ignore in non-Node environments
  }

  return fallback;
};

export const AFFILIATE_CONFIG = {
  // Amazon Associates Tracking ID
  // Defaults to 'airigbuilder-20', overrideable via VITE_AMAZON_TAG or AMAZON_TAG
  amazonTag:
    (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_AMAZON_TAG || import.meta.env?.AMAZON_TAG)) ||
    (typeof process !== 'undefined' && (process.env?.VITE_AMAZON_TAG || process.env?.AMAZON_TAG)) ||
    'airigbuilder-20',

  // eBay Partner Network (EPN) Campaign ID
  // Defaults to '5339219563', overrideable via VITE_EBAY_CAMPAIGN_ID or EBAY_CAMPAIGN_ID
  ebayCampaignId:
    (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_EBAY_CAMPAIGN_ID || import.meta.env?.EBAY_CAMPAIGN_ID)) ||
    (typeof process !== 'undefined' && (process.env?.VITE_EBAY_CAMPAIGN_ID || process.env?.EBAY_CAMPAIGN_ID)) ||
    '5339219563',

  // Standard EPN tracking parameters configuration
  ebayParams: {
    mkcid: '1',
    mkrid: '711-53200-19255-0',
    siteid: '0',
    toolid: '10001',
    mkevt: '1'
  },

  // Optional custom tracking ID for eBay
  ebayCustomId:
    (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_EBAY_CUSTOM_ID || import.meta.env?.EBAY_CUSTOM_ID)) ||
    (typeof process !== 'undefined' && (process.env?.VITE_EBAY_CUSTOM_ID || process.env?.EBAY_CUSTOM_ID)) ||
    ''
};

// Direct export of individual tags and parameters for convenience
export const amazonTag = AFFILIATE_CONFIG.amazonTag;
export const ebayCampaignId = AFFILIATE_CONFIG.ebayCampaignId;
export const ebayCustomId = AFFILIATE_CONFIG.ebayCustomId;
export const ebayParams = AFFILIATE_CONFIG.ebayParams;

/**
 * rel for every outbound merchant link: Google asks for rel="sponsored" on affiliate/paid links.
 * Used on all merchant links (eBay, Amazon, B&H) since the footer discloses all three as referral partners.
 */
export const AFFILIATE_LINK_REL = 'sponsored noopener noreferrer';

// Public referral URLs for cloud GPU rental partners
export const RUNPOD_REFERRAL_URL = 'https://runpod.io?ref=2stimz9v';
export const VAST_REFERRAL_URL = 'https://cloud.vast.ai/?ref_id=859243';

/**
 * Maps a CLOUD_RATES offer ID prefix ('runpod-' / 'vast-') to its referral URL,
 * returning null for any other ID or non-string input.
 *
 * @param {string} offerId
 * @returns {string | null}
 */
export function getCloudReferralUrl(offerId) {
  if (typeof offerId !== 'string') return null;
  if (offerId.startsWith('runpod-')) return RUNPOD_REFERRAL_URL;
  if (offerId.startsWith('vast-')) return VAST_REFERRAL_URL;
  return null;
}

// EPN allows customid values up to 256 alphanumeric/hyphen/underscore characters.
export const EPN_CUSTOMID_MAX_LEN = 256;

export function sanitizeEpnCustomId(value) {
  if (!value || typeof value !== 'string') return '';
  return value
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, EPN_CUSTOMID_MAX_LEN);
}

/**
 * Attaches the Amazon Associates tracking tag to an Amazon URL.
 * Preserves existing search params and updates or adds the 'tag' parameter.
 *
 * @param {string} url - Target URL
 * @param {string} [tag] - Optional tag override (defaults to AFFILIATE_CONFIG.amazonTag)
 * @returns {string} URL with affiliate tag attached
 */
export function attachAmazonAffiliateTag(url, tag = AFFILIATE_CONFIG.amazonTag) {
  if (!url || url === '#' || !tag) return url;
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('amazon.')) {
      parsed.searchParams.set('tag', tag);
      return parsed.toString();
    }
    return url;
  } catch {
    // Fallback if URL parsing fails on a relative or custom string
    if (url.includes('amazon.')) {
      const sep = url.includes('?') ? '&' : '?';
      return `${url}${sep}tag=${encodeURIComponent(tag)}`;
    }
    return url;
  }
}

/**
 * Attaches eBay Partner Network (EPN) affiliate tracking parameters to an eBay URL,
 * rewriting the domain and regional EPN rotation/site IDs when a non-US locale is active
 * while keeping the destination path and sold-listings query params intact.
 *
 * @param {string} url - Target eBay URL
 * @param {string} [campaignId] - Optional campaign ID override (defaults to AFFILIATE_CONFIG.ebayCampaignId)
 * @param {string} [customId] - Optional EPN customid (defaults to AFFILIATE_CONFIG.ebayCustomId)
 * @param {{ locale?: string }} [options] - Optional locale override ('US' | 'UK' | 'DE' | 'CA' | 'AU')
 * @returns {string} Fully tracked eBay affiliate link
 */
export function attachEbayAffiliateParams(
  url,
  campaignId = AFFILIATE_CONFIG.ebayCampaignId,
  customId = AFFILIATE_CONFIG.ebayCustomId,
  options = {}
) {
  if (!url || url === '#' || !campaignId) return url;
  const resolvedCustomId = sanitizeEpnCustomId(customId || AFFILIATE_CONFIG.ebayCustomId);
  const localeCfg = getEbayLocaleConfig(options?.locale || getActiveEbayLocale());
  try {
    const parsed = new URL(url);
    if (isEbayHost(parsed.hostname) || parsed.hostname.includes('ebay.')) {
      if (isEbayHost(parsed.hostname)) {
        parsed.hostname = localeCfg.domain;
      }
      parsed.searchParams.set('mkcid', AFFILIATE_CONFIG.ebayParams.mkcid);
      parsed.searchParams.set('mkrid', localeCfg.mkrid);
      parsed.searchParams.set('siteid', localeCfg.siteid);
      parsed.searchParams.set('campid', campaignId);
      parsed.searchParams.set('toolid', AFFILIATE_CONFIG.ebayParams.toolid);
      parsed.searchParams.set('mkevt', AFFILIATE_CONFIG.ebayParams.mkevt);
      if (resolvedCustomId) {
        parsed.searchParams.set('customid', resolvedCustomId);
      }
      return parsed.toString();
    }
    return url;
  } catch {
    if (url.includes('ebay.')) {
      const sep = url.includes('?') ? '&' : '?';
      const customParam = resolvedCustomId ? `&customid=${encodeURIComponent(resolvedCustomId)}` : '';
      return `${url}${sep}mkcid=1&mkrid=${encodeURIComponent(localeCfg.mkrid)}&siteid=${encodeURIComponent(localeCfg.siteid)}&campid=${encodeURIComponent(campaignId)}&toolid=10001&mkevt=1${customParam}`;
    }
    return url;
  }
}

/**
 * Formats any merchant URL with the appropriate affiliate tracking parameters.
 *
 * @param {string} url - Target product or search URL
 * @param {string} [merchant] - Merchant name (e.g. 'Amazon', 'eBay Sold', 'B&H')
 * @param {string} [context] - Optional attribution context for EPN customid (e.g. 'build-llama-3.3-70b-tier-budget-used' or 'gpu-rtx-3090')
 * @param {{ locale?: string }} [options] - Optional affiliate options (e.g. { locale: 'UK' })
 * @returns {string} Fully attributed affiliate link
 */
export function formatAffiliateUrl(url, merchant = '', context = '', options = {}) {
  if (!url || url === '#') return url;

  // Domain-based check takes precedence to prevent mixed merchant mismatches
  if (url.includes('ebay.')) {
    return attachEbayAffiliateParams(url, AFFILIATE_CONFIG.ebayCampaignId, context, options);
  }
  if (url.includes('amazon.')) {
    return attachAmazonAffiliateTag(url, AFFILIATE_CONFIG.amazonTag);
  }

  // Fallback to merchant string if URL does not specify a known domain
  if (merchant && merchant.toLowerCase().includes('ebay')) {
    return attachEbayAffiliateParams(url, AFFILIATE_CONFIG.ebayCampaignId, context, options);
  }
  if (merchant && merchant.toLowerCase().includes('amazon')) {
    return attachAmazonAffiliateTag(url, AFFILIATE_CONFIG.amazonTag);
  }

  return url;
}

/**
 * Updates all tracked eBay links and region pickers inside a DOM root to the active locale.
 *
 * @param {ParentNode | null | undefined} root
 * @param {string} [locale]
 */
export function syncEbayLinksInRoot(root, locale = getActiveEbayLocale()) {
  if (!root) return;
  const resolved = getEbayLocaleConfig(locale || DEFAULT_EBAY_LOCALE).code;

  if (typeof root.querySelectorAll === 'function') {
    root.querySelectorAll('a[data-ebay-base-url]').forEach(link => {
      const baseUrl = link.getAttribute('data-ebay-base-url');
      const customId = link.getAttribute('data-ebay-custom-id') || '';
      const merchant = link.getAttribute('data-click-merchant') || 'eBay';
      if (baseUrl) {
        link.href = formatAffiliateUrl(baseUrl, merchant, customId, { locale: resolved });
      }
    });

    root.querySelectorAll('[data-ebay-locale-picker]').forEach(picker => {
      if (picker.tagName === 'SELECT') {
        if (picker.value !== resolved) {
          picker.value = resolved;
        }
        return;
      }
      picker.setAttribute('data-locale', resolved);
      const codeEl = picker.querySelector('[data-ebay-locale-code]');
      if (codeEl) codeEl.textContent = resolved;
      const trigger = picker.querySelector('.ebay-locale-trigger');
      if (trigger) {
        trigger.setAttribute('aria-label', `eBay marketplace region: ${resolved}. Change region`);
      }
      picker.querySelectorAll('[data-ebay-locale-option]').forEach(opt => {
        const isSelected = opt.getAttribute('data-ebay-locale-option') === resolved;
        opt.setAttribute('aria-checked', isSelected ? 'true' : 'false');
        opt.classList.toggle('is-selected', isSelected);
      });
    });
  }
}

export default AFFILIATE_CONFIG;
