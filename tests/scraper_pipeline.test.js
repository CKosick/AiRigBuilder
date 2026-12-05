import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import {
  reviewTargets, isUsableListing, listingRejection, dedupeListings, priceCard, computeSoldWindow, selectApplicable, writeReview, reviewMarkdown,
  SEARCH_TARGETS, GLOBAL_EXCLUDE_TERMS, GLOBAL_EXCLUDE_WORDS, matchesExcludeTerm, STATUS, MIN_LISTINGS, SWING_LIMIT_PCT, ASKING_TO_SOLD
} from '../scripts/price_review.js';
import { parsePrice } from '../scripts/scrape_ebay_prices.js';
import { buildReport, reportMarkdown, experimentTargets, VARIANTS } from '../scripts/price_experiment.js';
import { GPUS_DATA } from '../src/data/gpus.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT_DIR, p), 'utf-8');
const target = (overrides = {}) => ({ ...reviewTargets().find(t => t.id === 'rtx-3090'), ...overrides });
const listings = (...prices) => prices.map((price, i) => ({ title: `EVGA RTX 3090 24GB working #${i}`, price }));

describe('Weekly price review pipeline', () => {
  describe('Search targets', () => {
    it('take the current price, name and VRAM from gpus.js, not a copy in the scraper', () => {
      const targets = reviewTargets();
      assert.equal(targets.length, GPUS_DATA.length);
      for (const t of targets) {
        const gpu = GPUS_DATA.find(g => g.id === t.id);
        assert.equal(t.currentPrice, gpu.usedStreetPrice, t.id);
        assert.equal(t.name, gpu.name);
      }
      for (const t of SEARCH_TARGETS) assert.equal(t.currentPrice, undefined, `${t.id} has no typed-in price`);
      assert.ok(!/currentPrice|TRACKED_GPUS/.test(read('scripts/fetch_ebay.py')), 'fetch_ebay.py has no GPU list or prices of its own');
      assert.ok(!/currentPrice:\s*\d/.test(read('scripts/scrape_ebay_prices.js')), 'scrape_ebay_prices.js has no typed-in prices');
    });

    it("keeps each GPU's live price inside its sensible range, so the search can find it", () => {
      // Unpriced new rows are reported by the data-integrity test instead
      for (const t of reviewTargets().filter(x => x.currentPrice !== null)) {
        assert.ok(t.currentPrice >= t.minSensiblePrice && t.currentPrice <= t.maxSensiblePrice,
          `${t.id}: $${t.currentPrice} vs range $${t.minSensiblePrice}-$${t.maxSensiblePrice}`);
      }
    });

    it('parses eBay price strings', () => {
      assert.equal(parsePrice('$1,149.99'), 1149.99);
      assert.equal(parsePrice('US $275.00 /ea'), 275);
      assert.equal(parsePrice('No price found'), null);
    });
  });

  describe('Listing filter', () => {
    const t = target();
    it('rejects parts, junk and out-of-range listings', () => {
      assert.equal(isUsableListing({ title: 'NVIDIA RTX 3090 24GB FOR PARTS ONLY NO POST', price: 700 }, t), false);
      assert.equal(isUsableListing({ title: 'RTX 3090 Original Box Only', price: 700 }, t), false);
      assert.equal(isUsableListing({ title: 'Custom Gaming PC with RTX 3090', price: 900 }, t), false);
      assert.equal(isUsableListing({ title: 'EVGA RTX 3090 FTW3 24GB', price: t.maxSensiblePrice + 1 }, t), false);
      assert.equal(isUsableListing({ title: 'EVGA RTX 3090 FTW3 24GB', price: 'n/a' }, t), false);
    });
    it('accepts working cards in range', () => {
      assert.equal(isUsableListing({ title: 'EVGA GeForce RTX 3090 FTW3 ULTRA 24GB Tested', price: 720 }, t), true);
    });

    // The 2026-10-16 scrape: eBay mixed Apple Mac mini sold listings into the RTX A5000 search.
    // They sat inside the A5000's price bounds and tripped no exclude keyword, so the A5000's whole
    // "price" came from Mac minis. A listing must name the card it is counted for.
    const a5000 = target({ ...reviewTargets().find(x => x.id === 'rtx-a5000') });
    const macMini = { title: 'Apple Mac mini 2023 M2 Pro 32GB RAM 1TB SSD Silver Excellent', price: 1170 };

    it('rejects a listing whose title never names the card, even in range with no excluded word', () => {
      assert.ok(macMini.price >= a5000.minSensiblePrice && macMini.price <= a5000.maxSensiblePrice, 'the Mac mini is inside the A5000 bounds');
      const title = macMini.title.toLowerCase();
      assert.ok(!GLOBAL_EXCLUDE_TERMS.some(term => title.includes(term)) && !a5000.excludeKeywords.some(kw => title.includes(kw)), 'and trips no exclude keyword');
      assert.equal(isUsableListing(macMini, a5000), false);
      assert.equal(isUsableListing({ title: 'PNY NVIDIA RTX A5000 24GB GDDR6 Workstation GPU', price: 1170 }, a5000), true);
    });

    it('rejects multi-card "lot of" listings', () => {
      assert.equal(isUsableListing({ title: 'Lot of 2 EVGA RTX 3090 24GB FTW3', price: 900 }, t), false);
      assert.equal(isUsableListing({ title: '(LOT OF 3) PNY RTX 3090 24GB', price: 900 }, t), false);
    });

    it("every search target's title pattern names its own GPU and rejects the Mac mini", () => {
      for (const target of reviewTargets()) {
        assert.ok(typeof target.titlePattern === 'string' && target.titlePattern.length > 0, `${target.id} has a titlePattern`);
        const re = new RegExp(target.titlePattern, 'i');
        assert.ok(re.test(target.name), `${target.id}: /${target.titlePattern}/ must match "${target.name}"`);
        assert.ok(!re.test(macMini.title), `${target.id}: /${target.titlePattern}/ must not match the Mac mini`);
      }
    });
  });

  describe('Proposed price', () => {
    it('uses the median of active listings minus the asking-to-sold spread, with a 15-85% range', () => {
      const card = priceCard(target({ currentPrice: 700 }), listings(600, 650, 700, 720, 750, 800, 850), 'EBAY_BROWSE_API');
      assert.equal(card.proposedPrice, Math.round(720 * ASKING_TO_SOLD));
      assert.equal(card.priceLow, Math.round(650 * ASKING_TO_SOLD));
      assert.equal(card.priceHigh, Math.round(800 * ASKING_TO_SOLD)); // floor(7 * 0.85) = index 5
      assert.equal(card.sampleCount, 7);
      assert.equal(card.status, STATUS.APPROVED);
    });

    it('uses sold prices as they are and records the sold-date window', () => {
      const dated = [
        { title: 'EVGA RTX 3090 24GB working #1', price: 680, soldDate: 'Sold  Dec 2, 2026' },
        { title: 'EVGA RTX 3090 24GB working #2', price: 700, soldDate: 'Sold  May 17, 2026' },
        { title: 'EVGA RTX 3090 24GB working #3', price: 720, soldDate: 'Sold  Nov 30, 2026' },
      ];
      const card = priceCard(target({ currentPrice: 700 }), dated, 'REAL_EBAY_SOLD');
      assert.equal(card.proposedPrice, 700);
      assert.equal(card.soldWindowStart, '2026-05-17');
      assert.equal(card.soldWindowEnd, '2026-12-02');
      assert.deepEqual(computeSoldWindow(listings(680, 700)), { soldWindowStart: null, soldWindowEnd: null });
    });

    it('rejects untested listings starting after Run 7', () => {
      assert.ok(GLOBAL_EXCLUDE_TERMS.includes('untested'));
      assert.equal(listingRejection({ title: 'EVGA GeForce RTX 3090 FTW3 ULTRA 24GB UNTESTED', price: 899.95 }, target()), 'excluded-term');
      assert.equal(listingRejection({ title: 'EVGA GeForce RTX 3090 FTW3 ULTRA 24GB Tested', price: 899.95 }, target()), null);
    });

    it('measures the change against the live site price and holds big swings', () => {
      const live = target({ currentPrice: 700 });
      const up = priceCard(live, listings(...Array(5).fill(Math.round(live.currentPrice * 1.3 / ASKING_TO_SOLD))), 'EBAY_BROWSE_API');
      assert.ok(up.changePct > SWING_LIMIT_PCT);
      assert.equal(up.status, STATUS.FLAGGED_SWING);
      assert.equal(up.currentPrice, live.currentPrice);
    });

    it(`gives NO_DATA (no change, never applied) below ${MIN_LISTINGS} usable listings`, () => {
      const t = target();
      for (const few of [[], listings(700), listings(700, 710), [...listings(700, 710), { title: 'RTX 3090 for parts', price: 300 }]]) {
        const card = priceCard(t, few, 'EBAY_BROWSE_API', { error: 'HTTP 403' });
        assert.equal(card.status, STATUS.NO_DATA);
        assert.equal(card.proposedPrice, t.currentPrice, 'proposes the live price, not an old baseline');
        assert.equal(card.changePct, 0);
        assert.equal(card.priceLow, null);
      }
      assert.match(priceCard(t, [], 'EBAY_BROWSE_API', { error: 'HTTP 403' }).notes, /HTTP 403/);
    });
  });

  describe('Thin-card filters (RTX 3090, 4090, A5000)', () => {
    const card = (id) => reviewTargets().find(t => t.id === id);

    it('accepts the base RTX 3090 and rejects the 3090 Ti in every spelling', () => {
      const t3090 = card('rtx-3090');
      for (const title of ['EVGA GeForce RTX 3090 FTW3 Ultra 24GB', 'NVIDIA RTX 3090 Founders Edition 24GB', 'Dell RTX 3090 24GB OEM']) {
        assert.equal(listingRejection({ title, price: 700 }, t3090), null, title);
      }
      for (const title of ['ASUS ROG Strix RTX 3090 Ti 24GB', 'MSI RTX 3090Ti Gaming X Trio', 'Gigabyte RTX 3090-Ti Vision OC']) {
        assert.equal(listingRejection({ title, price: 700 }, t3090), 'wrong-variant', title);
      }
      assert.match(t3090.query, /-ti\b/, 'the 3090 query also excludes Ti');
    });

    it('rejects complete systems for a standalone-card target, but keeps OEM-branded cards', () => {
      const t4090 = card('rtx-4090');
      for (const title of [
        'CyberPowerPC Gamer Xtreme i9-13900K RTX 4090 32GB DDR5 2TB SSD',
        'Alienware Aurora R15 Desktop RTX 4090',
        'Custom Prebuilt Ryzen 9 7950X RTX 4090 Tower'
      ]) assert.equal(listingRejection({ title, price: 2000 }, t4090), 'complete-system', title);
      assert.equal(listingRejection({ title: 'ASUS TUF Gaming RTX 4090 24GB GDDR6X', price: 1500 }, t4090), null);
      assert.equal(listingRejection({ title: 'HP OMEN RTX 4090 24GB Graphics Card', price: 1500 }, t4090), null);
      // Regression, Oct 16 scrape: the seller wrote "RAM" for the card's own 24GB of VRAM. One of
      // only two real 4090 listings that day; RAM equal to the card's VRAM must not mark a system.
      assert.equal(listingRejection({ title: 'ASUS NVIDIA GeForce RTX 4090 24gb RAM', price: 1500 }, t4090), null);
      assert.equal(listingRejection({ title: 'RTX 4090 Build 64GB RAM', price: 2000 }, t4090), 'complete-system');

      const tA5000 = card('rtx-a5000');
      assert.equal(listingRejection({ title: 'Dell Precision 7920 Workstation Xeon RTX A5000 64GB RAM', price: 1500 }, tA5000), 'complete-system');
      assert.equal(listingRejection({ title: 'Lenovo ThinkStation P620 RTX A5000', price: 1500 }, tA5000), 'complete-system');
      assert.equal(listingRejection({ title: 'Dell NVIDIA RTX A5000 24GB GDDR6 Graphics Card', price: 1200 }, tA5000), null);
      assert.equal(listingRejection({ title: 'PNY NVIDIA RTX A5000 24GB', price: 1200 }, tA5000), null);
    });

    it('rejects dead/impaired cards, bridges, keyword-stuffed wrong models, and wrong VRAM while keeping genuine cards', () => {
      const t3090 = card('rtx-3090');
      const t4090 = card('rtx-4090');
      const tA5000 = card('rtx-a5000');

      // Bridges and accessory hardware
      assert.equal(listingRejection({ title: 'NVIDIA RTX NVLink Bridge 4-Slot for 3090 / 30 Series P3657 GPU SLI(Small Crack)', price: 749.99 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'NVIDIA GeForce RTX NVLink Bridge 4-Slot RTX 3090 30 Series GPUs Model P3657', price: 880 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'NVIDIA GeForce RTX 30 Series NVLink Bridge 4-Slot (P3657) for Dual RTX 3090', price: 1000 }, t3090), 'excluded-term');

      // Dead, impaired or damaged cards
      assert.equal(listingRejection({ title: 'New ListingZOTAC GAMING GeForce RTX 3090 Trinity OC 24GB Graphics Card Part/Repair No VIDEO', price: 559 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'NVIDA GeForce RTX3090 founder edition DEAD card', price: 600 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'ZOTAC GAMING GeForce RTX 3090 Trinity OC 24GB Graphics Card DOES NOT BOOT READ', price: 549.99 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'ASUS TUF Gaming OC GeForce RTX 3090 24GB RAM - Graphics Card - Overheating Issue', price: 799.99 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'EVGA RTX 3090 FTW3 24GB GDDR6X (24G-P5-3987-KR) NOTE: Rust', price: 949.99 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'READ DESC, EVGA GeForce RTX 3090 FTW3 ULTRA 24GB GDDR6X Graphics Card, READ DESC', price: 900 }, t3090), 'excluded-term');

      // "rust" and "dead" match as whole words, not substrings: "Trusted Seller" passes, "NOTE: Rust" stays rejected
      assert.equal(matchesExcludeTerm('evga geforce rtx 3090 ftw3 ultra 24gb trusted seller', 'rust'), false);
      assert.equal(matchesExcludeTerm('evga rtx 3090 ftw3 24gb gddr6x (24g-p5-3987-kr) note: rust', 'rust'), true);
      assert.equal(matchesExcludeTerm('nvida geforce rtx3090 founder edition dead card', 'dead'), true);
      assert.equal(matchesExcludeTerm('rtx 3090 undead edition', 'dead'), false);
      assert.equal(listingRejection({ title: 'EVGA GeForce RTX 3090 FTW3 Ultra 24GB Trusted Seller', price: 750 }, t3090), null);

      // Non-functional 4090s
      assert.equal(listingRejection({ title: 'GIGABYTE Windforce V2 GeForce RTX 4090 24GB - Graphics Card - Non-Functional', price: 1479.99 }, t4090), 'excluded-term');
      assert.equal(listingRejection({ title: 'GIGABYTE Gaming OC GeForce RTX 4090 24GB RAM - Graphics Card - Non-Functional', price: 2149.99 }, t4090), 'excluded-term');
      assert.equal(listingRejection({ title: 'ASUS TUF Gaming GeForce RTX 4090 24GB FOR PART-With core and VRAM', price: 1499.99 }, t4090), 'excluded-term');
      assert.equal(listingRejection({ title: '*NON-WORKING* RTX 4090 (24GB) PNY Verto Triple Fan', price: 1600 }, t4090), 'excluded-term');
      assert.equal(listingRejection({ title: '*NON WORKING* RTX 4090 (24gb) Zotac Amp Extreme Airo', price: 1300 }, t4090), 'excluded-term');

      // Keyword-stuffed wrong card for 4090
      assert.equal(listingRejection({ title: 'ASUS RTX 3090 Ti 24GB STRIX LC Liquid Cooled as new condition not 4090 5090 5080', price: 1649.94 }, t4090), 'wrong-variant');

      // Wrong VRAM for A5000 (laptop MXM or mislabel)
      assert.equal(listingRejection({ title: 'NVIDIA RTX A5000 GDDR6 16GB AI Graphics Card Excellent Condition USED from JAPAN', price: 1022 }, tA5000), 'excluded-keyword');

      // Genuine titles from the same lists must still pass
      assert.equal(listingRejection({ title: 'ZOTAC NVIDIA GeForce RTX 3090 Trinity 24GB GDDR6X Graphics Card ZT-A30900D-10P', price: 750 }, t3090), null);
      assert.equal(listingRejection({ title: 'EVGA GeForce RTX 3090 FTW3 24GB GDDR6X CUDA PCIe HDMI/DP Multi-Monitor', price: 755 }, t3090), null);
      assert.equal(listingRejection({ title: 'MSI GeForce RTX 4090 GAMING TRIO 24G 24GB PCIe x16 Triple Fan Silent', price: 1550 }, t4090), null);
      assert.equal(listingRejection({ title: 'GIGABYTE GeForce RTX 4090 WINDFORCE V2 24GB GDDR6X HDMI/DP PCIe', price: 2000 }, t4090), null);
      assert.equal(listingRejection({ title: 'Dell NVIDIA RTX A5000 GPU / 24gb VRAM', price: 1505 }, tA5000), null);
      assert.equal(listingRejection({ title: 'PNY NVIDIA RTX A5000 4x DisplayPort 24GB GDDR6 Graphics Card VCNRTXA5000', price: 1199.99 }, tA5000), null);
      assert.equal(listingRejection({ title: 'PNY NVIDIA RTX A5000 24GB GDDR6 Graphics Card', price: 1600 }, tA5000), null);
    });

    it('counts a sale once when several query variants or pages return it', () => {
      const t3090 = card('rtx-3090');
      const sale = (itemId, price) => ({ title: `EVGA RTX 3090 24GB #${itemId}`, price, itemId });
      const fromVariantA = [sale('1001', 700), sale('1002', 720), sale('1003', 740)];
      const fromVariantB = [sale('1002', 720), sale('1003', 740), sale('1004', 760)];
      assert.deepEqual(dedupeListings([...fromVariantA, ...fromVariantB]).map(l => l.itemId), ['1001', '1002', '1003', '1004']);
      assert.equal(priceCard(t3090, [...fromVariantA, ...fromVariantB], 'REAL_EBAY_SOLD').sampleCount, 4);
      // two real sales can share a title and price: without an item ID nothing is merged
      const noIds = [{ title: 'EVGA RTX 3090 24GB', price: 700 }, { title: 'EVGA RTX 3090 24GB', price: 700 }];
      assert.equal(dedupeListings(noIds).length, 2);
    });

    it('leaves every other card on its previous rules', () => {
      for (const t of reviewTargets().filter(x => !['rtx-3090', 'rtx-4090', 'rtx-a5000', 'rtx-pro-6000-blackwell'].includes(x.id))) {
        assert.equal(t.rejectPattern, undefined, t.id);
        assert.equal(t.rejectSystems, undefined, t.id);
        assert.equal(t.queries, undefined, t.id);
        assert.equal(t.pageSize, undefined, t.id);
      }
      const pro6000 = card('rtx-pro-6000-blackwell');
      assert.equal(pro6000.rejectSystems, true);
      assert.equal(pro6000.rejectPattern, undefined);
      assert.equal(pro6000.queries, undefined);
      assert.equal(pro6000.pageSize, undefined);
    });

    it('configures production search targets for thin cards (3090, 4090, A5000)', () => {
      const t3090 = card('rtx-3090');
      assert.deepEqual(t3090.queries, ['RTX 3090 -ti']);
      assert.equal(t3090.query, 'RTX 3090 -ti');
      assert.equal(t3090.pageSize, 240);
      assert.equal(t3090.pages, 2);

      const t4090 = card('rtx-4090');
      assert.deepEqual(t4090.queries, ['RTX 4090 24GB -(box,cooler,broken,parts,shroud,waterblock,damaged,read)']);
      assert.equal(t4090.query, 'RTX 4090 24GB -(box,cooler,broken,parts,shroud,waterblock,damaged,read)');
      assert.equal(t4090.pageSize, 240);
      assert.equal(t4090.pages, 2);

      const tA5000 = card('rtx-a5000');
      assert.equal(tA5000.query, 'RTX A5000 24GB -(box,cooler,broken,parts,laptop,mobile)');
      assert.equal(tA5000.pageSize, 240);
      assert.equal(tA5000.maxSensiblePrice, 3000);
    });

    it('rejects Run 6 caveat, shroud, full-PC, and multi-card lot gaps without false positives on genuine cards', () => {
      const t3090 = card('rtx-3090');
      const t3080 = card('rtx-3080-10gb');
      const t3060 = card('rtx-3060-12gb');
      const t7900 = card('rx-7900-xtx');
      const t5090 = card('rtx-5090');
      const t5080 = card('rtx-5080');
      const t5060 = card('rtx-5060-ti-16gb');
      const tPro6000 = card('rtx-pro-6000-blackwell');
      const tA5000 = card('rtx-a5000');
      const tStrix = card('strix-halo-128gb');
      const tSpark = card('dgx-spark');

      // Standalone word-boundary 'read', 'read discription', and 'as/is'
      assert.equal(listingRejection({ title: 'ZOTAC GAMING NVIDIA GeForce RTX 5080 16GB GDDR7 SOLID OC - White - AS/IS READ', price: 1075 }, t5080), 'excluded-term');
      assert.equal(listingRejection({ title: 'MSI SHADOW GeForce RTX 5080 16GB GDDR7 PCI Express 5.0 Graphics Card (READ)', price: 1499.99 }, t5080), 'excluded-term');
      assert.equal(listingRejection({ title: 'NVIDIA GeForce RTX 3090 Founders Edition 24GB GDDR6 Graphics Card (READ)', price: 999.99 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'ASUS TUF Gaming GeForce RTX 3090 OC 24GB GDDR6X Graphics Card *READ*', price: 999 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'GIGABYTE GeForce RTX 3080 VISION OC 10G 10GB GDDR6X RGB HDMI PCIe *Read*', price: 399.95 }, t3080), 'excluded-term');
      assert.equal(listingRejection({ title: 'READ DISCRIPTION ASRock Radeon RX 7900 XTX 24GB GDDR6 PCIe HDMI/DP DX12 2-Slot', price: 750 }, t7900), 'excluded-term');
      assert.equal(listingRejection({ title: 'READ Bosgame AI Mini PC Ryzen AI Max+ 395 Blazing Fast 128GB LPDDR5 & 2 TB SDD', price: 1999.95 }, tStrix), 'excluded-term');
      assert.equal(matchesExcludeTerm('nvidia geforce rtx 3080 10gb gddr6x cuda vr ready hdmi/displayport', 'read'), false);
      assert.equal(listingRejection({ title: 'NVIDIA GeForce RTX 3080 10GB GDDR6X CUDA VR Ready HDMI/DisplayPort', price: 449.99 }, t3080), null);

      // 'shroud' for rtx-5090
      assert.equal(listingRejection({ title: 'GIGABYTE GeForce RTX 5090 Gaming OC 32G 32GB RGB Triple Fan SHROUD', price: 3999 }, t5090), 'excluded-keyword');
      assert.equal(listingRejection({ title: 'NVIDIA GeForce RTX 5090 Founders Edition FE 32GB GDDR7 Graphics Card', price: 5999 }, t5090), null);

      // rejectSystems for rtx-pro-6000-blackwell (including "FULL PC", while Workstation GPU cards & 96GB RAM alias stay allowed)
      assert.equal(listingRejection({ title: 'NVIDIA RTX PRO 6000 WORKSTATION Blackwell 96gb 600W - FULL PC', price: 16999 }, tPro6000), 'complete-system');
      assert.equal(listingRejection({ title: 'NVIDIA RTX PRO 6000 Blackwell 96GB GDDR7 Workstation Edition 600W GPU Excellent', price: 15499 }, tPro6000), null);
      assert.equal(listingRejection({ title: 'NVIDIA RTX PRO 6000 Blackwell 96GB RAM - Graphics Card', price: 15800 }, tPro6000), null);

      // Multi-card lots for single-card targets without rejecting Ventus 2X / Shadow 2X / Ventus 3X / 4x DisplayPort / integrated system promos
      assert.equal(listingRejection({ title: '2x Gigabyte GeForce RTX 5060 Ti AERO OC 16GB White - Matched Pair', price: 699 }, t5060), 'multi-card-lot');
      assert.equal(listingRejection({ title: 'Pair of TWO ! NVIDIA RTX A5000 24GB GDDR6 PCIe x16', price: 1500 }, tA5000), 'multi-card-lot');
      assert.equal(listingRejection({ title: '2x EVGA GeForce RTX 3090 FTW3 24GB', price: 900 }, t3090), 'multi-card-lot');
      assert.equal(listingRejection({ title: 'New Listing2x EVGA GeForce RTX 3090 24GB', price: 900 }, t3090), 'multi-card-lot');
      assert.equal(listingRejection({ title: 'Lot of 2 EVGA RTX 3090 24GB FTW3', price: 900 }, t3090), 'excluded-term');
      assert.equal(listingRejection({ title: 'MSI Shadow 2X NVIDIA GeForce RTX 5060 Ti 16GB OC Edition Graphics Card', price: 750 }, t5060), null);
      assert.equal(listingRejection({ title: 'MSI Ventus 3X GeForce RTX 5080 16GB Graphics Card', price: 1799.99 }, t5080), null);
      assert.equal(listingRejection({ title: 'MSI GeForce RTX 3060 Ventus 2X 12GB OC', price: 316 }, t3060), null);
      assert.equal(listingRejection({ title: 'PNY NVIDIA RTX A5000 4x DisplayPort 24GB GDDR6 Graphics Card VCNRTXA5000', price: 1199.99 }, tA5000), null);
      assert.equal(listingRejection({ title: '1 x NVIDIA RTX PRO 6000 Blackwell 96GB GDDR7 Workstation Edition (600W)', price: 15000 }, tPro6000), null);
      assert.equal(listingRejection({ title: 'NVIDIA DGX Spark 128GB RAM 4TB SSD - Buy 2 Get Free Connector', price: 7850 }, tSpark), null);
    });
  });

  describe('Search experiment report', () => {
    const run = [
      { id: 'rtx-3090::baseline', rawListings: [
        { title: 'EVGA RTX 3090 24GB', price: 700, itemId: '1' },
        { title: 'Apple Mac mini M2 Pro 32GB', price: 700, itemId: '2', fewerWords: true }
      ] },
      { id: 'rtx-3090::minimal', rawListings: [
        { title: 'EVGA RTX 3090 24GB', price: 700, itemId: '1' },
        { title: 'MSI RTX 3090 Ti 24GB', price: 800, itemId: '3' },
        { title: 'Prebuilt i9-12900K RTX 3090 32GB DDR5', price: 900, itemId: '4' },
        { title: 'ASUS RTX 3090 24GB', price: 720, itemId: '5' }
      ] },
      { id: 'rtx-3090::geforce', rawListings: [{ title: 'ASUS RTX 3090 24GB', price: 720, itemId: '5' }, { title: 'Zotac RTX 3090 24GB', price: 2000, itemId: '6' }] }
    ];

    it('counts each filter stage and combines variants, each eBay item once', () => {
      const r = buildReport(run)['rtx-3090'];
      assert.equal(r.gate, 20);
      assert.equal(r.rows.baseline.raw, 2);
      assert.equal(r.rows.baseline.fewerWords, 1);
      assert.equal(r.rows.baseline.removed['title-mismatch'].length, 1);
      assert.equal(r.rows.minimal.removed['wrong-variant'].length, 1);
      assert.equal(r.rows.minimal.removed['complete-system'].length, 1);
      // combined = minimal + geforce + the rest (baseline excluded): items 1, 3, 4, 5, 6
      assert.equal(r.rows.combined.raw, 5);
      assert.deepEqual(r.rows.combined.usable.map(l => l.itemId).sort(), ['1', '5']);
      assert.equal(r.rows.combined.removed['out-of-range'].length, 1);
      assert.match(reportMarkdown(buildReport(run)), /\| combined \|/);
    });

    it('fetches every variant with the card\'s own filters, sold-only, 240 per page', () => {
      const targets = experimentTargets();
      const v = targets.find(t => t.id === 'rtx-3090::minimal');
      assert.deepEqual(v.queries, [VARIANTS['rtx-3090'].minimal.query]);
      assert.equal(v.pageSize, 240);
      assert.equal(v.rejectPattern, reviewTargets().find(t => t.id === 'rtx-3090').rejectPattern);
      assert.equal(targets.length, Object.values(VARIANTS).reduce((n, vs) => n + Object.keys(vs).length, 0));
      assert.match(read('scripts/price_experiment.js'), /PRICE_SOLD_ONLY: '1'/);
    });
  });

  describe('First price for a newly tracked GPU', () => {
    const fresh = target({ id: 'new-gpu', currentPrice: null });

    it('is always held for approval, with no change percentage', () => {
      const card = priceCard(fresh, listings(600, 650, 700, 720, 750), 'EBAY_BROWSE_API');
      assert.equal(card.status, STATUS.FLAGGED_FIRST_PRICE);
      assert.equal(card.changePct, null);
      assert.ok(card.proposedPrice > 0 && card.priceLow > 0 && card.priceHigh >= card.priceLow);
      assert.match(reviewMarkdown([card]), /\| first price \|[^\n]*Held: first price, needs approval/);
    });

    it('proposes nothing when there are too few listings', () => {
      const card = priceCard(fresh, listings(700), 'EBAY_BROWSE_API');
      assert.equal(card.status, STATUS.NO_DATA);
      assert.equal(card.proposedPrice, null);
    });

    it('is applied only once approved', () => {
      const gpus = [{ id: 'new-gpu', usedStreetPrice: null }];
      const card = priceCard(fresh, listings(600, 650, 700, 720, 750), 'EBAY_BROWSE_API');
      assert.deepEqual(selectApplicable([card], gpus).apply, []);
      assert.equal(selectApplicable([card], gpus).held[0].reason, STATUS.FLAGGED_FIRST_PRICE);
      const approved = { ...card, status: STATUS.APPROVED };
      assert.deepEqual(selectApplicable([approved], gpus).apply, [approved]);
    });
  });

  describe('What prices:apply may apply', () => {
    const live = GPUS_DATA.find(g => g.id === 'rtx-3090');
    const good = { id: live.id, name: live.name, currentPrice: live.usedStreetPrice, proposedPrice: live.usedStreetPrice + 10, priceLow: 600, priceHigh: 800, status: STATUS.APPROVED };

    it('applies approved cards priced against the live price', () => {
      assert.deepEqual(selectApplicable([good]).apply, [good]);
    });

    it('holds NO_DATA and flagged cards, stale reviews and broken numbers, with the reason', () => {
      const { apply, held } = selectApplicable([
        { ...good, status: STATUS.NO_DATA },
        { ...good, status: STATUS.FLAGGED_SWING },
        { ...good, currentPrice: 175 },
        { ...good, priceLow: null },
        { ...good, id: 'no-such-gpu' }
      ]);
      assert.deepEqual(apply, []);
      assert.deepEqual(held.map(h => h.reason.split(':')[0]), ['NO_DATA', 'FLAGGED_SWING', 'stale review', 'invalid price or range', 'unknown GPU']);
    });

    it('apply_prices.js uses this rule and no longer sends alert emails', () => {
      const apply = read('scripts/apply_prices.js');
      assert.ok(apply.includes('selectApplicable('));
      assert.ok(!/evaluateAndTriggerAlerts|alertService/.test(apply), 'alerts are not sent from an unreviewed apply');
    });
  });

  describe('Review files', () => {
    it('writes JSON and markdown that show held and no-data cards plainly', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
      const t = target();
      const cards = [
        priceCard(t, listings(700, 720, 740, 760), 'EBAY_BROWSE_API'),
        priceCard({ ...t, id: 'tesla-p40', name: 'NVIDIA Tesla P40 24GB' }, [], 'EBAY_BROWSE_API', { error: 'HTTP 403' })
      ];
      const payload = writeReview(cards, { rootDir: dir, date: new Date('2026-10-13T23:00:00Z'), fetchedWith: 'test' });
      assert.equal(payload.reviewStatus, 'PENDING_REVIEW');
      const md = fs.readFileSync(path.join(dir, 'PENDING_PRICE_REVIEW.md'), 'utf-8');
      assert.match(md, /^# Weekly Used GPU Price Review — Oct 13, 2026/);
      assert.match(md, /NVIDIA Tesla P40 24GB \| \$[\d,]+ \| — \| — \| — \| 0 \| No data \| No change: not enough listings/);
      assert.equal(reviewMarkdown(cards).split('\n').filter(l => l.startsWith('| NVIDIA')).length, 2);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it('the committed review file has a valid shape', () => {
      const data = JSON.parse(read('data/pending_price_review.json'));
      assert.ok(data.scrapedAt && Array.isArray(data.cards) && data.cards.length > 0);
      for (const card of data.cards) {
        assert.ok(card.id && card.name, card.id);
        assert.ok(GPUS_DATA.some(g => g.id === card.id), `${card.id} is a tracked GPU`);
        // a newly tracked GPU with too few listings has no price to propose yet
        assert.ok(card.proposedPrice > 0 || (card.status === STATUS.NO_DATA && card.currentPrice === null), card.id);
        assert.ok(Object.values(STATUS).includes(card.status) || card.status === 'HELD_FOR_REVIEW', `${card.id}: ${card.status}`);
      }
    });
  });
});
