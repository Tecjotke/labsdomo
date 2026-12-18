// api/certificates/router.js — Verificación pública de certificados de los labs
// GET /api/certificate/:id   (id con formato FW-XXXXXXXXXX, EP-XXXXXXXXXX o SC-XXXXXXXXXX)
const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const router = express.Router();
const { serverSupabaseKey } = require('../lib/security');
const supabase = createClient(process.env.SUPABASE_URL, serverSupabaseKey(), { auth: { persistSession: false } });

const LABS = {
  FW: { prefix: 'fw', lab: 'firewall', title: 'Workshop Sophos · Laboratorio Firewall',
        subtitle: 'Sophos Firewall · Capture The Flag',
        skills: ['Implementación de Sophos Firewall', 'Reglas y NAT', 'IPS, filtrado web e inspección TLS', 'VPN IPsec y SSL', 'Alta disponibilidad y troubleshooting'] },
  EP: { prefix: 'ep', lab: 'endpoint', title: 'Workshop Sophos · Laboratorio Endpoint',
        subtitle: 'Sophos Endpoint · Threat Hunting con EDR/XDR',
        skills: ['Despliegue y políticas de Sophos Endpoint', 'Threat Case y causa raíz', 'Live Discover y Data Lake', 'MITRE ATT&CK', 'Respuesta y forense con Live Response'] },
  SC: { prefix: 'sc', lab: 'sce', title: 'Workshop Sophos · Laboratorio SCE',
        subtitle: 'Sophos Certified Engineer · Guía práctica en Sophos Fusion',
        skills: ['Administración de Sophos Fusion', 'Despliegue y Tamper Protection', 'Políticas de protección', 'Control de aplicaciones, periféricos, web y DLP', 'Verificación y auditoría'] }
};

router.get('/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim().toUpperCase();
    const m = id.match(/^(FW|EP|SC)-[0-9A-F]{10}$/);
    if (!m) return res.status(400).json({ ok: false, error: 'invalid_id' });
    const L = LABS[m[1]];

    const { data: p, error } = await supabase
      .from(`${L.prefix}_participants`)
      .select('id, full_name, company, total_score, lab_started_at, lab_finished_at, status, certificate_id')
      .eq('certificate_id', id)
      .maybeSingle();
    if (error) throw error;
    if (!p || p.status !== 'finished') return res.status(404).json({ ok: false, error: 'not_found' });

    const [{ count: done }, { count: total }] = await Promise.all([
      supabase.from(`${L.prefix}_completions`).select('participant_id', { count: 'exact', head: true }).eq('participant_id', p.id),
      supabase.from(`${L.prefix}_challenges`).select('id', { count: 'exact', head: true }).eq('enabled', true)
    ]);

    let duration = null;
    if (p.lab_started_at && p.lab_finished_at) {
      const s = Math.max(0, Math.round((new Date(p.lab_finished_at) - new Date(p.lab_started_at)) / 1000));
      duration = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(n => String(n).padStart(2, '0')).join(':');
    }

    res.set('Cache-Control', 'public, max-age=60');
    res.json({
      ok: true,
      certificate: {
        id: p.certificate_id,
        name: p.full_name,
        company: p.company,
        lab: L.lab,
        title: L.title,
        subtitle: L.subtitle,
        skills: L.skills,
        score: p.total_score,
        missions_completed: done || 0,
        missions_total: total || 0,
        duration,
        issued_at: p.lab_finished_at,
        issuer: 'Domotes',
        developed_by: 'José David Almanza · Preventa Sophos · Domotes'
      }
    });
  } catch (e) {
    console.error('[CERT] error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
