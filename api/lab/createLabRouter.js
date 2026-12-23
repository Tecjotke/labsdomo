// api/lab/createLabRouter.js
// Motor común de los labs gamificados por evidencia (Endpoint y SCE).
// Cada lab tiene sus propias tablas <prefix>_* en Supabase y su bucket de evidencias.
//
//   const createLabRouter = require('../lab/createLabRouter');
//   module.exports = createLabRouter({ prefix: 'ep', slug: 'endpoint', ... });

const express = require('express');
const { createClient } = require('@supabase/supabase-js');

module.exports = function createLabRouter(CFG) {
const T = name => `${CFG.prefix}_${name}`;

// Validación por evidencia (capturas revisadas por el instructor), no por flags.

// Código de participante: <codePrefix>-<parte de la cohorte>-0001 (p. ej. SEP-ATC-0001)
function buildParticipantCode(cohort, sequence) {
  const part = cohort.split('-')[2] || 'XXX';
  return `${CFG.codePrefix}-${part}-${String(sequence).padStart(4, '0')}`;
}

const router = express.Router();

// ─────────────────────────────────────────────────────────────────────
// Supabase client (reutiliza las mismas env vars del lab SCE)
// ─────────────────────────────────────────────────────────────────────
const { serverSupabaseKey } = require('../lib/security');
const supabase = createClient(
  process.env.SUPABASE_URL,
  serverSupabaseKey(),
  { auth: { persistSession: false } }
);

const DEFAULT_COHORT = CFG.defaultCohort;

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

function getClientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim()
       || req.socket?.remoteAddress
       || null;
}

function getParticipantIdFromReq(req) {
  // Prefiere body.participant_id, fallback a cookie
  return req.body?.participant_id
      || req.query?.participant_id
      || req.cookies?.[CFG.cookie]
      || null;
}

async function fetchParticipant(participantId) {
  if (!participantId) return null;
  const { data, error } = await supabase
    .from(T('participants'))
    .select('*')
    .eq('id', participantId)
    .maybeSingle();
  if (error) {
    console.error('[' + CFG.tag + '] fetchParticipant error:', error.message);
    return null;
  }
  return data;
}

async function fetchChallenge(challengeId) {
  const { data, error } = await supabase
    .from(T('challenges'))
    .select('*')
    .eq('id', challengeId)
    .eq('enabled', true)
    .maybeSingle();
  if (error) {
    console.error('[' + CFG.tag + '] fetchChallenge error:', error.message);
    return null;
  }
  return data;
}

async function fetchCohort(cohortId) {
  const { data } = await supabase
    .from(T('cohorts'))
    .select('*')
    .eq('id', cohortId)
    .maybeSingle();
  return data;
}

// Reglas de desbloqueo: el participante puede atacar M0X si completó unlock_after.
async function isChallengeUnlocked(participantId, challenge) {
  if (!challenge.unlock_after) return true; // M01 siempre disponible
  const { data } = await supabase
    .from(T('completions'))
    .select('challenge_id')
    .eq('participant_id', participantId)
    .eq('challenge_id', challenge.unlock_after)
    .maybeSingle();
  return !!data;
}


// ─────────────────────────────────────────────────────────────────────
// Límite de tiempo del laboratorio (por participante, desde que inicia)
// ─────────────────────────────────────────────────────────────────────
async function stopOverdue(cohort) {
  try {
    await supabase.rpc('lab_stop_overdue', { p_prefix: CFG.prefix, p_cohort: cohort });
  } catch (e) { console.error('stopOverdue', e.message); }
}

async function getTimeLimit(cohort) {
  const { data } = await supabase.from(T('cohorts')).select('time_limit_minutes').eq('id', cohort).maybeSingle();
  return data?.time_limit_minutes || 0;
}

function deadlineFor(p, limitMin) {
  if (!p.lab_started_at || !limitMin) return null;
  return new Date(new Date(p.lab_started_at).getTime() + limitMin * 60000);
}

// ─────────────────────────────────────────────────────────────────────
// Rutas
// ─────────────────────────────────────────────────────────────────────

// GET /api/endpoint/health
router.get('/health', async (req, res) => {
  try {
    const { count, error } = await supabase
      .from(T('challenges'))
      .select('id', { count: 'exact', head: true })
      .eq('enabled', true);
    if (error) throw error;
    res.json({
      ok: true,
      cohort: DEFAULT_COHORT,
      challenges: count || 0,
      time: new Date().toISOString()
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /api/endpoint/challenges
// Catálogo público (sin flag_hash, sin hint)
router.get('/challenges', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from(T('challenges'))
      .select('id, code, level, level_name, order_in_level, title, icon, color_token, description_md, tasks, base_points, hint_cost, estimated_minutes, unlock_after, is_final, flag_format_hint, chapter_ref, validation_mode, api_checks')
      .eq('enabled', true)
      .order('level').order('order_in_level');
    if (error) throw error;
    // Al participante solo le mostramos qué se comprueba, no los parámetros internos.
    const out = (data || []).map(c => ({
      ...c,
      validation_mode: c.validation_mode || 'evidence',
      api_checks: (c.api_checks || []).map(k => ({ id: k.id, label: k.label }))
    }));
    res.json({ ok: true, challenges: out });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// POST /api/endpoint/register
// body: { name, email, company, role, city, cohort? }
router.post('/register', async (req, res) => {
  try {
    const { name, email, company, role, city, cohort } = req.body || {};
    if (!name || !email || !company || !role) {
      return res.status(400).json({ ok: false, error: 'missing_fields' });
    }
    const cohortId = cohort || DEFAULT_COHORT;
    const cohortRow = await fetchCohort(cohortId);
    if (!cohortRow || !cohortRow.enabled) {
      return res.status(400).json({ ok: false, error: 'cohort_unavailable' });
    }

    // Detección de email duplicado por cohorte
    const { data: existing } = await supabase
      .from(T('participants'))
      .select('id, participant_code, status')
      .eq('email', email.toLowerCase())
      .eq('cohort', cohortId)
      .maybeSingle();
    if (existing) {
      // Si ya existe, devolvemos su id (reanudación de sesión)
      res.cookie(CFG.cookie, existing.id, { httpOnly: true, sameSite: 'lax', maxAge: 86400_000 * 7 });
      return res.json({
        ok: true,
        resumed: true,
        participant_id: existing.id,
        participant_code: existing.participant_code,
        status: existing.status
      });
    }

    // Calcular el siguiente participant_code
    const { count } = await supabase
      .from(T('participants'))
      .select('id', { count: 'exact', head: true })
      .eq('cohort', cohortId);
    const code = buildParticipantCode(cohortId, (count || 0) + 1);

    const { data: created, error } = await supabase
      .from(T('participants'))
      .insert({
        email: email.toLowerCase(),
        full_name: name,
        company,
        job_title: role,
        city: city || 'Otra',
        cohort: cohortId,
        participant_code: code,
        ip_address: getClientIp(req),
        user_agent: req.headers['user-agent'] || null,
        consent_terms: true
      })
      .select('id, participant_code')
      .single();
    if (error) throw error;

    res.cookie(CFG.cookie, created.id, { httpOnly: true, sameSite: 'lax', maxAge: 86400_000 * 7 });
    res.json({
      ok: true,
      resumed: false,
      participant_id: created.id,
      participant_code: created.participant_code
    });
  } catch (e) {
    console.error('[' + CFG.tag + '] register error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// POST /api/endpoint/start
// body: { participant_id }
router.post('/start', async (req, res) => {
  try {
    const pid = getParticipantIdFromReq(req);
    if (!pid) return res.status(400).json({ ok: false, error: 'no_participant_id' });

    const p = await fetchParticipant(pid);
    if (!p) return res.status(404).json({ ok: false, error: 'not_found' });
    if (p.lab_started_at) {
      return res.json({
        ok: true,
        already_started: true,
        lab_started_at: p.lab_started_at,
        status: p.status
      });
    }
    const now = new Date().toISOString();
    const { error } = await supabase
      .from(T('participants'))
      .update({ lab_started_at: now, status: 'active', last_activity_at: now })
      .eq('id', pid);
    if (error) throw error;
    res.json({ ok: true, lab_started_at: now, status: 'active' });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /api/endpoint/me
// Returns participant state + completions + hints + current challenge
router.get('/me', async (req, res) => {
  try {
    const pid = getParticipantIdFromReq(req);
    if (!pid) return res.status(401).json({ ok: false, error: 'no_session' });
    let p = await fetchParticipant(pid);
    if (!p) return res.status(404).json({ ok: false, error: 'not_found' });
    const timeLimit = await getTimeLimit(p.cohort);
    if (p.status === 'active') {
      const dl = deadlineFor(p, timeLimit);
      if (dl && dl < new Date()) { await stopOverdue(p.cohort); p = await fetchParticipant(pid); }
    }
    const deadline = deadlineFor(p, timeLimit);

    const { data: completions } = await supabase
      .from(T('completions'))
      .select('challenge_id, completed_at, points_earned, time_taken_seconds, hint_used, bonuses')
      .eq('participant_id', pid);

    const { data: hints } = await supabase
      .from(T('hints_used'))
      .select('challenge_id, cost_paid, used_at')
      .eq('participant_id', pid);

    const { data: badges } = await supabase
      .from(T('badges'))
      .select('badge_code, awarded_at, metadata')
      .eq('participant_id', pid);

    res.json({
      ok: true,
      participant: {
        id: p.id,
        code: p.participant_code,
        name: p.full_name,
        company: p.company,
        city: p.city,
        cohort: p.cohort,
        status: p.status,
        total_score: p.total_score,
        current_level: p.current_level,
        lab_started_at: p.lab_started_at,
        lab_finished_at: p.lab_finished_at,
        certificate_id: p.certificate_id || null,
        stopped_reason: p.stopped_reason || null,
        time_limit_minutes: timeLimit,
        deadline_at: deadline ? deadline.toISOString() : null
      },
      completions: completions || [],
      hints_used: hints || [],
      badges: badges || []
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// POST /api/endpoint/hint
// body: { participant_id, challenge_id }
router.post('/hint', async (req, res) => {
  try {
    const pid = getParticipantIdFromReq(req);
    const { challenge_id } = req.body || {};
    if (!pid || !challenge_id) return res.status(400).json({ ok: false, error: 'missing_fields' });
    const hp = await fetchParticipant(pid);
    if (hp && hp.status === 'stopped') return res.status(409).json({ ok: false, error: 'lab_stopped' });

    const ch = await fetchChallenge(challenge_id);
    if (!ch) return res.status(404).json({ ok: false, error: 'challenge_not_found' });

    // Ya usada?
    const { data: existing } = await supabase
      .from(T('hints_used'))
      .select('id')
      .eq('participant_id', pid)
      .eq('challenge_id', challenge_id)
      .maybeSingle();
    if (existing) {
      // Idempotente: devuelve la pista sin cobrar de nuevo
      return res.json({ ok: true, hint: ch.hint_text, cost: ch.hint_cost, already_unlocked: true });
    }

    const { error } = await supabase.from(T('hints_used')).insert({
      participant_id: pid,
      challenge_id,
      cost_paid: ch.hint_cost
    });
    if (error) throw error;

    res.json({ ok: true, hint: ch.hint_text, cost: ch.hint_cost, already_unlocked: false });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /api/endpoint/leaderboard?cohort=ATC-FW-CALI-2026-Q1&limit=50
router.get('/leaderboard', async (req, res) => {
  try {
    const cohort = req.query.cohort || DEFAULT_COHORT;
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
    await stopOverdue(cohort);
    const { data, error } = await supabase
      .from(T('leaderboard'))
      .select('rank, participant_code, full_name, company, city, total_score, current_level, status, time_str, elapsed_seconds, challenges_completed, badges_count')
      .eq('cohort', cohort)
      .order('rank')
      .limit(limit);
    if (error) throw error;

    // Anonimización del nombre para vista pública: deja primer nombre + inicial apellido
    const anon = (data || []).map(row => ({
      ...row,
      display_name: anonymizeName(row.full_name)
    }));
    res.json({ ok: true, cohort, ranking: anon });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

function anonymizeName(full) {
  if (!full) return '';
  const parts = full.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

// ─────────────────────────────────────────────────────────────────────
// Instructor endpoints — protegidos con el JWT existente del repo
// ─────────────────────────────────────────────────────────────────────

const jwt = require('jsonwebtoken');

function requireAdmin(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ ok: false, error: 'no_token' });
  try {
    if (!process.env.JWT_SECRET) return res.status(503).json({ ok: false, error: 'admin_not_configured' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ ok: false, error: 'forbidden' });
    req.admin = decoded;
    next();
  } catch (e) {
    res.status(401).json({ ok: false, error: 'invalid_token' });
  }
}

// GET /api/endpoint/instructor/live  [admin]
router.get('/instructor/live', requireAdmin, async (req, res) => {
  try {
    const cohort = req.query.cohort || DEFAULT_COHORT;
    await stopOverdue(cohort);
    const timeLimit = await getTimeLimit(cohort);
    const { data, error } = await supabase
      .from(T('instructor_live'))
      .select('*')
      .eq('cohort', cohort)
      .order('total_score', { ascending: false });
    if (error) throw error;
    res.json({ ok: true, cohort, time_limit_minutes: timeLimit, participants: data });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /api/endpoint/instructor/stats  [admin]
router.get('/instructor/stats', requireAdmin, async (req, res) => {
  try {
    const cohort = req.query.cohort || DEFAULT_COHORT;
    const { data: parts } = await supabase
      .from(T('participants'))
      .select('id, status, lab_started_at, lab_finished_at, total_score')
      .eq('cohort', cohort);

    const { data: failed } = await supabase
      .from(T('attempts'))
      .select('challenge_id, is_correct');

    const failedByChallenge = {};
    (failed || []).forEach(a => {
      if (!a.is_correct) {
        failedByChallenge[a.challenge_id] = (failedByChallenge[a.challenge_id] || 0) + 1;
      }
    });
    const hottestChallenges = Object.entries(failedByChallenge)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([id, count]) => ({ challenge_id: id, failed_attempts: count }));

    const counts = {
      registered: parts?.length || 0,
      active: parts?.filter(p => p.status === 'active').length || 0,
      finished: parts?.filter(p => p.status === 'finished').length || 0,
      abandoned: parts?.filter(p => p.status === 'abandoned').length || 0
    };

    res.json({ ok: true, cohort, counts, hottest_challenges: hottestChallenges });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /api/endpoint/instructor/export?cohort=...  [admin]
// Devuelve CSV listo para abrir en Excel
router.get('/instructor/export', requireAdmin, async (req, res) => {
  try {
    const cohort = req.query.cohort || DEFAULT_COHORT;
    const { data: lb } = await supabase
      .from(T('leaderboard'))
      .select('*')
      .eq('cohort', cohort)
      .order('rank');

    const headers = [
      'rank','participant_code','full_name','company','city',
      'total_score','current_level','status','time_str',
      'challenges_completed','badges_count'
    ];
    const csv = [
      headers.join(','),
      ...(lb || []).map(row => headers.map(h => csvEscape(row[h])).join(','))
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${CFG.slug}-ctf-${cohort}-${Date.now()}.csv"`);
    res.send(csv);
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

// ─────────────────────────────────────────────────────────────────────
// Helper: tiempo acumulado en el reto actual (rough)
// Para una primera versión usamos: now - (último completion o lab_started_at)
// ─────────────────────────────────────────────────────────────────────
async function computeElapsedThisChallengeAsync(p, ch) {
  const { data: last } = await supabase
    .from(T('completions'))
    .select('completed_at')
    .eq('participant_id', p.id)
    .order('completed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const ref = last?.completed_at || p.lab_started_at;
  if (!ref) return null;
  return Math.floor((Date.now() - new Date(ref).getTime()) / 1000);
}

// Wrapper síncrono que delega — Express handler ya es async, OK usarlo
function computeElapsedThisChallenge(p, ch) {
  if (!p.lab_started_at) return null;
  return Math.floor((Date.now() - new Date(p.lab_started_at).getTime()) / 1000);
}

// ═════════════════════════════════════════════════════════════════════
// EVIDENCE FLOW — replaces flag-based validation
// Participants upload screenshots directly to Supabase Storage (with anon key)
// then call POST /evidence with the URLs to register the submission.
// Points are awarded instantly; instructor reviews via /instructor/evidence/*.
// ═════════════════════════════════════════════════════════════════════

// GET /api/endpoint/config
// Public config to enable client-side direct upload to Supabase Storage.
// Both values are intended to be public (same Supabase URL + anon key the SCE lab uses).
router.get('/config', (req, res) => {
  res.json({
    ok: true,
    supabase_url: process.env.SUPABASE_URL,
    supabase_anon_key: process.env.SUPABASE_ANON_KEY,
    storage_bucket: CFG.bucket,
    max_file_size_mb: 8,
    allowed_mime_types: ['image/png','image/jpeg','image/jpg','image/webp','image/gif']
  });
});

// POST /api/endpoint/evidence
// body: { participant_id, challenge_id, screenshots: [{url,filename,size_bytes,content_type}], notes? }
// - Creates new ep_evidence row (status=pending_review)
// - Computes points with bonuses (first blood, speed, etc.)
// - Awards points immediately by inserting ep_completions row
// - Returns next unlocked challenge
router.post('/evidence', async (req, res) => {
  try {
    const pid = getParticipantIdFromReq(req);
    const { challenge_id, screenshots, notes } = req.body || {};
    if (!pid || !challenge_id || !Array.isArray(screenshots) || screenshots.length === 0) {
      return res.status(400).json({ ok: false, error: 'missing_fields' });
    }

    // Validate that screenshots all have proper structure and Supabase Storage URLs
    const validScreenshots = screenshots.filter(s =>
      s && typeof s.url === 'string' &&
      s.url.startsWith(process.env.SUPABASE_URL + '/storage/v1/object/public/' + CFG.bucket + '/')
    );
    if (validScreenshots.length === 0) {
      return res.status(400).json({ ok: false, error: 'invalid_screenshots' });
    }
    if (validScreenshots.length > 50) {
      return res.status(400).json({ ok: false, error: 'too_many_screenshots' });
    }

    const p = await fetchParticipant(pid);
    if (!p) return res.status(404).json({ ok: false, error: 'participant_not_found' });
    if (!p.lab_started_at) return res.status(400).json({ ok: false, error: 'lab_not_started' });
    if (p.status === 'stopped') return res.status(409).json({ ok: false, error: 'lab_stopped' });
    {
      const dl = deadlineFor(p, await getTimeLimit(p.cohort));
      if (dl && dl < new Date() && p.status !== 'finished') {
        await stopOverdue(p.cohort);
        return res.status(409).json({ ok: false, error: 'time_up' });
      }
    }

    const ch = await fetchChallenge(challenge_id);
    if (!ch) return res.status(404).json({ ok: false, error: 'challenge_not_found' });

    // Check unlock
    const unlocked = await isChallengeUnlocked(pid, ch);
    if (!unlocked) return res.status(403).json({ ok: false, error: 'challenge_locked' });

    // Check if there's already an active submission (pending or approved)
    const { data: activeExisting } = await supabase
      .from(T('evidence'))
      .select('id, status')
      .eq('participant_id', pid)
      .eq('challenge_id', challenge_id)
      .in('status', ['pending_review','approved'])
      .maybeSingle();
    if (activeExisting) {
      const errCode = activeExisting.status === 'approved' ? 'already_approved' : 'already_pending';
      return res.status(409).json({
        ok: false,
        error: errCode,
        evidence_id: activeExisting.id
      });
    }

    // Misiones validadas por la API de Sophos
    const mode = ch.validation_mode || 'evidence';
    if (mode === 'api') {
      return res.status(409).json({ ok: false, error: 'api_validation_required' });
    }
    if (mode === 'api+evidence') {
      const conn = await fetchConnection(pid);
      const r = conn && conn.results && conn.results[challenge_id];
      if (!r || !r.ok) return res.status(409).json({ ok: false, error: 'api_checks_pending' });
    }

    const result = await awardCompletion(p, ch, {
      screenshots: validScreenshots.map(s => ({
        url: s.url,
        filename: String(s.filename || 'screenshot').slice(0, 120),
        size_bytes: Number(s.size_bytes) || 0,
        content_type: String(s.content_type || 'image/png').slice(0, 40),
        uploaded_at: new Date().toISOString()
      })),
      notes,
      status: 'pending_review',
      apiResult: mode === 'api+evidence' ? ((await fetchConnection(pid))?.results?.[challenge_id] || null) : null
    });
    if (result.error) return res.status(500).json({ ok: false, error: result.error });
    res.json({ ok: true, ...result, status: 'pending_review' });
  } catch (e) {
    console.error('[' + CFG.tag + '] evidence error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Calcula los puntos (primera sangre, sin pistas, velocidad), registra la evidencia
// y la completación, y devuelve la siguiente misión desbloqueada.
// Se usa tanto para evidencias con capturas como para misiones validadas por la API.
async function awardCompletion(p, ch, { screenshots, notes, status, reviewedBy, apiResult }) {
  const pid = p.id;
  const challenge_id = ch.id;
  let points = ch.base_points;
  const bonuses = [];

  const { count: othersCount } = await supabase
    .from(T('evidence'))
    .select('participant_id', { count: 'exact', head: true })
    .eq('challenge_id', challenge_id)
    .in('status', ['pending_review','approved'])
    .neq('participant_id', pid);
  if ((othersCount || 0) === 0) {
    const bonus = Math.round(ch.base_points * 0.25);
    points += bonus;
    bonuses.push({ code: 'FIRST_BLOOD', delta: bonus });
    await supabase.from(T('badges'))
      .insert({ participant_id: pid, badge_code: 'FIRST_BLOOD', metadata: { challenge_id } })
      .select();
  }

  const { data: hintUsed } = await supabase
    .from(T('hints_used'))
    .select('challenge_id')
    .eq('participant_id', pid)
    .eq('challenge_id', challenge_id)
    .maybeSingle();
  if (hintUsed) {
    points -= ch.hint_cost;
    bonuses.push({ code: 'HINT_COST', delta: -ch.hint_cost });
  } else {
    const bonus = Math.round(ch.base_points * 0.15);
    points += bonus;
    bonuses.push({ code: 'NO_HINTS', delta: bonus });
  }

  const elapsed = computeElapsedThisChallenge(p, ch);
  if (elapsed !== null && ch.estimated_minutes && elapsed < (ch.estimated_minutes * 60 * 0.5)) {
    const bonus = Math.round(ch.base_points * 0.10);
    points += bonus;
    bonuses.push({ code: 'SPEED_BONUS', delta: bonus });
  }
  points = Math.max(0, points);

  const row = {
    participant_id: pid,
    challenge_id,
    cohort: p.cohort,
    screenshots: screenshots || [],
    notes_from_participant: notes ? String(notes).slice(0, 1000) : null,
    status,
    points_awarded: points,
    api_result: apiResult || null
  };
  if (status === 'approved') {
    row.reviewed_by = reviewedBy || 'API Sophos';
    row.reviewed_at = new Date().toISOString();
    row.instructor_feedback = 'Validado automáticamente con la API de Sophos Fusion';
  }
  const { data: evidence, error: evErr } = await supabase.from(T('evidence')).insert(row).select().single();
  if (evErr) {
    console.error('[' + CFG.tag + '] evidence insert error:', evErr);
    return { error: evErr.message };
  }

  const { error: compErr } = await supabase.from(T('completions')).insert({
    participant_id: pid,
    challenge_id,
    attempts_count: 1,
    points_earned: points,
    time_taken_seconds: elapsed ?? 0,
    hint_used: !!hintUsed,
    bonuses,
    evidence_id: evidence.id
  });
  if (compErr) {
    console.error('[' + CFG.tag + '] completion insert error:', compErr);
    await supabase.from(T('evidence')).delete().eq('id', evidence.id);
    return { error: compErr.message };
  }

  const { data: nextCh } = await supabase
    .from(T('challenges'))
    .select('id, code, title')
    .eq('unlock_after', challenge_id)
    .eq('enabled', true)
    .maybeSingle();

  if (ch.is_final) {
    await supabase.from(T('badges')).insert({ participant_id: pid, badge_code: CFG.finalBadge }).select();
  }

  return {
    evidence_id: evidence.id,
    points_awarded: points,
    bonuses,
    next_unlocked: nextCh || null,
    is_final: ch.is_final
  };
}

// GET /api/endpoint/evidence/me/:challenge_id
// Returns evidence state for this participant + this challenge
router.get('/evidence/me/:challenge_id', async (req, res) => {
  try {
    const pid = getParticipantIdFromReq(req);
    const { challenge_id } = req.params;
    if (!pid) return res.status(401).json({ ok: false, error: 'no_session' });
    const { data, error } = await supabase
      .from(T('evidence'))
      .select('id, status, screenshots, points_awarded, instructor_feedback, reviewed_at, reviewed_by, created_at')
      .eq('participant_id', pid)
      .eq('challenge_id', challenge_id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ ok: true, evidence: data || [] });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ═══════════════════════════ INSTRUCTOR ENDPOINTS ════════════════════════════

// GET /api/endpoint/instructor/evidence/queue?status=pending_review&cohort=...&limit=50
// Cola del instructor con filtros
router.get('/instructor/evidence/queue', requireAdmin, async (req, res) => {
  try {
    const cohort = req.query.cohort || DEFAULT_COHORT;
    const status = req.query.status || 'pending_review';
    const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);

    let q = supabase
      .from(T('evidence_queue'))
      .select('*')
      .eq('cohort', cohort)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (status !== 'all') q = q.eq('status', status);

    const { data, error } = await q;
    if (error) throw error;

    // Estadísticas rápidas
    const { data: counts } = await supabase
      .from(T('evidence'))
      .select('status')
      .eq('cohort', cohort);
    const stats = { pending_review: 0, approved: 0, rejected: 0 };
    (counts || []).forEach(r => { stats[r.status] = (stats[r.status] || 0) + 1; });

    res.json({ ok: true, cohort, status, items: data || [], stats });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// POST /api/endpoint/instructor/evidence/:id/approve
// body: { feedback? }
router.post('/instructor/evidence/:id/approve', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { feedback } = req.body || {};
    const adminEmail = req.admin?.email || 'admin';
    const { data, error } = await supabase
      .from(T('evidence'))
      .update({
        status: 'approved',
        reviewed_by: adminEmail,
        reviewed_at: new Date().toISOString(),
        instructor_feedback: feedback ? String(feedback).slice(0, 1000) : null
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    res.json({ ok: true, evidence: data });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// POST /api/endpoint/instructor/evidence/:id/reject
// body: { feedback (required) }
// - Marks evidence as rejected
// - Deletes the corresponding ep_completions row (revokes points via trigger)
// - Allows participant to upload again
router.post('/instructor/evidence/:id/reject', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { feedback } = req.body || {};
    if (!feedback || feedback.trim().length < 5) {
      return res.status(400).json({ ok: false, error: 'feedback_required_min_5_chars' });
    }
    const adminEmail = req.admin?.email || 'admin';

    // Get evidence first to find linked completion
    const { data: ev, error: getErr } = await supabase
      .from(T('evidence'))
      .select('id, participant_id, challenge_id')
      .eq('id', id)
      .maybeSingle();
    if (getErr) throw getErr;
    if (!ev) return res.status(404).json({ ok: false, error: 'not_found' });

    // ¿Era la misión final? Entonces el lab vuelve a quedar en curso
    const { data: chRow } = await supabase.from(T('challenges')).select('is_final').eq('id', ev.challenge_id).maybeSingle();
    const rejectedFinal = !!(chRow && chRow.is_final);

    // Delete linked completion to revoke points
    await supabase
      .from(T('completions'))
      .delete()
      .eq('evidence_id', id);

    // Update evidence status to rejected
    const { data, error } = await supabase
      .from(T('evidence'))
      .update({
        status: 'rejected',
        reviewed_by: adminEmail,
        reviewed_at: new Date().toISOString(),
        instructor_feedback: String(feedback).slice(0, 1000)
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;

    // Force recompute of participant score after deletion
    // (the trigger fires on INSERT, but we deleted manually, so we sync manually)
    const { data: completions } = await supabase
      .from(T('completions'))
      .select('points_earned, challenge_id')
      .eq('participant_id', ev.participant_id);
    const totalScore = (completions || []).reduce((s, c) => s + (c.points_earned || 0), 0);

    const { data: maxLevel } = await supabase
      .from(T('completions'))
      .select(`challenge_id, ${T('challenges')}!inner(level)`)
      .eq('participant_id', ev.participant_id);
    const lvl = (maxLevel || []).reduce((m, r) => Math.max(m, r[T('challenges')]?.level || 1), 1);

    await supabase
      .from(T('participants'))
      .update(Object.assign(
        { total_score: totalScore, current_level: lvl, last_activity_at: new Date().toISOString() },
        rejectedFinal ? { status: 'active', lab_finished_at: null } : {}
      ))
      .eq('id', ev.participant_id);

    res.json({ ok: true, evidence: data, new_total_score: totalScore });
  } catch (e) {
    console.error('[' + CFG.tag + '] reject error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});


// POST /instructor/stop-all  [admin]
// Detiene a todos los participantes activos de la cohorte que no han terminado.
router.post('/instructor/stop-all', requireAdmin, async (req, res) => {
  try {
    const cohort = (req.body && req.body.cohort) || DEFAULT_COHORT;
    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from(T('participants'))
      .update({ status: 'stopped', stopped_reason: 'instructor', lab_finished_at: now })
      .eq('cohort', cohort)
      .eq('status', 'active')
      .select('id');
    if (error) throw error;
    res.json({ ok: true, stopped: (data || []).length });
  } catch (e) {
    console.error('stop-all error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// POST /api/endpoint/instructor/participants/:id/status  [admin]
// body: { status: 'active' | 'abandoned' }  — retira o reincorpora a un participante en el ranking
router.post('/instructor/participants/:id/status', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};
    if (!['active', 'abandoned'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'invalid_status' });
    }
    const { data, error } = await supabase
      .from(T('participants'))
      .update({ status })
      .eq('id', id)
      .select('id, participant_code, status')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ ok: false, error: 'not_found' });
    res.json({ ok: true, participant: data });
  } catch (e) {
    console.error('[' + CFG.tag + '] participant status error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ═════════════════════════════════════════════════════════════════════
// VALIDACIÓN POR LA API DE SOPHOS FUSION
// Cada participante conecta su propia consola trial con una credencial de API
// (rol Service Principal Read-Only). El laboratorio lee la consola y tacha las tareas.
// ═════════════════════════════════════════════════════════════════════
const sophos = require('../lib/sophosApi');
const { runChecks, listEvents } = require('./sophosChecks');
const credAad = pid => CFG.prefix + ':' + pid;

async function fetchConnection(pid) {
  if (!pid) return null;
  const { data } = await supabase.from('lab_sophos_connections')
    .select('*').eq('lab', CFG.prefix).eq('participant_id', pid).maybeSingle();
  return data;
}

function connectionPublic(c) {
  if (!c) return { connected: false };
  return {
    connected: true,
    tenant: c.tenant_id ? c.tenant_id.slice(0, 8) + '…' + c.tenant_id.slice(-4) : null,
    region: (c.data_region || '').replace('https://api-', '').replace('.central.sophos.com', ''),
    connected_at: c.connected_at,
    last_check_at: c.last_check_at,
    status: c.status,
    last_error: c.last_error,
    results: c.results || {}
  };
}

function sophosErrorMessage(e) {
  const map = {
    credential_invalid: 'Sophos rechazó la credencial. Revisa el Client ID y el Client Secret, o crea una credencial nueva.',
    client_id_format: 'El Client ID debe tener formato UUID (8-4-4-4-12).',
    client_secret_format: 'El Client Secret no tiene un formato válido. Cópialo completo, sin espacios.',
    not_tenant: 'La credencial debe crearse dentro de tu consola trial (tenant), no en una cuenta de partner.',
    sophos_unreachable: 'No se pudo contactar la API de Sophos. Intenta de nuevo en un momento.',
    forbidden_role: 'La credencial no tiene permiso de lectura. Créala con el rol Service Principal Read-Only.',
    cred_corrupt: 'La conexión guardada no es válida. Vuelve a conectar tu consola.',
    cred_key_missing: 'El servidor no tiene configurada la clave de cifrado.'
  };
  return map[e.code] || e.message || 'Error con la API de Sophos';
}

async function activeParticipant(req, res) {
  const pid = getParticipantIdFromReq(req);
  if (!pid) { res.status(401).json({ ok: false, error: 'no_session' }); return null; }
  const p = await fetchParticipant(pid);
  if (!p) { res.status(404).json({ ok: false, error: 'not_found' }); return null; }
  return p;
}

// GET /sophos/status — estado de la conexión del participante
router.get('/sophos/status', async (req, res) => {
  try {
    const p = await activeParticipant(req, res); if (!p) return;
    res.json({ ok: true, ...connectionPublic(await fetchConnection(p.id)) });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

// POST /sophos/connect  body: { participant_id, client_id, client_secret }
router.post('/sophos/connect', async (req, res) => {
  try {
    const p = await activeParticipant(req, res); if (!p) return;
    if (p.status === 'stopped' || p.status === 'finished') return res.status(409).json({ ok: false, error: 'lab_closed', message: 'El laboratorio ya terminó.' });
    let info;
    try {
      info = await sophos.connect(req.body && req.body.client_id, req.body && req.body.client_secret);
    } catch (e) {
      return res.status(400).json({ ok: false, error: e.code || 'connect_failed', message: sophosErrorMessage(e) });
    }
    // Una consola por participante: no se puede reutilizar la de un compañero.
    const { data: taken } = await supabase.from('lab_sophos_connections')
      .select('participant_id').eq('lab', CFG.prefix).eq('cohort', p.cohort).eq('tenant_id', info.tenantId)
      .neq('participant_id', p.id).limit(1);
    if (taken && taken.length) {
      return res.status(409).json({ ok: false, error: 'tenant_in_use', message: 'Esa consola ya está conectada por otro participante. Cada persona debe usar su propia consola trial.' });
    }
    const row = {
      lab: CFG.prefix,
      participant_id: p.id,
      cohort: p.cohort,
      cred_enc: sophos.encryptCred(info, credAad(p.id)),
      tenant_id: info.tenantId,
      data_region: info.dataRegion,
      status: 'ok',
      last_error: null,
      connected_at: new Date().toISOString()
    };
    const { data, error } = await supabase.from('lab_sophos_connections')
      .upsert(row, { onConflict: 'lab,participant_id' }).select().single();
    if (error) throw error;
    res.json({ ok: true, ...connectionPublic(data) });
  } catch (e) {
    console.error('[' + CFG.tag + '] sophos connect error:', e.message);
    res.status(500).json({ ok: false, error: 'server_error', message: 'No se pudo guardar la conexión' });
  }
});

// POST /sophos/disconnect — borra la credencial guardada
router.post('/sophos/disconnect', async (req, res) => {
  try {
    const p = await activeParticipant(req, res); if (!p) return;
    await supabase.from('lab_sophos_connections').delete().eq('lab', CFG.prefix).eq('participant_id', p.id);
    res.json({ ok: true, connected: false });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

// POST /sophos/validate  body: { participant_id, challenge_id }
// Lee la consola, tacha las tareas cumplidas y, si todas pasan, otorga la misión.
router.post('/sophos/validate', async (req, res) => {
  try {
    const p = await activeParticipant(req, res); if (!p) return;
    const challenge_id = req.body && req.body.challenge_id;
    if (!challenge_id) return res.status(400).json({ ok: false, error: 'missing_fields' });
    if (!p.lab_started_at) return res.status(400).json({ ok: false, error: 'lab_not_started' });
    if (p.status === 'stopped') return res.status(409).json({ ok: false, error: 'lab_stopped' });
    {
      const dl = deadlineFor(p, await getTimeLimit(p.cohort));
      if (dl && dl < new Date() && p.status !== 'finished') { await stopOverdue(p.cohort); return res.status(409).json({ ok: false, error: 'time_up' }); }
    }
    const ch = await fetchChallenge(challenge_id);
    if (!ch) return res.status(404).json({ ok: false, error: 'challenge_not_found' });
    const mode = ch.validation_mode || 'evidence';
    if (mode === 'evidence' || !(ch.api_checks || []).length) return res.status(400).json({ ok: false, error: 'not_api_mission' });
    if (!(await isChallengeUnlocked(p.id, ch))) return res.status(403).json({ ok: false, error: 'challenge_locked' });

    const { data: done } = await supabase.from(T('completions')).select('challenge_id')
      .eq('participant_id', p.id).eq('challenge_id', challenge_id).maybeSingle();
    if (done) return res.status(409).json({ ok: false, error: 'already_completed' });

    const conn = await fetchConnection(p.id);
    if (!conn) return res.status(409).json({ ok: false, error: 'not_connected', message: 'Primero conecta tu consola de Sophos Fusion.' });
    if (conn.last_check_at && Date.now() - new Date(conn.last_check_at).getTime() < 8000) {
      return res.status(429).json({ ok: false, error: 'too_fast', message: 'Espera unos segundos antes de volver a validar.' });
    }
    await supabase.from('lab_sophos_connections').update({ last_check_at: new Date().toISOString() }).eq('id', conn.id);

    let result;
    try {
      const cred = sophos.decryptCred(conn.cred_enc, credAad(p.id));
      const api = sophos.session(cred);
      const sinceMs = new Date(p.lab_started_at).getTime() - 30 * 60000;
      result = await runChecks(api, ch.api_checks, { sinceMs });
    } catch (e) {
      const msg = sophosErrorMessage(e);
      await supabase.from('lab_sophos_connections').update({ status: 'error', last_error: msg }).eq('id', conn.id);
      return res.status(400).json({ ok: false, error: e.code || 'validate_failed', message: msg });
    }

    const results = Object.assign({}, conn.results || {}, { [challenge_id]: result });
    await supabase.from('lab_sophos_connections').update({ status: 'ok', last_error: null, results }).eq('id', conn.id);

    if (!result.ok) return res.json({ ok: true, passed: false, result });

    if (mode === 'api+evidence') {
      return res.json({ ok: true, passed: true, needs_evidence: true, result });
    }

    const award = await awardCompletion(p, ch, { screenshots: [], notes: null, status: 'approved', apiResult: result });
    if (award.error) return res.status(500).json({ ok: false, error: award.error });
    res.json({ ok: true, passed: true, result, ...award });
  } catch (e) {
    console.error('[' + CFG.tag + '] sophos validate error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// GET /instructor/sophos  [admin] — qué participantes tienen su consola conectada
router.get('/instructor/sophos', requireAdmin, async (req, res) => {
  try {
    const cohort = req.query.cohort || DEFAULT_COHORT;
    const { data, error } = await supabase.from('lab_sophos_connections')
      .select('participant_id, tenant_id, data_region, status, last_error, connected_at, last_check_at, results')
      .eq('lab', CFG.prefix).eq('cohort', cohort);
    if (error) throw error;
    res.json({ ok: true, connections: (data || []).map(c => ({ participant_id: c.participant_id, ...connectionPublic(c) })) });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

// GET /instructor/sophos/:pid/events  [admin] — eventos recientes de la consola de un participante
router.get('/instructor/sophos/:pid/events', requireAdmin, async (req, res) => {
  try {
    const p = await fetchParticipant(req.params.pid);
    if (!p) return res.status(404).json({ ok: false, error: 'not_found' });
    const conn = await fetchConnection(p.id);
    if (!conn) return res.status(404).json({ ok: false, error: 'not_connected' });
    const api = sophos.session(sophos.decryptCred(conn.cred_enc, credAad(p.id)));
    const since = p.lab_started_at ? new Date(p.lab_started_at).getTime() - 30 * 60000 : undefined;
    const out = await listEvents(api, { sinceMs: since });
    res.json({ ok: true, participant_code: p.participant_code, ...out });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.code || 'error', message: sophosErrorMessage(e) });
  }
});

return router;
};
