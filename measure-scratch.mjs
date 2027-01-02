import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
await page.goto('http://localhost:4319/builds/llama-3.3-70b', { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
const m = await page.evaluate(() => {
  const vh = window.innerHeight;
  const y = el => el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null;
  const lead = document.querySelector('.mobile-build-lead');
  const links = [...document.querySelectorAll('a')].filter(a => /amazon|newegg|bhphoto|ebay/i.test(a.href||''));
  const toggle = [...document.querySelectorAll('button')].find(b => /Change model|Hide models/.test(b.textContent));
  return { leadVisible: !!(lead && lead.getBoundingClientRect().height > 0), leadText: lead?.textContent?.replace(/\s+/g,' ').trim().slice(0,80), toggleText: toggle?.textContent?.trim(), firstMerchantScreens: links.length ? +(y(links[0])/vh).toFixed(2) : null, scrollWidth: document.documentElement.scrollWidth };
});
console.log('BUILD-PAGE-PHONE 375px:', JSON.stringify(m));
await browser.close();
