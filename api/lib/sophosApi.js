// api/lib/sophosApi.js
// Cliente mínimo de la API de Sophos Fusion (antes Sophos Central) para validar
// las tareas de los laboratorios en la consola trial de cada participante.
//
// Flujo oficial (developer.sophos.com):
//   1. POST https://id.sophos.com/api/v2/oauth2/token  (client_credentials, scope=token)
//   2. GET  https://api.central.sophos.com/whoami/v1    → id (tenant), idType, apiHosts.dataRegion
//   3. GET  <dataRegion>/...  con Authorization: Bearer + X-Tenant-ID
//
// Seguridad:
//   - La credencial (client id + secret) se guarda cifrada con AES-256-GCM.
//     La clave sale de SOPHOS_CRED_KEY o, si no existe, se deriva de JWT_SECRET (HKDF).
//   - El cifrado va ligado (AAD) al laboratorio y al participante: copiar la fila de otro
//     participante no sirve, porque no se puede descifrar.
//   - El host regional también va dentro del cifrado y se valida contra *.central.sophos.com
//     antes de cada llamada, para no enviar nunca el token a otro sitio.
//   - Nunca se registra el secreto en logs.

const crypto = require('crypto');

const TOKEN_URL = 'https://id.sophos.com/api/v2/oauth2/token';
const WHOAMI_URL = 'https://api.central.sophos.com/whoami/v1';
const REGION_RE = /^https:\/\/api-[a-z0-9-]+\.central\.sophos\.com$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 15000;

class SophosError extends Error {
  constructor(code, message, status) { super(message || code); this.code = code; this.status = status; }
}

// ───────────────────────── Cifrado de la credencial ─────────────────────────
function credKey() {
  const base = process.env.SOPHOS_CRED_KEY || process.env.JWT_SECRET;
  if (!base) throw new SophosError('cred_key_missing', 'Falta SOPHOS_CRED_KEY o JWT_SECRET en el servidor');
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(base), Buffer.from('labsdomo-sophos'), Buffer.from('cred-v1'), 32));
}

function encryptCred(obj, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', credKey(), iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return 'v1.' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

function decryptCred(blob, aad) {
  if (typeof blob !== 'string' || !blob.startsWith('v1.')) throw new SophosError('cred_corrupt');
  const raw = Buffer.from(blob.slice(3), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', credKey(), raw.subarray(0, 12));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(raw.subarray(12, 28));
  try {
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
  } catch (_) {
    throw new SophosError('cred_corrupt', 'No se pudo descifrar la credencial');
  }
}

// ───────────────────────── HTTP ─────────────────────────
async function http(url, opts = {}) {
  let res;
  try {
    res = await fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw new SophosError('sophos_unreachable', 'No se pudo contactar la API de Sophos: ' + (e.name === 'TimeoutError' ? 'tiempo agotado' : e.message));
  }
  let body = null;
  const text = await res.text();
  try { body = text ? JSON.parse(text) : null; } catch (_) { body = { raw: text.slice(0, 300) }; }
  return { status: res.status, body };
}

// Caché de tokens en memoria (las instancias de Fluid Compute se reutilizan).
const tokenCache = new Map(); // clientId → { token, exp }

async function getToken(clientId, clientSecret) {
  const hit = tokenCache.get(clientId);
  if (hit && hit.exp > Date.now() + 60000) return hit.token;
  const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope: 'token' });
  const { status, body } = await http(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString()
  });
  if (status !== 200 || !body || !body.access_token) {
    tokenCache.delete(clientId);
    if (status === 400 || status === 401) throw new SophosError('credential_invalid', 'Sophos rechazó el Client ID o el Client Secret (revisa que no esté vencida o borrada)', status);
    throw new SophosError('token_failed', 'Sophos no entregó el token (HTTP ' + status + ')', status);
  }
  tokenCache.set(clientId, { token: body.access_token, exp: Date.now() + (Number(body.expires_in) || 3600) * 1000 });
  return body.access_token;
}

async function whoami(token) {
  const { status, body } = await http(WHOAMI_URL, { headers: { Authorization: 'Bearer ' + token } });
  if (status !== 200 || !body) throw new SophosError('whoami_failed', 'No se pudo identificar la consola (HTTP ' + status + ')', status);
  return body;
}

// Valida una credencial nueva y devuelve los datos de la consola.
async function connect(clientId, clientSecret) {
  clientId = String(clientId || '').trim();
  clientSecret = String(clientSecret || '').trim();
  if (!UUID_RE.test(clientId)) throw new SophosError('client_id_format', 'El Client ID debe tener formato UUID');
  if (clientSecret.length < 20 || clientSecret.length > 400 || /\s/.test(clientSecret)) throw new SophosError('client_secret_format', 'El Client Secret no tiene un formato válido');
  tokenCache.delete(clientId);
  const token = await getToken(clientId, clientSecret);
  const me = await whoami(token);
  if (me.idType !== 'tenant') throw new SophosError('not_tenant', 'La credencial debe ser de una consola de cliente (tenant), no de partner u organización');
  const dataRegion = me.apiHosts && me.apiHosts.dataRegion;
  if (!REGION_RE.test(dataRegion || '') || !UUID_RE.test(me.id || '')) throw new SophosError('whoami_unexpected', 'Respuesta inesperada de whoami');
  return { clientId, clientSecret, tenantId: me.id, dataRegion };
}

// Sesión de lectura sobre la consola de un participante.
function session(cred) {
  if (!REGION_RE.test(cred.dataRegion || '') || !UUID_RE.test(cred.tenantId || '')) throw new SophosError('cred_corrupt');
  async function get(path, params) {
    const token = await getToken(cred.clientId, cred.clientSecret);
    const qs = params ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)).toString() : '';
    const { status, body } = await http(cred.dataRegion + path + qs, {
      headers: { Authorization: 'Bearer ' + token, 'X-Tenant-ID': cred.tenantId, Accept: 'application/json' }
    });
    if (status === 401) { tokenCache.delete(cred.clientId); throw new SophosError('credential_invalid', 'La credencial de API ya no es válida', 401); }
    if (status === 403) throw new SophosError('forbidden_role', 'La credencial no tiene permiso para leer ' + path.split('?')[0], 403);
    if (status >= 400) throw new SophosError('api_error', 'Sophos respondió HTTP ' + status + ' en ' + path, status);
    return body || {};
  }
  // Paginación por número de página (common, policies) o por clave (endpoints, alerts).
  async function all(path, params = {}, maxPages = 10) {
    const items = [];
    let page = 1, key = null;
    for (let i = 0; i < maxPages; i++) {
      const p = { ...params };
      if (key) p.pageFromKey = key; else if (i > 0) p.page = page;
      const body = await get(path, p);
      items.push(...(body.items || []));
      const pg = body.pages || {};
      if (pg.nextKey) { key = pg.nextKey; continue; }
      if (pg.current && pg.total && pg.current < pg.total) { page = pg.current + 1; continue; }
      if (!key && pg.current && !pg.total && (body.items || []).length >= (pg.size || Infinity)) { page = pg.current + 1; continue; }
      break;
    }
    return items;
  }
  return { get, all, tenantId: cred.tenantId, dataRegion: cred.dataRegion };
}

module.exports = { SophosError, connect, session, encryptCred, decryptCred, REGION_RE };
