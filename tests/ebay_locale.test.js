import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EBAY_LOCALE_STORAGE_KEY,
  DEFAULT_EBAY_LOCALE,
  EBAY_LOCALES,
  EBAY_LOCALE_CODES,
  normalizeEbayLocale,
  detectEbayLocaleFromLanguages,
  getStoredEbayLocale,
  setStoredEbayLocale,
  getActiveEbayLocale,
  toActiveEbayUrl,
  renderEbayLocalePickerHtml
} from '../src/utils/ebayLocale.js';
import { formatAffiliateUrl, attachEbayAffiliateParams, syncEbayLinksInRoot, AFFILIATE_CONFIG } from '../src/config/affiliates.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

describe('Regional eBay Locale & EPN Attribution', () => {
  it('supports US (default), UK, DE, CA, and AU with official EPN mkrid & siteid', () => {
    assert.deepEqual(EBAY_LOCALE_CODES, ['US', 'UK', 'DE', 'CA', 'AU']);
    assert.equal(DEFAULT_EBAY_LOCALE, 'US');

    const expected = {
      US: { domain: 'www.ebay.com', mkrid: '711-53200-19255-0', siteid: '0' },
      UK: { domain: 'www.ebay.co.uk', mkrid: '710-53481-19255-0', siteid: '3' },
      DE: { domain: 'www.ebay.de', mkrid: '707-53477-19255-0', siteid: '77' },
      CA: { domain: 'www.ebay.ca', mkrid: '706-53473-19255-0', siteid: '2' },
      AU: { domain: 'www.ebay.com.au', mkrid: '705-53470-19255-0', siteid: '15' }
    };

    const baseSoldUrl = 'https://www.ebay.com/sch/i.html?_nkw=RTX+3090+24GB&LH_Sold=1&LH_Complete=1';

    for (const [locale, exp] of Object.entries(expected)) {
      const cfg = EBAY_LOCALES[locale];
      assert.equal(cfg.domain, exp.domain);
      assert.equal(cfg.mkrid, exp.mkrid);
      assert.equal(cfg.siteid, exp.siteid);

      const formatted = formatAffiliateUrl(baseSoldUrl, 'eBay Sold', 'gpu-rtx-3090', { locale });
      const parsed = new URL(formatted);

      // Only the domain switches; sold-listings path and query remain intact
      assert.equal(parsed.hostname, exp.domain);
      assert.equal(parsed.pathname, '/sch/i.html');
      assert.equal(parsed.searchParams.get('_nkw'), 'RTX 3090 24GB');
      assert.equal(parsed.searchParams.get('LH_Sold'), '1');
      assert.equal(parsed.searchParams.get('LH_Complete'), '1');

      // Complete EPN attribution preserved on every domain
      assert.equal(parsed.searchParams.get('mkcid'), '1');
      assert.equal(parsed.searchParams.get('mkrid'), exp.mkrid);
      assert.equal(parsed.searchParams.get('siteid'), exp.siteid);
      assert.equal(parsed.searchParams.get('campid'), AFFILIATE_CONFIG.ebayCampaignId);
      assert.equal(parsed.searchParams.get('toolid'), '10001');
      assert.equal(parsed.searchParams.get('mkevt'), '1');
      assert.equal(parsed.searchParams.get('customid'), 'gpu-rtx-3090');
    }
  });

  it('keeps non-US locale rewrites strictly on sold listings across all tracked GPUs', () => {
    for (const gpu of GPUS_DATA) {
      for (const locale of EBAY_LOCALE_CODES) {
        const localized = attachEbayAffiliateParams(
          gpu.ebaySoldUrl,
          AFFILIATE_CONFIG.ebayCampaignId,
          `gpu-${gpu.id}`,
          { locale }
        );
        const parsed = new URL(localized);
        assert.equal(parsed.hostname, EBAY_LOCALES[locale].domain, `${gpu.id} ${locale} hostname`);
        assert.equal(parsed.searchParams.get('LH_Sold'), '1', `${gpu.id} ${locale} stays on LH_Sold=1`);
        assert.equal(parsed.searchParams.get('LH_Complete'), '1', `${gpu.id} ${locale} stays on LH_Complete=1`);
        assert.equal(parsed.searchParams.get('campid'), AFFILIATE_CONFIG.ebayCampaignId);
        assert.equal(parsed.searchParams.get('mkrid'), EBAY_LOCALES[locale].mkrid);
        assert.equal(parsed.searchParams.get('siteid'), EBAY_LOCALES[locale].siteid);
      }
    }
  });

  it('derives active buyable URLs by stripping LH_Sold and LH_Complete while preserving search terms', () => {
    for (const gpu of GPUS_DATA) {
      const activeUrl = toActiveEbayUrl(gpu.ebaySoldUrl);
      const soldParsed = new URL(gpu.ebaySoldUrl);
      const activeParsed = new URL(activeUrl);
      assert.equal(activeParsed.hostname, soldParsed.hostname);
      assert.equal(activeParsed.pathname, soldParsed.pathname);
      assert.equal(activeParsed.searchParams.get('_nkw'), soldParsed.searchParams.get('_nkw'));
      assert.equal(activeParsed.searchParams.get('LH_Sold'), null, `${gpu.id} active URL removes LH_Sold`);
      assert.equal(activeParsed.searchParams.get('LH_Complete'), null, `${gpu.id} active URL removes LH_Complete`);
    }
    assert.equal(toActiveEbayUrl(''), '');
    assert.equal(toActiveEbayUrl(null), '');
  });

  it('detects visitor locale from browser languages with US fallback', () => {
    assert.equal(detectEbayLocaleFromLanguages(['en-GB', 'en']), 'UK');
    assert.equal(detectEbayLocaleFromLanguages(['de-DE']), 'DE');
    assert.equal(detectEbayLocaleFromLanguages(['de-AT']), 'DE');
    assert.equal(detectEbayLocaleFromLanguages(['de']), 'DE');
    assert.equal(detectEbayLocaleFromLanguages(['fr-CA', 'en-CA']), 'CA');
    assert.equal(detectEbayLocaleFromLanguages(['en-AU']), 'AU');
    assert.equal(detectEbayLocaleFromLanguages(['en-US']), 'US');
    assert.equal(detectEbayLocaleFromLanguages(['fr-FR', 'ja-JP']), 'US');
    assert.equal(detectEbayLocaleFromLanguages([]), 'US');

    assert.equal(normalizeEbayLocale('gb'), 'UK');
    assert.equal(normalizeEbayLocale('uk'), 'UK');
    assert.equal(normalizeEbayLocale('invalid'), null);
  });

  it('persists locale choice in localStorage, overrides navigator detection, and ignores bad stored values', () => {
    const store = createMemoryStorage();
    assert.equal(getStoredEbayLocale(store), null);

    // Without storage, browser languages drive detection
    assert.equal(getActiveEbayLocale({ storage: store, languages: ['en-GB'] }), 'UK');

    // Persisted user choice overrides navigator languages
    assert.equal(setStoredEbayLocale('de', store), 'DE');
    assert.equal(getStoredEbayLocale(store), 'DE');
    assert.equal(store.getItem(EBAY_LOCALE_STORAGE_KEY), 'DE');
    assert.equal(getActiveEbayLocale({ storage: store, languages: ['en-GB'] }), 'DE');

    // Invalid value rejected cleanly
    assert.equal(setStoredEbayLocale('XX', store), null);
    assert.equal(getStoredEbayLocale(store), 'DE');

    // Corrupt stored value falls back to browser detection / US
    const corruptStore = createMemoryStorage({ [EBAY_LOCALE_STORAGE_KEY]: 'NOT_A_LOCALE' });
    assert.equal(getActiveEbayLocale({ storage: corruptStore, languages: ['en-AU'] }), 'AU');
    assert.equal(getActiveEbayLocale({ storage: corruptStore, languages: ['fr-FR'] }), 'US');
  });

  it('renders the compact region trigger and menu on tracker and GPU detail pages with active + sold eBay links', () => {
    const pickerHtml = renderEbayLocalePickerHtml({ id: 'test-picker', locale: 'CA' });
    assert.ok(pickerHtml.includes('eBay: <strong data-ebay-locale-code>CA</strong>'));
    assert.ok(pickerHtml.includes('Change'));
    assert.ok(pickerHtml.includes('role="menu"'));
    assert.ok(!pickerHtml.includes('<select'));
    assert.ok(pickerHtml.includes('data-ebay-locale-option="CA" aria-checked="true"'));
    for (const code of EBAY_LOCALE_CODES) {
      assert.ok(pickerHtml.includes(`data-ebay-locale-option="${code}"`), `picker includes ${code}`);
    }

    const trackerHtml = renderPriceTrackerHtml();
    assert.ok(trackerHtml.includes('id="tracker-ebay-locale-select"'), 'tracker renders compact region picker');
    assert.ok(trackerHtml.includes('data-ebay-locale-picker'), 'tracker picker has sync hook attribute');

    const rtx3090 = GPUS_DATA.find(g => g.id === 'rtx-3090');
    const activeUrl = toActiveEbayUrl(rtx3090.ebaySoldUrl);
    const gpuHtml = renderGpuDetailHtml(rtx3090);
    assert.ok(gpuHtml.includes('id="gpu-ebay-locale-select"'), 'GPU detail renders compact region picker');
    assert.ok(!gpuHtml.includes('<select id="gpu-ebay-locale-select"'), 'GPU detail replaces dropdown with compact button trigger');

    // Main GPU-page link has NO LH_Sold / LH_Complete
    const activeMatch = gpuHtml.match(/<a href="([^"]+)"[^>]*data-ebay-base-url="([^"]+)"[^>]*data-click-merchant="eBay"[^>]*data-link-kind="ebay-active"[^>]*>/);
    assert.ok(activeMatch, 'GPU detail renders primary ebay-active button');
    const activeHref = new URL(activeMatch[1].replace(/&amp;/g, '&'));
    assert.equal(activeHref.searchParams.get('LH_Sold'), null, 'main GPU-page link has no LH_Sold');
    assert.equal(activeHref.searchParams.get('LH_Complete'), null, 'main GPU-page link has no LH_Complete');
    assert.equal(activeHref.searchParams.get('campid'), AFFILIATE_CONFIG.ebayCampaignId);
    assert.equal(activeMatch[2], activeUrl, 'active link stores active base URL');

    // Secondary link keeps LH_Sold=1 and LH_Complete=1
    const soldMatch = gpuHtml.match(/<a href="([^"]+)"[^>]*data-ebay-base-url="([^"]+)"[^>]*data-click-merchant="eBay Sold"[^>]*data-link-kind="ebay-sold"[^>]*>See recent sold prices<\/a>/);
    assert.ok(soldMatch, 'GPU detail renders secondary "See recent sold prices" link');
    const soldHref = new URL(soldMatch[1].replace(/&amp;/g, '&'));
    assert.equal(soldHref.searchParams.get('LH_Sold'), '1', 'secondary link keeps LH_Sold=1');
    assert.equal(soldHref.searchParams.get('LH_Complete'), '1', 'secondary link keeps LH_Complete=1');
    assert.equal(soldHref.searchParams.get('campid'), AFFILIATE_CONFIG.ebayCampaignId);
    assert.equal(soldMatch[2], rtx3090.ebaySoldUrl, 'sold link stores sold base URL');

    // Region change via syncEbayLinksInRoot keeps campid and customid on BOTH links
    const fakeActiveLink = {
      href: '',
      attrs: { 'data-ebay-base-url': activeUrl, 'data-ebay-custom-id': 'gpu-rtx-3090', 'data-click-merchant': 'eBay' },
      getAttribute(k) { return this.attrs[k] || null; }
    };
    const fakeSoldLink = {
      href: '',
      attrs: { 'data-ebay-base-url': rtx3090.ebaySoldUrl, 'data-ebay-custom-id': 'gpu-rtx-3090', 'data-click-merchant': 'eBay Sold' },
      getAttribute(k) { return this.attrs[k] || null; }
    };
    const fakeRoot = {
      querySelectorAll(sel) {
        if (sel === 'a[data-ebay-base-url]') return [fakeActiveLink, fakeSoldLink];
        return [];
      }
    };
    for (const locale of ['UK', 'DE', 'CA', 'AU']) {
      syncEbayLinksInRoot(fakeRoot, locale);
      const a = new URL(fakeActiveLink.href);
      const s = new URL(fakeSoldLink.href);
      assert.equal(a.hostname, EBAY_LOCALES[locale].domain);
      assert.equal(s.hostname, EBAY_LOCALES[locale].domain);
      assert.equal(a.searchParams.get('campid'), AFFILIATE_CONFIG.ebayCampaignId);
      assert.equal(s.searchParams.get('campid'), AFFILIATE_CONFIG.ebayCampaignId);
      assert.equal(a.searchParams.get('customid'), 'gpu-rtx-3090');
      assert.equal(s.searchParams.get('customid'), 'gpu-rtx-3090');
      assert.equal(a.searchParams.get('LH_Sold'), null, `${locale} active stays without LH_Sold`);
      assert.equal(s.searchParams.get('LH_Sold'), '1', `${locale} sold stays on LH_Sold=1`);
    }
  });
});
