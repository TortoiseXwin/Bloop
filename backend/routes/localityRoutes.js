const express = require('express');
const router = express.Router();

// Locality/zone lists are near-static reference data on a public endpoint: a short per-process cache keeps a
// request flood from becoming a query flood. Only non-empty results are cached (and the map is size-capped), so
// arbitrary ?city= strings can't grow it without bound.
const REF_CACHE_TTL_MS = 5 * 60 * 1000;
const REF_CACHE_MAX = 200;
const refCache = new Map();
const refCacheGet = (key) => {
  const hit = refCache.get(key);
  return hit && Date.now() - hit.at < REF_CACHE_TTL_MS ? hit.value : null;
};
const refCacheSet = (key, value) => {
  if (!value.length) return;
  if (refCache.size >= REF_CACHE_MAX) refCache.delete(refCache.keys().next().value);
  refCache.set(key, { at: Date.now(), value });
};

const cityParam = (q) => (typeof q === 'string' ? q.trim().slice(0, 100) : '');

module.exports = (pgPool) => {
  // GET /api/localities?city=Hyderabad
  // Returns flat list of localities with their zone name, sorted alphabetically
  router.get('/', async (req, res) => {
    const city = cityParam(req.query.city);
    if (!city) return res.status(400).json({ error: 'city is required' });
    try {
      const cacheKey = `l:${city}`;
      const hit = refCacheGet(cacheKey);
      if (hit) return res.json({ localities: hit });
      const { rows } = await pgPool.query(
        `SELECT l.id, l.name, l.zone_id, z.name AS zone
         FROM localities l
         JOIN zones z ON l.zone_id = z.id
         WHERE l.city = $1
         ORDER BY z.name, l.name`,
        [city]
      );
      refCacheSet(cacheKey, rows);
      res.json({ localities: rows });
    } catch (err) {
      console.error('localities fetch error:', err);
      res.status(500).json({ error: 'Failed to fetch localities' });
    }
  });

  // GET /api/localities/zones?city=Hyderabad
  router.get('/zones', async (req, res) => {
    const city = cityParam(req.query.city);
    if (!city) return res.status(400).json({ error: 'city is required' });
    try {
      const cacheKey = `z:${city}`;
      const hit = refCacheGet(cacheKey);
      if (hit) return res.json({ zones: hit });
      const { rows } = await pgPool.query(
        `SELECT z.id, z.name,
                json_agg(json_build_object('id', l.id, 'name', l.name) ORDER BY l.name) AS localities
         FROM zones z
         LEFT JOIN localities l ON l.zone_id = z.id
         WHERE z.city = $1
         GROUP BY z.id, z.name
         ORDER BY z.name`,
        [city]
      );
      refCacheSet(cacheKey, rows);
      res.json({ zones: rows });
    } catch (err) {
      console.error('zones fetch error:', err);
      res.status(500).json({ error: 'Failed to fetch zones' });
    }
  });

  // --- Admin endpoints (require admin check) --------------------------------

  const requireAdmin = (req, res, next) => {
    if (!req.user?.is_admin) return res.status(403).json({ error: 'Admin only' });
    next();
  };

  // POST /api/localities/admin/zones { city, name }
  router.post('/admin/zones', requireAdmin, async (req, res) => {
    const { city, name } = req.body;
    if (!city || !name) return res.status(400).json({ error: 'city and name required' });
    try {
      const { rows } = await pgPool.query(
        `INSERT INTO zones(city, name) VALUES($1, $2)
         ON CONFLICT(city, name) DO NOTHING
         RETURNING *`,
        [city, name]
      );
      refCache.clear();
      res.json({ zone: rows[0] || null });
    } catch (err) {
      console.error('zone create error:', err);
      res.status(500).json({ error: 'Failed to create zone' });
    }
  });

  // POST /api/localities/admin/localities { zone_id, city, name }
  router.post('/admin/localities', requireAdmin, async (req, res) => {
    const { zone_id, city, name } = req.body;
    if (!zone_id || !city || !name) return res.status(400).json({ error: 'zone_id, city and name required' });
    try {
      const { rows } = await pgPool.query(
        `INSERT INTO localities(zone_id, city, name) VALUES($1, $2, $3)
         ON CONFLICT(city, name) DO NOTHING
         RETURNING *`,
        [zone_id, city, name]
      );
      refCache.clear();
      res.json({ locality: rows[0] || null });
    } catch (err) {
      console.error('locality create error:', err);
      res.status(500).json({ error: 'Failed to create locality' });
    }
  });

  // DELETE /api/localities/admin/zones/:id
  router.delete('/admin/zones/:id', requireAdmin, async (req, res) => {
    if (!/^\d{1,9}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    try {
      await pgPool.query('DELETE FROM zones WHERE id = $1', [req.params.id]);
      refCache.clear();
      res.json({ ok: true });
    } catch (err) {
      console.error('zone delete error:', err);
      res.status(500).json({ error: 'Failed to delete zone' });
    }
  });

  // DELETE /api/localities/admin/localities/:id
  router.delete('/admin/localities/:id', requireAdmin, async (req, res) => {
    if (!/^\d{1,9}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    try {
      await pgPool.query('DELETE FROM localities WHERE id = $1', [req.params.id]);
      refCache.clear();
      res.json({ ok: true });
    } catch (err) {
      console.error('locality delete error:', err);
      res.status(500).json({ error: 'Failed to delete locality' });
    }
  });

  return router;
};