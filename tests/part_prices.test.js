import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BUILDS_DATA, PART_PRICES_AS_OF, PART_PRICES_AS_OF_DATE } from '../src/data/builds.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import { renderModelPickerHtml } from '../src/components/modelPicker.js';
import { syncBuildsGpuPrices } from '../scripts/apply_prices.js';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

describe('Part prices stamp, audit log, and GPU sync parity', () => {
  it('exports PART_PRICES_AS_OF and PART_PRICES_AS_OF_DATE and renders them in modelPicker without hardcoding', () => {
    assert.equal(typeof PART_PRICES_AS_OF, 'string');
    assert.match(PART_PRICES_AS_OF, /^[A-Z][a-z]+ \d{4}$/, 'PART_PRICES_AS_OF is Month YYYY');
    assert.equal(typeof PART_PRICES_AS_OF_DATE, 'string');
    assert.match(PART_PRICES_AS_OF_DATE, /^\d{4}-\d{2}-\d{2}$/, 'PART_PRICES_AS_OF_DATE is YYYY-MM-DD');

    const pickerHtml = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b' });
    assert.ok(pickerHtml.includes(`Part prices checked ${PART_PRICES_AS_OF}`), 'modelPicker renders PART_PRICES_AS_OF');

    const pickerSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'components', 'modelPicker.js'), 'utf8');
    assert.equal(pickerSrc.includes(PART_PRICES_AS_OF), false, 'modelPicker.js reads PART_PRICES_AS_OF from builds.js');
  });

  it('records part price applies in data/part_price_log.json matching current builds.js prices', () => {
    const logPath = path.join(ROOT_DIR, 'data', 'part_price_log.json');
    assert.ok(fs.existsSync(logPath), 'data/part_price_log.json exists');
    const log = JSON.parse(fs.readFileSync(logPath, 'utf8'));
    assert.ok(Array.isArray(log) && log.length >= 1, 'part_price_log.json is a non-empty array');
    assert.equal(log[0].updates.length, 88, 'Initial applied baseline entry covers all 88 Phase 2 priced parts');

    const latestApplied = [...log].reverse().find(e => !e.reportOnly);
    assert.ok(latestApplied, 'part_price_log.json contains an applied entry');
    assert.equal(latestApplied.asOf, PART_PRICES_AS_OF);
    assert.equal(latestApplied.measuredDate, PART_PRICES_AS_OF_DATE);
    assert.ok(Array.isArray(latestApplied.updates) && latestApplied.updates.length >= 1);

    const buildPricesByName = new Map();
    for (const sheet of Object.values(BUILDS_DATA)) {
      for (const tier of sheet.tiers) {
        for (const part of tier.parts) {
          buildPricesByName.set(part.name, part.price);
        }
      }
    }

    for (const u of latestApplied.updates) {
      assert.ok(Number.isInteger(u.newPrice) && u.newPrice > 0, `${u.newName} has positive integer newPrice`);
      if (buildPricesByName.has(u.newName)) {
        assert.equal(buildPricesByName.get(u.newName), u.newPrice, `${u.newName} matches BUILDS_DATA price`);
      }
    }

    const latest = log[log.length - 1];
    if (latest.reportOnly) {
      assert.ok(latest.updates.length >= 82, 'Daily report-only snapshot covers every live registry part');
      for (const u of latest.updates) {
        assert.ok(u.name && u.availability, 'Report-only entry records name and availability');
      }
    }
  });

  it('syncs all tracked GPU and Compute Unit literals in builds.js with gpus.js, including 4090, 4060 Ti, and M2/M3 Ultra', () => {
    const gpuPrice = (id) => GPUS_DATA.find(g => g.id === id).usedStreetPrice;
    const checks = [
      ['1x NVIDIA GeForce RTX 3090 24GB', gpuPrice('rtx-3090')],
      ['2x NVIDIA GeForce RTX 3090 24GB', gpuPrice('rtx-3090') * 2],
      ['2x NVIDIA GeForce RTX 3090 24GB (or 2x RTX A5000)', gpuPrice('rtx-3090') * 2],
      ['NVIDIA GeForce RTX 4090 24GB', gpuPrice('rtx-4090')],
      ['NVIDIA GeForce RTX 4060 Ti 16GB', gpuPrice('rtx-4060-ti-16gb')],
      ['NVIDIA GeForce RTX 3060 12GB', gpuPrice('rtx-3060-12gb')],
      ['NVIDIA GeForce RTX 3080 10GB', gpuPrice('rtx-3080-10gb')],
      ['NVIDIA GeForce RTX 5090 32GB', gpuPrice('rtx-5090')],
      ['NVIDIA RTX PRO 6000 Blackwell (96GB)', gpuPrice('rtx-pro-6000-blackwell')],
      ['AMD Ryzen AI Max+ 395 Mini PC (128GB)', gpuPrice('strix-halo-128gb')],
      ['Apple Mac Studio M2 Ultra (24-Core CPU, 60-Core GPU)', gpuPrice('mac-studio-m2-ultra')],
      ['Apple Mac Studio M3 Ultra (96GB)', gpuPrice('mac-studio-m3-ultra')],
    ];

    for (const [partName, expectedPrice] of checks) {
      let seen = 0;
      for (const [modelId, sheet] of Object.entries(BUILDS_DATA)) {
        for (const tier of sheet.tiers) {
          for (const part of tier.parts) {
            if (part.name === partName) {
              seen++;
              assert.equal(part.price, expectedPrice, `${modelId}/${tier.id} ${partName}`);
            }
          }
        }
      }
      assert.ok(seen >= 1, `Found at least 1 occurrence of ${partName}`);
    }

    // Functional proof: syncBuildsGpuPrices updates 4090, 4060 Ti, M2 Ultra, and M3 Ultra
    const buildsSource = fs.readFileSync(path.join(ROOT_DIR, 'src', 'data', 'builds.js'), 'utf8');
    const { content: synced, updated } = syncBuildsGpuPrices(buildsSource, [
      { id: 'rtx-4090', proposedPrice: 1899 },
      { id: 'rtx-4060-ti-16gb', proposedPrice: 525 },
      { id: 'mac-studio-m2-ultra', proposedPrice: 3299 },
      { id: 'mac-studio-m3-ultra', proposedPrice: 4599 },
    ]);
    assert.equal(updated, true);
    assert.equal([...synced.matchAll(/name:\s*'NVIDIA GeForce RTX 4090 24GB'[\s\S]*?price:\s*1899/g)].length, 1);
    assert.equal([...synced.matchAll(/name:\s*'NVIDIA GeForce RTX 4060 Ti 16GB'[\s\S]*?price:\s*525/g)].length, 2);
    assert.equal([...synced.matchAll(/name:\s*'Apple Mac Studio M2 Ultra \(24-Core CPU, 60-Core GPU\)'[\s\S]*?price:\s*3299/g)].length, 1);
    assert.equal([...synced.matchAll(/name:\s*'Apple Mac Studio M3 Ultra \(96GB\)'[\s\S]*?price:\s*4599/g)].length, 3);
  });
});
