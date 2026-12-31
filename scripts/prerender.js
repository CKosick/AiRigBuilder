// Build-time prerender: turns the built index.html into one static HTML file per page,
// each with its own <title>, description, canonical, Open Graph tags, JSON-LD and the page's
// content already in #app (readable without JavaScript). The browser app then takes over the
// same markup. Called from the Vite plugin in vite.config.js; the tests call it directly.
import { allRoutes, pageMeta, parseRoute, isCanonical, SECTIONS, SITE_URL, SITE_NAME, gpuPath, buildPath } from '../src/routes.js';
import { renderShell } from '../src/components/shell.js';
import { renderModelPickerHtml } from '../src/components/modelPicker.js';
import { renderBuildsIndexHtml } from '../src/components/buildsIndex.js';
import { renderBreakEvenHtml } from '../src/components/breakEvenCalc.js';
import { renderPriceTrackerHtml } from '../src/components/priceTracker.js';
import { renderHardwareGuideHtml } from '../src/components/hardwareGuide.js';
import { renderGpuDetailHtml } from '../src/components/gpuDetail.js';
import { renderRigPlaygroundHtml } from '../src/components/rigPlayground.js';
import { renderGpuComparisonHtml } from '../src/components/gpuComparison.js';
import { renderBestGpuHtml, evaluateBestGpu } from '../src/components/bestGpu.js';
import { renderVramGuideHtml } from '../src/components/vramGuide.js';
import { renderPriceBadgesHtml } from '../src/components/priceBadges.js';
import { renderPrivacyPageHtml } from '../src/components/privacyPage.js';
import { renderAboutPageHtml } from '../src/components/aboutPage.js';
import { GPUS_DATA, GPUS_UPDATED_AT } from '../src/data/gpus.js';
import { MODELS_DATA } from '../src/data/models.js';
import { homeFaq, gpuSummary } from '../src/utils/siteFacts.js';
import { isEntityRoute, ogSlugForRoute, ogAltForRoute, generateAllOgImages } from './generateOgImages.js';

const escapeHtml = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// JSON inside <script> must not be able to close the tag
const jsonForScript = (obj) => JSON.stringify(obj, null, 2).replace(/</g, '\\u003c');

/** '/' -> 'index.html', '/tracker' -> 'tracker.html', '/gpu/rtx-3090' -> 'gpu/rtx-3090.html' */
export function outputFileFor(route) {
  return route.path === '/' ? 'index.html' : `${route.path.slice(1)}.html`;
}

function panelsFor(route) {
  switch (route.view) {
    case 'builds': return route.index ? { buildsIndex: renderBuildsIndexHtml() } : { builds: renderModelPickerHtml({ activeModelId: route.modelId, isHome: Boolean(route.home) }) };
    case 'calculator': return { calculator: renderBreakEvenHtml() };
    case 'tracker': return { tracker: renderPriceTrackerHtml() };
    case 'guide': return { guide: renderHardwareGuideHtml() };
    case 'playground': return { playground: renderRigPlaygroundHtml() };
    case 'gpu': return { gpu: renderGpuDetailHtml(GPUS_DATA.find(g => g.id === route.gpuId)) };
    case 'compare': return { compare: renderGpuComparisonHtml(route.gpuIdA, route.gpuIdB) };
    case 'best-gpu': return { bestGpu: renderBestGpuHtml(route.modelId) };
    case 'vram': return { vram: renderVramGuideHtml(route.vramGb) };
    case 'badges': return { badges: renderPriceBadgesHtml() };
    case 'about': return { about: renderAboutPageHtml() };
    case 'privacy': return { privacy: renderPrivacyPageHtml() };
    default: return {};
  }
}

// Fails the build if index.html drifts away from what the prerender expects
function replaceRequired(html, pattern, replacement, label) {
  if (!pattern.test(html)) throw new Error(`prerender: index.html template is missing ${label}`);
  return html.replace(pattern, () => replacement);
}

function bestGpuItemList(modelId, meta) {
  const ev = evaluateBestGpu(modelId);
  if (!ev) return null;

  const fittingRows = ev.gpuRows.filter(row => row.fit.status !== 'none');
  let itemListElement = [];

  if (fittingRows.length > 0) {
    itemListElement = fittingRows.map((row, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: row.fullName,
      url: `${SITE_URL}${gpuPath(row.gpu.id)}`
    }));
  } else if (ev.showUnifiedPick && ev.unifiedPick) {
    const trackedGpu = GPUS_DATA.find(g => g.id === ev.unifiedPick.id);
    const url = trackedGpu
      ? `${SITE_URL}${gpuPath(trackedGpu.id)}`
      : `${SITE_URL}${buildPath(ev.model.id)}`;
    itemListElement = [{
      '@type': 'ListItem',
      position: 1,
      name: ev.unifiedPick.fullName,
      url
    }];
  }

  if (itemListElement.length === 0) return null;

  return {
    '@type': 'ItemList',
    '@id': `${meta.canonical}#itemlist`,
    name: `Best GPUs for ${ev.model.name}`,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    numberOfItems: itemListElement.length,
    itemListElement
  };
}

function structuredData(route, meta) {
  const graph = [
    {
      '@type': 'WebPage',
      '@id': `${meta.canonical}#webpage`,
      url: meta.canonical,
      name: meta.title,
      description: meta.description,
      isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_URL}/` },
      dateModified: GPUS_UPDATED_AT
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: meta.breadcrumbs.map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: c.name,
        item: `${SITE_URL}${c.path}`
      }))
    }
  ];

  if (route.view === 'gpu' && route.gpuId) {
    const gpu = GPUS_DATA.find(g => g.id === route.gpuId);
    if (gpu) {
      graph.push({
        '@type': 'Product',
        name: gpu.name,
        description: gpuSummary(gpu),
        url: meta.canonical,
        additionalProperty: [
          { '@type': 'PropertyValue', name: 'VRAM', value: `${gpu.vram} GB`, unitText: 'GB' },
          { '@type': 'PropertyValue', name: 'Memory Bandwidth', value: `${gpu.bandwidth} GB/s`, unitText: 'GB/s' },
          { '@type': 'PropertyValue', name: 'TDP', value: `${gpu.tdp} W`, unitText: 'W' }
        ],
        offers: {
          '@type': 'AggregateOffer',
          priceCurrency: 'USD',
          lowPrice: gpu.usedPriceLow,
          highPrice: gpu.usedPriceHigh,
          url: gpu.ebaySoldUrl
        }
      });
    }
  } else if (route.view === 'builds' && route.modelId) {
    const model = MODELS_DATA.find(m => m.id === route.modelId);
    if (model) {
      graph.push({
        '@type': 'TechArticle',
        headline: meta.title,
        description: meta.description,
        about: {
          '@type': 'Thing',
          name: model.name
        },
        author: {
          '@type': 'Organization',
          name: SITE_NAME
        }
      });
    }
  } else if (route.view === 'best-gpu' && route.modelId) {
    const itemList = bestGpuItemList(route.modelId, meta);
    if (itemList) graph.push(itemList);
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph
  };
}

/** The template's own JSON-LD graph (WebApplication) plus a FAQPage built from the current data. */
export function homeStructuredData(template) {
  const match = template.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (!match) throw new Error('prerender: index.html template is missing JSON-LD block');
  const base = JSON.parse(match[1]);
  return {
    ...base,
    '@graph': [
      ...base['@graph'].filter(node => node['@type'] !== 'FAQPage'),
      {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}/#faq`,
        mainEntity: homeFaq().map(({ question, answer }) => ({
          '@type': 'Question',
          name: question,
          acceptedAnswer: { '@type': 'Answer', text: answer }
        }))
      }
    ]
  };
}

/** Full HTML for one route, built from the (Vite-built or source) index.html. */
export function renderPage(template, route) {
  const meta = pageMeta(route);
  const title = escapeHtml(meta.title);
  const desc = escapeHtml(meta.description);
  let html = template;

  html = replaceRequired(html, /<title>[\s\S]*?<\/title>/, `<title>${title}</title>`, '<title>');
  html = replaceRequired(html, /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, `<meta name="description" content="${desc}" />`, 'meta description');
  html = replaceRequired(html, /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${meta.canonical}" />`, 'canonical link');
  html = replaceRequired(html, /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${meta.canonical}" />`, 'og:url');

  if (isEntityRoute(route)) {
    const slug = ogSlugForRoute(route);
    const alt = ogAltForRoute(route);
    const ogImageUrl = `${SITE_URL}/og/${slug}.png`;
    const escapedAlt = escapeHtml(alt);
    html = replaceRequired(html, /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image" content="${ogImageUrl}" />`, 'og:image');
    html = replaceRequired(html, /<meta\s+property="og:image:type"\s+content="[^"]*"\s*\/?>/, '<meta property="og:image:type" content="image/png" />', 'og:image:type');
    html = replaceRequired(html, /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/, `<meta property="og:image:alt" content="${escapedAlt}" />`, 'og:image:alt');
    html = replaceRequired(html, /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:image" content="${ogImageUrl}" />`, 'twitter:image');
    html = replaceRequired(html, /<meta\s+name="twitter:image:alt"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:image:alt" content="${escapedAlt}" />`, 'twitter:image:alt');
  }

  // The home page keeps its hand-written social copy and WebApplication node; its FAQ is generated
  // from the current prices. Other pages get WebPage + BreadcrumbList.
  if (route.home) {
    html = replaceRequired(
      html,
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
      `<script type="application/ld+json">\n${jsonForScript(homeStructuredData(html))}\n    </script>`,
      'JSON-LD block'
    );
  } else {
    html = replaceRequired(html, /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${title}" />`, 'og:title');
    html = replaceRequired(html, /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${desc}" />`, 'og:description');
    html = replaceRequired(html, /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${title}" />`, 'twitter:title');
    html = replaceRequired(html, /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${desc}" />`, 'twitter:description');
    html = replaceRequired(
      html,
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
      `<script type="application/ld+json">\n${jsonForScript(structuredData(route, meta))}\n    </script>`,
      'JSON-LD block'
    );
  }

  html = replaceRequired(html, /<div id="app"><\/div>/, `<div id="app">${renderShell(route, panelsFor(route))}</div>`, '<div id="app"></div>');
  return html;
}

/** Every page: [{ route, fileName, html }] */
export function renderAllPages(template) {
  return allRoutes().map(route => ({ route, fileName: outputFileFor(route), html: renderPage(template, route) }));
}

/**
 * Static 404 page (Vercel serves dist/404.html for unknown paths). It has no app script,
 * so it can't show the home view at a wrong URL; plain links lead back into the site.
 */
export function renderNotFound(template) {
  let html = template;
  html = replaceRequired(html, /<title>[\s\S]*?<\/title>/, `<title>Page Not Found | ${SITE_NAME}</title>`, '<title>');
  html = replaceRequired(html, /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/, '<meta name="robots" content="noindex" />', 'robots meta');
  html = replaceRequired(html, /\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/, '', 'canonical link');
  html = html.replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/, '');
  html = html.replace(/\s*<script type="module"[^>]*><\/script>/g, '');
  const links = [parseRoute('/'), ...SECTIONS.map(s => parseRoute(s.path))]
    .map(r => `<li><a href="${r.path}">${r.home ? 'Home' : SECTIONS.find(s => s.path === r.path).label}</a></li>`).join('');
  return replaceRequired(html, /<div id="app"><\/div>/, `<div id="app">
    <main class="main-wrapper not-found" id="main-content">
      <h1>Page not found</h1>
      <p>That page doesn't exist on airigbuilder.com. It may have moved when the site switched from <code>#section</code> links to real pages.</p>
      <ul>${links}</ul>
    </main>
  </div>`, '<div id="app"></div>');
}

const SITEMAP_HINTS = { home: ['daily', '1.0'], tracker: ['daily', '0.9'], gpu: ['weekly', '0.8'], builds: ['weekly', '0.9'], playground: ['weekly', '0.9'], calculator: ['weekly', '0.9'], guide: ['monthly', '0.8'], buildSheet: ['weekly', '0.7'], compare: ['weekly', '0.8'], 'best-gpu': ['weekly', '0.8'], vram: ['weekly', '0.8'], badges: ['weekly', '0.7'], about: ['monthly', '0.6'], privacy: ['monthly', '0.5'] };

/** sitemap.xml listing every canonical URL; lastmod is the last weekly price update. */
export function renderSitemap(routes = allRoutes().filter(isCanonical)) {
  const lastmod = GPUS_UPDATED_AT.slice(0, 10);
  const urls = routes.map(route => {
    const key = route.home ? 'home' : (route.view === 'builds' && route.modelId ? 'buildSheet' : route.view);
    const [changefreq, priority] = SITEMAP_HINTS[key];
    return `  <url>
    <loc>${SITE_URL}${route.path}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

export function renderAllOgImages() {
  return generateAllOgImages();
}
