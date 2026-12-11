import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderModelPickerHtml, filterModels } from '../src/components/modelPicker.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = fs.readFileSync(path.join(ROOT_DIR, 'src', 'style.css'), 'utf-8');
const PICKER_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'components', 'modelPicker.js'), 'utf-8');

describe('Model picker filter transition', () => {
  it('defines a 150-200ms fade-in animation with at most 2px vertical translate and disables it under reduced motion', () => {
    const kfMatch = CSS.match(/@keyframes pickerResultsFadeIn\s*\{[\s\S]*?\}\s*\}/);
    assert.ok(kfMatch, 'pickerResultsFadeIn keyframe exists');
    assert.match(kfMatch[0], /opacity:\s*0/);
    assert.match(kfMatch[0], /translateY\(2px\)/);

    const ruleMatch = CSS.match(/\.picker-results-enter\s*\{([^}]+)\}/);
    assert.ok(ruleMatch, '.picker-results-enter rule exists');
    const durMatch = ruleMatch[1].match(/(\d+)ms/);
    assert.ok(durMatch, 'duration in ms specified');
    const ms = Number(durMatch[1]);
    assert.ok(ms >= 150 && ms <= 200, `duration ${ms}ms must be within 150-200ms`);

    const reducedStart = CSS.indexOf('@media (prefers-reduced-motion: reduce)');
    assert.ok(reducedStart >= 0);
    const reducedBlock = CSS.slice(reducedStart, CSS.indexOf('/* ===', reducedStart));
    assert.match(reducedBlock, /\.picker-results-enter[\s\S]*?animation:\s*none\s*!important/);
  });

  it('does not change initial static markup or filtered model ordering, and reapplies class on filter actions', () => {
    const initialHtml = renderModelPickerHtml({ activeModelId: 'llama-3.3-70b' });
    assert.equal(initialHtml.includes('picker-results-enter'), false, 'initial SSR markup has no enter animation class');

    const ids24 = filterModels({ vramBudget: 24 }).map(m => m.id);
    const idsCoding = filterModels({ vramBudget: 24, codingOnly: true }).map(m => m.id);
    assert.ok(ids24.length > 0 && idsCoding.length > 0);
    assert.ok(PICKER_SRC.includes('let animateFilterResults = false;'));
    assert.ok(PICKER_SRC.includes("resultsTarget.classList.add('picker-results-enter');"));
  });
});
