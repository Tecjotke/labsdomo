// ══════════════════════════════════════════════════════════════════════════════
// SERVIDOR - LABORATORIO SOPHOS CERTIFIED ENGINEER
// ══════════════════════════════════════════════════════════════════════════════

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const cookieParser = require('cookie-parser');
const { createClient } = require('@supabase/supabase-js');
const fwRouter = require('./api/firewall/router');
const epRouter = require('./api/endpoint/router');
const scRouter = require('./api/sce/router');
const certRouter = require('./api/certificates/router');
const { serverSupabaseKey, corsOptions, securityHeaders, loginGuard } = require('./api/lib/security');
const rfpRouter = require('./api/rfp/router');

const app = express();
const PORT = process.env.PORT || 3000;

// ══════════════════════════════════════════════════════════════════════════════
// CONFIGURACIÓN ADMIN
// ══════════════════════════════════════════════════════════════════════════════
// Sin valores por defecto: si falta una variable, el login de admin queda deshabilitado.
const JWT_SECRET = process.env.JWT_SECRET || null;
const JWT_EXPIRES = '12h';
const ADMIN_USER = (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD)
  ? { email: process.env.ADMIN_EMAIL, passwordHash: bcrypt.hashSync(process.env.ADMIN_PASSWORD, 10) }
  : null;
if (!JWT_SECRET || !ADMIN_USER) {
  console.error('⚠️  Faltan JWT_SECRET, ADMIN_EMAIL o ADMIN_PASSWORD: el panel de administración queda deshabilitado.');
}

// ══════════════════════════════════════════════════════════════════════════════
// MIDDLEWARE
// ══════════════════════════════════════════════════════════════════════════════
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Firewall CTF module — todos los endpoints /api/firewall/*
app.use('/api/firewall', fwRouter);

// Endpoint CTF module (Sophos SCE) — todos los endpoints /api/endpoint/*
app.use('/api/endpoint', epRouter);

// Lab SCE (misma plantilla que Endpoint) — /api/sce/*
app.use('/api/sce', scRouter);

// Certificados públicos — /api/certificate/:id
app.use('/api/certificate', certRouter);

// Analizador de pliegos (banco de respuestas) — /api/rfp/*  [requiere admin]
app.use('/api/rfp', rfpRouter);

// Páginas con rutas limpias (en Vercel las resuelve vercel.json)
app.get(['/certificado', '/certificado/*'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'certificado', 'index.html')));
app.get('/sce/instructor', (req, res) => res.sendFile(path.join(__dirname, 'public', 'sce', 'instructor.html')));

// Servir archivos estáticos - ajustado para Vercel
if (process.env.NODE_ENV !== 'production') {
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/admin', express.static(path.join(__dirname, 'admin')));
}

// Middleware JWT
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, error: 'Token requerido' });
  }

  if (!JWT_SECRET) return res.status(503).json({ success: false, error: 'Administración no configurada' });
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ success: false, error: 'Token inválido o expirado' });
    }
    req.user = user;
    next();
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// CONEXIÓN A SUPABASE
// ══════════════════════════════════════════════════════════════════════════════
let supabase = null;
let isSupabaseConnected = false;

function initSupabase() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = serverSupabaseKey();

  if (!supabaseUrl || !supabaseKey) {
    console.error('❌ Error: SUPABASE_URL y SUPABASE_ANON_KEY son requeridos en .env');
    return false;
  }

  try {
    supabase = createClient(supabaseUrl, supabaseKey);
    console.log('✅ Cliente Supabase inicializado');
    return true;
  } catch (error) {
    console.error('❌ Error al crear cliente Supabase:', error.message);
    return false;
  }
}

async function testSupabaseConnection() {
  if (!supabase) return false;

  try {
    const { data, error } = await supabase
      .from('lab_participants')
      .select('count')
      .limit(1);

    if (error) {
      if (error.code === '42P01') {
        console.log('⚠️  Tabla no existe.');
        return false;
      }
      throw error;
    }

    isSupabaseConnected = true;
    console.log('✅ Conexión a Supabase verificada');
    return true;
  } catch (error) {
    console.error('❌ Error al conectar con Supabase:', error.message);
    isSupabaseConnected = false;
    return false;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// API PÚBLICAS
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/health', async (req, res) => {
  const dbConnected = await testSupabaseConnection();
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    database: { connected: dbConnected, provider: 'Supabase' },
    server: { uptime: process.uptime(), nodeVersion: process.version }
  });
});

app.post('/api/participants', async (req, res) => {
  const { name, email, timeSeconds, timeFormatted, tasksCompleted } = req.body;

  if (!name || !email || timeSeconds === undefined) {
    return res.status(400).json({ success: false, error: 'Campos requeridos: name, email, timeSeconds' });
  }

  if (!supabase) {
    return res.status(503).json({ success: false, error: 'Base de datos no disponible' });
  }

  try {
    const { data, error } = await supabase
      .from('lab_participants')
      .insert([{
        name: name.trim(),
        email: email.toLowerCase().trim(),
        time_seconds: timeSeconds,
        time_formatted: timeFormatted || formatTime(timeSeconds),
        tasks_completed: tasksCompleted || 14
      }])
      .select();

    if (error) throw error;

    console.log(`✅ Participante registrado: ${name} - ${timeFormatted}`);
    res.status(201).json({ success: true, data: data[0] });
  } catch (error) {
    console.error('❌ Error:', error);
    res.status(500).json({ success: false, error: 'Error al guardar' });
  }
});

app.get('/api/leaderboard', async (req, res) => {
  const limit = parseInt(req.query.limit) || 100;

  if (!supabase) {
    return res.status(503).json({ success: false, data: [] });
  }

  try {
    const { data, error } = await supabase
      .from('lab_participants')
      .select('id, name, email, time_seconds, time_formatted, tasks_completed, completed_at')
      .order('time_seconds', { ascending: true })
      .limit(limit);

    if (error) throw error;

    res.json({
      success: true,
      count: data.length,
      data: data.map(row => ({
        id: row.id,
        name: row.name,
        email: maskEmail(row.email),
        timeSeconds: row.time_seconds,
        timeFormatted: row.time_formatted,
        tasksCompleted: row.tasks_completed,
        completedAt: row.completed_at
      }))
    });
  } catch (error) {
    res.status(500).json({ success: false, data: [] });
  }
});

app.get('/api/stats', async (req, res) => {
  if (!supabase) {
    return res.status(503).json({ success: false });
  }

  try {
    const { count } = await supabase.from('lab_participants').select('*', { count: 'exact', head: true });
    const { data: bestTime } = await supabase.from('lab_participants').select('name, time_seconds, time_formatted').order('time_seconds', { ascending: true }).limit(1);
    const { data: avgData } = await supabase.from('lab_participants').select('time_seconds');

    const avgTime = avgData.length > 0
      ? Math.round(avgData.reduce((sum, r) => sum + r.time_seconds, 0) / avgData.length)
      : 0;

    res.json({
      success: true,
      stats: {
        totalParticipants: count || 0,
        bestTime: bestTime[0] || null,
        averageTimeSeconds: avgTime,
        averageTimeFormatted: formatTime(avgTime)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});


// Almacenamiento en memoria de sesiones activas
const labSessions = new Map();

// ══════════════════════════════════════════════════════════════════════════════
// API ENCUESTA DE SATISFACCIÓN
// ══════════════════════════════════════════════════════════════════════════════

app.post('/api/surveys', async (req, res) => {
  const { name, email, company, role, alimentacion, salon, documentacion, laboratorio, instructor, nps, comments } = req.body;

  // Validar campos requeridos
  const required = { alimentacion, salon, documentacion, laboratorio, instructor };
  for (const [k, v] of Object.entries(required)) {
    if (v === undefined || v === null || v < 1 || v > 5) {
      return res.status(400).json({ success: false, error: `Campo requerido: ${k} (1-5)` });
    }
  }

  if (nps === undefined || nps < 0 || nps > 10) {
    return res.status(400).json({ success: false, error: 'nps requerido (0-10)' });
  }

  if (!supabase) {
    return res.status(503).json({ success: false, error: 'Base de datos no disponible' });
  }

  try {
    const { data, error } = await supabase
      .from('lab_surveys')
      .insert([{
        name: name?.trim()    || null,
        email: email?.toLowerCase().trim() || null,
        company: company?.trim() || null,
        role: role?.trim()    || null,
        alimentacion: parseInt(alimentacion),
        salon:         parseInt(salon),
        documentacion: parseInt(documentacion),
        laboratorio:   parseInt(laboratorio),
        instructor:    parseInt(instructor),
        nps:           parseInt(nps),
        comments:      comments?.trim() || null
      }])
      .select();

    if (error) throw error;
    console.log(`📝 Encuesta registrada: ${name || 'Anónimo'}`);
    res.status(201).json({ success: true, data: data[0] });
  } catch (error) {
    console.error('❌ Error encuesta:', error);
    res.status(500).json({ success: false, error: 'Error al guardar encuesta' });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// API SESIONES EN VIVO (para el admin)
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/admin/live', authenticateToken, async (req, res) => {
  try {
    // Participantes con sesión activa (no terminaron) desde labSessions en memoria
    const active = [];
    const now = Date.now();

    for (const [email, session] of labSessions.entries()) {
      // Solo mostrar sesiones activas en las últimas 12 horas
      if (now - session.updatedAt > 12 * 3600 * 1000) continue;
      active.push({
        name:          session.name   || email,
        email:         email,
        timerStart:    session.timerStart,
        tasksCompleted: (session.tasks || []).length,
        finished:      session.finished || false,
        timeFormatted: session.finished && session.timerStart
          ? formatTime(Math.floor((session.updatedAt - session.timerStart) / 1000))
          : null,
        updatedAt: session.updatedAt
      });
    }

    // Sort: active first, then by updatedAt desc
    active.sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? 1 : -1;
      return b.updatedAt - a.updatedAt;
    });

    // Count finished today from DB
    let finishedToday = 0;
    if (supabase) {
      const todayStart = new Date();
      todayStart.setHours(0,0,0,0);
      const { count } = await supabase
        .from('lab_participants')
        .select('*', { count: 'exact', head: true })
        .gte('completed_at', todayStart.toISOString());
      finishedToday = count || 0;
    }

    res.json({ success: true, data: active, finished: finishedToday });
  } catch (error) {
    console.error('❌ Error live:', error);
    res.status(500).json({ success: false, data: [], finished: 0 });
  }
});

// Actualizar sesión desde el cliente (llamado periódicamente)
app.post('/api/session', (req, res) => {
  const { email, name, timerStart, tasks, finished } = req.body;
  if (!email) return res.status(400).json({ success: false, error: 'email requerido' });
  const existing = labSessions.get(email.toLowerCase()) || {};
  labSessions.set(email.toLowerCase(), {
    ...existing,
    email: email.toLowerCase(),
    name: name || existing.name,
    timerStart: timerStart || existing.timerStart,
    tasks: tasks || existing.tasks || [],
    finished: finished !== undefined ? finished : (existing.finished || false),
    updatedAt: Date.now()
  });
  res.json({ success: true });
});

app.get('/api/session/:email', (req, res) => {
  const session = labSessions.get(req.params.email.toLowerCase());
  if (!session) return res.status(404).json({ success: false });
  res.json({ success: true, data: session });
});


// ══════════════════════════════════════════════════════════════════════════════
// API ADMIN — ENCUESTAS
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/admin/surveys', authenticateToken, async (req, res) => {
  if (!supabase) return res.status(503).json({ success: false });
  try {
    const { data, error } = await supabase
      .from('lab_surveys')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;

    // Calcular promedios por categoría
    const cats = ['alimentacion','salon','documentacion','laboratorio','instructor'];
    const summary = { count: data.length };
    cats.forEach(cat => {
      summary[cat] = data.length > 0
        ? Math.round((data.reduce((s, r) => s + (r[cat] || 0), 0) / data.length) * 10) / 10
        : 0;
    });

    res.json({ success: true, data, summary });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/admin/surveys/export', authenticateToken, async (req, res) => {
  if (!supabase) return res.status(503).json({ success: false });
  try {
    const { data, error } = await supabase
      .from('lab_surveys')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) throw error;

    const headers = ['#','Nombre','Email','Empresa','Cargo','Alimentación','Salón','Documentación','Laboratorio','Instructor','NPS','Promedio','Comentarios','Fecha'];
    const rows = data.map((s, i) => {
      const avg = ((s.alimentacion + s.salon + s.documentacion + s.laboratorio + s.instructor) / 5).toFixed(1);
      return [
        i+1,
        `"${s.name||''}"`,
        s.email||'',
        `"${s.company||''}"`,
        `"${s.role||''}"`,
        s.alimentacion, s.salon, s.documentacion, s.laboratorio, s.instructor,
        s.nps, avg,
        `"${(s.comments||'').replace(/"/g,"'")}"`,
        new Date(s.created_at).toLocaleString('es-CO')
      ].join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=encuestas-${new Date().toISOString().split('T')[0]}.csv`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// API ADMIN - AUTENTICACIÓN
// ══════════════════════════════════════════════════════════════════════════════

app.post('/api/admin/login', loginGuard, async (req, res) => {
  const { email, password } = req.body || {};

  if (!ADMIN_USER || !JWT_SECRET) {
    return res.status(503).json({ success: false, error: 'Administración no configurada' });
  }
  if (!email || !password) {
    return res.status(400).json({ success: false, error: 'Email y contraseña requeridos' });
  }

  const emailOk = String(email).toLowerCase() === ADMIN_USER.email.toLowerCase();
  // Se compara siempre el hash para no revelar por tiempo si el correo existe
  const passOk = await bcrypt.compare(String(password), ADMIN_USER.passwordHash);
  if (!emailOk || !passOk) {
    req.loginFailed();
    return res.status(401).json({ success: false, error: 'Credenciales inválidas' });
  }

  req.loginOk();
  const token = jwt.sign({ email: ADMIN_USER.email, role: 'admin' }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
  console.log(`🔐 Admin login: ${ADMIN_USER.email}`);
  res.json({ success: true, token, expiresIn: JWT_EXPIRES });
});

app.get('/api/admin/verify', authenticateToken, (req, res) => {
  res.json({ success: true, user: req.user });
});

// ══════════════════════════════════════════════════════════════════════════════
// API ADMIN - DASHBOARD
// ══════════════════════════════════════════════════════════════════════════════

app.get('/api/admin/dashboard', authenticateToken, async (req, res) => {
  if (!supabase) {
    return res.status(503).json({ success: false, error: 'Base de datos no disponible' });
  }

  try {
    const { data: participants, error } = await supabase
      .from('lab_participants')
      .select('*')
      .order('completed_at', { ascending: false });

    if (error) throw error;

    const total = participants.length;
    
    if (total === 0) {
      return res.json({
        success: true,
        data: {
          summary: { total: 0, today: 0, thisWeek: 0, thisMonth: 0 },
          times: { best: null, worst: null, average: 0, median: 0 },
          distribution: { fast: 0, medium: 0, slow: 0 },
          topPerformers: [],
          recentActivity: [],
          hourlyDistribution: Array(24).fill(0),
          dailyTrend: [],
          topDomains: []
        }
      });
    }

    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
    const monthAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);

    const todayCount = participants.filter(p => new Date(p.completed_at) >= today).length;
    const weekCount = participants.filter(p => new Date(p.completed_at) >= weekAgo).length;
    const monthCount = participants.filter(p => new Date(p.completed_at) >= monthAgo).length;

    const times = participants.map(p => p.time_seconds).sort((a, b) => a - b);
    const bestTime = times[0];
    const worstTime = times[times.length - 1];
    const avgTime = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
    const medianTime = times[Math.floor(times.length / 2)];

    const fastThreshold = times[Math.floor(times.length * 0.33)] || avgTime * 0.8;
    const slowThreshold = times[Math.floor(times.length * 0.66)] || avgTime * 1.2;
    
    const distribution = {
      fast: participants.filter(p => p.time_seconds <= fastThreshold).length,
      medium: participants.filter(p => p.time_seconds > fastThreshold && p.time_seconds <= slowThreshold).length,
      slow: participants.filter(p => p.time_seconds > slowThreshold).length
    };

    const topPerformers = [...participants]
      .sort((a, b) => a.time_seconds - b.time_seconds)
      .slice(0, 10)
      .map((p, i) => ({
        rank: i + 1,
        name: p.name,
        email: p.email,
        timeSeconds: p.time_seconds,
        timeFormatted: p.time_formatted,
        completedAt: p.completed_at
      }));

    const recentActivity = participants.slice(0, 20).map(p => ({
      name: p.name,
      email: p.email,
      timeSeconds: p.time_seconds,
      timeFormatted: p.time_formatted,
      completedAt: p.completed_at
    }));

    const hourlyDistribution = Array(24).fill(0);
    participants.forEach(p => {
      const hour = new Date(p.completed_at).getHours();
      hourlyDistribution[hour]++;
    });

    const dailyTrend = [];
    for (let i = 29; i >= 0; i--) {
      const date = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
      const dateStr = date.toISOString().split('T')[0];
      const count = participants.filter(p => p.completed_at && p.completed_at.startsWith(dateStr)).length;
      dailyTrend.push({ date: dateStr, count });
    }

    const emailDomains = {};
    participants.forEach(p => {
      const domain = p.email.split('@')[1] || 'unknown';
      emailDomains[domain] = (emailDomains[domain] || 0) + 1;
    });
    const topDomains = Object.entries(emailDomains)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([domain, count]) => ({ domain, count }));

    res.json({
      success: true,
      data: {
        summary: { total, today: todayCount, thisWeek: weekCount, thisMonth: monthCount },
        times: {
          best: { seconds: bestTime, formatted: formatTime(bestTime) },
          worst: { seconds: worstTime, formatted: formatTime(worstTime) },
          average: { seconds: avgTime, formatted: formatTime(avgTime) },
          median: { seconds: medianTime, formatted: formatTime(medianTime) }
        },
        distribution,
        topPerformers,
        recentActivity,
        hourlyDistribution,
        dailyTrend,
        topDomains
      }
    });
  } catch (error) {
    console.error('❌ Error dashboard:', error);
    res.status(500).json({ success: false, error: 'Error al obtener datos' });
  }
});

app.get('/api/admin/participants', authenticateToken, async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 50;
  const search = req.query.search || '';
  const sortBy = req.query.sortBy || 'completed_at';
  const sortOrder = req.query.sortOrder === 'asc';

  if (!supabase) {
    return res.status(503).json({ success: false });
  }

  try {
    let query = supabase.from('lab_participants').select('*', { count: 'exact' });

    if (search) {
      query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%`);
    }

    const { data, error, count } = await query
      .order(sortBy, { ascending: sortOrder })
      .range((page - 1) * limit, page * limit - 1);

    if (error) throw error;

    res.json({
      success: true,
      data: data.map(p => ({
        id: p.id,
        name: p.name,
        email: p.email,
        timeSeconds: p.time_seconds,
        timeFormatted: p.time_formatted,
        tasksCompleted: p.tasks_completed,
        completedAt: p.completed_at
      })),
      pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) }
    });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

app.delete('/api/admin/participants/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;

  if (!supabase) {
    return res.status(503).json({ success: false });
  }

  try {
    const { error } = await supabase.from('lab_participants').delete().eq('id', id);
    if (error) throw error;

    console.log(`🗑️ Participante eliminado: ${id}`);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

app.get('/api/admin/export', authenticateToken, async (req, res) => {
  if (!supabase) {
    return res.status(503).json({ success: false });
  }

  try {
    const { data, error } = await supabase
      .from('lab_participants')
      .select('*')
      .order('time_seconds', { ascending: true });

    if (error) throw error;

    const headers = ['Posición', 'Nombre', 'Email', 'Tiempo', 'Segundos', 'Tareas', 'Fecha'];
    const rows = data.map((p, i) => [
      i + 1,
      `"${p.name}"`,
      p.email,
      p.time_formatted,
      p.time_seconds,
      p.tasks_completed,
      new Date(p.completed_at).toLocaleString('es-CO')
    ]);

    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=leaderboard-${new Date().toISOString().split('T')[0]}.csv`);
    res.send(csv);
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// UTILIDADES
// ══════════════════════════════════════════════════════════════════════════════

function formatTime(seconds) {
  if (!seconds && seconds !== 0) return '00:00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function maskEmail(email) {
  if (!email) return '';
  const [user, domain] = email.split('@');
  const maskedUser = user.length > 2 ? user[0] + '*'.repeat(user.length - 2) + user[user.length - 1] : user[0] + '*';
  return `${maskedUser}@${domain}`;
}

// ══════════════════════════════════════════════════════════════════════════════
// RUTAS DE PÁGINAS
// ══════════════════════════════════════════════════════════════════════════════

// Rutas de páginas (desarrollo local)
if (process.env.NODE_ENV !== 'production') {
  app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'index.html'));
  });
  app.get('/admin/admin.css', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'admin.css'));
  });
  app.get('/admin/admin.js', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'admin.js'));
  });
  app.get('/admin/*', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'index.html'));
  });
  app.get('/encuesta', (req, res) => {
    res.sendFile(path.join(__dirname, 'encuesta', 'index.html'));
  });
  app.get('/encuesta/*', (req, res) => {
    res.sendFile(path.join(__dirname, 'encuesta', 'index.html'));
  });
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// INICIAR SERVIDOR
// ══════════════════════════════════════════════════════════════════════════════

async function startServer() {
  console.log('\n══════════════════════════════════════════════════════════════');
  console.log('   LABORATORIO SOPHOS CERTIFIED ENGINEER - SERVER');
  console.log('══════════════════════════════════════════════════════════════\n');

  console.log(`👤 Admin: ${ADMIN_USER ? ADMIN_USER.email : 'NO CONFIGURADO'}`);

  const supabaseInitialized = initSupabase();
  if (supabaseInitialized) {
    await testSupabaseConnection();
  }

  // Solo iniciar servidor si no está en producción (Vercel)
  if (process.env.NODE_ENV !== 'production') {
    app.listen(PORT, () => {
      console.log(`\n🚀 Servidor: http://localhost:${PORT}`);
      console.log(`🔐 Admin: http://localhost:${PORT}/admin`);
      console.log('\n══════════════════════════════════════════════════════════════\n');
    });
  } else {
    console.log('🚀 Servidor en modo serverless');
  }
}

startServer();

// Exportar para Vercel
module.exports = app;
