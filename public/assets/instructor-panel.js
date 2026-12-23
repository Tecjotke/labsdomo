/*
 * instructor-panel.js — Vistas extra del panel del instructor (Endpoint y Firewall CTF)
 *   · Participantes: quién está inscrito, puntaje, paso actual, avance y estado
 *   · Ranking en vivo: tablero tipo Kahoot para proyectar en la sala
 *
 * Cada instructor.html define antes de cargar este archivo:
 *   window.LAB_PANEL = { api: '/api/endpoint', lab: 'Endpoint', getToken: () => STATE.token, onAuthError: logout }
 */
(function () {
  const CFG = window.LAB_PANEL;
  if (!CFG) return;

  const P = {
    view: 'evidence',
    participants: [],
    challenges: [],
    evidenceByPid: {},
    search: '',
    sort: 'score',
    timer: null,
    prevRanks: {},
    prevScores: {}
  };

  // ───────────────────────── estilos ─────────────────────────
  const css = `
  .view-tabs{display:flex;gap:8px;padding-top:24px;flex-wrap:wrap}
  .view-tab{padding:10px 18px;background:var(--bg-1);border:1px solid var(--border-default);color:var(--fg-2);border-radius:10px;cursor:pointer;font-size:.9rem;font-weight:600;display:inline-flex;align-items:center;gap:8px;font-family:var(--font-display)}
  .view-tab.active{background:var(--bg-3);color:var(--fg-1);border-color:var(--accent);box-shadow:inset 0 -2px 0 var(--accent)}
  .view-tab .count{font-size:.72rem;background:var(--bg-2);padding:1px 7px;border-radius:5px;font-family:var(--font-mono)}
  .vt-spacer{flex:1}
  .vt-limit{font-family:var(--font-mono);font-size:.74rem;color:var(--fg-3);align-self:center}
  .stop-all{background:var(--danger-bg);border:1px solid var(--danger);color:var(--danger);padding:10px 16px;border-radius:10px;cursor:pointer;font-size:.86rem;font-weight:700;display:inline-flex;align-items:center;gap:8px;font-family:var(--font-display)}
  .stop-all:hover{background:var(--danger);color:#fff}
  .stop-all:disabled{opacity:.5;cursor:not-allowed}
  .pp-badge.stopped{color:#C490F5;border-color:#C490F5;background:rgba(196,144,245,.12)}
  .pp-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:20px 0 14px}
  .pp-search{flex:1;min-width:220px;padding:10px 13px;background:var(--bg-inset);border:1px solid var(--border-default);color:var(--fg-1);border-radius:9px;font-size:.9rem;outline:none}
  .pp-search:focus{border-color:var(--accent)}
  .pp-select{padding:9px 12px;background:var(--bg-2);border:1px solid var(--border-default);color:var(--fg-1);border-radius:9px;font-size:.85rem}
  .pp-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px}
  .pp-kpi{background:var(--bg-1);border:1px solid var(--border-default);border-radius:12px;padding:14px 16px}
  .pp-kpi .v{font-family:var(--font-display);font-size:1.7rem;font-weight:700;font-variant-numeric:tabular-nums}
  .pp-kpi .l{font-size:.74rem;color:var(--fg-3);text-transform:uppercase;letter-spacing:.5px;margin-top:2px}
  .pp-table-wrap{background:var(--bg-1);border:1px solid var(--border-default);border-radius:12px;overflow:auto;margin-bottom:60px}
  .pp-table{width:100%;border-collapse:collapse;font-size:.86rem;min-width:960px}
  .pp-table th{position:sticky;top:0;background:var(--bg-2);color:var(--fg-3);font-size:.7rem;text-transform:uppercase;letter-spacing:.5px;text-align:left;padding:11px 14px;font-weight:600;border-bottom:1px solid var(--border-default)}
  .pp-table td{padding:12px 14px;border-bottom:1px solid var(--border-subtle);vertical-align:middle}
  .pp-table tr:last-child td{border-bottom:none}
  .pp-table tr.abandoned td{opacity:.5}
  .pp-rank{font-family:var(--font-mono);color:var(--fg-3);width:44px}
  .pp-name{font-weight:600}
  .pp-sub{font-size:.74rem;color:var(--fg-3);margin-top:2px}
  .pp-code{font-family:var(--font-mono);font-size:.72rem;color:var(--fg-3)}
  .pp-score{font-family:var(--font-display);font-weight:700;font-size:1.1rem;color:var(--accent);font-variant-numeric:tabular-nums}
  .pp-step{display:flex;flex-direction:column;gap:2px}
  .pp-step .code{font-family:var(--font-mono);font-size:.72rem;color:var(--sophos-teal)}
  .pp-progress{display:flex;align-items:center;gap:8px;min-width:150px}
  .pp-bar{flex:1;height:7px;background:var(--bg-inset);border-radius:99px;overflow:hidden}
  .pp-bar span{display:block;height:100%;background:linear-gradient(90deg,var(--sophos-teal),var(--accent));border-radius:99px;transition:width .5s}
  .pp-pct{font-family:var(--font-mono);font-size:.74rem;color:var(--fg-2);width:52px;text-align:right}
  .pp-badge{display:inline-block;font-size:.66rem;font-weight:700;letter-spacing:.4px;text-transform:uppercase;padding:3px 8px;border-radius:99px;border:1px solid}
  .pp-badge.active{color:var(--success);border-color:var(--success);background:var(--success-bg)}
  .pp-badge.finished{color:var(--accent);border-color:var(--accent);background:var(--accent-bg)}
  .pp-badge.registered{color:var(--fg-2);border-color:var(--border-strong);background:var(--bg-2)}
  .pp-badge.abandoned{color:var(--danger);border-color:var(--danger);background:var(--danger-bg)}
  .pp-badge.idle{color:var(--warn);border-color:var(--warn);background:var(--warn-bg)}
  .pp-pend{font-family:var(--font-mono);font-size:.74rem;color:var(--warn)}
  .pp-act{background:transparent;border:1px solid var(--border-default);color:var(--fg-2);padding:5px 10px;border-radius:7px;cursor:pointer;font-size:.74rem;white-space:nowrap}
  .pp-act:hover{border-color:var(--fg-2);color:var(--fg-1)}
  .pp-empty{padding:60px 20px;text-align:center;color:var(--fg-3)}

  /* ── Ranking tipo Kahoot ── */
  .kh-stage{position:relative;background:linear-gradient(160deg,#1B0E3D 0%,#0A0E1A 55%,#06211F 100%);border:1px solid var(--border-default);border-radius:18px;padding:28px 28px 34px;margin:20px 0 60px;overflow:hidden;min-height:70vh}
  .kh-stage:fullscreen{border-radius:0;margin:0;padding:3vh 4vw;min-height:100vh;display:flex;flex-direction:column}
  .kh-stage::before{content:'';position:absolute;inset:0;background-image:radial-gradient(circle at 1px 1px,rgba(255,255,255,.06) 1px,transparent 0);background-size:26px 26px;pointer-events:none}
  .kh-head{position:relative;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:22px}
  .kh-title{font-family:var(--font-display);font-weight:700;font-size:clamp(1.4rem,2.6vw,2.6rem);letter-spacing:-.5px}
  .kh-title small{display:block;font-size:.4em;font-weight:500;color:var(--fg-2);letter-spacing:2px;text-transform:uppercase;margin-bottom:4px}
  .kh-brand{display:flex;align-items:center;gap:16px}
  .kh-brand img.dp{height:72px;width:auto;object-fit:contain}
  .kh-brand img.so{height:22px;width:auto}
  .kh-brand .sep{width:1px;height:44px;background:rgba(255,255,255,.2)}
  .kh-controls{position:relative;display:flex;gap:8px}
  .kh-btn{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);color:#fff;padding:8px 14px;border-radius:10px;cursor:pointer;font-size:.82rem;display:inline-flex;align-items:center;gap:6px;font-weight:600}
  .kh-btn:hover{background:rgba(255,255,255,.16)}
  .kh-podium{position:relative;display:grid;grid-template-columns:1fr 1.15fr 1fr;align-items:end;gap:18px;max-width:980px;margin:0 auto 30px}
  .kh-pod{display:flex;flex-direction:column;align-items:center;text-align:center}
  .kh-pod .medal{font-size:clamp(2rem,3.6vw,3.4rem);line-height:1;margin-bottom:8px;filter:drop-shadow(0 6px 14px rgba(0,0,0,.4))}
  .kh-pod .nm{font-family:var(--font-display);font-weight:700;font-size:clamp(1rem,1.7vw,1.6rem);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .kh-pod .co{font-size:clamp(.72rem,1vw,.95rem);color:rgba(255,255,255,.7);margin-top:2px}
  .kh-pod .pts{font-family:var(--font-display);font-weight:700;font-size:clamp(1.2rem,2.2vw,2.2rem);margin-top:8px;font-variant-numeric:tabular-nums}
  .kh-pod .block{width:100%;margin-top:12px;border-radius:14px 14px 6px 6px;display:grid;place-items:center;font-family:var(--font-display);font-weight:700;font-size:clamp(2rem,4vw,4rem);color:rgba(255,255,255,.95);box-shadow:inset 0 -8px 0 rgba(0,0,0,.2),0 14px 30px rgba(0,0,0,.35);transform-origin:bottom;animation:kh-rise .7s cubic-bezier(.2,.9,.3,1.2) both}
  .kh-pod.p1 .block{height:clamp(120px,20vh,210px);background:linear-gradient(180deg,#B0E53C,#6E9F12)}
  .kh-pod.p2 .block{height:clamp(90px,15vh,160px);background:linear-gradient(180deg,#00B5B8,#007E80);animation-delay:.15s}
  .kh-pod.p3 .block{height:clamp(70px,11vh,120px);background:linear-gradient(180deg,#7B5CFF,#4B2FCC);animation-delay:.3s}
  .kh-pod.empty .nm{color:rgba(255,255,255,.35)}
  @keyframes kh-rise{from{transform:scaleY(0)}to{transform:scaleY(1)}}
  .kh-list{position:relative;max-width:1100px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
  .kh-row{display:grid;grid-template-columns:64px 1fr auto;align-items:center;gap:14px;padding:12px 18px;border-radius:12px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1);transition:transform .6s cubic-bezier(.2,.8,.2,1),background .3s;will-change:transform}
  .kh-row .pos{font-family:var(--font-display);font-weight:700;font-size:clamp(1.1rem,1.8vw,1.7rem);text-align:center;border-radius:10px;padding:6px 0;color:#fff}
  .kh-row:nth-child(4n+1) .pos{background:#E21B3C}.kh-row:nth-child(4n+2) .pos{background:#1368CE}
  .kh-row:nth-child(4n+3) .pos{background:#D89E00}.kh-row:nth-child(4n+4) .pos{background:#26890C}
  .kh-row .who{min-width:0}
  .kh-row .who .nm{font-family:var(--font-display);font-weight:600;font-size:clamp(1rem,1.5vw,1.4rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .kh-row .who .meta{font-size:clamp(.7rem,.9vw,.85rem);color:rgba(255,255,255,.65);margin-top:2px}
  .kh-row .who .bar{height:6px;border-radius:99px;background:rgba(255,255,255,.1);margin-top:8px;overflow:hidden}
  .kh-row .who .bar span{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#00B5B8,#B0E53C);transition:width .8s cubic-bezier(.2,.8,.2,1)}
  .kh-row .sc{font-family:var(--font-display);font-weight:700;font-size:clamp(1.2rem,2vw,2rem);font-variant-numeric:tabular-nums;text-align:right;min-width:110px}
  .kh-row .delta{display:block;font-size:.5em;font-weight:600;color:#B0E53C;letter-spacing:.5px}
  .kh-row.up{background:rgba(176,229,60,.16);border-color:rgba(176,229,60,.5)}
  .kh-row .mv{font-size:.8rem;margin-left:6px}
  .kh-empty{position:relative;text-align:center;padding:80px 20px;color:rgba(255,255,255,.6);font-size:1.1rem}
  .kh-foot{position:relative;text-align:center;margin-top:22px;font-size:.78rem;color:rgba(255,255,255,.5);font-family:var(--font-mono)}
  @media (prefers-reduced-motion: reduce){.kh-row,.kh-pod .block,.kh-row .who .bar span{transition:none;animation:none}}
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // ───────────────────────── estructura ─────────────────────────
  const main = document.querySelector('#appShell main');
  const evTabs = main.querySelector('.tabs');
  const evGrid = document.getElementById('evGrid');

  const viewTabs = document.createElement('div');
  viewTabs.className = 'view-tabs';
  viewTabs.innerHTML = `
    <button class="view-tab active" data-view="evidence"><i data-lucide="image" style="width:15px;height:15px"></i> Evidencias</button>
    <button class="view-tab" data-view="people"><i data-lucide="users" style="width:15px;height:15px"></i> Participantes <span class="count" id="ppCount">0</span></button>
    <button class="view-tab" data-view="ranking"><i data-lucide="trophy" style="width:15px;height:15px"></i> Ranking en vivo</button>
    <span class="vt-spacer"></span>
    <span class="vt-limit" id="vtLimit">Límite: 2 h por participante</span>
    <button class="stop-all" id="stopAll" type="button"><i data-lucide="octagon-x" style="width:15px;height:15px"></i> Finalizar a quienes no terminaron</button>`;
  main.insertBefore(viewTabs, evTabs);

  const people = document.createElement('section');
  people.id = 'ppView';
  people.style.display = 'none';
  people.innerHTML = `
    <div class="pp-toolbar">
      <input class="pp-search" id="ppSearch" type="search" placeholder="Buscar por nombre, correo, empresa o código…">
      <select class="pp-select" id="ppSort">
        <option value="score">Ordenar: puntaje</option>
        <option value="progress">Ordenar: avance</option>
        <option value="activity">Ordenar: última actividad</option>
        <option value="name">Ordenar: nombre</option>
      </select>
      <button class="refresh-btn" id="ppExport"><i data-lucide="download" style="width:14px;height:14px"></i> Exportar CSV</button>
      <button class="refresh-btn" id="ppRefresh"><i data-lucide="refresh-cw" style="width:14px;height:14px"></i> Actualizar</button>
    </div>
    <div class="pp-summary" id="ppSummary"></div>
    <div class="pp-table-wrap"><div id="ppTable"><div class="loading">Cargando participantes…</div></div></div>`;
  main.appendChild(people);

  const ranking = document.createElement('section');
  ranking.id = 'khView';
  ranking.style.display = 'none';
  ranking.innerHTML = `
    <div class="kh-stage" id="khStage">
      <div class="kh-head">
        <div class="kh-title"><small>${esc(CFG.lab)} CTF · Ranking en vivo</small>¿Quién lidera la caza?</div>
        <div class="kh-brand">
          <img class="dp" src="/assets/brand/domotes-logo.png" alt="Domotes · Mayorista de tecnología">
          <span class="sep"></span>
          <img class="so" src="${esc(CFG.sophosLogo || '')}" alt="Sophos">
        </div>
        <div class="kh-controls">
          <button class="kh-btn" id="khFull"><i data-lucide="maximize" style="width:14px;height:14px"></i> Proyectar</button>
        </div>
      </div>
      <div class="kh-podium" id="khPodium"></div>
      <div class="kh-list" id="khList"></div>
      <div class="kh-foot" id="khFoot"></div>
    </div>`;
  main.appendChild(ranking);

  document.getElementById('stopAll').addEventListener('click', stopAll);
  viewTabs.addEventListener('click', e => {
    const b = e.target.closest('.view-tab');
    if (b) setView(b.dataset.view);
  });
  document.getElementById('ppSearch').addEventListener('input', e => { P.search = e.target.value.toLowerCase(); renderPeople(); });
  document.getElementById('ppSort').addEventListener('change', e => { P.sort = e.target.value; renderPeople(); });
  document.getElementById('ppRefresh').addEventListener('click', () => loadData());
  document.getElementById('ppExport').addEventListener('click', exportCsv);
  document.getElementById('khFull').addEventListener('click', () => {
    const st = document.getElementById('khStage');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (st.requestFullscreen) st.requestFullscreen();
  });
  if (window.lucide) lucide.createIcons();

  function setView(v) {
    P.view = v;
    viewTabs.querySelectorAll('.view-tab').forEach(t => t.classList.toggle('active', t.dataset.view === v));
    evTabs.style.display = v === 'evidence' ? '' : 'none';
    evGrid.style.display = v === 'evidence' ? '' : 'none';
    people.style.display = v === 'people' ? '' : 'none';
    ranking.style.display = v === 'ranking' ? '' : 'none';
    if (P.timer) clearInterval(P.timer);
    if (v !== 'evidence') {
      loadData();
      P.timer = setInterval(loadData, v === 'ranking' ? 5000 : 10000);
    }
  }

  // ───────────────────────── datos ─────────────────────────
  async function api(path) {
    const res = await fetch(CFG.api + path, { headers: { Authorization: 'Bearer ' + CFG.getToken() } });
    if (res.status === 401) { if (CFG.onAuthError) CFG.onAuthError(); throw new Error('Sesión expirada'); }
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Error');
    return data;
  }

  async function loadData() {
    try {
      const [live, ch, ev] = await Promise.all([
        api('/instructor/live'),
        P.challenges.length ? Promise.resolve({ challenges: P.challenges }) : fetch(CFG.api + '/challenges').then(r => r.json()),
        api('/instructor/evidence/queue?status=pending_review&limit=200')
      ]);
      P.participants = live.participants || [];
      if (live.time_limit_minutes) {
        P.timeLimit = live.time_limit_minutes;
        const h = Math.round(live.time_limit_minutes / 60 * 10) / 10;
        const act = P.participants.filter(x => x.status === 'active').length;
        document.getElementById('vtLimit').textContent = 'Límite: ' + h + ' h por participante · ' + act + ' en curso';
      }
      P.challenges = ch.challenges || [];
      // Consolas Sophos conectadas (laboratorios con validación por API)
      P.sophosByPid = null;
      if (P.challenges.some(c => c.validation_mode && c.validation_mode !== 'evidence')) {
        try {
          const sx = await api('/instructor/sophos');
          P.sophosByPid = {};
          (sx.connections || []).forEach(c => { P.sophosByPid[c.participant_id] = c; });
        } catch (_) { P.sophosByPid = {}; }
      }
      P.evidenceByPid = {};
      (ev.items || []).forEach(i => { P.evidenceByPid[i.participant_id] = (P.evidenceByPid[i.participant_id] || 0) + 1; });
      document.getElementById('ppCount').textContent = P.participants.length;
      if (P.view === 'people') renderPeople();
      if (P.view === 'ranking') renderRanking();
    } catch (e) {
      console.error('[panel]', e);
    }
  }

  function chInfo(id) {
    return P.challenges.find(c => c.id === id) || null;
  }
  function totalChallenges() { return P.challenges.length || 12; }
  function pct(p) { return Math.round((Number(p.completed_count) || 0) * 100 / totalChallenges()); }
  function isIdle(p) { return p.status === 'active' && (p.seconds_since_activity || 0) > 15 * 60; }
  function ago(sec) {
    if (sec == null) return '—';
    if (sec < 60) return 'hace ' + sec + ' s';
    if (sec < 3600) return 'hace ' + Math.floor(sec / 60) + ' min';
    if (sec < 86400) return 'hace ' + Math.floor(sec / 3600) + ' h';
    return 'hace ' + Math.floor(sec / 86400) + ' d';
  }
  function elapsed(p) {
    if (!p.lab_started_at) return '—';
    const end = p.lab_finished_at ? new Date(p.lab_finished_at) : new Date();
    const s = Math.max(0, Math.floor((end - new Date(p.lab_started_at)) / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return [h, m, x].map(n => String(n).padStart(2, '0')).join(':');
  }
  function remaining(p) {
    if (p.status !== 'active' || !p.lab_started_at || !P.timeLimit) return '';
    const left = Math.max(0, Math.floor((new Date(p.lab_started_at).getTime() + P.timeLimit * 60000 - Date.now()) / 1000));
    const t = [Math.floor(left / 3600), Math.floor((left % 3600) / 60)].map(n => String(n).padStart(2, '0')).join(':');
    return `<div class="pp-sub" style="color:${left <= 900 ? 'var(--warn)' : 'var(--fg-3)'}">quedan ${t}</div>`;
  }
  function statusLabel(p) {
    if (isIdle(p)) return ['idle', 'Inactivo'];
    return ({ active: ['active', 'En curso'], finished: ['finished', 'Terminó'], registered: ['registered', 'Inscrito'], abandoned: ['abandoned', 'Retirado'], stopped: ['stopped', 'Detenido'] })[p.status] || ['registered', p.status];
  }
  function stepCell(p) {
    if (p.status === 'finished' || !p.current_challenge_id) {
      return `<div class="pp-step"><span class="code">COMPLETO</span><span>Terminó todas las misiones</span></div>`;
    }
    const c = chInfo(p.current_challenge_id);
    const code = c ? (c.is_final ? 'BOSS' : 'M' + c.code) : p.current_challenge_id;
    return `<div class="pp-step"><span class="code">${esc(code)} · Nivel ${c ? c.level : '—'}</span><span>${esc(c ? c.title : '')}</span></div>`;
  }
  function ranked(list) {
    return list.filter(p => p.status !== 'abandoned')
      .slice()
      .sort((a, b) => (b.total_score - a.total_score) || ((b.completed_count || 0) - (a.completed_count || 0)) || String(a.full_name).localeCompare(String(b.full_name)));
  }


  async function stopAll() {
    await loadData();
    const act = P.participants.filter(p => p.status === 'active');
    if (!act.length) { if (window.showToast) showToast('No hay participantes en curso', 'success'); return; }
    if (!confirm('¿Finalizar el laboratorio para ' + act.length + ' participante(s) que no han terminado?\n\nQuedarán como "Detenido": conservan su puntaje en el ranking, ya no podrán enviar evidencias y no reciben certificado.')) return;
    const btn = document.getElementById('stopAll'); btn.disabled = true;
    try {
      const res = await fetch(CFG.api + '/instructor/stop-all', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + CFG.getToken(), 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error');
      if (window.showToast) showToast(data.stopped + ' participante(s) finalizados', 'success');
      loadData();
    } catch (e) {
      if (window.showToast) showToast('Error: ' + e.message, 'error');
    } finally { btn.disabled = false; }
  }

  function consoleCell(p) {
    if (!P.sophosByPid) return '';
    const c = P.sophosByPid[p.id];
    if (!c) return `<div class="pp-sub" style="color:var(--fg-3)">Consola: ${p.status === 'finished' || p.status === 'stopped' ? 'credencial borrada' : 'sin conectar'}</div>`;
    if (c.status === 'error') return `<div class="pp-sub" style="color:var(--danger)" title="${esc(c.last_error || '')}">Consola: error de conexión</div>`;
    const last = c.last_check_at ? ' · validó ' + new Date(c.last_check_at).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }) : '';
    return `<div class="pp-sub" style="color:var(--success)" title="Región ${esc(c.region || '')}">Consola conectada${last}</div>
      <button class="pp-act sx-ev" data-pid="${p.id}" data-name="${esc(p.full_name)}" style="margin-top:4px">Ver eventos</button>`;
  }

  // Diagnóstico: eventos que la API de Sophos ve en la consola del participante
  async function showEvents(pid, name) {
    let box = document.getElementById('sxEvBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'sxEvBox';
      box.style.cssText = 'position:fixed;inset:0;background:rgba(6,9,18,.85);z-index:300;display:flex;align-items:center;justify-content:center;padding:20px';
      box.addEventListener('click', e => { if (e.target === box) box.remove(); });
      document.body.appendChild(box);
    }
    box.innerHTML = '<div style="background:var(--bg-1,#0F1628);border:1px solid var(--border-strong,#3A4A6E);border-radius:14px;max-width:900px;width:100%;max-height:85vh;overflow:auto;padding:20px"><div style="color:var(--fg-2)">Consultando la consola…</div></div>';
    const inner = box.firstChild;
    try {
      const d = await api('/instructor/sophos/' + encodeURIComponent(pid) + '/events');
      const rows = (d.items || []).map(e => `<tr><td style="padding:6px 8px;font-family:var(--font-mono);font-size:.75rem;white-space:nowrap">${esc(e.when ? new Date(e.when).toLocaleString('es-CO', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '')}</td><td style="padding:6px 8px;font-size:.75rem">${esc(e.src === 'alert' ? 'Alerta' : 'Evento')}</td><td style="padding:6px 8px;font-family:var(--font-mono);font-size:.75rem">${esc(e.group || '—')}</td><td style="padding:6px 8px;font-size:.8rem">${esc(e.text)}</td></tr>`).join('');
      inner.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="margin:0;font-family:var(--font-display)">Eventos en la consola de ${esc(name)}</h3><button class="pp-act" id="sxEvClose">Cerrar</button></div>
        <p style="color:var(--fg-3);font-size:.8rem;margin:0 0 10px">Desde el inicio del laboratorio (máximo 24 h). Las misiones de eventos buscan por la columna Grupo.</p>
        ${d.siemError ? `<p style="color:var(--danger);font-size:.8rem">Eventos SIEM: ${esc(d.siemError)}</p>` : ''}${d.alertError ? `<p style="color:var(--danger);font-size:.8rem">Alertas: ${esc(d.alertError)}</p>` : ''}
        ${rows ? `<table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left;padding:6px 8px">Cuándo</th><th style="text-align:left;padding:6px 8px">Origen</th><th style="text-align:left;padding:6px 8px">Grupo</th><th style="text-align:left;padding:6px 8px">Detalle</th></tr></thead><tbody>${rows}</tbody></table>` : '<p style="color:var(--fg-2)">La consola todavía no tiene eventos en este periodo.</p>'}`;
    } catch (e) {
      inner.innerHTML = `<p style="color:var(--danger)">No se pudieron leer los eventos: ${esc(e.message)}</p><button class="pp-act" id="sxEvClose">Cerrar</button>`;
    }
    const c = document.getElementById('sxEvClose'); if (c) c.onclick = () => box.remove();
  }

  // ───────────────────────── participantes ─────────────────────────
  function renderPeople() {
    const all = P.participants;
    const rk = ranked(all);
    const rankOf = {};
    rk.forEach((p, i) => { rankOf[p.id] = i + 1; });

    const active = all.filter(p => p.status === 'active').length;
    const finished = all.filter(p => p.status === 'finished').length;
    const avg = all.length ? Math.round(all.reduce((s, p) => s + (p.total_score || 0), 0) / all.length) : 0;
    const pend = Object.values(P.evidenceByPid).reduce((a, b) => a + b, 0);
    document.getElementById('ppSummary').innerHTML = [
      [all.length, 'Inscritos'], [active, 'En curso'], [finished, 'Terminaron'], [all.filter(p => p.status === 'stopped').length, 'Detenidos'], [avg, 'Puntaje promedio'], [pend, 'Evidencias por revisar']
    ].map(([v, l]) => `<div class="pp-kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');

    let list = all.filter(p => {
      if (!P.search) return true;
      return [p.full_name, p.email, p.company, p.city, p.participant_code].join(' ').toLowerCase().includes(P.search);
    });
    const by = {
      score: (a, b) => (rankOf[a.id] || 9999) - (rankOf[b.id] || 9999),
      progress: (a, b) => (b.completed_count || 0) - (a.completed_count || 0) || b.total_score - a.total_score,
      activity: (a, b) => (a.seconds_since_activity ?? 1e12) - (b.seconds_since_activity ?? 1e12),
      name: (a, b) => String(a.full_name).localeCompare(String(b.full_name))
    }[P.sort];
    list = list.slice().sort(by);

    if (!list.length) {
      document.getElementById('ppTable').innerHTML = `<div class="pp-empty">${all.length ? 'Nadie coincide con la búsqueda.' : 'Todavía no hay participantes inscritos.'}</div>`;
      return;
    }
    const rows = list.map(p => {
      const [cls, lbl] = statusLabel(p);
      const pc = pct(p);
      const pend = P.evidenceByPid[p.id] || 0;
      const action = p.status === 'abandoned'
        ? `<button class="pp-act" data-id="${p.id}" data-st="active">Reincorporar</button>`
        : `<button class="pp-act" data-id="${p.id}" data-st="abandoned">Retirar del ranking</button>`;
      return `<tr class="${p.status === 'abandoned' ? 'abandoned' : ''}">
        <td class="pp-rank">${rankOf[p.id] ? '#' + rankOf[p.id] : '—'}</td>
        <td><div class="pp-name">${esc(p.full_name)}</div><div class="pp-sub">${esc(p.email || '')}</div><div class="pp-code">${esc(p.participant_code || '')}</div></td>
        <td><div>${esc(p.company || '—')}</div><div class="pp-sub">${esc(p.city || '')}</div></td>
        <td class="pp-score">${p.total_score || 0}</td>
        <td>${stepCell(p)}</td>
        <td><div class="pp-progress"><div class="pp-bar"><span style="width:${pc}%"></span></div><span class="pp-pct">${p.completed_count || 0}/${totalChallenges()}</span></div>
            ${pend ? `<div class="pp-pend">${pend} evidencia${pend > 1 ? 's' : ''} por revisar</div>` : ''}</td>
        <td><span class="pp-badge ${cls}">${lbl}</span><div class="pp-sub">${ago(p.seconds_since_activity)}</div>${consoleCell(p)}</td>
        <td style="font-family:var(--font-mono);font-size:.8rem">${elapsed(p)}${remaining(p)}</td>
        <td>${action}</td>
      </tr>`;
    }).join('');
    document.getElementById('ppTable').innerHTML = `<table class="pp-table">
      <thead><tr><th>#</th><th>Participante</th><th>Empresa</th><th>Puntaje</th><th>Paso actual</th><th>Avance</th><th>Estado</th><th>Tiempo</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table>`;
    document.querySelectorAll('#ppTable .pp-act[data-st]').forEach(b => b.addEventListener('click', () => setStatus(b.dataset.id, b.dataset.st)));
    document.querySelectorAll('#ppTable .sx-ev').forEach(b => b.addEventListener('click', () => showEvents(b.dataset.pid, b.dataset.name)));
  }

  async function setStatus(id, status) {
    const p = P.participants.find(x => x.id === id);
    const msg = status === 'abandoned'
      ? `¿Retirar a ${p ? p.full_name : 'este participante'} del ranking? Su puntaje se conserva y puedes reincorporarlo después.`
      : `¿Reincorporar a ${p ? p.full_name : 'este participante'} al ranking?`;
    if (!confirm(msg)) return;
    try {
      const res = await fetch(CFG.api + '/instructor/participants/' + encodeURIComponent(id) + '/status', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + CFG.getToken(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Error');
      if (window.showToast) showToast(status === 'abandoned' ? 'Participante retirado del ranking' : 'Participante reincorporado', 'success');
      loadData();
    } catch (e) {
      if (window.showToast) showToast('Error: ' + e.message, 'error');
    }
  }

  function exportCsv() {
    const head = ['ranking', 'codigo', 'nombre', 'correo', 'empresa', 'ciudad', 'puntaje', 'misiones_completadas', 'paso_actual', 'estado', 'tiempo', 'evidencias_por_revisar'];
    const rk = ranked(P.participants); const rankOf = {}; rk.forEach((p, i) => rankOf[p.id] = i + 1);
    const lines = P.participants.map(p => {
      const c = chInfo(p.current_challenge_id);
      return [rankOf[p.id] || '', p.participant_code, p.full_name, p.email, p.company, p.city, p.total_score, p.completed_count,
        p.status === 'finished' ? 'Completo' : (c ? c.id + ' ' + c.title : ''), statusLabel(p)[1], elapsed(p), P.evidenceByPid[p.id] || 0]
        .map(v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    });
    const blob = new Blob(['\ufeff' + [head.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `participantes-${CFG.lab.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ───────────────────────── ranking tipo Kahoot ─────────────────────────
  function renderRanking() {
    const rk = ranked(P.participants).filter(p => p.status !== 'registered' || p.total_score > 0);
    const podium = document.getElementById('khPodium');
    const list = document.getElementById('khList');
    const medals = ['🥇', '🥈', '🥉'];
    const order = [1, 0, 2]; // 2º · 1º · 3º

    if (!rk.length) {
      podium.innerHTML = '';
      list.innerHTML = `<div class="kh-empty">Esperando a los primeros cazadores…<br><small>El ranking se llena cuando envíen su primera evidencia.</small></div>`;
      document.getElementById('khFoot').textContent = '';
      return;
    }

    podium.innerHTML = order.map(i => {
      const p = rk[i];
      if (!p) return `<div class="kh-pod p${i + 1} empty"><div class="medal">${medals[i]}</div><div class="nm">—</div><div class="block">${i + 1}</div></div>`;
      return `<div class="kh-pod p${i + 1}">
        <div class="medal">${medals[i]}</div>
        <div class="nm">${esc(shortName(p.full_name))}</div>
        <div class="co">${esc(p.company || '')}</div>
        <div class="pts" data-score="${p.total_score}">${p.total_score} pts</div>
        <div class="block">${i + 1}</div>
      </div>`;
    }).join('');

    // FLIP: guardar posiciones anteriores para animar el reordenamiento
    const before = {};
    list.querySelectorAll('.kh-row').forEach(r => { before[r.dataset.id] = r.getBoundingClientRect().top; });

    const rest = rk.slice(3, 23);
    const maxScore = Math.max(1, rk[0].total_score || 1);
    list.innerHTML = rest.map((p, idx) => {
      const pos = idx + 4;
      const prev = P.prevRanks[p.id];
      const prevScore = P.prevScores[p.id];
      const delta = prevScore != null && p.total_score > prevScore ? p.total_score - prevScore : 0;
      const mv = prev && prev !== pos ? (prev > pos ? `<span class="mv" style="color:#B0E53C">▲${prev - pos}</span>` : `<span class="mv" style="color:#FF5A6E">▼${pos - prev}</span>`) : '';
      return `<div class="kh-row ${delta ? 'up' : ''}" data-id="${p.id}">
        <div class="pos">${pos}</div>
        <div class="who">
          <div class="nm">${esc(shortName(p.full_name))}${mv}</div>
          <div class="meta">${esc(p.company || '')} · ${p.completed_count || 0}/${totalChallenges()} misiones${p.status === 'stopped' ? ' · ⏱ tiempo cumplido' : ''}${p.status === 'finished' ? ' · ✓ terminó' : ''}</div>
          <div class="bar"><span style="width:${Math.round((p.total_score || 0) * 100 / maxScore)}%"></span></div>
        </div>
        <div class="sc">${p.total_score}${delta ? `<span class="delta">+${delta}</span>` : ''}</div>
      </div>`;
    }).join('');

    list.querySelectorAll('.kh-row').forEach(r => {
      const old = before[r.dataset.id];
      if (old == null) return;
      const dy = old - r.getBoundingClientRect().top;
      if (!dy) return;
      r.style.transition = 'none';
      r.style.transform = `translateY(${dy}px)`;
      requestAnimationFrame(() => { r.style.transition = ''; r.style.transform = ''; });
    });

    P.prevRanks = {}; P.prevScores = {};
    rk.forEach((p, i) => { P.prevRanks[p.id] = i + 1; P.prevScores[p.id] = p.total_score; });

    const more = rk.length > 23 ? ` · +${rk.length - 23} más` : '';
    document.getElementById('khFoot').textContent =
      `${rk.length} cazadores en el ranking${more} · se actualiza cada 5 s · ${new Date().toLocaleTimeString('es-CO')}`;
  }

  function shortName(full) {
    const parts = String(full || '').trim().split(/\s+/);
    if (parts.length <= 2) return parts.join(' ');
    return parts[0] + ' ' + parts[parts.length - 2];
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})();
