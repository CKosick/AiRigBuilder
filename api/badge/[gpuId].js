// api/badge/[gpuId].js
// Dynamic SVG price badge endpoint per tracked GPU (links back to /gpu/:id in embed snippets).
import { GPUS_DATA } from '../../src/data/gpus.js';
import { renderGpuBadgeSvg } from '../../src/utils/priceBadgeSvg.js';

export function resolveBadgeGpuId(req) {
  let raw = req?.query?.gpuId;
  if (!raw && typeof req?.url === 'string') {
    try {
      const pathname = new URL(req.url, 'https://airigbuilder.com').pathname;
      const match = pathname.match(/\/api\/badge\/([^/]+?)(?:\.svg)?$/i);
      if (match) raw = decodeURIComponent(match[1]);
    } catch {
      raw = '';
    }
  }
  return String(raw || '').replace(/\.svg$/i, '').trim();
}

export function createBadgeHandler({ gpus = GPUS_DATA } = {}) {
  const byId = new Map(gpus.map(g => [g.id, g]));

  return function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,OPTIONS');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    const gpuId = resolveBadgeGpuId(req);
    const gpu = byId.get(gpuId);
    if (!gpu) {
      res.status(404).json({ error: 'GPU not found.' });
      return;
    }

    const svg = renderGpuBadgeSvg(gpu);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.send(svg);
  };
}

export default createBadgeHandler();
