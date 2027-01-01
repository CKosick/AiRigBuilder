// src/services/alertStore.js
// Persistence for price-drop alerts.
//
// - RedisAlertStore: used whenever Upstash Redis credentials are present
//   (KV_REST_API_URL/KV_REST_API_TOKEN from the Vercel Upstash integration, or
//   UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN). Required in production,
//   because Vercel serverless functions cannot persist writes to the filesystem.
// - FileAlertStore: local development and tests (data/alerts.json).
//
// Each alert is stored as one field of a Redis hash, so concurrent sign-ups
// never overwrite each other.

import fs from 'fs';
import path from 'path';

const REDIS_HASH_KEY = 'airigbuilder:alerts';

export class FileAlertStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.kind = `file (${filePath})`;
  }

  _readRaw() {
    try {
      if (!fs.existsSync(this.filePath)) return { alerts: [], rateLimits: {} };
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      return {
        alerts: Array.isArray(data.alerts) ? data.alerts : [],
        rateLimits: data.rateLimits && typeof data.rateLimits === 'object' ? data.rateLimits : {}
      };
    } catch (err) {
      console.error(`Error loading alerts from ${this.filePath}:`, err.message);
      return { alerts: [], rateLimits: {} };
    }
  }

  _writeRaw(data) {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  async all() {
    return this._readRaw().alerts;
  }

  async put(alert) {
    const raw = this._readRaw();
    const alerts = [...raw.alerts];
    const idx = alerts.findIndex(a => a.id === alert.id);
    if (idx >= 0) alerts[idx] = alert;
    else alerts.push(alert);

    this._writeRaw({ alerts, rateLimits: raw.rateLimits });
  }

  async delete(id) {
    const raw = this._readRaw();
    const alerts = raw.alerts.filter(a => a.id !== id);
    if (alerts.length === raw.alerts.length) return false;

    this._writeRaw({ alerts, rateLimits: raw.rateLimits });
    return true;
  }

  async incrementCounter(key, windowSec, nowMs = Date.now()) {
    const raw = this._readRaw();
    const rateLimits = { ...raw.rateLimits };
    for (const [k, entry] of Object.entries(rateLimits)) {
      if (!entry || typeof entry.expiresAt !== 'number' || entry.expiresAt <= nowMs) {
        delete rateLimits[k];
      }
    }
    const existing = rateLimits[key];
    const next = existing
      ? { count: existing.count + 1, expiresAt: existing.expiresAt }
      : { count: 1, expiresAt: nowMs + windowSec * 1000 };
    rateLimits[key] = next;
    this._writeRaw({ alerts: raw.alerts, rateLimits });
    return next.count;
  }
}

export class RedisAlertStore {
  constructor(url, token) {
    this.url = url.replace(/\/$/, '');
    this.token = token;
    this.kind = 'redis (Upstash)';
  }

  async command(args) {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args)
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.error) {
      throw new Error(`Redis ${args[0]} failed: ${body.error || res.status}`);
    }
    return body.result;
  }

  async all() {
    // HGETALL returns a flat [field, value, field, value, ...] array
    const flat = (await this.command(['HGETALL', REDIS_HASH_KEY])) || [];
    const alerts = [];
    for (let i = 1; i < flat.length; i += 2) {
      try {
        alerts.push(JSON.parse(flat[i]));
      } catch {
        console.error(`Skipping unreadable alert record ${flat[i - 1]}`);
      }
    }
    return alerts.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  async put(alert) {
    await this.command(['HSET', REDIS_HASH_KEY, alert.id, JSON.stringify(alert)]);
  }

  async delete(id) {
    const removed = await this.command(['HDEL', REDIS_HASH_KEY, id]);
    return Number(removed) > 0;
  }

  async incrementCounter(key, windowSec) {
    const count = Number(await this.command(['INCR', key]));
    if (count === 1) {
      await this.command(['EXPIRE', key, String(windowSec)]);
    }
    return count;
  }
}

/**
 * Picks the alert store for the current environment.
 * An explicit filePath (tests, local scripts) always uses the file store.
 */
export function getAlertStore({ filePath, defaultFilePath, env = process.env } = {}) {
  if (filePath) return new FileAlertStore(filePath);

  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return new RedisAlertStore(url, token);

  if (env.VERCEL) {
    throw new Error(
      'Alert storage is not configured: set KV_REST_API_URL and KV_REST_API_TOKEN (Upstash Redis) in the Vercel project.'
    );
  }

  return new FileAlertStore(defaultFilePath);
}
