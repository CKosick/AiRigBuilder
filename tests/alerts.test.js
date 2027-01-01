// tests/alerts.test.js
// Tests Price-Drop Alert System: Validation, Double Opt-In, Evaluation, and Unsubscribe lifecycle

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  isValidEmail,
  validateAlertInput,
  MAX_ALERT_TARGET_PRICE,
  MAX_EMAIL_SENDS_PER_24H,
  MAX_IP_ATTEMPTS_PER_24H,
  PENDING_ALERT_TTL_MS,
  RATE_LIMIT_WINDOW_SEC,
  registerAlert,
  confirmAlert,
  unsubscribeAlert,
  expirePendingAlerts,
  evaluateAndTriggerAlerts,
  loadAlerts
} from '../src/services/alertService.js';
import { GPUS_DATA } from '../src/data/gpus.js';
import { getAlertStore, FileAlertStore, RedisAlertStore } from '../src/services/alertStore.js';
import {
  renderPriceTrackerHtml,
  createPriceTracker,
  suggestedAlertTargetPrice,
  MAX_ALERT_TARGET_PRICE as TRACKER_MAX_TARGET_PRICE
} from '../src/components/priceTracker.js';
import subscribeHandler, { extractClientIp } from '../api/alerts/subscribe.js';
import confirmHandler from '../api/alerts/confirm.js';
import unsubscribeHandler from '../api/alerts/unsubscribe.js';

// Lifecycle tests use the mock email sender; the "Resend Delivery" tests switch to production mode
process.env.NODE_ENV = 'test';

// Fake network for production-mode tests: Upstash REST plus the Resend API.
// resend: { status, body } controls the Resend reply; calls records every Resend request.
function mockNetwork({ resend = { status: 200, body: { id: 'email_123' } } } = {}) {
  const redis = mockRedisFetch();
  const calls = [];
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://api.resend.com/')) {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return { ok: resend.status >= 200 && resend.status < 300, status: resend.status, json: async () => resend.body };
    }
    return redis(url, init);
  };
  return { fetchImpl, calls };
}

// Runs fn with production-like env vars and a mocked fetch, restoring everything afterwards
async function withProductionEnv(env, fetchImpl, fn) {
  const keys = ['NODE_ENV', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, { NODE_ENV: 'production', KV_REST_API_URL: 'https://r.upstash.io', KV_REST_API_TOKEN: 't' }, env);
  globalThis.fetch = fetchImpl;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
}

// In-memory stand-in for the Upstash Redis REST API
function mockRedisFetch() {
  const hash = new Map();
  const strings = new Map();
  const ttls = new Map();
  return async (_url, init) => {
    const [cmd, key, field, value] = JSON.parse(init.body);
    let result;
    if (cmd === 'HSET') { hash.set(field, value); result = 1; }
    else if (cmd === 'HGETALL') { result = [...hash.entries()].flat(); }
    else if (cmd === 'HDEL') { result = hash.delete(field) ? 1 : 0; }
    else if (cmd === 'INCR') {
      const next = (strings.get(key) || 0) + 1;
      strings.set(key, next);
      result = next;
    }
    else if (cmd === 'EXPIRE') {
      ttls.set(key, Number(field));
      result = 1;
    }
    else if (cmd === 'DEL') {
      const existed = strings.delete(key) || ttls.delete(key);
      result = existed ? 1 : 0;
    }
    else throw new Error(`unexpected command ${cmd}`);
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
}

// Minimal Vercel-style response object
function mockRes() {
  return {
    statusCode: 200, body: undefined, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    end() { return this; }
  };
}

// Helper to invoke subscribeHandler with body + optional headers
async function subscribeHandlerAndBody(body, headers = {}) {
  const res = mockRes();
  await subscribeHandler({ method: 'POST', headers, body }, res);
  return res;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEST_ALERTS_FILE = path.join(__dirname, 'test_alerts.json');

describe('Price-Drop Alerts System', () => {
  beforeEach(() => {
    // Reset test file before each test
    if (fs.existsSync(TEST_ALERTS_FILE)) {
      fs.unlinkSync(TEST_ALERTS_FILE);
    }
  });

  afterEach(() => {
    if (fs.existsSync(TEST_ALERTS_FILE)) {
      fs.unlinkSync(TEST_ALERTS_FILE);
    }
  });

  describe('Email & Input Validation', () => {
    it('correctly validates valid email formats', () => {
      assert.equal(isValidEmail('user@example.com'), true);
      assert.equal(isValidEmail('first.last@company.org'), true);
      assert.equal(isValidEmail('dev+alert@sub.domain.io'), true);
    });

    it('rejects invalid email formats', () => {
      assert.equal(isValidEmail(''), false);
      assert.equal(isValidEmail(null), false);
      assert.equal(isValidEmail('notanemail'), false);
      assert.equal(isValidEmail('missing@domain'), false);
      assert.equal(isValidEmail('@missinguser.com'), false);
      assert.equal(isValidEmail('spaces in@email.com'), false);
    });

    it('validates alert parameters (GPU ID, target price)', () => {
      const valid = validateAlertInput({
        email: 'test@example.com',
        gpuId: 'rtx-3090',
        targetPrice: 650
      });
      assert.equal(valid.valid, true);
      assert.equal(valid.price, 650);
      assert.equal(valid.gpu.id, 'rtx-3090');

      // Invalid GPU
      const badGpu = validateAlertInput({
        email: 'test@example.com',
        gpuId: 'fake-gpu-9999',
        targetPrice: 500
      });
      assert.equal(badGpu.valid, false);
      assert.match(badGpu.error, /Invalid GPU ID/);

      // Invalid target price
      const badPrice = validateAlertInput({
        email: 'test@example.com',
        gpuId: 'rtx-3090',
        targetPrice: -100
      });
      assert.equal(badPrice.valid, false);
      assert.match(badPrice.error, /dollar amount/);
    });

    it('accepts target prices above $5,000 up to $25,000 for high-end cards and rejects above $25,000 with an honest range message', () => {
      assert.equal(MAX_ALERT_TARGET_PRICE, 25000);
      assert.equal(TRACKER_MAX_TARGET_PRICE, MAX_ALERT_TARGET_PRICE);
      assert.match(renderPriceTrackerHtml(), /id="alert-price-input"[^>]*max="25000"/);

      const pro6000Prefill = validateAlertInput({
        email: 'pro@example.com',
        gpuId: 'rtx-pro-6000-blackwell',
        targetPrice: 13000
      });
      assert.equal(pro6000Prefill.valid, true);
      assert.equal(pro6000Prefill.price, 13000);

      const atCeiling = validateAlertInput({
        email: 'pro@example.com',
        gpuId: 'rtx-pro-6000-blackwell',
        targetPrice: MAX_ALERT_TARGET_PRICE
      });
      assert.equal(atCeiling.valid, true);
      assert.equal(atCeiling.price, 25000);

      const overCeiling = validateAlertInput({
        email: 'pro@example.com',
        gpuId: 'rtx-pro-6000-blackwell',
        targetPrice: MAX_ALERT_TARGET_PRICE + 1
      });
      assert.equal(overCeiling.valid, false);
      assert.equal(overCeiling.error, 'Target price must be a valid dollar amount greater than $0 and at most $25,000.');
    });
  });

  describe('Double Opt-in Registration & Confirmation', () => {
    it('creates a new alert with PENDING_CONFIRMATION status and tokens', async () => {
      const result = await registerAlert({
        email: 'subscriber@domain.com',
        gpuId: 'rtx-3090',
        targetPrice: 700,
        filePath: TEST_ALERTS_FILE,
        appUrl: 'https://test.airigbuilder.com'
      });

      assert.equal(result.success, true);
      assert.ok(result.alert);
      assert.equal(result.alert.status, 'PENDING_CONFIRMATION');
      assert.equal(result.alert.email, 'subscriber@domain.com');
      assert.equal(result.alert.targetPrice, 700);
      assert.equal(result.alert.fired, false);
      assert.ok(result.alert.confirmToken, 'Must generate confirmation token');
      assert.ok(result.alert.unsubscribeToken, 'Must generate unsubscribe token');

      // File should persist the alert
      const stored = await loadAlerts(TEST_ALERTS_FILE);
      assert.equal(stored.length, 1);
      assert.equal(stored[0].id, result.alert.id);
    });

    it('confirms alert via valid token and transitions status to ACTIVE', async () => {
      const reg = await registerAlert({
        email: 'active@domain.com',
        gpuId: 'rtx-4090',
        targetPrice: 1400,
        filePath: TEST_ALERTS_FILE
      });

      const confirmRes = await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);
      assert.equal(confirmRes.success, true);
      assert.equal(confirmRes.alert.status, 'ACTIVE');
      assert.ok(confirmRes.alert.confirmedAt, 'Must stamp confirmedAt timestamp');

      // Re-confirming should be idempotent
      const idempotencyRes = await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);
      assert.equal(idempotencyRes.success, true);
      assert.equal(idempotencyRes.alreadyConfirmed, true);
    });

    it('rejects invalid confirmation tokens', async () => {
      const res = await confirmAlert('non-existent-token-xyz', TEST_ALERTS_FILE);
      assert.equal(res.success, false);
      assert.match(res.error, /Invalid or expired/);
    });

    it('deletes an unsubscribed alert record so its confirmation token cannot be reused', async () => {
      const reg = await registerAlert({
        email: 'gone@domain.com',
        gpuId: 'rtx-3090',
        targetPrice: 650,
        filePath: TEST_ALERTS_FILE
      });
      const unsubRes = await unsubscribeAlert(reg.alert.unsubscribeToken, TEST_ALERTS_FILE);
      assert.equal(unsubRes.success, true);
      assert.equal(unsubRes.deleted, true);
      assert.equal(unsubRes.alert.gpuName, reg.alert.gpuName);
      assert.equal(unsubRes.alert.email, 'gone@domain.com');

      const stored = await loadAlerts(TEST_ALERTS_FILE);
      assert.equal(stored.length, 0, 'unsubscribed alert must be deleted from the store');

      const res = await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);
      assert.equal(res.success, false);
      assert.match(res.error, /Invalid or expired/i);
    });

    it('reports alreadyFired when confirming an alert that has already sent its price-drop email', async () => {
      const reg = await registerAlert({
        email: 'done@domain.com',
        gpuId: 'rtx-3090',
        targetPrice: 700,
        filePath: TEST_ALERTS_FILE
      });
      await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);

      const dropped = GPUS_DATA.map(g => g.id === 'rtx-3090' ? { ...g, usedStreetPrice: 680 } : g);
      await evaluateAndTriggerAlerts(dropped, { filePath: TEST_ALERTS_FILE });

      const reconfirm = await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);
      assert.equal(reconfirm.success, true);
      assert.equal(reconfirm.alreadyFired, true);
      assert.equal(reconfirm.alreadyConfirmed, undefined);
    });
  });

  describe('Alert Price Evaluation & Firing Rules', () => {
    it('does NOT fire if alert is still PENDING_CONFIRMATION even if price dropped', async () => {
      await registerAlert({
        email: 'pending@domain.com',
        gpuId: 'rtx-3090',
        targetPrice: 800, // Price is 695 (below target), but user has not confirmed opt-in
        filePath: TEST_ALERTS_FILE
      });

      const evalRes = await evaluateAndTriggerAlerts(GPUS_DATA, { filePath: TEST_ALERTS_FILE });
      assert.equal(evalRes.firedCount, 0, 'Must not fire for unconfirmed subscriptions');
    });

    it('does NOT fire if current price is above target price', async () => {
      const reg = await registerAlert({
        email: 'waiting@domain.com',
        gpuId: 'rtx-3090', // Current price: $695
        targetPrice: 500, // Target is lower than current
        filePath: TEST_ALERTS_FILE
      });
      await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);

      const evalRes = await evaluateAndTriggerAlerts(GPUS_DATA, { filePath: TEST_ALERTS_FILE });
      assert.equal(evalRes.firedCount, 0, 'Must not fire when current price exceeds target');
    });

    it('FIRES when price drops to or below target, and marks alert fired (no re-firing)', async () => {
      // 1. Create alert: RTX 3090 target $700
      const reg = await registerAlert({
        email: 'winner@domain.com',
        gpuId: 'rtx-3090',
        targetPrice: 700,
        filePath: TEST_ALERTS_FILE
      });
      await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);

      // Mock GPU pricing where RTX 3090 has dropped to $680
      const mockGpus = GPUS_DATA.map(g => {
        if (g.id === 'rtx-3090') {
          return { ...g, usedStreetPrice: 680 };
        }
        return g;
      });

      // 2. Evaluate alerts - should fire once
      const eval1 = await evaluateAndTriggerAlerts(mockGpus, { filePath: TEST_ALERTS_FILE });
      assert.equal(eval1.firedCount, 1);
      assert.equal(eval1.firedAlerts[0].email, 'winner@domain.com');
      assert.equal(eval1.firedAlerts[0].droppedPrice, 680);

      // Verify stored state in file
      const updatedAlerts = await loadAlerts(TEST_ALERTS_FILE);
      assert.equal(updatedAlerts[0].fired, true);
      assert.ok(updatedAlerts[0].firedAt);
      assert.equal(updatedAlerts[0].lastNotifiedPrice, 680);

      // 3. Evaluate AGAIN with same or even lower price ($650)
      const mockGpusDropFurther = GPUS_DATA.map(g => {
        if (g.id === 'rtx-3090') return { ...g, usedStreetPrice: 650 };
        return g;
      });

      const eval2 = await evaluateAndTriggerAlerts(mockGpusDropFurther, { filePath: TEST_ALERTS_FILE });
      assert.equal(eval2.firedCount, 0, 'Must NEVER re-fire an alert that was already marked fired');
    });
  });

  describe('Unsubscribe Lifecycle', () => {
    it('deletes the alert record upon unsubscribe, returns details for confirmation page, and prevents firing', async () => {
      const reg = await registerAlert({
        email: 'unsub@domain.com',
        gpuId: 'rtx-3060-12gb',
        targetPrice: 350,
        filePath: TEST_ALERTS_FILE
      });
      await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);

      // Unsubscribe via unsubscribeToken
      const unsubRes = await unsubscribeAlert(reg.alert.unsubscribeToken, TEST_ALERTS_FILE);
      assert.equal(unsubRes.success, true);
      assert.equal(unsubRes.deleted, true);
      assert.equal(unsubRes.alert.email, 'unsub@domain.com');
      assert.equal(unsubRes.alert.gpuName, reg.alert.gpuName);
      assert.deepEqual(await loadAlerts(TEST_ALERTS_FILE), []);

      // Attempt to evaluate when price is lower
      const mockGpus = GPUS_DATA.map(g => {
        if (g.id === 'rtx-3060-12gb') return { ...g, usedStreetPrice: 280 };
        return g;
      });

      const evalRes = await evaluateAndTriggerAlerts(mockGpus, { filePath: TEST_ALERTS_FILE });
      assert.equal(evalRes.firedCount, 0, 'Unsubscribed alerts must never fire');
    });

    it('escapes HTML in the unsubscribe confirmation page after deleting the record', async () => {
      const originalFetch = globalThis.fetch;
      const saved = { url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN };
      globalThis.fetch = mockRedisFetch();
      process.env.KV_REST_API_URL = 'https://r.upstash.io';
      process.env.KV_REST_API_TOKEN = 't';
      try {
        const store = getAlertStore({});
        await store.put({
          id: 'alt_unsub_xss',
          email: 'user"><script>alert(1)</script>@example.com',
          gpuId: 'rtx-3090',
          gpuName: 'NVIDIA RTX 3090 <24GB>',
          targetPrice: 700,
          status: 'ACTIVE',
          confirmToken: 'tok-c',
          unsubscribeToken: 'tok-u',
          createdAt: '2026-12-01T00:00:00.000Z',
          fired: false
        });

        const res = mockRes();
        await unsubscribeHandler({ query: { token: 'tok-u' } }, res);
        assert.equal(res.statusCode, 200);
        assert.doesNotMatch(res.body, /<script>alert\(1\)<\/script>/);
        assert.match(res.body, /NVIDIA RTX 3090 &lt;24GB&gt;/);
        assert.match(res.body, /user&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;@example\.com/);
        assert.deepEqual(await store.all(), []);
      } finally {
        globalThis.fetch = originalFetch;
        if (saved.url === undefined) delete process.env.KV_REST_API_URL; else process.env.KV_REST_API_URL = saved.url;
        if (saved.token === undefined) delete process.env.KV_REST_API_TOKEN; else process.env.KV_REST_API_TOKEN = saved.token;
      }
    });
  });

  describe('Sign-up Rate Limits & Pending Expiry', () => {
    it('caps confirmation emails per email address at 3 in 24 hours (including pending re-sends) and resets after 24 hours', async () => {
      assert.equal(MAX_EMAIL_SENDS_PER_24H, 3);
      const t0 = Date.parse('2026-12-30T12:00:00.000Z');
      const net = mockNetwork();

      await withProductionEnv({ RESEND_API_KEY: 're_test_key' }, net.fetchImpl, async () => {
        const send1 = await subscribeHandlerAndBody({ email: 'cap@example.com', gpuId: 'rtx-3090', targetPrice: 700 });
        const send2 = await subscribeHandlerAndBody({ email: 'cap@example.com', gpuId: 'rtx-3090', targetPrice: 700 }); // re-send #1
        const send3 = await subscribeHandlerAndBody({ email: 'cap@example.com', gpuId: 'rtx-4090', targetPrice: 1500 }); // new GPU #3
        const send4 = await subscribeHandlerAndBody({ email: 'cap@example.com', gpuId: 'rtx-3090', targetPrice: 700 }); // capped re-send
        const send5 = await subscribeHandlerAndBody({ email: 'cap@example.com', gpuId: 'rtx-3060-12gb', targetPrice: 200 }); // capped new

        assert.equal(send1.statusCode, 200);
        assert.equal(send2.statusCode, 200);
        assert.equal(send3.statusCode, 200);
        assert.equal(send4.statusCode, 200);
        assert.equal(send4.body.success, true);
        assert.match(send4.body.message, /re-sent/i);
        assert.equal(send5.statusCode, 200);
        assert.equal(send5.body.success, true);
        assert.match(send5.body.message, /Confirmation email sent/i);
        assert.equal(net.calls.length, 3, 'no confirmation email sent past the 3/24h cap');

        const stored = await getAlertStore({}).all();
        assert.equal(stored.length, 2, 'capped new alert must not be stored');
      });

      // Verify 24h reset using FileAlertStore deterministic clock
      const r1 = await registerAlert({ email: 'reset@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 });
      const r2 = await registerAlert({ email: 'reset@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 + 1000 });
      const r3 = await registerAlert({ email: 'reset@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 + 2000 });
      const r4 = await registerAlert({ email: 'reset@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 + 3000 });
      const r5 = await registerAlert({ email: 'reset@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 + RATE_LIMIT_WINDOW_SEC * 1000 + 1 });

      assert.equal(r1.rateLimited, undefined);
      assert.equal(r2.rateLimited, undefined);
      assert.equal(r3.rateLimited, undefined);
      assert.equal(r4.rateLimited, true);
      assert.equal(r4.success, true);
      assert.equal(r5.rateLimited, undefined, 'cap resets after 24 hours');
    });

    it('caps subscribe attempts per visitor IP at 20 in 24 hours (HTTP 429) without blocking other IPs', async () => {
      assert.equal(MAX_IP_ATTEMPTS_PER_24H, 20);
      assert.equal(extractClientIp({ headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' } }), '203.0.113.5');
      assert.equal(extractClientIp({ headers: { 'x-real-ip': '198.51.100.7' } }), '198.51.100.7');

      const net = mockNetwork();
      await withProductionEnv({ RESEND_API_KEY: 're_test_key' }, net.fetchImpl, async () => {
        for (let i = 1; i <= 20; i++) {
          const res = await subscribeHandlerAndBody(
            { email: `user${i}@example.com`, gpuId: 'rtx-3090', targetPrice: 700 },
            { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' }
          );
          assert.equal(res.statusCode, 200, `attempt ${i} should succeed`);
        }

        const blocked = await subscribeHandlerAndBody(
          { email: 'user21@example.com', gpuId: 'rtx-3090', targetPrice: 700 },
          { 'x-forwarded-for': '203.0.113.10' }
        );
        assert.equal(blocked.statusCode, 429);
        assert.equal(blocked.body.success, false);
        assert.match(blocked.body.error, /Too many alert requests/i);

        const otherIp = await subscribeHandlerAndBody(
          { email: 'other@example.com', gpuId: 'rtx-3090', targetPrice: 700 },
          { 'x-forwarded-for': '198.51.100.42' }
        );
        assert.equal(otherIp.statusCode, 200);
      });

      // Verify 24h reset using deterministic clock
      const t0 = Date.parse('2026-12-30T00:00:00.000Z');
      for (let i = 1; i <= 20; i++) {
        await registerAlert({ email: `ip${i}@example.com`, gpuId: 'rtx-3090', targetPrice: 700, clientIp: '192.0.2.1', filePath: TEST_ALERTS_FILE, now: t0 + i });
      }
      const blockedFile = await registerAlert({ email: 'ip21@example.com', gpuId: 'rtx-3090', targetPrice: 700, clientIp: '192.0.2.1', filePath: TEST_ALERTS_FILE, now: t0 + 100 });
      assert.equal(blockedFile.success, false);
      assert.equal(blockedFile.rateLimited, true);

      const afterWindow = await registerAlert({ email: 'ip22@example.com', gpuId: 'rtx-3090', targetPrice: 700, clientIp: '192.0.2.1', filePath: TEST_ALERTS_FILE, now: t0 + RATE_LIMIT_WINDOW_SEC * 1000 + 1 });
      assert.equal(afterWindow.success, true);
    });

    it('expires PENDING_CONFIRMATION alerts after 7 days in cron, on lazy subscribe cleanup, and on confirm, without touching ACTIVE alerts', async () => {
      const t0 = Date.parse('2026-12-01T00:00:00.000Z');
      const oldPending = await registerAlert({ email: 'old@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 });
      const freshPending = await registerAlert({ email: 'fresh@example.com', gpuId: 'rtx-4090', targetPrice: 1500, filePath: TEST_ALERTS_FILE, now: t0 + 3 * 86400 * 1000 });
      const activeReg = await registerAlert({ email: 'active@example.com', gpuId: 'rtx-3060-12gb', targetPrice: 200, filePath: TEST_ALERTS_FILE, now: t0 });
      await confirmAlert(activeReg.alert.confirmToken, TEST_ALERTS_FILE, { now: t0 + 1000 });

      const tAfter7Days = t0 + PENDING_ALERT_TTL_MS + 1000;

      // 1. Confirm rejects and deletes expired pending alert
      const confExpired = await confirmAlert(oldPending.alert.confirmToken, TEST_ALERTS_FILE, { now: tAfter7Days });
      assert.equal(confExpired.success, false);
      assert.equal(confExpired.expired, true);
      assert.equal((await loadAlerts(TEST_ALERTS_FILE)).some(a => a.id === oldPending.alert.id), false);

      // 2. Cron deletes expired pending alerts while leaving fresh pending and active alerts
      const oldPending2 = await registerAlert({ email: 'cron-old@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 });
      const evalRes = await evaluateAndTriggerAlerts(GPUS_DATA, { filePath: TEST_ALERTS_FILE, now: tAfter7Days });
      assert.equal(evalRes.expiredPendingCount, 1);
      const remaining = await loadAlerts(TEST_ALERTS_FILE);
      assert.equal(remaining.some(a => a.id === oldPending2.alert.id), false);
      assert.equal(remaining.some(a => a.id === freshPending.alert.id), true);
      assert.equal(remaining.some(a => a.id === activeReg.alert.id), true);

      // 3. Lazy cleanup on subscribe deletes expired pending alert so re-subscribing creates a new alert with a fresh token
      const oldPending3 = await registerAlert({ email: 'lazy@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: t0 });
      const resub = await registerAlert({ email: 'lazy@example.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE, now: tAfter7Days });
      assert.equal(resub.success, true);
      assert.notEqual(resub.alert.id, oldPending3.alert.id);
      assert.notEqual(resub.alert.confirmToken, oldPending3.alert.confirmToken);
      assert.equal((await loadAlerts(TEST_ALERTS_FILE)).some(a => a.id === oldPending3.alert.id), false);
      assert.equal(await expirePendingAlerts({ filePath: TEST_ALERTS_FILE, now: tAfter7Days }), 0);
    });
  });

  describe('Suggested Alert Target Price', () => {
    it('computes 10% below tracked price rounded to the nearest $10', () => {
      assert.equal(suggestedAlertTargetPrice(860), 770);
      assert.equal(suggestedAlertTargetPrice(1000), 900);
      assert.equal(suggestedAlertTargetPrice(499), 450);
      assert.equal(suggestedAlertTargetPrice({ usedStreetPrice: 1200 }), 1080);
      assert.equal(suggestedAlertTargetPrice(0), 100);
      assert.equal(suggestedAlertTargetPrice(5), 10);
    });

    it('defaults the tracker alert input from the selected GPU instead of hardcoded $650 and updates on GPU change', () => {
      const rtx3090 = GPUS_DATA.find(g => g.id === 'rtx-3090');
      const rtx4090 = GPUS_DATA.find(g => g.id === 'rtx-4090');
      const expected3090 = String(suggestedAlertTargetPrice(rtx3090));
      const expected4090 = String(suggestedAlertTargetPrice(rtx4090));

      const html = renderPriceTrackerHtml();
      const inputMatch = html.match(/<input[^>]*id="alert-price-input"[^>]*>/);
      assert.ok(inputMatch, 'alert-price-input must exist');
      assert.ok(inputMatch[0].includes(`value="${expected3090}"`), `expected default value="${expected3090}", got ${inputMatch[0]}`);
      assert.ok(inputMatch[0].includes(`placeholder="${expected3090}"`), `expected placeholder="${expected3090}", got ${inputMatch[0]}`);
      assert.ok(!inputMatch[0].includes('value="650"'), 'must not hardcode value="650"');
      assert.ok(!inputMatch[0].includes('placeholder="650"'), 'must not hardcode placeholder="650"');

      // Exercise the GPU-select change handler via createPriceTracker with a minimal DOM stub
      const listeners = new Map();
      const selectEl = {
        value: 'rtx-3090',
        addEventListener(type, fn) { listeners.set(type, fn); }
      };
      const priceInputEl = { value: expected3090, placeholder: expected3090 };
      const container = {
        innerHTML: '',
        querySelector(sel) {
          if (sel === '#alert-gpu-select') return selectEl;
          if (sel === '#alert-price-input') return priceInputEl;
          return null;
        },
        querySelectorAll() { return []; },
        contains() { return false; }
      };
      const prevDoc = globalThis.document;
      globalThis.document = { activeElement: null };
      try {
        createPriceTracker(container);
        assert.ok(listeners.has('change'), 'must attach change listener on #alert-gpu-select');
        selectEl.value = 'rtx-4090';
        listeners.get('change')();
        assert.equal(priceInputEl.value, expected4090);
        assert.equal(priceInputEl.placeholder, expected4090);
      } finally {
        globalThis.document = prevDoc;
      }
    });
  });

  describe('End-to-End Alert Workflow Contract', () => {
    it('executes full subscriber journey: subscribe -> double opt-in -> price check below target -> email sent -> marked fired', async () => {
      // Step 1: User fills capture form for RTX 3090 at $700
      const subResult = await registerAlert({
        email: 'alex@example.com',
        gpuId: 'rtx-3090',
        targetPrice: 700,
        filePath: TEST_ALERTS_FILE,
        appUrl: 'https://airigbuilder.com'
      });
      assert.equal(subResult.success, true);
      const { confirmToken } = subResult.alert;

      // Step 2: User clicks confirmation link in email
      const confResult = await confirmAlert(confirmToken, TEST_ALERTS_FILE);
      assert.equal(confResult.success, true);
      assert.equal(confResult.alert.status, 'ACTIVE');

      // Step 3: Weekly price check runs with price above target ($710) -> no email
      const highGpus = GPUS_DATA.map(g => g.id === 'rtx-3090' ? { ...g, usedStreetPrice: 710 } : g);
      const check1 = await evaluateAndTriggerAlerts(highGpus, { filePath: TEST_ALERTS_FILE });
      assert.equal(check1.firedCount, 0);

      // Step 4: Weekly price check runs with price at $695 (below target $700) -> fires email
      const dropGpus = GPUS_DATA.map(g => g.id === 'rtx-3090' ? { ...g, usedStreetPrice: 695 } : g);
      const check2 = await evaluateAndTriggerAlerts(dropGpus, { filePath: TEST_ALERTS_FILE });
      assert.equal(check2.firedCount, 1);
      assert.equal(check2.firedAlerts[0].email, 'alex@example.com');
      assert.equal(check2.firedAlerts[0].droppedPrice, 695);

      // Step 5: Verification in database
      const alerts = await loadAlerts(TEST_ALERTS_FILE);
      const alert = alerts.find(a => a.email === 'alex@example.com');
      assert.equal(alert.fired, true);
      assert.equal(alert.lastNotifiedPrice, 695);
      assert.ok(alert.firedAt);

      // Step 6: Next week runs at $690 -> no re-fire
      const check3 = await evaluateAndTriggerAlerts(dropGpus, { filePath: TEST_ALERTS_FILE });
      assert.equal(check3.firedCount, 0);
    });
  });

  describe('Alert Storage Selection', () => {
    it('uses the file store when a filePath is given', () => {
      assert.ok(getAlertStore({ filePath: TEST_ALERTS_FILE, env: { KV_REST_API_URL: 'x', KV_REST_API_TOKEN: 'y' } }) instanceof FileAlertStore);
    });

    it('uses Redis when Upstash credentials are set', () => {
      assert.ok(getAlertStore({ defaultFilePath: TEST_ALERTS_FILE, env: { KV_REST_API_URL: 'https://r.upstash.io', KV_REST_API_TOKEN: 't' } }) instanceof RedisAlertStore);
      assert.ok(getAlertStore({ defaultFilePath: TEST_ALERTS_FILE, env: { UPSTASH_REDIS_REST_URL: 'https://r.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' } }) instanceof RedisAlertStore);
    });

    it('refuses to fall back to the read-only filesystem on Vercel', () => {
      assert.throws(() => getAlertStore({ defaultFilePath: TEST_ALERTS_FILE, env: { VERCEL: '1' } }), /not configured/);
    });

    it('round-trips alerts through the Redis store without losing concurrent writes', async () => {
      const originalFetch = globalThis.fetch;
      globalThis.fetch = mockRedisFetch();
      try {
        const store = new RedisAlertStore('https://r.upstash.io', 't');
        await Promise.all([
          store.put({ id: 'a1', createdAt: '2026-01-01', email: 'a@x.com' }),
          store.put({ id: 'a2', createdAt: '2026-01-02', email: 'b@x.com' })
        ]);
        await store.put({ id: 'a1', createdAt: '2026-01-01', email: 'a@x.com', status: 'ACTIVE' });
        const all = await store.all();
        assert.deepEqual(all.map(a => a.id), ['a1', 'a2']);
        assert.equal(all[0].status, 'ACTIVE');
        assert.equal(await store.delete('a1'), true);
        assert.equal(await store.delete('missing'), false);
        assert.deepEqual((await store.all()).map(a => a.id), ['a2']);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe('Subscribe API Endpoint', () => {
    it('never returns confirm or unsubscribe tokens to the browser', async () => {
      const originalFetch = globalThis.fetch;
      const saved = { url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN };
      globalThis.fetch = mockRedisFetch();
      process.env.KV_REST_API_URL = 'https://r.upstash.io';
      process.env.KV_REST_API_TOKEN = 't';
      try {
        const res = mockRes();
        await subscribeHandler({ method: 'POST', headers: {}, body: { email: 'leak@test.com', gpuId: 'rtx-3090', targetPrice: 600 } }, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.alert, undefined);
        assert.doesNotMatch(JSON.stringify(res.body), /[0-9a-f]{8}-[0-9a-f]{4}-/, 'response must not contain any token');
      } finally {
        globalThis.fetch = originalFetch;
        if (saved.url === undefined) delete process.env.KV_REST_API_URL; else process.env.KV_REST_API_URL = saved.url;
        if (saved.token === undefined) delete process.env.KV_REST_API_TOKEN; else process.env.KV_REST_API_TOKEN = saved.token;
      }
    });
  });

  describe('Confirm API Endpoint', () => {
    it('escapes HTML-special characters in the stored email and renders already-fired wording when the alert already fired', async () => {
      const originalFetch = globalThis.fetch;
      const saved = { url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN };
      globalThis.fetch = mockRedisFetch();
      process.env.KV_REST_API_URL = 'https://r.upstash.io';
      process.env.KV_REST_API_TOKEN = 't';
      try {
        const store = getAlertStore({});
        await store.put({
          id: 'alt_xss',
          email: 'user"><script>alert(1)</script>&\'@example.com',
          gpuId: 'rtx-3090',
          gpuName: 'NVIDIA RTX 3090 <24GB>',
          targetPrice: 650,
          status: 'PENDING_CONFIRMATION',
          confirmToken: 'tok-xss',
          unsubscribeToken: 'unsub-xss',
          createdAt: new Date().toISOString(),
          fired: false
        });

        const res = mockRes();
        await confirmHandler({ query: { token: 'tok-xss' } }, res);
        assert.equal(res.statusCode, 200);
        assert.doesNotMatch(res.body, /<script>alert\(1\)<\/script>/);
        assert.doesNotMatch(res.body, /<24GB>/);
        assert.match(res.body, /user&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;&amp;&#39;@example\.com/);
        assert.match(res.body, /NVIDIA RTX 3090 &lt;24GB&gt;/);

        // Mark fired and confirm again: page must report the price-drop email was already sent
        const [activated] = await store.all();
        activated.fired = true;
        activated.firedAt = '2026-11-10T01:00:00.000Z';
        await store.put(activated);

        const firedRes = mockRes();
        await confirmHandler({ query: { token: 'tok-xss' } }, firedRes);
        assert.equal(firedRes.statusCode, 200);
        assert.match(firedRes.body, /price-drop email was already sent for this/i);
        assert.doesNotMatch(firedRes.body, /is now active/i);
      } finally {
        globalThis.fetch = originalFetch;
        if (saved.url === undefined) delete process.env.KV_REST_API_URL; else process.env.KV_REST_API_URL = saved.url;
        if (saved.token === undefined) delete process.env.KV_REST_API_TOKEN; else process.env.KV_REST_API_TOKEN = saved.token;
      }
    });
  });

  describe('Resend Delivery (production mode)', () => {
    const signup = { method: 'POST', headers: {}, body: { email: 'buyer@example.com', gpuId: 'rtx-3090', targetPrice: 600 } };

    it('calls the Resend API from the airigbuilder.com sender and reports success', async () => {
      const net = mockNetwork();
      const res = mockRes();
      await withProductionEnv({ RESEND_API_KEY: 're_test_key' }, net.fetchImpl, () => subscribeHandler(signup, res));

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.success, true);
      assert.equal(net.calls.length, 1, 'exactly one Resend send');
      const call = net.calls[0];
      assert.equal(call.url, 'https://api.resend.com/emails');
      assert.equal(call.headers.Authorization, 'Bearer re_test_key');
      assert.equal(call.body.from, 'AiRigBuilder <alerts@airigbuilder.com>');
      assert.deepEqual(call.body.to, ['buyer@example.com']);
      assert.match(call.body.html, /\/api\/alerts\/confirm\?token=[0-9a-f-]{36}/);
    });

    it('returns an error instead of a false success when RESEND_API_KEY is missing', async () => {
      const net = mockNetwork();
      const res = mockRes();
      await withProductionEnv({}, net.fetchImpl, () => subscribeHandler(signup, res));

      assert.equal(res.statusCode, 502);
      assert.equal(res.body.success, false);
      assert.match(res.body.error, /couldn't send your confirmation email/);
      assert.equal(net.calls.length, 0);
    });

    it('returns an error when Resend rejects the send, then re-sends on retry', async () => {
      const failing = mockNetwork({ resend: { status: 403, body: { name: 'validation_error', message: 'The airigbuilder.com domain is not verified.' } } });
      const first = mockRes();
      const retry = mockRes();
      await withProductionEnv({ RESEND_API_KEY: 're_test_key' }, failing.fetchImpl, async () => {
        await subscribeHandler(signup, first);
        await subscribeHandler(signup, retry);
      });

      assert.equal(first.statusCode, 502);
      assert.equal(first.body.success, false);
      assert.doesNotMatch(JSON.stringify(first.body), /validation_error|not verified/, 'Resend internals stay in the server log');
      // The pending alert is kept, so the retry takes the re-send path (and fails again here)
      assert.equal(retry.statusCode, 502);
      assert.equal(failing.calls.length, 2);
    });

    it('honours RESEND_FROM_EMAIL when set', async () => {
      const net = mockNetwork();
      await withProductionEnv({ RESEND_API_KEY: 're_test_key', RESEND_FROM_EMAIL: 'Alerts <hello@airigbuilder.com>' }, net.fetchImpl,
        () => subscribeHandler(signup, mockRes()));
      assert.equal(net.calls[0].body.from, 'Alerts <hello@airigbuilder.com>');
    });

    it('does not mark a price-drop alert fired when its email fails, so the next run retries', async () => {
      const reg = await registerAlert({ email: 'retry@domain.com', gpuId: 'rtx-3090', targetPrice: 700, filePath: TEST_ALERTS_FILE });
      await confirmAlert(reg.alert.confirmToken, TEST_ALERTS_FILE);
      const dropped = GPUS_DATA.map(g => g.id === 'rtx-3090' ? { ...g, usedStreetPrice: 650 } : g);

      const failing = mockNetwork({ resend: { status: 500, body: { message: 'internal error' } } });
      const run1 = await withProductionEnv({ RESEND_API_KEY: 're_test_key' }, failing.fetchImpl,
        () => evaluateAndTriggerAlerts(dropped, { filePath: TEST_ALERTS_FILE }));
      assert.equal(run1.firedCount, 0);
      assert.equal(run1.failedAlerts.length, 1);
      assert.equal((await loadAlerts(TEST_ALERTS_FILE))[0].fired, false);

      const working = mockNetwork();
      const run2 = await withProductionEnv({ RESEND_API_KEY: 're_test_key' }, working.fetchImpl,
        () => evaluateAndTriggerAlerts(dropped, { filePath: TEST_ALERTS_FILE }));
      assert.equal(run2.firedCount, 1);
      assert.equal(working.calls.length, 1);
    });
  });
});
