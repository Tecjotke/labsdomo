// api/lib/security.js — Utilidades de seguridad compartidas por el servidor y los routers.

// Llave de Supabase que usa el BACKEND. La service role nunca se envía al navegador;
// mientras no exista en el entorno se usa la anon key (modo compatible).
function serverSupabaseKey() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
}

// Orígenes permitidos para llamadas al API desde otro dominio.
const ALLOWED_ORIGINS = [
  /^https:\/\/(www\.)?labsdomo\.com$/,
  /^https:\/\/labsdomo-[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/localhost(:\d+)?$/
];
const corsOptions = {
  origin(origin, cb) {
    // Sin Origin = misma página, curl o servidor a servidor
    if (!origin || ALLOWED_ORIGINS.some(r => r.test(origin))) return cb(null, true);
    return cb(null, false);
  },
  credentials: true
};

// Encabezados de seguridad (también se fijan en vercel.json para los archivos estáticos)
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; upgrade-insecure-requests");
  next();
}

// Límite de intentos de login por IP (en memoria por instancia).
// 5 fallos en 15 minutos bloquean la IP 15 minutos.
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
}
function loginGuard(req, res, next) {
  const ip = clientIp(req);
  const now = Date.now();
  const a = attempts.get(ip);
  if (a && a.lockedUntil > now) {
    const mins = Math.ceil((a.lockedUntil - now) / 60000);
    return res.status(429).json({ success: false, error: `Demasiados intentos. Intenta de nuevo en ${mins} min.` });
  }
  req.loginFailed = () => {
    const cur = attempts.get(ip) && attempts.get(ip).first > now - WINDOW_MS ? attempts.get(ip) : { first: now, fails: 0, lockedUntil: 0 };
    cur.fails += 1;
    if (cur.fails >= MAX_FAILS) cur.lockedUntil = now + WINDOW_MS;
    attempts.set(ip, cur);
  };
  req.loginOk = () => attempts.delete(ip);
  if (attempts.size > 5000) attempts.clear();
  next();
}

module.exports = { serverSupabaseKey, corsOptions, securityHeaders, loginGuard };
