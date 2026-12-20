// VTR Leads portal frontend. Plain fetch + DOM, no framework, no build step.
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const money = c => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/'; throw new Error('signed out'); }
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// ET date helpers (client side)
function etToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); }
function mondayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function fmtDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
}
function fmtTimeET(iso) {
  return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
}

const state = {
  me: null, settings: null,
  week: mondayOf(etToday()),
  callsRange: 'week', callsShow: 'all', callsOutcome: '',
  promo: '', chartView: 'chart'
};

// ---------- Nav ----------
function nav(page) {
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  $$('.bottomnav button').forEach(b => b.classList.toggle('active', b.dataset.nav === page));
  if (location.hash !== '#' + page) history.replaceState(null, '', '#' + page);
  if (page === 'stats') loadStats();
  if (page === 'calls') loadCalls();
  if (page === 'credit') loadCredit();
  if (page === 'billing') loadBilling();
  if (page === 'more') loadSettings();
}
$$('.bottomnav button').forEach(b => b.addEventListener('click', () => nav(b.dataset.nav)));
window.addEventListener('hashchange', () => {
  const page = location.hash.slice(1);
  if (['stats', 'calls', 'credit', 'billing', 'more'].includes(page)) nav(page);
});
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-nav]');
  if (a) { e.preventDefault(); nav(a.dataset.nav); }
});

// ---------- Status ----------
function renderStatus() {
  const s = state.settings;
  const avail = s.status === 'available';
  $('#status-dot').className = 'dot ' + (avail ? 'green' : 'yellow');
  $('#status-text').textContent = avail ? 'Available' : 'Do not disturb';
  $('#dnd-note').textContent = `DND today: ${s.dnd_minutes_today} min used. The less DND time you have, the more priority you get.`;
}
$('#status-btn').addEventListener('click', async () => {
  const next = state.settings.status === 'available' ? 'dnd' : 'available';
  const out = await api('/api/status', { method: 'POST', body: JSON.stringify({ status: next }) });
  state.settings.status = out.status;
  state.settings.dnd_minutes_today = out.dnd_minutes_today;
  renderStatus();
});

// ---------- Stats ----------
async function loadStats() {
  const data = await api(`/api/stats?week=${state.week}`);
  $('#wk-label').textContent = 'Week of ' + fmtDate(data.week_start);
  const t = data.totals;
  $('#stat-cards').innerHTML = [
    [t.calls, 'calls', 'All calls this week'],
    [t.answered, 'answered', 'You answered them'],
    [t.billable, 'billable', `Used ${t.billable} calls, ${t.google} came from Google ads`],
    [t.sold, 'sold', t.sold ? 'Deals sold' : 'No deals this week'],
    [t.sales_pct + '%', 'sales', 'Of answered calls became sales']
  ].map(([n, l, sub]) => `<div class="stat-card"><div class="num">${n}</div><div class="lbl">${l}</div><div class="small muted">${sub}</div></div>`).join('');
  $('#nocalls').innerHTML = data.balance <= 0
    ? `<div class="err" style="background:#38300f;border-color:#8a6d1f;color:#f2d06b"><strong>No calls left.</strong> You are not getting calls right now. <a href="#billing" data-nav="billing">Buy more calls</a> to get back in line.</div>` : '';
  $('#sales-line').innerHTML = `<strong>${money(t.ap_cents)} AP</strong> / ${t.sold} deal${t.sold === 1 ? '' : 's'} sold &nbsp; <span class="muted small">(${t.billable} calls cost ${money(t.cost_cents)} this week)</span>`;
  $('#your-days').textContent = 'You take calls on: ' + data.your_days.join(' ');
  const max = Math.max(1, ...data.days.map(d => d.received));
  $('#chart').innerHTML = data.days.map(d => `
    <div class="bar-col"><div class="small">${d.received}</div><div class="bar" style="height:${Math.round(d.received / max * 110)}px"></div><div class="d">${d.day}</div></div>`).join('');
  $('#chart-table').innerHTML = `<table><thead><tr><th>Day</th><th>Received</th><th>Answered</th><th>Billable</th></tr></thead><tbody>
    ${data.days.map(d => `<tr><td>${d.day} ${fmtDate(d.date)}</td><td>${d.received}</td><td>${d.answered}</td><td>${d.billable}</td></tr>`).join('')}</tbody></table>`;
}
$('#wk-prev').addEventListener('click', () => { state.week = addDays(state.week, -7); loadStats(); });
$('#wk-next').addEventListener('click', () => { state.week = addDays(state.week, 7); loadStats(); });
$('#view-chart').addEventListener('click', () => { $('#chart').style.display = 'flex'; $('#chart-table').style.display = 'none'; $('#view-chart').classList.add('active'); $('#view-table').classList.remove('active'); });
$('#view-table').addEventListener('click', () => { $('#chart').style.display = 'none'; $('#chart-table').style.display = 'block'; $('#view-table').classList.add('active'); $('#view-chart').classList.remove('active'); });

// ---------- Calls ----------
function callsQuery() {
  const p = new URLSearchParams();
  p.set('range', state.callsRange);
  if (state.callsRange === 'week') p.set('week', mondayOf(etToday()));
  if (state.callsRange === 'custom') { p.set('from', $('#from').value); p.set('to', $('#to').value); }
  if (state.callsShow === 'answered') p.set('filter', 'answered');
  if (state.callsShow === 'sold') p.set('filter', 'sold');
  if (state.callsShow === 'google') p.set('source', 'google');
  if (state.callsOutcome) p.set('outcome', state.callsOutcome);
  return p.toString();
}
async function loadCalls() {
  const data = await api('/api/calls?' + callsQuery());
  const all = data.calls;
  const sold = all.filter(c => c.outcome === 'Sold');
  const answered = all.filter(c => c.answered);
  $('#call-cards').innerHTML = [
    [all.length, 'calls'], [answered.length, 'answered'], [all.filter(c => c.billable).length, 'billable'],
    [sold.length, 'sold'], [(answered.length ? Math.round(sold.length / answered.length * 100) : 0) + '%', 'sales']
  ].map(([n, l]) => `<div class="stat-card"><div class="num">${n}</div><div class="lbl">${l}</div></div>`).join('');
  const sel = $('#outcome-filter');
  if (!sel.options.length) {
    sel.innerHTML = '<option value="">All outcomes</option>' + data.outcomes.map(o => `<option>${o}</option>`).join('');
  }
  const tbody = $('#calls-table tbody');
  tbody.innerHTML = all.map((c, i) => `
    <tr>
      <td>${all.length - i}<div class="small muted">Inbound</div></td>
      <td><strong>${esc(c.product)}, ${c.age}, ${c.state}</strong><div class="small muted">${c.source === 'google' ? 'From Google ad' : 'Organic'}</div></td>
      <td>${fmtTimeET(c.created_at)}</td>
      <td><select data-outcome="${c.id}" style="min-width:150px">
        <option value="">(not set)</option>
        ${data.outcomes.map(o => `<option ${o === c.outcome ? 'selected' : ''}>${o}</option>`).join('')}
      </select></td>
      <td><input data-ap="${c.id}" type="number" min="0" step="0.01" placeholder="$ AP" value="${c.ap_cents ? (c.ap_cents / 100).toFixed(2) : ''}" style="width:110px"></td>
      <td><button class="btn secondary" data-rec="${c.id}">Play</button></td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">No calls in this view yet.</td></tr>';
  $('#calls-count').textContent = `Showing ${all.length} call${all.length === 1 ? '' : 's'}`;
  tbody.querySelectorAll('[data-outcome]').forEach(el => el.addEventListener('change', async () => {
    await api(`/api/calls/${el.dataset.outcome}`, { method: 'PATCH', body: JSON.stringify({ outcome: el.value || null }) });
    loadCalls();
  }));
  tbody.querySelectorAll('[data-ap]').forEach(el => el.addEventListener('change', async () => {
    await api(`/api/calls/${el.dataset.ap}`, { method: 'PATCH', body: JSON.stringify({ ap: el.value === '' ? null : Number(el.value) }) });
    loadCalls();
  }));
  tbody.querySelectorAll('[data-rec]').forEach(el => el.addEventListener('click', async () => {
    const rec = await api(`/api/calls/${el.dataset.rec}/recording`);
    $('#rec-body').innerHTML = `
      <p class="muted small">Duration ${Math.floor(rec.duration_sec / 60)}:${String(rec.duration_sec % 60).padStart(2, '0')} &nbsp;|&nbsp; ${esc(rec.note)}</p>
      <div style="background:#101012;border-radius:6px;height:10px;overflow:hidden"><div id="rec-bar" style="background:var(--gold);height:100%;width:0%"></div></div>
      <h4>Transcript (simulated)</h4>
      ${rec.transcript.map(t => `<p><strong>${esc(t.speaker)}:</strong> ${esc(t.text)}</p>`).join('')}`;
    $('#rec-dialog').showModal();
    let w = 0; const bar = $('#rec-bar');
    const iv = setInterval(() => { w += 4; if (bar) bar.style.width = Math.min(100, w) + '%'; if (w >= 100) clearInterval(iv); }, 120);
  }));
}
$('#range-seg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#range-seg button').forEach(x => x.classList.toggle('active', x === b));
  state.callsRange = b.dataset.range;
  $('#custom-range').style.display = state.callsRange === 'custom' ? 'inline-block' : 'none';
  if (state.callsRange !== 'custom') loadCalls();
});
$('#custom-go').addEventListener('click', loadCalls);
$('#show-seg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#show-seg button').forEach(x => x.classList.toggle('active', x === b));
  state.callsShow = b.dataset.show; loadCalls();
});
$('#outcome-filter').addEventListener('change', e => { state.callsOutcome = e.target.value; loadCalls(); });
$('#btn-simulate').addEventListener('click', async () => {
  $('#calls-msg').innerHTML = '';
  try {
    await api('/api/calls/simulate', { method: 'POST', body: '{}' });
    loadCalls();
  } catch (e) {
    $('#calls-msg').innerHTML = `<div class="err">${esc(e.message)}</div>`;
  }
});

// ---------- Credit ----------
async function loadCredit() {
  const data = await api('/api/credit');
  $('#credit-balance').textContent = data.balance;
  $('#credit-table tbody').innerHTML = data.rows.map(r => `
    <tr><td>${r.amount} credited call${r.amount === 1 ? '' : 's'}<div class="small muted">${esc(r.note)}</div></td>
    <td>${fmtTimeET(r.added_at)}</td><td>${r.used}</td>
    <td>${r.expires_at ? fmtDate(r.expires_at.slice(0, 10)) : 'No expiry'}</td>
    <td><span class="badge ${r.status === 'Available' ? 'green' : r.status === 'Expired' ? 'red' : 'gray'}">${r.status}</span></td></tr>`).join('')
    || '<tr><td colspan="5" class="muted">No credit yet. Buy calls on the Billing page.</td></tr>';
  $('#purchase-table tbody').innerHTML = data.purchases.map(p => `
    <tr><td>${esc(p.label)}<div class="small muted">Week of ${p.week_start ? fmtDate(p.week_start) : ''}</div></td>
    <td>${money(p.amount_cents)}</td><td><span class="badge green">${esc(p.status)}</span></td>
    <td>${fmtTimeET(p.created_at)}</td></tr>`).join('')
    || '<tr><td colspan="4" class="muted">No purchases yet.</td></tr>';
}

// ---------- Billing ----------
let catalogItems = [];
function dayChecks(el, selected) {
  el.innerHTML = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d =>
    `<label><input type="checkbox" value="${d}" ${selected.includes(d) ? 'checked' : ''} ${d === 'Sun' ? 'disabled' : ''}> ${d}</label>`).join('');
}
function checkedDays(el) { return [...el.querySelectorAll('input:checked')].map(i => i.value); }

async function loadBilling() {
  const cat = await api('/api/catalog');
  catalogItems = cat.items;
  $('#paymode').textContent = cat.payment_mode === 'stripe' ? 'STRIPE LIVE' : 'TEST MODE';
  $('#paymode').className = 'badge ' + (cat.payment_mode === 'stripe' ? 'green' : 'yellow');
  $('#billing-paynote').textContent = cat.payment_mode === 'stripe' ? 'Pay by card through Stripe.' : 'Pay by card through the test checkout (no real charges).';
  dayChecks($('#buy-days'), state.settings.days);
  const data = await api('/api/billing/purchases');
  const seat = data.subscriptions.find(s => s.catalog_id === 'dialer-seat' && s.status !== 'canceled');
  $('#seat-card').innerHTML = `<h3 style="margin-top:0">Dialer seat</h3>` + (seat
    ? `<p><span class="badge green">Active</span> &nbsp;${money(seat.amount_cents)} a month. Renews ${fmtDate(seat.period_end)}.
       ${seat.status === 'cancel_at_period_end' ? '<span class="badge yellow">Cancels at end of month</span>' : `<button class="btn danger" id="seat-cancel">Cancel at end of month</button>`}</p>`
    : `<p class="muted">No active dialer seat. Add one below, you need it to take calls.</p>`);
  const seatBtn = $('#seat-cancel');
  if (seatBtn) seatBtn.addEventListener('click', async () => {
    await api(`/api/billing/subscription/${seat.id}/cancel`, { method: 'POST', body: '{}' });
    loadBilling();
  });
  const plan = data.subscriptions.filter(s => s.status !== 'canceled');
  $('#your-plan').innerHTML = plan.length
    ? plan.map(s => `<p><strong>${esc(s.label)}</strong> &nbsp;<span class="badge ${s.status === 'active' ? 'green' : 'yellow'}">${s.status.replaceAll('_', ' ')}</span> &nbsp;${money(s.amount_cents)} &nbsp;<span class="muted small">renews ${fmtDate(s.period_end)}</span>
        ${s.status === 'active' ? `<button class="btn secondary" data-cancel-sub="${s.id}">Cancel at period end</button>` : ''}</p>`).join('')
    : '<p class="muted">No week yet. Pick a week below to start.</p>';
  $$('#your-plan [data-cancel-sub]').forEach(b => b.addEventListener('click', async () => {
    await api(`/api/billing/subscription/${b.dataset.cancelSub}/cancel`, { method: 'POST', body: '{}' });
    loadBilling();
  }));
  renderPackages();
  $('#invoice-table tbody').innerHTML = data.invoices.map(i => `
    <tr><td>${fmtTimeET(i.created_at)}</td><td>${esc(i.description)}</td><td>${money(i.amount_cents)}</td>
    <td><span class="badge green">Paid</span></td><td><a href="/receipt/${i.id}" target="_blank">View receipt</a></td></tr>`).join('')
    || '<tr><td colspan="5" class="muted">No invoices yet.</td></tr>';
}

function renderPackages() {
  $('#pkg-grid').innerHTML = catalogItems.map(c => `
    <div class="card pkg" style="margin:0">
      <div class="cond" style="color:var(--gold);text-transform:uppercase">${esc(c.name)}</div>
      <div class="price">${money(c.price_cents)}${c.kind === 'week' ? ' <span class="small muted">a week</span>' : c.kind === 'seat' ? ' <span class="small muted">a month</span>' : ''}</div>
      <p class="small muted">${esc(c.blurb)}</p>
      <div id="q-${c.id}"></div>
      <p style="display:flex;gap:8px;flex-wrap:wrap">
        ${c.kind === 'week' || c.kind === 'seat' ? `<button class="btn" data-buy="${c.id}" data-mode="subscribe">Subscribe ${c.kind === 'seat' ? 'monthly' : 'weekly'}</button>` : ''}
        <button class="btn ${c.kind === 'week' || c.kind === 'seat' ? 'secondary' : ''}" data-buy="${c.id}" data-mode="once">${c.kind === 'week' ? 'Or buy one week' : c.kind === 'seat' ? 'Buy one month' : 'Buy'}</button>
      </p>
    </div>`).join('');
  $$('#pkg-grid [data-buy]').forEach(b => b.addEventListener('click', () => buyPackage(b.dataset.buy, b.dataset.mode)));
}
async function quoteFor(catalogId, mode) {
  return api('/api/billing/quote', { method: 'POST', body: JSON.stringify({ catalog_id: catalogId, mode, promo_code: state.promo || undefined }) });
}
$('#btn-promo').addEventListener('click', async () => {
  state.promo = $('#promo').value.trim().toUpperCase();
  const note = $('#promo-note');
  if (!state.promo) { note.textContent = ''; return; }
  try {
    const q = await quoteFor('core-week', 'once');
    note.innerHTML = `<span style="color:#a9e5b8">Code accepted. Discounts show per package at checkout (example: Core Week would take off ${money(q.discount_cents)}).</span>`;
  } catch (e) {
    state.promo = '';
    note.innerHTML = `<span style="color:#ffb4a8">${esc(e.message)}</span>`;
  }
});
async function buyPackage(catalogId, mode) {
  $('#billing-msg').innerHTML = '';
  try {
    const out = await api('/api/billing/checkout', { method: 'POST', body: JSON.stringify({ catalog_id: catalogId, mode, promo_code: state.promo || undefined, days: checkedDays($('#buy-days')) }) });
    location.href = out.url;
  } catch (e) {
    $('#billing-msg').innerHTML = `<div class="err">${esc(e.message)}</div>`;
  }
}

// ---------- Settings / More ----------
async function loadSettings() {
  const data = await api('/api/settings');
  state.settings = data.settings;
  $('#f-name').value = data.user.name;
  $('#f-email').value = data.user.email;
  $('#f-phone').value = data.user.phone || '';
  $('#f-npn').value = data.user.npn || '';
  $('#f-perday').value = String(data.settings.calls_per_day);
  dayChecks($('#set-days'), data.settings.days);
  $('#signed-in-as').textContent = `Signed in as ${data.user.name} (${data.user.email})`;
  if (data.user.role === 'admin') $('#admin-link').style.display = 'inline';
  renderStatus();
}
$('#btn-save-settings').addEventListener('click', async () => {
  await api('/api/settings', { method: 'PUT', body: JSON.stringify({
    name: $('#f-name').value, phone: $('#f-phone').value, npn: $('#f-npn').value,
    days: checkedDays($('#set-days')), calls_per_day: Number($('#f-perday').value)
  }) });
  const data = await api('/api/settings');
  state.settings = data.settings;
  $('#settings-msg').innerHTML = '<div class="ok">Saved. The delivery engine uses these settings right away.</div>';
  renderStatus();
});
$('#btn-msg').addEventListener('click', async () => {
  try {
    await api('/api/message', { method: 'POST', body: JSON.stringify({ message: $('#msg-text').value }) });
    $('#msg-note').textContent = 'Sent. We reply by email.';
    $('#msg-text').value = '';
  } catch (e) { $('#msg-note').textContent = e.message; }
});
$('#btn-signout').addEventListener('click', async () => {
  await fetch('/api/auth/signout', { method: 'POST' });
  location.href = '/';
});

// ---------- Boot ----------
(async () => {
  const data = await api('/api/settings');
  state.me = data.user;
  state.settings = data.settings;
  renderStatus();
  nav((location.hash || '#stats').slice(1) in { stats: 1, calls: 1, credit: 1, billing: 1, more: 1 } ? location.hash.slice(1) : 'stats');
})().catch(e => { document.body.innerHTML = '<div class="wrap"><p>Could not load the portal. <a href="/">Sign in</a></p></div>'; });
