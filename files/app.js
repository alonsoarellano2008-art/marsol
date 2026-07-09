// ---------- Supabase ----------
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---------- State ----------
let state = {
  tab: 'home',              // home | calendar | admin
  workers: [],
  jobs: [],
  clockEvents: [],          // open + recent
  schedule: [],             // { id, job_id, worker_id, date }
  selectedWorkerId: localStorage.getItem('selectedWorkerId') || null,
  adminUnlocked: sessionStorage.getItem('adminUnlocked') === 'yes',
  calMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  calSelectedDate: todayStr(),
  modal: null, // {type, payload}
};

function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 1800);
}

// ---------- Data loading ----------
async function loadAll() {
  const [w, j, ce, sc] = await Promise.all([
    sb.from('workers').select('*').order('name'),
    sb.from('jobs').select('*').order('created_at', { ascending: false }),
    sb.from('clock_events').select('*').order('clock_in', { ascending: false }).limit(100),
    sb.from('schedule').select('*'),
  ]);
  state.workers = w.data || [];
  state.jobs = j.data || [];
  state.clockEvents = ce.data || [];
  state.schedule = sc.data || [];
  render();
}

function openClockFor(workerId) {
  return state.clockEvents.find(c => c.worker_id === workerId && !c.clock_out);
}

// ---------- Actions ----------
async function clockIn(workerId, jobId) {
  if (openClockFor(workerId)) { toast("Already clocked in somewhere — clock out first"); return; }
  const { error } = await sb.from('clock_events').insert({ worker_id: workerId, job_id: jobId, clock_in: new Date().toISOString() });
  if (error) { toast("Error: " + error.message); return; }
  toast("Clocked in ✓");
  await loadAll();
}

async function clockOut(eventId) {
  const { error } = await sb.from('clock_events').update({ clock_out: new Date().toISOString() }).eq('id', eventId);
  if (error) { toast("Error: " + error.message); return; }
  toast("Clocked out ✓");
  await loadAll();
}

async function addWorker(name) {
  const { error } = await sb.from('workers').insert({ name });
  if (error) { toast("Error: " + error.message); return; }
  await loadAll();
}

async function saveJob(payload, id) {
  let error;
  if (id) {
    ({ error } = await sb.from('jobs').update(payload).eq('id', id));
  } else {
    ({ error } = await sb.from('jobs').insert(payload));
  }
  if (error) { toast("Error: " + error.message); return; }
  toast("Saved ✓");
  closeModal();
  await loadAll();
}

async function scheduleJob(jobId, workerIds, date) {
  // remove existing schedule rows for this job+date, then re-insert
  await sb.from('schedule').delete().eq('job_id', jobId).eq('date', date);
  if (workerIds.length) {
    const rows = workerIds.map(wid => ({ job_id: jobId, worker_id: wid, date }));
    const { error } = await sb.from('schedule').insert(rows);
    if (error) { toast("Error: " + error.message); return; }
  }
  toast("Schedule updated ✓");
  closeModal();
  await loadAll();
}

function selectWorker(id) {
  state.selectedWorkerId = id;
  localStorage.setItem('selectedWorkerId', id);
  render();
}

function closeModal() { state.modal = null; render(); }

// ---------- Render: shell ----------
function render() {
  const app = document.getElementById('app');
  app.innerHTML = `
    <header class="top">
      <div>
        <div class="brand">ARELLANO <span>CREW</span></div>
        <div class="sub">${state.tab === 'home' ? 'Job clock' : state.tab === 'calendar' ? 'Schedule' : 'Admin'}</div>
      </div>
      ${state.tab === 'admin' && state.adminUnlocked ? `<button class="pill-btn" onclick="lockAdmin()">Lock</button>` : ''}
    </header>
    <nav class="tabs">
      <button class="${state.tab==='home'?'active':''}" onclick="setTab('home')">CLOCK</button>
      <button class="${state.tab==='calendar'?'active':''}" onclick="setTab('calendar')">SCHEDULE</button>
      <button class="${state.tab==='admin'?'active':''}" onclick="setTab('admin')">ADMIN</button>
    </nav>
    <main id="main"></main>
  `;
  const main = document.getElementById('main');
  if (state.tab === 'home') main.innerHTML = renderHome();
  if (state.tab === 'calendar') main.innerHTML = renderCalendar();
  if (state.tab === 'admin') main.innerHTML = state.adminUnlocked ? renderAdmin() : renderAdminLogin();

  if (state.tab === 'admin' && state.adminUnlocked) {
    const fab = document.createElement('button');
    fab.className = 'fab';
    fab.textContent = '+';
    fab.onclick = () => openModal({ type: 'job' });
    app.appendChild(fab);
  }

  if (state.modal) renderModal();
}

function setTab(t) { state.tab = t; render(); }

// ---------- Home (clock) ----------
function renderHome() {
  const me = state.workers.find(w => w.id == state.selectedWorkerId);
  const myOpenClock = me ? openClockFor(me.id) : null;

  let html = `<div class="worker-grid">`;
  state.workers.forEach(w => {
    const clocked = !!openClockFor(w.id);
    html += `<div class="worker-chip ${w.id == state.selectedWorkerId ? 'selected':''} ${clocked?'clocked-in':''}" onclick="selectWorker('${w.id}')">
      <div class="status-dot"></div>${escapeHtml(w.name)}
    </div>`;
  });
  html += `</div>`;

  if (!me) {
    html += `<div class="empty">Tap your name above to clock in or out</div>`;
    return html;
  }

  if (myOpenClock) {
    const job = state.jobs.find(j => j.id === myOpenClock.job_id);
    html += `<div class="card active-job">
      <div class="site-name">${job ? escapeHtml(job.name) : 'Job'}</div>
      <div class="site-addr">${job ? escapeHtml(job.address||'') : ''}</div>
      <span class="badge active">Clocked in ${timeAgo(myOpenClock.clock_in)}</span>
      <button class="btn btn-red" onclick="clockOut('${myOpenClock.id}')">Clock Out</button>
    </div>`;
    return html;
  }

  // jobs scheduled today for this worker first, then other active/upcoming jobs
  const todaySched = state.schedule.filter(s => s.worker_id === me.id && s.date === todayStr()).map(s => s.job_id);
  const visibleJobs = state.jobs.filter(j => j.status !== 'done');
  const sorted = [...visibleJobs].sort((a,b) => {
    const aS = todaySched.includes(a.id) ? 0 : 1;
    const bS = todaySched.includes(b.id) ? 0 : 1;
    return aS - bS;
  });

  if (!sorted.length) {
    html += `<div class="empty">No active job sites yet</div>`;
    return html;
  }

  sorted.forEach(j => {
    const isToday = todaySched.includes(j.id);
    html += `<div class="card">
      <div class="site-name">${escapeHtml(j.name)} ${isToday ? '⭐' : ''}</div>
      <div class="site-addr">${escapeHtml(j.address||'')}</div>
      <span class="badge ${j.status}">${j.status}</span>
      <button class="btn btn-orange" onclick="clockIn('${me.id}','${j.id}')">Clock In</button>
    </div>`;
  });
  return html;
}

function timeAgo(iso) {
  const mins = Math.floor((Date.now() - new Date(iso).getTime())/60000);
  if (mins < 60) return mins + 'm ago';
  return Math.floor(mins/60) + 'h ' + (mins%60) + 'm ago';
}

function escapeHtml(s) {
  return (s||'').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

// ---------- Calendar ----------
function renderCalendar() {
  const m = state.calMonth;
  const monthLabel = m.toLocaleString('default', { month: 'long', year: 'numeric' });
  const firstDow = new Date(m.getFullYear(), m.getMonth(), 1).getDay();
  const daysInMonth = new Date(m.getFullYear(), m.getMonth()+1, 0).getDate();
  const prevDays = new Date(m.getFullYear(), m.getMonth(), 0).getDate();

  let cells = [];
  for (let i = firstDow - 1; i >= 0; i--) cells.push({ d: prevDays - i, outside: true });
  for (let d = 1; d <= daysInMonth; d++) cells.push({ d, outside: false, full: dateStr(m.getFullYear(), m.getMonth(), d) });
  while (cells.length % 7 !== 0) { cells.push({ d: cells.length, outside: true }); }

  let grid = `<div class="cal-grid">`;
  ['S','M','T','W','T','F','S'].forEach(d => grid += `<div class="cal-dow">${d}</div>`);
  cells.forEach(c => {
    if (c.outside) { grid += `<div class="cal-day outside"><div class="dnum">${c.d}</div></div>`; return; }
    const jobsOnDay = [...new Set(state.schedule.filter(s => s.date === c.full).map(s => s.job_id))];
    const isToday = c.full === todayStr();
    const isSel = c.full === state.calSelectedDate;
    grid += `<div class="cal-day ${isToday?'today':''} ${isSel?'selected':''}" onclick="selectCalDay('${c.full}')">
      <div class="dnum">${c.d}</div>
      <div class="dot-row">${jobsOnDay.slice(0,4).map(()=>'<div class="dot"></div>').join('')}</div>
    </div>`;
  });
  grid += `</div>`;

  const dayJobIds = [...new Set(state.schedule.filter(s => s.date === state.calSelectedDate).map(s => s.job_id))];
  let dayHtml = `<div class="day-jobs"><h4>${niceDate(state.calSelectedDate)}</h4>`;
  if (!dayJobIds.length) {
    dayHtml += `<div class="empty">Nothing scheduled</div>`;
  } else {
    dayJobIds.forEach(jid => {
      const job = state.jobs.find(j => j.id === jid);
      if (!job) return;
      const workerIds = state.schedule.filter(s => s.date === state.calSelectedDate && s.job_id === jid).map(s => s.worker_id);
      const names = workerIds.map(wid => state.workers.find(w => w.id === wid)?.name).filter(Boolean).join(', ');
      dayHtml += `<div class="card">
        <div class="site-name">${escapeHtml(job.name)}</div>
        <div class="site-addr">${escapeHtml(job.address||'')}</div>
        <div style="font-size:12.5px;color:#666;margin-top:6px;">Crew: ${names || '—'}</div>
        ${state.adminUnlocked ? `<button class="btn btn-outline" onclick="openModal({type:'schedule', jobId:'${jid}'})">Edit crew</button>` : ''}
      </div>`;
    });
  }
  if (state.adminUnlocked && state.jobs.length) {
    dayHtml += `<button class="btn btn-dark" onclick="openModal({type:'assign'})">+ Add job to this day</button>`;
  }
  dayHtml += `</div>`;

  return `<div class="cal-header">
      <button onclick="shiftMonth(-1)">‹</button>
      <h3>${monthLabel}</h3>
      <button onclick="shiftMonth(1)">›</button>
    </div>${grid}${dayHtml}`;
}

function dateStr(y,m,d){ return y + '-' + String(m+1).padStart(2,'0') + '-' + String(d).padStart(2,'0'); }
function niceDate(s){ const [y,m,d]=s.split('-'); return new Date(y,m-1,d).toLocaleDateString('default',{weekday:'long',month:'long',day:'numeric'}); }
function shiftMonth(n){ state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth()+n, 1); render(); }
function selectCalDay(d){ state.calSelectedDate = d; render(); }

// ---------- Admin ----------
function renderAdminLogin() {
  return `<div class="login-screen">
    <div class="brand" style="font-size:18px;">ENTER ADMIN <span>PIN</span></div>
    <input id="pinInput" type="password" inputmode="numeric" maxlength="6" placeholder="••••">
    <div id="pinErr" class="err" style="display:none;">Wrong PIN</div>
    <button class="btn btn-dark" style="max-width:260px;" onclick="tryPin()">Unlock</button>
  </div>`;
}
function tryPin() {
  const val = document.getElementById('pinInput').value;
  if (val === ADMIN_PIN) {
    state.adminUnlocked = true;
    sessionStorage.setItem('adminUnlocked','yes');
    render();
  } else {
    document.getElementById('pinErr').style.display = 'block';
  }
}
function lockAdmin() {
  state.adminUnlocked = false;
  sessionStorage.removeItem('adminUnlocked');
  render();
}

function getWeekRange() {
  const now = new Date();
  const day = now.getDay(); // 0=Sun
  const start = new Date(now); start.setDate(now.getDate() - day); start.setHours(0,0,0,0);
  const end = new Date(start); end.setDate(start.getDate() + 6); end.setHours(23,59,59,999);
  return { start, end };
}

function weeklyHours() {
  const { start, end } = getWeekRange();
  const map = {};
  state.workers.forEach(w => map[w.id] = 0);
  state.clockEvents.forEach(c => {
    const cin = new Date(c.clock_in);
    if (cin < start || cin > end) return;
    const cout = c.clock_out ? new Date(c.clock_out) : new Date();
    const hrs = (cout - cin) / 3600000;
    if (map[c.worker_id] !== undefined) map[c.worker_id] += hrs;
  });
  return map;
}

function renderAdmin() {
  // Weekly hours card
  const { start, end } = getWeekRange();
  const hrs = weeklyHours();
  const weekLabel = `${start.toLocaleDateString('default',{month:'short',day:'numeric'})} – ${end.toLocaleDateString('default',{month:'short',day:'numeric'})}`;
  let html = `<div class="card">
    <div class="site-name" style="margin-bottom:8px;">Weekly hours <span style="font-size:12px;font-weight:500;color:#999;">${weekLabel}</span></div>`;
  if (!state.workers.length) {
    html += `<div class="empty">No workers yet</div>`;
  } else {
    state.workers.forEach(w => {
      const h = hrs[w.id] || 0;
      const hFull = Math.floor(h);
      const mPart = Math.round((h - hFull) * 60);
      const pct = Math.min(100, (h / 40) * 100); // 40hr week = full bar
      const overTime = h > 40;
      html += `<div style="padding:8px 0;border-top:1px solid #eee;">
        <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:5px;">
          <strong>${escapeHtml(w.name)}</strong>
          <span style="color:${overTime ? '#d6443a' : '#2e9e4f'};font-weight:700;">${hFull}h ${mPart}m</span>
        </div>
        <div style="background:#eee;border-radius:100px;height:5px;">
          <div style="background:${overTime ? '#d6443a' : 'var(--orange)'};width:${pct}%;height:5px;border-radius:100px;transition:width 0.3s;"></div>
        </div>
      </div>`;
    });
  }
  html += `</div>`;

  const openNow = state.clockEvents.filter(c => !c.clock_out);
  html += `<div class="card"><div class="site-name" style="margin-bottom:8px;">Clocked in right now</div>`;
  if (!openNow.length) html += `<div class="empty">Nobody's clocked in</div>`;
  openNow.forEach(c => {
    const w = state.workers.find(w => w.id === c.worker_id);
    const j = state.jobs.find(j => j.id === c.job_id);
    html += `<div style="display:flex;justify-content:space-between;padding:8px 0;border-top:1px solid #eee;font-size:13.5px;">
      <span><strong>${escapeHtml(w?.name||'?')}</strong> @ ${escapeHtml(j?.name||'?')}</span>
      <span style="color:#999;">${timeAgo(c.clock_in)}</span>
    </div>`;
  });
  html += `</div>`;

  html += `<div class="card">
    <div class="site-name" style="margin-bottom:8px;">Job sites</div>
    <button class="btn btn-outline" onclick="openModal({type:'worker'})">+ Add worker</button>
  </div>`;

  state.jobs.forEach(j => {
    html += `<div class="card" onclick="openModal({type:'job', job: ${JSON.stringify(j).replace(/"/g,'&quot;')}})">
      <div class="site-name">${escapeHtml(j.name)}</div>
      <div class="site-addr">${escapeHtml(j.address||'')}</div>
      <span class="badge ${j.status}">${j.status}</span>
    </div>`;
  });

  html += `<div class="card"><div class="site-name" style="margin-bottom:8px;">Recent clock history</div>`;
  state.clockEvents.slice(0,15).forEach(c => {
    const w = state.workers.find(w => w.id === c.worker_id);
    const j = state.jobs.find(j => j.id === c.job_id);
    html += `<div style="font-size:12.5px;color:#555;padding:6px 0;border-top:1px solid #eee;">
      ${escapeHtml(w?.name||'?')} — ${escapeHtml(j?.name||'?')} — ${new Date(c.clock_in).toLocaleString()} ${c.clock_out ? '→ ' + new Date(c.clock_out).toLocaleTimeString() : '(active)'}
    </div>`;
  });
  html += `</div>`;
  return html;
}

function openModal(payload) { state.modal = payload; render(); }

function renderModal() {
  const app = document.getElementById('app');
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.onclick = (e) => { if (e.target === bg) closeModal(); };

  let inner = '';
  if (state.modal.type === 'job') {
    const j = state.modal.job || {};
    inner = `<h3>${j.id ? 'Edit job site' : 'New job site'}</h3>
      <label>Name</label><input id="jName" value="${j.name ? escapeHtml(j.name) : ''}" placeholder="e.g. Sunset Ridge HOA">
      <label>Address</label><input id="jAddr" value="${j.address ? escapeHtml(j.address) : ''}" placeholder="Street, city">
      <label>Status</label>
      <select id="jStatus">
        <option value="upcoming" ${j.status==='upcoming'?'selected':''}>Upcoming</option>
        <option value="active" ${j.status==='active'?'selected':''}>Active</option>
        <option value="done" ${j.status==='done'?'selected':''}>Done</option>
      </select>
      <button class="btn btn-orange" onclick="submitJob('${j.id||''}')">Save</button>`;
  } else if (state.modal.type === 'worker') {
    inner = `<h3>New worker</h3>
      <label>Name</label><input id="wName" placeholder="Full name">
      <button class="btn btn-orange" onclick="submitWorker()">Add</button>`;
  } else if (state.modal.type === 'assign' || state.modal.type === 'schedule') {
    const jobId = state.modal.jobId || null;
    const existingWorkerIds = jobId ? state.schedule.filter(s => s.date===state.calSelectedDate && s.job_id===jobId).map(s=>s.worker_id) : [];
    inner = `<h3>Assign crew — ${niceDate(state.calSelectedDate)}</h3>
      ${!jobId ? `<label>Job site</label><select id="asgJob">${state.jobs.map(j=>`<option value="${j.id}">${escapeHtml(j.name)}</option>`).join('')}</select>` : ''}
      <label>Crew</label>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        ${state.workers.map(w => `<label style="display:flex;align-items:center;gap:5px;border:1.5px solid #ddd;padding:7px 10px;border-radius:100px;font-size:13px;font-weight:600;">
          <input type="checkbox" value="${w.id}" ${existingWorkerIds.includes(w.id)?'checked':''} style="width:auto;margin:0;"> ${escapeHtml(w.name)}
        </label>`).join('')}
      </div>
      <button class="btn btn-orange" onclick="submitSchedule('${jobId||''}')">Save schedule</button>`;
  }

  bg.innerHTML = `<div class="modal"><button class="modal-close" onclick="closeModal()">✕</button>${inner}</div>`;
  app.appendChild(bg);
}

function submitJob(id) {
  const payload = {
    name: document.getElementById('jName').value.trim(),
    address: document.getElementById('jAddr').value.trim(),
    status: document.getElementById('jStatus').value,
  };
  if (!payload.name) { toast("Name required"); return; }
  saveJob(payload, id || null);
}

function submitWorker() {
  const name = document.getElementById('wName').value.trim();
  if (!name) { toast("Name required"); return; }
  addWorker(name);
  closeModal();
}

function submitSchedule(presetJobId) {
  const jobId = presetJobId || document.getElementById('asgJob').value;
  const checked = Array.from(document.querySelectorAll('.modal input[type=checkbox]:checked')).map(c => c.value);
  scheduleJob(jobId, checked, state.calSelectedDate);
}

// ---------- Init ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
loadAll();
// light polling so phones stay in sync without needing realtime setup
setInterval(loadAll, 20000);

// expose for inline onclick handlers
Object.assign(window, { setTab, selectWorker, clockIn, clockOut, openModal, closeModal,
  submitJob, submitWorker, submitSchedule, shiftMonth, selectCalDay, tryPin, lockAdmin });
