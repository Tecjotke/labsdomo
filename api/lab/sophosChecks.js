// api/lab/sophosChecks.js
// Evalúa las tareas de una misión contra la consola Sophos Fusion del participante.
// Cada misión trae en <prefix>_challenges.api_checks una lista de comprobaciones:
//   { "id": "g-it", "label": "Grupo Grupo-IT con al menos un usuario", "type": "group_exists",
//     "params": { "name": "Grupo-IT", "minMembers": 1 } }
// Solo se hacen lecturas (GET). Los datos se piden una vez por validación y se reutilizan.

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

// Valores por defecto documentados en "All Policy Settings" (developer.sophos.com),
// para cuando la API no devuelve una clave porque quedó en su valor por defecto.
const SETTING_DEFAULTS = {
  'endpoint.threat-protection.malware-protection.deep-learning.enabled': true,
  'endpoint.threat-protection.malware-protection.live-protection.enabled': true,
  'endpoint.threat-protection.malware-protection.on-access.enabled': true,
  'endpoint.threat-protection.malware-protection.web-scanning.enabled': true,
  'endpoint.threat-protection.malware-protection.amsi-protection.enabled': true,
  'endpoint.threat-protection.exploit-mitigation.cryptoguard.enabled': true,
  'endpoint.threat-protection.exploit-mitigation.mbr-protection.enabled': true,
  'endpoint.threat-protection.heartbeat-protection.enabled': true,
  'endpoint.threat-protection.network-protection.self-isolation.enabled': false,
  'endpoint.application-control.controlled-applications': [],
  'endpoint.application-control.controlled-categories': [],
  'endpoint.application-control.detection.on-access.enabled': true,
  'endpoint.application-control.detection.on-access.monitor': true,
  'endpoint.peripheral-control.enabled': false,
  'endpoint.peripheral-control.monitor': false,
  'endpoint.peripheral-control.actions.removable-storage': 'allowed',
  'endpoint.peripheral-control.actions.bluetooth': 'allowed',
  'endpoint.peripheral-control.exemptions': []
};

function createContext(api, opts = {}) {
  const memo = {};
  const once = (k, fn) => (memo[k] = memo[k] || fn());
  const sinceMs = opts.sinceMs || (Date.now() - 23 * 3600 * 1000);

  return {
    policies: () => once('policies', () => api.all('/endpoint/v1/policies', { pageSize: 200, pageTotal: true })),
    endpoints: () => once('endpoints', () => api.all('/endpoint/v1/endpoints', { pageSize: 500 })),
    users: () => once('users', () => api.all('/common/v1/directory/users', { pageSize: 100, pageTotal: true })),
    groups: () => once('groups', () => api.all('/common/v1/directory/user-groups', { pageSize: 100, pageTotal: true })),
    roles: () => once('roles', () => api.get('/common/v1/roles').then(b => b.items || [])),
    admins: () => once('admins', () => api.all('/common/v1/admins', { pageSize: 100, pageTotal: true })),
    localSites: () => once('localSites', () => api.all('/endpoint/v1/settings/web-control/local-sites', { pageSize: 100, pageTotal: true })),
    // Eventos y alertas desde que empezó el laboratorio (la API SIEM acepta hasta 24 h atrás).
    events: () => once('events', async () => {
      const out = [];
      const fromSec = Math.floor(Math.max(sinceMs, Date.now() - 23.5 * 3600 * 1000) / 1000);
      try {
        let cursor = null;
        for (let i = 0; i < 5; i++) {
          const b = await api.get('/siem/v1/events', cursor ? { cursor, limit: 1000 } : { from_date: fromSec, limit: 1000 });
          for (const e of b.items || []) out.push({ src: 'event', group: e.group || null, type: e.type || null, text: [e.type, e.name, e.threat].filter(Boolean).join(' · '), when: e.when || e.created_at });
          if (!b.has_more || !b.next_cursor) break;
          cursor = b.next_cursor;
        }
      } catch (e) { if (e.code === 'credential_invalid') throw e; out.siemError = e.message; }
      try {
        const items = await api.all('/common/v1/alerts', { pageSize: 100, from: new Date(sinceMs).toISOString() }, 5);
        // La categoría de la alerta (applicationControl) equivale al grupo del evento (APPLICATION_CONTROL)
        for (const a of items) out.push({ src: 'alert', group: a.category ? a.category.replace(/([A-Z])/g, '_$1').toUpperCase() : null, type: a.type || null, text: [a.category, a.type, a.description].filter(Boolean).join(' · '), when: a.raisedAt });
      } catch (e) { if (e.code === 'credential_invalid') throw e; out.alertError = e.message; }
      return out.filter(x => !x.when || new Date(x.when).getTime() >= sinceMs - 5 * 60000);
    })
  };
}

async function findPolicy(ctx, policyType, name) {
  const list = await ctx.policies();
  const wanted = norm(name);
  return list.find(p => p.type === policyType && norm(p.name) === wanted) || null;
}

function settingValue(policy, key) {
  const s = policy && policy.settings && policy.settings[key];
  if (s && Object.prototype.hasOwnProperty.call(s, 'value')) return s.value;
  return SETTING_DEFAULTS[key];
}

function matchSetting(value, rule) {
  if (Object.prototype.hasOwnProperty.call(rule, 'equals')) return value === rule.equals;
  if (rule.in) return rule.in.includes(value);
  if (rule.containsRegex) {
    const re = new RegExp(rule.containsRegex, 'i');
    return Array.isArray(value) ? value.some(v => re.test(typeof v === 'string' ? v : JSON.stringify(v))) : re.test(String(value || ''));
  }
  if (rule.nonEmpty) return Array.isArray(value) ? value.length > 0 : !!value;
  return false;
}

function isAssigned(p) {
  const a = p && p.appliesTo;
  if (!a) return false;
  return ['endpoints', 'endpointGroups', 'users', 'userGroups'].some(k => Array.isArray(a[k]) && a[k].length > 0);
}

const CHECKS = {
  async connected() { return { ok: true, detail: 'Consola conectada' }; },

  async admins_min(ctx, p) {
    const n = (await ctx.admins()).length;
    return { ok: n >= (p.min || 1), detail: n + ' administrador(es)' };
  },

  async users_min(ctx, p) {
    let list = await ctx.users();
    if (p.source) list = list.filter(u => u.source && u.source.type === p.source);
    return { ok: list.length >= p.min, detail: list.length + ' usuario(s) creados' + (p.source === 'custom' ? ' manualmente' : '') };
  },

  async group_exists(ctx, p) {
    const g = (await ctx.groups()).find(x => norm(x.name) === norm(p.name) || norm(x.displayName) === norm(p.name));
    if (!g) return { ok: false, detail: 'No existe el grupo ' + p.name };
    const members = (g.users && (g.users.total ?? g.users.itemsCount ?? (g.users.items || []).length)) || 0;
    const ok = members >= (p.minMembers || 0);
    return { ok, detail: 'Grupo ' + g.name + ' con ' + members + ' usuario(s)' };
  },

  async role_exists(ctx, p) {
    const r = (await ctx.roles()).find(x => norm(x.name) === norm(p.name));
    if (!r) return { ok: false, detail: 'No existe el rol ' + p.name };
    if (p.custom && r.type !== 'custom') return { ok: false, detail: p.name + ' existe pero no es un rol personalizado' };
    return { ok: true, detail: 'Rol ' + r.name + ' (' + (r.permissionSets || []).length + ' permisos)' };
  },

  async role_assigned(ctx, p) {
    const r = (await ctx.roles()).find(x => norm(x.name) === norm(p.name));
    if (!r) return { ok: false, detail: 'Primero crea el rol ' + p.name };
    const admins = (await ctx.admins()).filter(a => (a.roleAssignments || []).some(ra => ra.roleId === r.id));
    return { ok: admins.length > 0, detail: admins.length ? 'Asignado a ' + admins.map(a => a.profile && a.profile.name).filter(Boolean).join(', ') : 'Ningún administrador tiene el rol ' + r.name };
  },

  async endpoints_min(ctx, p) {
    let list = await ctx.endpoints();
    if (p.type) list = list.filter(e => e.type === p.type);
    return { ok: list.length >= (p.min || 1), detail: list.length + ' dispositivo(s) registrados' };
  },

  async endpoint_health(ctx, p) {
    const list = await ctx.endpoints();
    if (!list.length) return { ok: false, detail: 'No hay dispositivos registrados' };
    const good = list.filter(e => e.health && e.health.overall === 'good');
    if (p.all) {
      const bad = list.filter(e => !(e.health && e.health.overall === 'good'));
      return { ok: bad.length === 0, detail: bad.length ? 'Sin salud verde: ' + bad.map(e => e.hostname).join(', ') : 'Todos en verde (' + list.length + ')' };
    }
    return { ok: good.length > 0, detail: good.length ? 'En verde: ' + good.map(e => e.hostname).join(', ') : 'Ningún dispositivo en verde todavía' };
  },

  async tamper_enabled(ctx) {
    const list = await ctx.endpoints();
    if (!list.length) return { ok: false, detail: 'No hay dispositivos registrados' };
    const off = list.filter(e => e.tamperProtectionSupported !== false && e.tamperProtectionEnabled !== true);
    return { ok: off.length === 0, detail: off.length ? 'Sin Tamper Protection: ' + off.map(e => e.hostname).join(', ') : 'Tamper Protection activo en ' + list.length + ' dispositivo(s)' };
  },

  async policy_exists(ctx, p) {
    const pol = await findPolicy(ctx, p.policyType, p.name);
    if (!pol) return { ok: false, detail: 'No existe la política ' + p.name };
    return { ok: pol.enabled !== false, detail: pol.enabled === false ? 'La política ' + pol.name + ' está desactivada' : 'Política ' + pol.name + ' creada y activa' };
  },

  async policies_exist(ctx, p) {
    const missing = [];
    for (const it of p.items) {
      const pol = await findPolicy(ctx, it.policyType, it.name);
      if (!pol || pol.enabled === false || !isAssigned(pol)) missing.push(it.name);
    }
    return { ok: missing.length === 0, detail: missing.length ? 'Falta crear, activar o asignar: ' + missing.join(', ') : 'Las ' + p.items.length + ' políticas del laboratorio están activas y asignadas' };
  },

  async policy_assigned(ctx, p) {
    const pol = await findPolicy(ctx, p.policyType, p.name);
    if (!pol) return { ok: false, detail: 'Primero crea la política ' + p.name };
    return { ok: isAssigned(pol), detail: isAssigned(pol) ? 'Asignada a dispositivos, usuarios o grupos' : 'La política no está asignada a nada' };
  },

  async policy_settings(ctx, p) {
    const pol = await findPolicy(ctx, p.policyType, p.name);
    if (!pol) return { ok: false, detail: 'Primero crea la política ' + p.name };
    const fails = (p.settings || []).filter(s => !matchSetting(settingValue(pol, s.key), s)).map(s => s.label || s.key.split('.').slice(-2).join('.'));
    return { ok: fails.length === 0, detail: fails.length ? 'Falta configurar: ' + fails.join(', ') : 'Configuración correcta' };
  },

  async local_site(ctx, p) {
    const list = await ctx.localSites();
    const site = list.find(s => norm(s.url).includes(norm(p.urlContains)));
    return { ok: !!site, detail: site ? 'Sitio ' + site.url + ' agregado' : 'No hay un sitio local con ' + p.urlContains };
  },

  // Coincide por el grupo oficial del evento (campo group de la API SIEM o categoría de la alerta)
  // y, opcionalmente, por texto en el tipo o la descripción.
  async events_match(ctx, p) {
    const ev = await ctx.events();
    const groups = (p.groups || []).map(g => String(g).toUpperCase());
    const inc = (p.patterns || []).map(x => new RegExp(x, 'i'));
    const exc = (p.exclude || []).map(x => new RegExp(x, 'i'));
    const hits = ev.filter(e =>
      (!groups.length || groups.includes(String(e.group || '').toUpperCase())) &&
      (!inc.length || inc.some(r => r.test(e.text))) &&
      !exc.some(r => r.test(e.text)));
    const min = p.min || 1;
    if (hits.length >= min) return { ok: true, detail: hits.length + ' evento(s): ' + hits[0].text.slice(0, 120) };
    const why = ev.siemError ? ' (eventos: ' + ev.siemError + ')' : '';
    return { ok: false, detail: 'Aún no aparece el evento en la consola' + why };
  }
};

// Ejecuta todas las comprobaciones de una misión. Nunca lanza por un fallo de una
// comprobación individual, salvo si la credencial dejó de ser válida.
async function runChecks(api, checks, opts) {
  const ctx = createContext(api, opts);
  const results = [];
  for (const c of checks || []) {
    const fn = CHECKS[c.type];
    if (!fn) { results.push({ id: c.id, label: c.label, ok: false, detail: 'Comprobación desconocida: ' + c.type }); continue; }
    try {
      const r = await fn(ctx, c.params || {});
      results.push({ id: c.id, label: c.label, ok: !!r.ok, detail: r.detail || '' });
    } catch (e) {
      if (e.code === 'credential_invalid') throw e;
      results.push({ id: c.id, label: c.label, ok: false, detail: e.code === 'forbidden_role' ? 'La credencial no tiene permiso para leer esto (usa el rol Service Principal Read-Only)' : (e.message || 'Error') });
    }
  }
  return { ok: results.length > 0 && results.every(r => r.ok), checks: results, checked_at: new Date().toISOString() };
}

// Diagnóstico para el instructor: eventos y alertas recientes de la consola.
async function listEvents(api, opts) {
  const ev = await createContext(api, opts).events();
  return { items: ev.map(e => ({ src: e.src, group: e.group, type: e.type, text: e.text.slice(0, 200), when: e.when })), siemError: ev.siemError || null, alertError: ev.alertError || null };
}

module.exports = { runChecks, listEvents, CHECK_TYPES: Object.keys(CHECKS) };
