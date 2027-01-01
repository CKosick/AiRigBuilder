import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPage, renderSitemap } from '../scripts/prerender.js';
import { parseRoute, allRoutes, SITE_URL } from '../src/routes.js';
import { buildSearchIndex } from '../src/components/commandPalette.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

describe('/privacy and /about pages', () => {
  it('/privacy renders required disclosures, processors, unsubscribe, deletion, and contact email', () => {
    const html = renderPage(TEMPLATE, parseRoute('/privacy'));
    assert.ok(html.includes('id="privacy-root">'), 'privacy root is visible');
    assert.ok(html.includes('id="guide-root" hidden'), 'guide root is hidden');
    assert.ok(html.includes('id="about-root" hidden'), 'about root is hidden');

    for (const term of [
      'email address',
      'target price',
      'merchant name and GPU or product identifier only',
      'IP address',
      'Visitor IP addresses are processed temporarily in Upstash to prevent alert sign-up abuse and are not stored in the click counters.',
      'user agent',
      'Upstash',
      'Resend',
      'Vercel',
      'unsubscribe',
      'deleted',
      'Amazon Associates',
      'As an Amazon Associate, AiRigBuilder earns from qualifying purchases.',
      'eBay Partner Network',
      'affiliate links',
      'mailto:contact@airigbuilder.com'
    ]) {
      assert.ok(html.includes(term), `/privacy missing "${term}"`);
    }
  });

  it('/about renders operator, weekly sold eBay methodology, wrong-price reporting, and contact email', () => {
    const html = renderPage(TEMPLATE, parseRoute('/about'));
    assert.ok(html.includes('id="about-root">'), 'about root is visible');
    assert.ok(html.includes('id="guide-root" hidden'), 'guide root is hidden');
    assert.ok(html.includes('id="privacy-root" hidden'), 'privacy root is hidden');

    for (const term of [
      'Cliff Kosick',
      'medians of sold eBay listings from the weekly price run',
      'Report a Wrong Price',
      'mailto:contact@airigbuilder.com',
      'href="/tracker"',
      'href="/privacy"'
    ]) {
      assert.ok(html.includes(term), `/about missing "${term}"`);
    }
  });

  it('links /about and /privacy from the footer and links /privacy from the price-alert signup forms', () => {
    for (const routePath of ['/', '/tracker', '/guide', '/gpu/rtx-3090']) {
      const html = renderPage(TEMPLATE, parseRoute(routePath));
      assert.ok(html.includes('<a href="/about" class="footer-link">About</a>'), `${routePath} footer links /about`);
      assert.ok(html.includes('<a href="/privacy" class="footer-link">Privacy</a>'), `${routePath} footer links /privacy`);
    }

    const trackerHtml = renderPriceTrackerHtml();
    const bannerFormIdx = trackerHtml.indexOf('id="tracker-alert-form"');
    const bannerEndIdx = trackerHtml.indexOf('id="alert-status-msg"');
    assert.ok(bannerFormIdx >= 0 && bannerEndIdx > bannerFormIdx);
    assert.ok(
      trackerHtml.slice(bannerFormIdx, bannerEndIdx).includes('href="/privacy"'),
      'banner price-alert signup form links to /privacy'
    );

    const modalAlertIdx = trackerHtml.indexOf('class="modal-alert-box"');
    const modalFooterIdx = trackerHtml.indexOf('class="modal-footer-actions"');
    assert.ok(modalAlertIdx >= 0 && modalFooterIdx > modalAlertIdx);
    assert.ok(
      trackerHtml.slice(modalAlertIdx, modalFooterIdx).includes('href="/privacy"'),
      'modal alert box links to /privacy'
    );
  });

  it('includes /about and /privacy in routes, sitemap, and search index', () => {
    const routePaths = allRoutes().map(r => r.path);
    assert.ok(routePaths.includes('/about'));
    assert.ok(routePaths.includes('/privacy'));

    const sitemap = renderSitemap();
    assert.ok(sitemap.includes(`<loc>${SITE_URL}/about</loc>`));
    assert.ok(sitemap.includes(`<loc>${SITE_URL}/privacy</loc>`));

    const searchPaths = buildSearchIndex().map(e => e.path);
    assert.ok(searchPaths.includes('/about'));
    assert.ok(searchPaths.includes('/privacy'));
  });
});
