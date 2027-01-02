import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { allRoutes, pageMeta, parseRoute, legacyHashRoute, buildPath, isCanonical, DEFAULT_MODEL_ID, SITE_URL, SITE_NAME, MAX_TITLE_LENGTH, MAX_DESCRIPTION_LENGTH, formatPageTitle } from '../src/routes.js';
import { renderAllPages, renderPage, renderNotFound, renderSitemap, outputFileFor } from '../scripts/prerender.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import { MODELS_DATA } from '../src/data/models.js';
import { defaultTierId } from '../src/utils/tierFit.js';
import { BUILDS_DATA } from '../src/data/builds.js';
import { fillGpuPrices } from '../src/utils/siteFacts.js';
import { COMPARISON_PAIRS, BEST_GPU_MODELS, comparePath, bestGpuPath } from '../src/data/comparisons.js';
import { VRAM_BUDGETS, vramPath } from '../src/data/vramBudgets.js';
import { isEntityRoute, ogSlugForRoute } from '../scripts/generateOgImages.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const template = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (html, re) => decode((html.match(re) || [])[1] || '');
const titleOf = (html) => decode((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');

// What a crawler without JavaScript reads inside #app
function visibleAppText(html) {
  const app = html.slice(html.indexOf('<div id="app">'));
  return decode(app.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
}

const pages = renderAllPages(template);
const byPath = Object.fromEntries(pages.map(p => [p.route.path, p.html]));
// The default model's /builds page duplicates the home page, so its canonical is /
const canonicalFor = (route) => `${SITE_URL}${route.view === 'builds' && route.modelId ? buildPath(route.modelId) : route.path}`;
const canonicalPages = pages.filter(p => isCanonical(p.route));

describe('URL structure', () => {
  it('has a page for home, each section, each GPU and each model build sheet', () => {
    const paths = allRoutes().map(r => r.path);
    for (const p of ['/', '/builds', '/playground', '/calculator', '/tracker', '/guide', '/badges', '/about', '/privacy']) assert.ok(paths.includes(p), p);
    for (const g of GPUS_DATA) assert.ok(paths.includes(`/gpu/${g.id}`), g.id);
    for (const m of MODELS_DATA) assert.ok(paths.includes(`/builds/${m.id}`), m.id);
    for (const [a, b] of COMPARISON_PAIRS) assert.ok(paths.includes(comparePath(a, b)), `${a}-vs-${b}`);
    for (const m of BEST_GPU_MODELS) assert.ok(paths.includes(bestGpuPath(m)), m);
    for (const gb of VRAM_BUDGETS) assert.ok(paths.includes(vramPath(gb)), `${gb}gb`);
    assert.equal(paths.length, 9 + GPUS_DATA.length + MODELS_DATA.length + COMPARISON_PAIRS.length + BEST_GPU_MODELS.length + VRAM_BUDGETS.length);
    assert.equal(new Set(paths).size, paths.length, 'paths are unique');
  });

  it('parses paths, trailing slashes and .html, and rejects unknown pages', () => {
    assert.deepEqual(parseRoute('/'), { view: 'builds', path: '/', home: true });
    assert.deepEqual(parseRoute('/builds'), { view: 'builds', path: '/builds', index: true });
    assert.equal(parseRoute('/tracker/').path, '/tracker');
    assert.equal(parseRoute('/guide.html').path, '/guide');
    assert.deepEqual(parseRoute('/privacy'), { view: 'privacy', path: '/privacy' });
    assert.equal(parseRoute('/privacy/').path, '/privacy');
    assert.equal(parseRoute('/privacy.html').path, '/privacy');
    assert.deepEqual(parseRoute('/about'), { view: 'about', path: '/about' });
    assert.equal(parseRoute('/about/').path, '/about');
    assert.equal(parseRoute('/gpu/rtx-3090').gpuId, 'rtx-3090');
    assert.equal(parseRoute('/builds/llama-3.3-70b').modelId, 'llama-3.3-70b');
    assert.equal(parseRoute('/vram/24gb').vramGb, 24);
    assert.equal(parseRoute('/vram/24gb/').path, '/vram/24gb');
    assert.equal(parseRoute('/gpu/not-a-gpu'), null);
    assert.equal(parseRoute('/builds/not-a-model'), null);
    assert.equal(parseRoute('/vram/64gb'), null);
    assert.equal(parseRoute('/random'), null);
    assert.equal(parseRoute('/%E0%A4%A'), null, 'malformed escapes do not throw');
  });

  it('maps the old #hash sections to their new paths', () => {
    assert.equal(legacyHashRoute('#builds').path, '/builds');
    assert.equal(legacyHashRoute('#calculator').path, '/calculator');
    assert.equal(legacyHashRoute('#playground').path, '/playground');
    assert.equal(legacyHashRoute('#tracker').path, '/tracker');
    assert.equal(legacyHashRoute('#guide').path, '/guide');
    assert.equal(legacyHashRoute('#main-content'), null);
    assert.equal(legacyHashRoute(''), null);
  });

  it('writes each page to the file Vercel cleanUrls serves at that path', () => {
    assert.equal(outputFileFor(parseRoute('/')), 'index.html');
    assert.equal(outputFileFor(parseRoute('/tracker')), 'tracker.html');
    assert.equal(outputFileFor(parseRoute('/playground')), 'playground.html');
    assert.equal(outputFileFor(parseRoute('/about')), 'about.html');
    assert.equal(outputFileFor(parseRoute('/privacy')), 'privacy.html');
    assert.equal(outputFileFor(parseRoute('/gpu/rtx-3090')), 'gpu/rtx-3090.html');
    assert.equal(outputFileFor(parseRoute('/builds/qwen-2.5-72b')), 'builds/qwen-2.5-72b.html');
  });
});

describe('Generated page <head> SEO', () => {
  it('home page head matches index.html (the hand-written copy is kept)', () => {
    const meta = pageMeta(parseRoute('/'));
    assert.equal(titleOf(template), meta.title);
    assert.equal(attr(template, /<meta\s+name="description"\s+content="([^"]+)"/), meta.description);
  });

  it('enforces <= 65-char titles (dropping site suffix cleanly) and <= 160-char untruncated descriptions across all routes', () => {
    assert.equal(formatPageTitle('A'.repeat(48)), `${'A'.repeat(48)} | ${SITE_NAME}`);
    assert.equal(formatPageTitle('A'.repeat(49)), 'A'.repeat(49));

    for (const route of allRoutes()) {
      const meta = pageMeta(route);
      assert.ok(
        meta.title.length <= MAX_TITLE_LENGTH,
        `${route.path} title (${meta.title.length} chars) exceeds ${MAX_TITLE_LENGTH}: ${meta.title}`
      );
      assert.ok(
        meta.description.length <= MAX_DESCRIPTION_LENGTH,
        `${route.path} description (${meta.description.length} chars) exceeds ${MAX_DESCRIPTION_LENGTH}: ${meta.description}`
      );
      assert.ok(
        Buffer.byteLength(meta.description, 'utf8') <= MAX_DESCRIPTION_LENGTH,
        `${route.path} description (${Buffer.byteLength(meta.description, 'utf8')} UTF-8 bytes) exceeds ${MAX_DESCRIPTION_LENGTH}: ${meta.description}`
      );
      assert.ok(
        !meta.description.endsWith('…'),
        `${route.path} description must not be silently truncated: ${meta.description}`
      );
    }

    const notFoundHtml = renderNotFound(template);
    const nfTitle = titleOf(notFoundHtml);
    assert.ok(nfTitle.length <= MAX_TITLE_LENGTH, `404 title (${nfTitle.length} chars) exceeds ${MAX_TITLE_LENGTH}: ${nfTitle}`);
  });

  for (const page of pages) {
    const { route, html } = page;
    it(`${route.path} has its own title, description, canonical and Open Graph URL`, () => {
      const title = titleOf(html);
      assert.ok(title.length >= 30 && title.length <= MAX_TITLE_LENGTH, `title length ${title.length}: ${title}`);
      const desc = attr(html, /<meta\s+name="description"\s+content="([^"]+)"/);
      assert.ok(desc.length >= 80 && desc.length <= MAX_DESCRIPTION_LENGTH, `description length ${desc.length}: ${desc}`);
      const canonical = canonicalFor(route);
      assert.equal(attr(html, /<link\s+rel="canonical"\s+href="([^"]+)"/), canonical);
      assert.equal(attr(html, /<meta\s+property="og:url"\s+content="([^"]+)"/), canonical);
      assert.equal((html.match(/rel="canonical"/g) || []).length, 1, 'exactly one canonical');
      assert.ok(html.includes('name="robots" content="index, follow'), 'indexable');
      if (isEntityRoute(route)) {
        const slug = ogSlugForRoute(route);
        assert.ok(html.includes(`property="og:image" content="${SITE_URL}/og/${slug}.png"`), 'dynamic og:image emitted');
      } else {
        assert.ok(html.includes(`property="og:image" content="${SITE_URL}/og-image.jpg"`), 'static og:image kept');
      }
      assert.ok(html.includes("<meta name='impact-site-verification' value='890fb0c7-e571-423e-9f49-8a376e267bd0'>"), 'impact.com verification tag kept');
      assert.ok(/<script type="module"[^>]*src="\/src\/main\.js"/.test(html), 'app script kept so the page stays interactive');
    });

    it(`${route.path} has valid JSON-LD`, () => {
      const json = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      assert.equal(json['@context'], 'https://schema.org');
      if (route.home) {
        assert.ok(json['@graph'].some(n => n['@type'] === 'FAQPage'), 'home keeps the FAQ');
      } else {
        const crumbs = json['@graph'].find(n => n['@type'] === 'BreadcrumbList');
        assert.ok(crumbs, 'BreadcrumbList');
        assert.equal(crumbs.itemListElement.at(-1).item, `${SITE_URL}${route.path}`);
        assert.equal(json['@graph'].find(n => n['@type'] === 'WebPage').url, canonicalFor(route));
      }
    });
  }

  it('every GPU page has Product entity markup with AggregateOffer matching GPUS_DATA', () => {
    for (const g of GPUS_DATA) {
      const html = byPath[`/gpu/${g.id}`];
      const json = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      const products = json['@graph'].filter(n => n['@type'] === 'Product');
      assert.equal(products.length, 1, `${g.id} has exactly one Product node`);
      const p = products[0];
      assert.equal(p.name, g.name);
      assert.equal(p.url, `${SITE_URL}/gpu/${g.id}`);
      assert.ok(p.description && p.description.length > 20, `${g.id} has description`);

      // Offers: AggregateOffer
      assert.ok(p.offers && p.offers['@type'] === 'AggregateOffer', `${g.id} has AggregateOffer`);
      assert.equal(p.offers.priceCurrency, 'USD');
      assert.equal(p.offers.lowPrice, g.usedPriceLow);
      assert.equal(p.offers.highPrice, g.usedPriceHigh);
      assert.equal(p.offers.url, g.ebaySoldUrl);
      assert.equal(p.offers.availability, undefined);
      assert.equal(p.offers.offerCount, undefined);

      // Additional properties: VRAM, Memory Bandwidth, TDP
      assert.ok(Array.isArray(p.additionalProperty), `${g.id} has additionalProperty`);
      const vramProp = p.additionalProperty.find(prop => prop.name === 'VRAM');
      const bwProp = p.additionalProperty.find(prop => prop.name === 'Memory Bandwidth');
      const tdpProp = p.additionalProperty.find(prop => prop.name === 'TDP');
      assert.ok(vramProp && vramProp.value === `${g.vram} GB`, `${g.id} VRAM prop`);
      assert.ok(bwProp && bwProp.value === `${g.bandwidth} GB/s`, `${g.id} Bandwidth prop`);
      assert.ok(tdpProp && tdpProp.value === `${g.tdp} W`, `${g.id} TDP prop`);
    }
  });

  it('every build sheet has TechArticle entity markup matching model and title', () => {
    for (const m of MODELS_DATA) {
      const html = byPath[`/builds/${m.id}`];
      const json = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      const articles = json['@graph'].filter(n => n['@type'] === 'TechArticle');
      assert.equal(articles.length, 1, `${m.id} has exactly one TechArticle node`);
      const a = articles[0];
      const meta = pageMeta(parseRoute(`/builds/${m.id}`));
      assert.equal(a.headline, meta.title);
      assert.equal(a.description, meta.description);
      assert.deepEqual(a.about, { '@type': 'Thing', name: m.name });
      assert.deepEqual(a.author, { '@type': 'Organization', name: SITE_NAME });
      assert.equal(a.datePublished, undefined);
      assert.equal(a.dateModified, undefined);
      assert.equal(a.image, undefined);
    }
  });

  it('no page anywhere emits aggregateRating or review markup', () => {
    for (const page of pages) {
      const json = JSON.parse(page.html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
      const graph = json['@graph'] || [json];
      for (const node of graph) {
        assert.equal(node['@type'] === 'AggregateRating', false, `${page.route.path} has AggregateRating`);
        assert.equal(node['@type'] === 'Review', false, `${page.route.path} has Review`);
        assert.equal(node.aggregateRating, undefined, `${page.route.path} has aggregateRating property`);
        assert.equal(node.review, undefined, `${page.route.path} has review property`);
        assert.equal(node.reviews, undefined, `${page.route.path} has reviews property`);
      }
    }
  });

  it('sample GPU and build sheet WebPage and BreadcrumbList nodes remain unchanged', () => {
    const gpuHtml = byPath['/gpu/rtx-3090'];
    const gpuJson = JSON.parse(gpuHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const gpuWebPage = gpuJson['@graph'].find(n => n['@type'] === 'WebPage');
    const gpuBreadcrumbs = gpuJson['@graph'].find(n => n['@type'] === 'BreadcrumbList');
    assert.equal(gpuWebPage.url, 'https://airigbuilder.com/gpu/rtx-3090');
    assert.equal(gpuBreadcrumbs.itemListElement.length, 3);

    const buildHtml = byPath['/builds/llama-3.3-70b'];
    const buildJson = JSON.parse(buildHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const buildWebPage = buildJson['@graph'].find(n => n['@type'] === 'WebPage');
    const buildBreadcrumbs = buildJson['@graph'].find(n => n['@type'] === 'BreadcrumbList');
    assert.equal(buildWebPage.url, 'https://airigbuilder.com/');
    assert.equal(buildBreadcrumbs.itemListElement.length, 3);
  });

  it('only the default model build page points its canonical elsewhere (to the home page)', () => {
    assert.deepEqual(pages.filter(p => !isCanonical(p.route)).map(p => p.route.path), [`/builds/${DEFAULT_MODEL_ID}`]);
    assert.ok(byPath[`/builds/${DEFAULT_MODEL_ID}`].includes(`<link rel="canonical" href="${SITE_URL}/" />`));
  });

  it('titles, descriptions and canonicals are unique across canonical pages', () => {
    for (const pick of [titleOf, (h) => attr(h, /<meta\s+name="description"\s+content="([^"]+)"/), (h) => attr(h, /rel="canonical"\s+href="([^"]+)"/)]) {
      const values = canonicalPages.map(p => pick(p.html));
      assert.equal(new Set(values).size, values.length);
    }
  });
});

describe('Generated page content without JavaScript', () => {
  it('each section page shows only its own section, already rendered', () => {
    const sections = { '/builds': 'view-builds', '/playground': 'view-playground', '/calculator': 'view-calculator', '/tracker': 'view-tracker', '/guide': 'view-guide' };
    for (const [p, id] of Object.entries(sections)) {
      const html = byPath[p];
      assert.ok(new RegExp(`id="${id}" class="view-section active"[^>]*>`).test(html), `${p} active panel`);
      assert.ok(new RegExp(`id="tab-${id.slice(5)}" role="tab" aria-selected="true"`).test(html), `${p} selected tab`);
      const hiddenPanels = (html.match(/role="tabpanel"[^>]* hidden>/g) || []).length;
      assert.equal(hiddenPanels, 4, `${p}: other panels hidden`);
    }
  });

  it('tracker lists every GPU with price and $/GB, linking to each GPU page', () => {
    const text = visibleAppText(byPath['/tracker']);
    for (const g of GPUS_DATA) {
      assert.ok(text.includes(g.name), g.name);
      assert.ok(text.includes(`$${g.pricePerGb.toFixed(2)}`), `${g.id} $/GB`);
      assert.ok(byPath['/tracker'].includes(`href="/gpu/${g.id}"`), `${g.id} link`);
    }
  });

  it('each GPU page shows price, range, $/GB, pros, cons, history and an affiliate eBay link', () => {
    for (const g of GPUS_DATA) {
      const html = byPath[`/gpu/${g.id}`];
      const text = visibleAppText(html);
      assert.ok(text.includes(`${g.name} Used Price`), `${g.id} heading`);
      assert.ok(text.includes(`$${g.usedStreetPrice.toLocaleString('en-US')}`), `${g.id} price`);
      assert.ok(text.includes(`$${g.usedPriceLow.toLocaleString('en-US')}–$${g.usedPriceHigh.toLocaleString('en-US')}`), `${g.id} range`);
      assert.ok(text.includes(`$${g.pricePerGb.toFixed(2)}`), `${g.id} $/GB`);
      for (const p of [...g.pros, ...g.cons]) assert.ok(text.includes(decode(p)), `${g.id}: ${p}`);
      for (const h of g.history) assert.ok(text.includes(h.date), `${g.id} history ${h.date}`);
      const ebay = attr(html, /href="([^"]*ebay[^"]*)"[^>]*rel="sponsored/);
      assert.ok(ebay.includes('campid='), `${g.id} eBay link carries EPN attribution`);
      assert.ok(html.includes('id="gpu-detail-root">'), `${g.id} detail panel visible`);
    }
  });

  it('/builds is an index of every build sheet, not a copy of the home page', () => {
    const html = byPath['/builds'];
    const text = visibleAppText(html);
    assert.ok(text.includes(`Local AI Build Sheets for ${MODELS_DATA.length} Models`));
    for (const m of MODELS_DATA) {
      assert.ok(html.includes(`href="${buildPath(m.id)}"><`) || html.includes(`<a href="${buildPath(m.id)}">${m.name}</a>`), `${m.id} linked`);
      assert.ok(text.includes(BUILDS_DATA[m.id].vramTarget), `${m.id} VRAM target`);
    }
    assert.ok(!html.includes('class="model-option'), 'the interactive picker is not pre-rendered on the index');
    assert.ok(byPath['/'].includes('class="model-option') && !byPath['/'].includes('builds-index-group'), 'home shows the picker, not the index');
  });

  it('build sheet pages that share a parts list still differ: each shows its own quant table', () => {
    for (const m of MODELS_DATA) {
      const text = visibleAppText(byPath[`/builds/${m.id}`]);
      assert.ok(text.includes(`${m.name}: Quantization Options`), `${m.id} quant heading`);
      // contextCostPer8k is derived from each model's KV-cache architecture (see KV_SPECS in models.js)
      assert.ok(text.includes(`Context adds ~${m.contextCostPer8k} GB VRAM per 8K tokens`), `${m.id} shows verified context-cost figure`);
      for (const q of m.quants) {
        assert.ok(text.includes(`${q.vram} GB`) && text.includes(q.speed) && text.includes(decode(q.quality)), `${m.id} ${q.name}`);
      }
    }
  });

  it('every outbound merchant link is marked rel=sponsored', () => {
    let checked = 0;
    for (const { route, html } of pages) {
      for (const [tag] of html.matchAll(/<a\s[^>]*href="https?:\/\/(?!airigbuilder\.com)[^"]*"[^>]*>/g)) {
        if (/fonts\.|cloudflare/.test(tag)) continue;
        assert.match(tag, /rel="[^"]*\bsponsored\b/, `${route.path}: ${tag}`);
        checked++;
      }
      assert.ok(!/id="modal-ebay-link"/.test(html) || /rel="sponsored[^"]*" id="modal-ebay-link"/.test(html), `${route.path}: tracker modal eBay link`);
    }
    assert.ok(checked > 100, `checked ${checked} merchant links`);
  });

  it('each build sheet page shows its model, its tiers and the parts list', () => {
    for (const m of MODELS_DATA) {
      const text = visibleAppText(byPath[`/builds/${m.id}`]);
      const sheet = BUILDS_DATA[m.id];
      assert.ok(text.includes(m.name), `${m.id} name`);
      assert.ok(text.includes(decode(fillGpuPrices(m.description))), `${m.id} description`);
      for (const t of sheet.tiers) assert.ok(text.includes(t.name), `${m.id} tier ${t.name}`);
      // The page opens on the model's default tier: the first one it actually fits
      const shown = sheet.tiers.find(t => t.id === defaultTierId(sheet));
      for (const part of shown.parts) assert.ok(text.includes(decode(part.name)), `${m.id} part ${part.name}`);
      for (const t of sheet.tiers) assert.ok(text.includes(decode(t.headline)), `${m.id} tier headline ${t.headline}`);
    }
  });

  it('calculator and guide pages carry their real content', () => {
    assert.ok(visibleAppText(byPath['/calculator']).includes('Break-Even Point'));
    assert.ok(visibleAppText(byPath['/calculator']).includes('pays for itself'));
    assert.ok(visibleAppText(byPath['/guide']).includes('The Exact VRAM Math Formula'));
    const guideHtml = byPath['/guide'];
    const guideCardCount = (guideHtml.match(/class="guide-card\b/g) || []).length;
    assert.equal(guideCardCount, 6);
    assert.ok(
      visibleAppText(guideHtml).includes(`Here are the ${guideCardCount} critical architectural traps to avoid.`),
      'guide intro count must match rendered guide-card count'
    );
    for (const [a, b] of COMPARISON_PAIRS) {
      const desc = attr(byPath[comparePath(a, b)], /<meta\s+name="description"\s+content="([^"]+)"/);
      assert.ok(desc.includes(`across ${MODELS_DATA.length} models`), `${a}-vs-${b} meta description must use live model count ${MODELS_DATA.length}`);
    }
  });

  it('every page links to every build sheet, GPU page, comparison, and best-GPU guide (crawlable internal links)', () => {
    const html = byPath['/guide'];
    const footerDir = html.slice(html.indexOf('<details class="footer-directory">'), html.indexOf('</details>', html.indexOf('<details class="footer-directory">')));
    for (const m of MODELS_DATA) assert.ok(footerDir.includes(`href="${buildPath(m.id)}"`), m.id);
    for (const g of GPUS_DATA) assert.ok(footerDir.includes(`href="/gpu/${g.id}"`), g.id);
    for (const gb of VRAM_BUDGETS) assert.ok(footerDir.includes(`href="${vramPath(gb)}"`), `${gb}gb`);
    for (const [a, b] of COMPARISON_PAIRS) assert.ok(footerDir.includes(`href="${comparePath(a, b)}"`), `${a}-vs-${b}`);
    for (const id of BEST_GPU_MODELS) assert.ok(footerDir.includes(`href="${bestGpuPath(id)}"`), id);
    assert.ok(!/href="#(builds|playground|calculator|tracker|guide)"/.test(html), 'no #hash navigation links left');
  });

  it('keeps the accessible tabs markup', () => {
    const html = byPath['/'];
    assert.ok(html.includes('role="tablist" aria-label="Site sections"'));
    assert.equal((html.match(/role="tab" /g) || []).length, 5);
    assert.ok(html.includes('href="#main-content" class="skip-link"'));
  });
});

describe('404, sitemap and hosting config', () => {
  it('404 page is not indexable and does not boot the app', () => {
    const html = renderNotFound(template);
    assert.ok(html.includes('<meta name="robots" content="noindex" />'));
    assert.ok(!html.includes('rel="canonical"'));
    assert.ok(!html.includes('type="module"'));
    assert.ok(html.includes('href="/tracker"'));
  });

  it('sitemap lists every canonical page and nothing else', () => {
    const sitemap = renderSitemap();
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    assert.deepEqual(locs, allRoutes().filter(isCanonical).map(r => `${SITE_URL}${r.path}`));
    assert.ok(!locs.includes(`${SITE_URL}/builds/${DEFAULT_MODEL_ID}`));
    assert.equal(locs.length, 8 + GPUS_DATA.length + MODELS_DATA.length + COMPARISON_PAIRS.length + BEST_GPU_MODELS.length + VRAM_BUDGETS.length);
    assert.ok(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(sitemap));
  });

  it('vercel.json serves the static pages instead of rewriting everything to index.html', () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf-8'));
    assert.equal(vercel.cleanUrls, true);
    assert.ok(!(vercel.rewrites || []).some(r => r.destination === '/index.html'), 'no SPA catch-all (unknown paths must 404)');
    for (const r of vercel.rewrites || []) assert.ok(r.destination.endsWith('.html'), `${r.source} rewrites to a static file`);

    const redirect = (vercel.redirects || []).find(r => r.source === '/models/:model');
    assert.deepEqual(redirect, {
      source: '/models/:model',
      destination: '/builds/:model',
      permanent: true
    });
  });

  it('no prerendered HTML page links to /models/', () => {
    for (const { route, html } of pages) {
      assert.ok(!html.includes('href="/models/'), `${route.path} must not link to /models/`);
    }
  });

  it('renderPage fails loudly if index.html loses a tag the prerender fills in', () => {
    assert.throws(() => renderPage(template.replace(/<link rel="canonical"[^>]*>/, ''), parseRoute('/tracker')), /canonical/);
  });
});

describe('npm run build output', () => {
  let outDir;
  before(async () => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airigbuilder-build-'));
    const { build } = await import('vite');
    await build({ root: ROOT_DIR, configFile: path.join(ROOT_DIR, 'vite.config.js'), logLevel: 'silent', build: { outDir, emptyOutDir: true } });
  });
  after(() => fs.rmSync(outDir, { recursive: true, force: true }));

  it('emits a static HTML file for every page, plus sitemap.xml and 404.html', () => {
    for (const route of allRoutes()) {
      const file = path.join(outDir, outputFileFor(route));
      assert.ok(fs.existsSync(file), `missing ${outputFileFor(route)}`);
      const html = fs.readFileSync(file, 'utf-8');
      assert.ok(/<script type="module" crossorigin src="\/assets\/[^"]+\.js">/.test(html), `${route.path} loads the built bundle`);
      assert.ok(html.includes(`<link rel="canonical" href="${canonicalFor(route)}" />`), `${route.path} canonical`);
      assert.ok(html.includes('class="view-section active"'), `${route.path} has rendered content`);
    }
    assert.ok(fs.existsSync(path.join(outDir, 'sitemap.xml')));
    assert.ok(fs.existsSync(path.join(outDir, '404.html')));
  });
});
