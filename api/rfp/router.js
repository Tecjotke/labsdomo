// api/rfp/router.js — Proxy autenticado del analizador de pliegos (/app/crear) hacia Supabase.
// El navegador ya no habla con la base: llama a /api/rfp/rest/<tabla>?<consulta PostgREST>
// con el token del admin, y el servidor reenvía la petición con su propia llave.
const express = require('express');
const jwt = require('jsonwebtoken');
const { serverSupabaseKey } = require('../lib/security');

const router = express.Router();
const TABLES = /^(rfp_banco|rfp_proyectos)(\?|$)/;
const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);

function requireAdmin(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!process.env.JWT_SECRET) return res.status(503).json({ ok: false, error: 'admin_not_configured' });
  if (!token) return res.status(401).json({ ok: false, error: 'no_token' });
  try {
    const d = jwt.verify(token, process.env.JWT_SECRET);
    if (d.role !== 'admin') return res.status(403).json({ ok: false, error: 'forbidden' });
    next();
  } catch (_) {
    res.status(401).json({ ok: false, error: 'invalid_token' });
  }
}

router.all('/rest/*', requireAdmin, async (req, res) => {
  try {
    if (!METHODS.has(req.method)) return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    const rest = req.originalUrl.split('/api/rfp/rest/')[1] || '';
    if (!TABLES.test(rest)) return res.status(400).json({ ok: false, error: 'table_not_allowed' });
    // Un DELETE o PATCH sin filtro afectaría toda la tabla: se exige filtro por id
    if ((req.method === 'DELETE' || req.method === 'PATCH') && !/[?&]id=eq\.[0-9a-f-]{8,}/i.test(rest)) {
      return res.status(400).json({ ok: false, error: 'id_filter_required' });
    }
    const key = serverSupabaseKey();
    const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${rest}`, {
      method: req.method,
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Prefer: req.method === 'POST' || req.method === 'PATCH' ? 'return=representation' : ''
      },
      body: req.method === 'GET' || req.method === 'DELETE' ? undefined : JSON.stringify(req.body || {})
    });
    const text = await r.text();
    res.status(r.status).type('application/json').send(text || '[]');
  } catch (e) {
    console.error('[RFP] proxy error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
