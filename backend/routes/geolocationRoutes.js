const express = require('express');
const https = require('https');
const net = require('net');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const { authenticate } = require('../middleware/authMiddleware');

const geoRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many geolocation requests, please try again later.' },
});

// Geolocation proxy — uses api.country.is (no API key, works for all IPs including datacenter)
// Falls back to ipapi.co if the first service fails
router.get('/geolocate', authenticate, geoRateLimit, (req, res) => {
  const tryService = (url, parse, onFail) => {
    // Each attempt reports exactly one outcome, whichever of timeout / error / bad body / success comes first
    let settled = false;
    const fail = () => { if (!settled) { settled = true; onFail(); } };
    const geoReq = https.get(url, (geoRes) => {
      // Only accept 2xx responses
      if (geoRes.statusCode < 200 || geoRes.statusCode >= 300) {
        geoRes.resume();
        return fail();
      }
      let data = '';
      geoRes.on('data', c => {
        data += c;
        if (data.length > 16384) { geoReq.destroy(); fail(); } // a country lookup is a few hundred bytes
      });
      geoRes.on('end', () => {
        if (settled) return;
        try {
          const result = parse(JSON.parse(data));
          if (result) { settled = true; return res.json(result); }
          fail();
        } catch { fail(); }
      });
    });
    geoReq.on('error', fail);
    geoReq.setTimeout(5000, () => { geoReq.destroy(); fail(); });
  };

  // Look up the CALLER's address. Without it these services answer for the server's own outbound IP, so every
  // user would get the server's country. Private/loopback addresses (local dev) fall back to the old behaviour.
  const clientIp = String(req.ip || '').replace(/^::ffff:/, '');
  const isPublicIp = net.isIP(clientIp) !== 0 && !/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i.test(clientIp);
  const ipPath = isPublicIp ? encodeURIComponent(clientIp) : '';

  // Primary: api.country.is - returns { ip, country } (ISO code, no key needed)
  tryService(
    `https://api.country.is/${ipPath}`,
    (j) => j.country ? { country_code: j.country, country_name: j.country } : null,
    () => {
      // Fallback: ipapi.co - may fail for datacenter IPs, but worth trying
      tryService(
        isPublicIp ? `https://ipapi.co/${ipPath}/json/` : 'https://ipapi.co/json/',
        (j) => (j.country_name && j.country_code && !j.error)
          ? { country_code: j.country_code, country_name: j.country_name }
          : null,
        () => res.status(500).json({ error: 'Geolocation failed' })
      );
    }
  );
});

module.exports = router;