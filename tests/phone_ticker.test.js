import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { renderPage } from '../scripts/prerender.js';
import { parseRoute } from '../src/routes.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'src', 'style.css'), 'utf-8').replace(/\r\n/g, '\n');
const TEMPLATE = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf-8');

describe('Phone header market ticker single-line truncation', () => {
  it('uses single-line ellipsis truncation at max-width: 640px while keeping desktop flex unchanged', () => {
    // Desktop .market-ticker stays flex + nowrap
    const desktopStart = CSS.indexOf('\n.market-ticker {');
    assert.ok(desktopStart >= 0, 'desktop .market-ticker rule exists');
    const desktopRule = CSS.slice(desktopStart, CSS.indexOf('}', desktopStart));
    assert.match(desktopRule, /display:\s*flex;/);
    assert.match(desktopRule, /white-space:\s*nowrap;/);

    // Phone @media (max-width: 640px) block containing .market-ticker
    const mobileIdx = CSS.indexOf('@media (max-width: 640px) {\n  /* The header scrolls away');
    assert.ok(mobileIdx >= 0, 'phone header @media (max-width: 640px) block exists');
    const mobileSlice = CSS.slice(mobileIdx, mobileIdx + 1200);
    assert.match(mobileSlice, /\.market-ticker\s*\{[^}]*display:\s*block;/);
    assert.match(mobileSlice, /\.market-ticker\s*\{[^}]*white-space:\s*nowrap;/);
    assert.match(mobileSlice, /\.market-ticker\s*\{[^}]*overflow:\s*hidden;/);
    assert.match(mobileSlice, /\.market-ticker\s*\{[^}]*text-overflow:\s*ellipsis;/);
    assert.doesNotMatch(mobileSlice, /\.market-ticker\s*\{[^}]*flex-wrap:\s*wrap;/);
    assert.match(mobileSlice, /\.ticker-item\s*\{[^}]*display:\s*inline;/);
    assert.doesNotMatch(mobileSlice, /\.ticker-item\s*\{[^}]*flex-wrap:\s*wrap;/);
  });

  it('renders on a single truncating line at 375px without horizontal overflow and leaves desktop unchanged', async () => {
    const html = renderPage(TEMPLATE, parseRoute('/'));
    const server = http.createServer((req, res) => {
      if ((req.url || '').startsWith('/src/style.css')) {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        res.end(CSS);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html.replace('</head>', '<link rel="stylesheet" href="/src/style.css"></head>'));
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const browser = await chromium.launch({ headless: true });

    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });

      const phone = await page.evaluate(() => {
        const header = document.querySelector('.header-container').getBoundingClientRect();
        const ticker = document.querySelector('.market-ticker');
        const tr = ticker.getBoundingClientRect();
        const cs = getComputedStyle(ticker);
        return {
          headerHeight: header.height,
          tickerHeight: tr.height,
          display: cs.display,
          whiteSpace: cs.whiteSpace,
          overflowX: cs.overflowX,
          textOverflow: cs.textOverflow,
          scrollWidth: document.documentElement.scrollWidth
        };
      });

      assert.equal(phone.display, 'block');
      assert.equal(phone.whiteSpace, 'nowrap');
      assert.equal(phone.overflowX, 'hidden');
      assert.equal(phone.textOverflow, 'ellipsis');
      assert.ok(phone.tickerHeight <= 34, `expected single-line ticker height <= 34px, got ${phone.tickerHeight}`);
      assert.ok(phone.headerHeight < 140, `expected reduced header height < 140px, got ${phone.headerHeight}`);
      assert.ok(phone.scrollWidth <= 375, `expected no horizontal overflow at 375px, got ${phone.scrollWidth}`);

      await page.setViewportSize({ width: 1280, height: 800 });
      const desktop = await page.evaluate(() => {
        const ticker = document.querySelector('.market-ticker');
        const cs = getComputedStyle(ticker);
        return { display: cs.display, whiteSpace: cs.whiteSpace };
      });
      assert.equal(desktop.display, 'flex');
      assert.equal(desktop.whiteSpace, 'nowrap');
    } finally {
      await browser.close();
      server.close();
    }
  });
});
