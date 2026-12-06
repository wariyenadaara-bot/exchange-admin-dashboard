/* Admin dashboard — vanilla JS. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const root = $('#root');
  const state = { token: localStorage.getItem('admin_token'), me: null, tab: 'dashboard', pending: 0, txFilter: { status: '', type: '', q: '' }, userQ: '' };

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n, d = 2) => `${n < 0 ? '-' : ''}$${Math.abs(Number(n || 0)).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
  const when = (s) => s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
  const TYPE = { deposit: 'Dhigasho', withdraw: 'La bixid', redeem: 'Dhibco', adjust: 'Hagaajin' };
  const STATUS = { completed: 'La dhammeeyay', pending: 'Sugaya', rejected: 'La diiday', active: 'Firfircoon', blocked: 'Xannibay' };

  async function api(path, opts = {}) {
    const res = await fetch(`/api${path}`, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { state.token = null; localStorage.removeItem('admin_token'); renderLogin(); }
    if (!res.ok) throw new Error(data.error || 'Cilad');
    return data;
  }
  let tt;
  function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = bad ? 'bad' : ''; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => (t.hidden = true), 2800); }
  function modal(html, after) {
    const m = $('#modal'); m.innerHTML = html; m.hidden = false; $('#modal-bg').hidden = false;
    m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
    if (after) after(m);
  }
  function closeModal() { $('#modal').hidden = true; $('#modal-bg').hidden = true; }
  $('#modal-bg').onclick = closeModal;
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeModal());

  const mtag = (m) => m ? `<span class="mlogo" style="background:${esc(m.color)};color:${esc(m.text_color)}">${esc(m.name)}</span>` : '—';

  // ---------- login ----------
  function renderLogin() {
    root.innerHTML = `<div class="login"><h1>Admin</h1><form class="form" id="lf">
      <label><span>Lambarka</span><input name="phone" required autocomplete="username"></label>
      <label><span>Password</span><input name="password" type="password" required autocomplete="current-password"></label>
      <p class="err" id="le"></p><button class="b pri">Soo gal</button></form></div>`;
    $('#lf').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
        if (r.user.role !== 'admin') throw new Error('Akoonkan admin ma aha.');
        state.token = r.token; localStorage.setItem('admin_token', r.token); state.me = r.user; shell();
      } catch (err) { $('#le').textContent = err.message; }
    };
  }

  // ---------- shell ----------
  const TABS = [['dashboard', 'Guudmar'], ['pending', 'Codsiyada'], ['transactions', 'Macaamillada'], ['users', 'Isticmaalayaasha'], ['sms', 'SMS Agent'], ['methods', 'Hababka lacagta'], ['notifications', 'Ogeysiisyada'], ['settings', 'Dejinta']];
  function shell() {
    root.innerHTML = `<div class="layout"><aside>
        <h1><svg width="28" height="28" viewBox="0 0 96 96"><circle cx="48" cy="48" r="30" fill="none" stroke="#fff" stroke-width="10"/><path d="M34 48l10 10 18-20" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg> Admin</h1>
        <nav>${TABS.map(([k, l]) => `<button data-tab="${k}">${l}${k === 'pending' ? '<span class="cnt" id="pcnt" hidden></span>' : ''}</button>`).join('')}</nav>
        <div class="foot">${esc(state.me?.name || '')} · +${esc(state.me?.phone || '')}<br><button id="out">Ka bax</button></div>
      </aside><main id="main"></main></div>`;
    root.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => go(b.dataset.tab)));
    $('#out').onclick = () => { api('/auth/logout', { method: 'POST' }).catch(() => {}); state.token = null; localStorage.removeItem('admin_token'); renderLogin(); };
    go(state.tab);
  }
  function go(tab) {
    state.tab = tab;
    root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    ({ dashboard, pending, transactions, users, sms: smsTab, methods, notifications, settings })[tab]().catch((e) => toast(e.message, true));
  }
  function setPending(n) {
    state.pending = n; const c = $('#pcnt'); if (!c) return;
    c.hidden = !n; c.textContent = n; document.title = n ? `(${n}) Admin` : 'Admin';
  }

  // ---------- dashboard ----------
  async function dashboard() {
    const [s, xbet] = await Promise.all([api('/admin/stats'), api('/admin/onexbet')]); setPending(s.pending);
    const max = Math.max(1, ...s.by_method.map((m) => m.dep + m.wit));
    $('#main').innerHTML = `<h2>Guudmar</h2>
      <div class="cards">
        <div class="card ${s.pending ? 'alert' : ''}"><small>Codsiyo sugaya</small><b>${s.pending}</b></div>
        <div class="card"><small>SMS Agent</small><b>${agentBadge(s.agent_last_seen)}</b></div>
        <div class="card"><small>Si toos ah maanta</small><b>${s.auto_today}</b></div>
        <div class="card ${s.sms_unmatched ? 'alert' : ''}"><small>SMS aan la xirin (24s)</small><b>${s.sms_unmatched}</b></div>
        <div class="card"><small>Dhigasho maanta</small><b>${money(s.deposits_today)}</b></div>
        <div class="card"><small>La bixid maanta</small><b>${money(s.withdraws_today)}</b></div>
        <div class="card"><small>Khidmad maanta</small><b>${money(s.fees_today)}</b></div>
        <div class="card"><small>Haraaga isticmaalayaasha</small><b>${money(s.total_balance)}</b></div>
        <div class="card"><small>Xaniban</small><b>${money(s.total_frozen)}</b></div>
        <div class="card"><small>Isticmaalayaal</small><b>${s.users}</b></div>
        <div class="card"><small>Cusub maanta</small><b>${s.users_today}</b></div>
      </div>
      ${xbet.configured ? `<div class="panel"><h3>1xBet Cashdesk</h3>
        ${xbet.error ? `<p style="color:var(--red);margin:0 0 10px">${esc(xbet.error)}</p>`
          : `<div class="cards" style="margin-bottom:10px"><div class="card"><small>Haraaga cashdesk-ka</small><b>${xbet.balance ?? '—'}</b></div><div class="card"><small>Limit</small><b>${xbet.limit ?? '—'}</b></div></div>`}
        <form class="toolbar" id="xlk" style="margin:0"><input name="id" placeholder="Hubi ID-ga ciyaaryahan 1xBet" inputmode="numeric"><button class="b">Hubi</button><span id="xlr"></span></form>
      </div>` : ''}
      <div class="panel"><h3>7-dii maalmood ee la soo dhaafay · habab kasta</h3>
        <div class="legend"><span><i style="background:var(--green)"></i>Dhigasho</span><span><i style="background:var(--red)"></i>La bixid</span></div>
        <div class="bars">${s.by_method.map((m) => `<div class="bar"><span>${esc(m.name)}</span>
          <div class="track"><div class="dep" style="width:${(m.dep / max) * 100}%"></div><div class="wit" style="width:${(m.wit / max) * 100}%"></div></div>
          <span style="text-align:right">${money(m.dep + m.wit)}</span></div>`).join('')}</div></div>`;
    const lk = $('#xlk');
    if (lk) lk.onsubmit = async (e) => {
      e.preventDefault();
      const out = $('#xlr'); out.textContent = '…';
      try { const p = await api(`/admin/onexbet/player/${encodeURIComponent(lk.id.value.trim())}`); out.innerHTML = `<b>${esc(p.name)}</b> · userId ${esc(p.userId)} · <b>currencyId ${esc(p.currencyId)}</b>`; }
      catch (err) { out.innerHTML = `<span style="color:var(--red)">${esc(err.message)}</span>`; }
    };
  }

  // ---------- transactions ----------
  function txTable(rows, withActions) {
    if (!rows.length) return '<div class="empty">Wax lama helin.</div>';
    return `<table><thead><tr><th>Ref / Waqti</th><th>Isticmaale</th><th>Nooca</th><th>Habka</th><th>Akoon / ID</th><th class="num">Lacag</th><th class="num">Net</th><th>Xaalad</th><th></th></tr></thead><tbody>
      ${rows.map((t) => `<tr>
        <td><div class="mono">${esc(t.ref)}</div><div class="sub">${when(t.created_at)}</div></td>
        <td>${esc(t.user.name)}<div class="sub">+${esc(t.user.phone)} · ${esc(t.user.wallet_id)}</div></td>
        <td><span class="tag ${t.type}">${TYPE[t.type]}</span></td>
        <td>${mtag(t.method)}</td>
        <td><div class="mono">${esc(t.account) || '—'}</div>${t.proof ? `<div class="sub mono">ID: ${esc(t.proof)}</div>` : ''}</td>
        <td class="num">${money(t.amount, 4)}</td><td class="num">${money(t.net, 4)}</td>
        <td><span class="tag ${t.status}">${STATUS[t.status]}</span></td>
        <td><div class="row-actions">${withActions && t.status === 'pending'
          ? `<button class="b ok" data-approve="${t.id}">Ansixi</button><button class="b no" data-reject="${t.id}">Diid</button>` : ''}
          <button class="b" data-view="${t.id}">Eeg</button></div></td></tr>`).join('')}</tbody></table>`;
  }
  function bindTx(container, rows, reload) {
    container.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const t = rows.find((r) => r.id === Number(b.dataset.approve || b.dataset.reject || b.dataset.view)); if (!t) return;
      if (b.dataset.view) return viewTx(t, reload);
      decide(t, b.dataset.approve ? 'approve' : 'reject', reload);
    };
  }
  function decide(t, action, reload) {
    const verb = action === 'approve' ? 'Ansixi' : 'Diid';
    const hint = t.type === 'deposit'
      ? (action === 'approve' ? `Hubi inaad heshay ${money(t.amount)} (ID: ${esc(t.proof)}) kahor intaadan ansixin. ${money(t.net, 4)} ayaa lagu shubayaa akoonka isticmaalaha.` : 'Lacag lagama jarayo isticmaalaha.')
      : (action === 'approve' ? `Hubi inaad u dirtay ${money(t.net, 4)} → ${esc(t.method?.name)} ${esc(t.account)} kahor intaadan ansixin.` : `${money(t.amount, 4)} ayaa dib loogu celinayaa haraaga isticmaalaha.`);
    modal(`<h3>${verb} · ${esc(t.ref)}</h3><p>${hint}</p>
      <form class="form" id="df"><label class="full"><span>Fiiro (waxaa arkaya isticmaalaha)</span><input name="note" placeholder="${action === 'reject' ? 'Tusaale: ID-ga macaamilka lama helin' : 'Ikhtiyaari'}"></label></form>
      <p class="err" id="de"></p>
      <div class="foot"><button class="b" data-close>Jooji</button><button class="b ${action === 'approve' ? 'ok' : 'no'}" id="dgo">${verb}</button></div>`, (m) => {
      m.querySelector('#dgo').onclick = async (ev) => {
        ev.target.disabled = true;
        try { await api(`/admin/transactions/${t.id}/${action}`, { method: 'POST', body: { note: m.querySelector('[name=note]').value } }); closeModal(); toast(`${verb}: ${t.ref}`); reload(); }
        catch (err) { m.querySelector('#de').textContent = err.message; ev.target.disabled = false; }
      };
    });
  }
  function viewTx(t, reload) {
    modal(`<h3>${esc(t.ref)}</h3><div class="kv">
      <span>Nooca</span><b>${TYPE[t.type]} ${t.method ? '· ' + esc(t.method.name) : ''}</b>
      <span>Isticmaale</span><b>${esc(t.user.name)} · +${esc(t.user.phone)} · ${esc(t.user.wallet_id)}</b>
      <span>Lacag</span><b>${money(t.amount, 4)}</b><span>Khidmad</span><b>${money(t.fee, 4)}</b><span>Net</span><b>${money(t.net, 4)}</b>
      <span>Akoonka</span><b class="mono">${esc(t.account) || '—'}</b><span>ID / Code</span><b class="mono">${esc(t.proof) || '—'}</b>
      <span>Xaalad</span><b><span class="tag ${t.status}">${STATUS[t.status]}</span></b>
      <span>La sameeyay</span><b>${when(t.created_at)}</b><span>La xaliyay</span><b>${when(t.processed_at)}</b>
      <span>Fiiro</span><b>${esc(t.note) || '—'}</b></div>
      <div class="foot">${t.status === 'pending' ? '<button class="b no" id="vr">Diid</button><button class="b ok" id="va">Ansixi</button>' : ''}<button class="b" data-close>Xir</button></div>`, (m) => {
      const a = m.querySelector('#va'); if (a) a.onclick = () => decide(t, 'approve', reload);
      const r = m.querySelector('#vr'); if (r) r.onclick = () => decide(t, 'reject', reload);
    });
  }

  async function pending() {
    const rows = await api('/admin/transactions?status=pending&limit=500'); setPending(rows.length);
    $('#main').innerHTML = `<h2>Codsiyada sugaya (${rows.length})</h2><div class="panel" id="pt">${txTable(rows.reverse(), true)}</div>`;
    bindTx($('#pt'), rows, pending);
  }

  async function transactions() {
    const f = state.txFilter;
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const rows = await api(`/admin/transactions?limit=300&${qs}`);
    $('#main').innerHTML = `<h2>Macaamillada</h2>
      <div class="toolbar">
        <input id="q" placeholder="Raadi ref, lambar, ID…" value="${esc(f.q)}">
        <select id="st"><option value="">Xaalad kasta</option>${['pending', 'completed', 'rejected'].map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${STATUS[s]}</option>`).join('')}</select>
        <select id="ty"><option value="">Nooc kasta</option>${Object.entries(TYPE).map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="b" id="csv">Soo deji CSV</button>
      </div><div class="panel" id="tt">${txTable(rows, true)}</div>`;
    const upd = () => { f.q = $('#q').value.trim(); f.status = $('#st').value; f.type = $('#ty').value; transactions(); };
    $('#q').onchange = upd; $('#st').onchange = upd; $('#ty').onchange = upd;
    $('#csv').onclick = () => {
      const head = ['ref', 'created_at', 'processed_at', 'user', 'phone', 'type', 'method', 'account', 'proof', 'amount', 'fee', 'net', 'status', 'note'];
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = rows.map((t) => [t.ref, t.created_at, t.processed_at, t.user.name, t.user.phone, t.type, t.method?.name, t.account, t.proof, t.amount, t.fee, t.net, t.status, t.note].map(q).join(','));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' }));
      a.download = `transactions-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    };
    bindTx($('#tt'), rows, transactions);
  }

  // ---------- SMS agent ----------
  function agentBadge(last) {
    if (!last) return '<span class="tag blocked">Weli ma xirmin</span>';
    const mins = (Date.now() - new Date(last.replace(' ', 'T') + 'Z')) / 60000;
    return mins < 15 ? '<span class="tag active">Online</span>' : `<span class="tag pending">${mins < 120 ? Math.round(mins) + ' daq' : when(last)}</span>`;
  }
  const SMS_ST = { matched: ['completed', 'La xiray ✓'], unmatched: ['pending', 'Sugaya'], ignored: ['adjust', 'La iska dhaafay'], duplicate: ['rejected', 'Labanlaab'] };
  async function smsTab() {
    const [ag, rows] = await Promise.all([api('/admin/agent'), api(`/admin/sms${state.smsSt ? '?status=' + state.smsSt : ''}`)]);
    const curl = `curl -X POST '${ag.webhook}' -H 'X-Agent-Key: ${ag.key}' -H 'Content-Type: application/json' -d '{"from":"EVCPlus","text":"Waxaad $1 ka heshay 615000000"}'`;
    $('#main').innerHTML = `<h2>SMS Agent · Dhigasho toos ah</h2>
      <div class="panel"><h3>Xaaladda taleefanka agent-ka: ${agentBadge(ag.last_seen)}</h3>
        <p style="color:var(--muted);margin-top:0">Ku rakib taleefanka ay ku jiraan SIM-yada EVC / Zaad / Sahal app <b>SMS forwarder</b> ah (Android), una dir SMS kasta oo soo gala URL-kan:</p>
        <div class="kv"><span>Webhook URL</span><b class="mono">${esc(ag.webhook)} <button class="b" data-copy="${esc(ag.webhook)}">Koobiyee</button></b>
          <span>Header</span><b class="mono">X-Agent-Key: ${esc(ag.key)} <button class="b" data-copy="${esc(ag.key)}">Koobiyee</button></b>
          <span>Ama URL buuxa</span><b class="mono">${esc(ag.webhook)}?key=${esc(ag.key)} <button class="b" data-copy="${esc(ag.webhook + '?key=' + ag.key)}">Koobiyee</button></b>
          <span>Body (JSON)</span><b class="mono">{"from": "%from%", "text": "%text%"}</b>
          <span>Tijaabo (curl)</span><b class="mono" style="font-size:11px">${esc(curl)}</b></div>
        <div class="toolbar" style="margin-top:12px;margin-bottom:0"><button class="b no" id="rot">Beddel furaha (key)</button></div>
      </div>
      <div class="panel"><h3>Tijaabi SMS (iyadoo aan taleefan la isticmaalin)</h3><form class="form" id="simf">
        <label><span>Diraha (sender)</span><input name="sender" value="192"></label>
        <label class="full"><span>Qoraalka SMS-ka</span><textarea name="body" rows="2">[-EVCPLUS-] waxaad $5 ka heshay 0615551234, Tar: 05/12/26 16:11:45 haraagagu waa $2,542.61.</textarea></label>
        <div><button class="b pri">Dir</button></div></form><p id="simr" style="margin-bottom:0"></p></div>
      <div class="toolbar"><select id="smsst"><option value="">Dhammaan</option>${Object.entries(SMS_ST).map(([k, [, l]]) => `<option value="${k}" ${state.smsSt === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="panel" id="smst">${rows.length ? `<table><thead><tr><th>Waqti</th><th>SMS</th><th>Habka</th><th>Diraha</th><th class="num">Lacag</th><th>TID</th><th>Xaalad</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td class="sub" style="white-space:nowrap">${when(r.received_at)}</td>
          <td style="max-width:360px"><div class="sub">${esc(r.sender)}</div>${esc(r.body)}</td>
          <td>${r.method ? `<span class="mlogo" style="background:${esc(r.method.color)};color:${esc(r.method.text_color)}">${esc(r.method.name)}</span>` : '—'}</td>
          <td class="mono">${esc(r.phone) || '—'}</td><td class="num">${r.amount == null ? '—' : money(r.amount)}</td><td class="mono">${esc(r.tid) || '—'}</td>
          <td><span class="tag ${SMS_ST[r.status][0]}">${SMS_ST[r.status][1]}</span>
            ${r.transaction ? `<div class="sub">${esc(r.transaction.ref)} · ${esc(r.transaction.user)}</div>` : r.note ? `<div class="sub">${esc(r.note)}</div>` : ''}</td>
          <td><div class="row-actions">${r.status === 'unmatched' || (r.status === 'ignored' && r.amount) ? `<button class="b ok" data-link="${r.id}">Ku xir</button>` : ''}
            ${r.status === 'unmatched' ? `<button class="b" data-ign="${r.id}">Iska dhaaf</button>` : ''}</div></td></tr>`).join('')}</tbody></table>`
        : '<div class="empty">Weli SMS lama helin.</div>'}</div>`;
    $('#main').querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => { navigator.clipboard.writeText(b.dataset.copy).then(() => toast('Waa la koobiyeeyay')); }));
    $('#rot').onclick = async () => {
      if (!confirm('Furaha cusub ka dib, taleefanka agent-ka waa in lagu cusbooneysiiyaa. Sii wad?')) return;
      await api('/admin/agent/rotate', { method: 'POST' }); smsTab();
    };
    $('#smsst').onchange = (e) => { state.smsSt = e.target.value; smsTab(); };
    $('#simf').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api('/admin/sms/simulate', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
        $('#simr').innerHTML = r.matched ? `<span class="tag completed">La xiray: ${esc(r.matched.ref)} · ${esc(r.matched.user.name)} · ${money(r.matched.net)}</span>`
          : `<span class="tag ${SMS_ST[r.sms.status][0]}">${SMS_ST[r.sms.status][1]}</span> ${esc(r.sms.note)} · lacag: ${r.sms.amount ?? '—'} · lambar: ${esc(r.sms.phone) || '—'} · TID: ${esc(r.sms.tid) || '—'}`;
        setTimeout(smsTab, 1500);
      } catch (err) { toast(err.message, true); }
    };
    $('#smst').onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const r = rows.find((x) => x.id === Number(b.dataset.link || b.dataset.ign)); if (!r) return;
      if (b.dataset.ign) { await api(`/admin/sms/${r.id}/ignore`, { method: 'POST' }); return smsTab(); }
      const pend = (await api('/admin/transactions?status=pending&type=deposit&limit=200')).filter((t) => !r.method_id || t.method?.name === r.method?.name);
      modal(`<h3>Ku xir SMS-ka codsi dhigasho</h3><p class="sub">${esc(r.body)}</p>
        <p>Lacagta <b>${money(r.amount)}</b> ayaa lagu shubayaa codsiga aad doorato (khidmadda kadib).</p>
        ${pend.length ? `<table><tbody>${pend.map((t) => `<tr><td class="mono">${esc(t.ref)}<div class="sub">${when(t.created_at)}</div></td><td>${esc(t.user.name)}<div class="sub">${esc(t.account)}</div></td><td>${mtag(t.method)}</td><td class="num">${money(t.amount)}</td><td><button class="b ok" data-pick="${t.id}">Dooro</button></td></tr>`).join('')}</tbody></table>`
          : '<div class="empty">Codsi dhigasho oo sugaya ma jiro.</div>'}
        <div class="foot"><button class="b" data-close>Jooji</button></div>`, (m) => {
        m.onclick = async (ev) => {
          const pb = ev.target.closest('[data-pick]'); if (!pb) return;
          try { const t = await api(`/admin/sms/${r.id}/match`, { method: 'POST', body: { transaction_id: Number(pb.dataset.pick) } }); closeModal(); toast(`La xiray: ${t.ref}`); smsTab(); }
          catch (err) { toast(err.message, true); }
        };
      });
    };
  }

  // ---------- users ----------
  async function users() {
    const rows = await api(`/admin/users?q=${encodeURIComponent(state.userQ)}`);
    $('#main').innerHTML = `<h2>Isticmaalayaasha</h2>
      <div class="toolbar"><input id="uq" placeholder="Raadi magac, lambar, wallet ID…" value="${esc(state.userQ)}"></div>
      <div class="panel" id="ut">${rows.length ? `<table><thead><tr><th>Magac</th><th>Wallet ID</th><th>Promocode</th><th class="num">Haraaga</th><th class="num">Xaniban</th><th class="num">Dhibco</th><th>Xaalad</th><th>Diiwaan</th><th></th></tr></thead><tbody>
      ${rows.map((u) => `<tr><td>${esc(u.name)} ${u.role === 'admin' ? '<span class="tag adjust">admin</span>' : ''}<div class="sub">+${esc(u.phone)}</div></td>
        <td class="mono">${esc(u.wallet_id)}</td><td class="mono">${esc(u.promo_code)}</td>
        <td class="num">${money(u.balance, 4)}</td><td class="num">${money(u.frozen, 4)}</td><td class="num">${u.points}</td>
        <td><span class="tag ${u.status}">${STATUS[u.status]}</span></td><td class="sub">${esc(u.created_at.slice(0, 10))}</td>
        <td><div class="row-actions"><button class="b" data-hist="${u.id}">Taariikh</button><button class="b" data-adj="${u.id}">Hagaaji</button>
          <button class="b" data-pw="${u.id}">Password</button>
          <button class="b ${u.status === 'active' ? 'no' : 'ok'}" data-block="${u.id}">${u.status === 'active' ? 'Xanib' : 'Fur'}</button></div></td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">Wax lama helin.</div>'}</div>`;
    $('#uq').onchange = (e) => { state.userQ = e.target.value.trim(); users(); };
    $('#ut').onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const u = rows.find((r) => r.id === Number(b.dataset.hist || b.dataset.adj || b.dataset.block || b.dataset.pw)); if (!u) return;
      if (b.dataset.block) {
        const status = u.status === 'active' ? 'blocked' : 'active';
        if (!confirm(`${status === 'blocked' ? 'Xanib' : 'Fur'} ${u.name}?`)) return;
        try { await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { status } }); toast('Waa la cusbooneysiiyay'); users(); } catch (err) { toast(err.message, true); }
      } else if (b.dataset.adj) {
        modal(`<h3>Hagaaji haraaga · ${esc(u.name)}</h3><p>Haraaga hadda: <b>${money(u.balance, 4)}</b>. Geli tiro taban (−) si aad u jarto.</p>
          <form class="form" id="af"><label><span>Lacagta ($)</span><input name="amount" type="number" step="0.0001" required></label>
          <label><span>Sababta</span><input name="note" required placeholder="Tusaale: bonus"></label></form><p class="err" id="ae"></p>
          <div class="foot"><button class="b" data-close>Jooji</button><button class="b pri" id="ago">Kaydi</button></div>`, (m) => {
          m.querySelector('#ago').onclick = async () => {
            try { await api(`/admin/users/${u.id}/adjust`, { method: 'POST', body: Object.fromEntries(new FormData(m.querySelector('#af'))) }); closeModal(); toast('Waa la hagaajiyay'); users(); }
            catch (err) { m.querySelector('#ae').textContent = err.message; }
          };
        });
      } else if (b.dataset.pw) {
        modal(`<h3>Deji password cusub · ${esc(u.name)}</h3><form class="form" id="pf"><label class="full"><span>Password cusub</span><input name="password" minlength="6" required></label></form>
          <p class="err" id="pe"></p><div class="foot"><button class="b" data-close>Jooji</button><button class="b pri" id="pgo">Kaydi</button></div>`, (m) => {
          m.querySelector('#pgo').onclick = async () => {
            try { await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { password: m.querySelector('[name=password]').value } }); closeModal(); toast('Password-ka waa la beddelay'); }
            catch (err) { m.querySelector('#pe').textContent = err.message; }
          };
        });
      } else if (b.dataset.hist) {
        const txs = await api(`/admin/transactions?user_id=${u.id}&limit=100`);
        modal(`<h3>Taariikhda · ${esc(u.name)}</h3><div style="overflow:auto">${txs.length ? `<table><tbody>${txs.map((t) => `<tr><td class="mono">${esc(t.ref)}<div class="sub">${when(t.created_at)}</div></td><td><span class="tag ${t.type}">${TYPE[t.type]}</span></td><td>${mtag(t.method)}</td><td class="num">${money(t.amount, 4)}</td><td><span class="tag ${t.status}">${STATUS[t.status]}</span></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Ma jiro.</div>'}</div>
          <div class="foot"><button class="b" data-close>Xir</button></div>`);
      }
    };
  }

  // ---------- methods ----------
  async function methods() {
    const rows = await api('/admin/methods');
    $('#main').innerHTML = `<h2>Hababka lacagta</h2>
      <p style="color:var(--muted);margin-top:-8px">Riix habka aad rabto inaad wax ka beddesho.</p>
      <div class="toolbar"><button class="b" id="add">+ Ku dar hab cusub</button></div>
      <div class="panel" id="mt"><table><thead><tr><th>Habka</th><th>Nooc</th><th>Lambarkayaga</th><th class="num">Khidmad dhig/bix</th><th class="num">Min / Max</th><th>Dhigasho</th><th>La bixid</th><th></th></tr></thead><tbody>
      ${rows.map((m) => `<tr data-edit="${m.id}" style="cursor:pointer"><td>${mtag(m)}</td><td>${m.kind === 'mobile' ? 'Mobile money' : 'Sharad'}${m.auto ? ' <span class="tag active">⚡ toos</span>' : ''}</td><td class="mono">${esc(m.account_number) || '<span style="color:var(--red)">lama gelin</span>'}</td>
        <td class="num">${m.deposit_fee_pct}% / ${m.withdraw_fee_pct}%</td><td class="num">${money(m.min_amount)} / ${money(m.max_amount)}</td>
        <td><span class="tag ${m.deposit_enabled ? 'active' : 'blocked'}">${m.deposit_enabled ? 'Furan' : 'Xiran'}</span></td>
        <td><span class="tag ${m.withdraw_enabled ? 'active' : 'blocked'}">${m.withdraw_enabled ? 'Furan' : 'Xiran'}</span></td>
        <td><div class="row-actions"><button class="b" data-edit="${m.id}">Wax ka beddel</button></div></td></tr>`).join('')}</tbody></table></div>`;
    $('#add').onclick = () => editMethod(null);
    $('#mt').onclick = (e) => { const b = e.target.closest('[data-edit]'); if (b) editMethod(rows.find((m) => m.id === Number(b.dataset.edit))); };
  }
  function editMethod(m) {
    const v = m || { name: '', kind: 'mobile', color: '#5a0000', text_color: '#ffffff', logo_url: '', account_number: '', instructions: '', account_label: 'Lambarka', deposit_fee_pct: 0, withdraw_fee_pct: 0, min_amount: 0.1, max_amount: 1000, deposit_enabled: true, withdraw_enabled: true, sort: 0 };
    modal(`<h3>${m ? 'Wax ka beddel · ' + esc(m.name) : 'Hab cusub'}</h3><form class="form" id="mf">
      <label><span>Magaca</span><input name="name" value="${esc(v.name)}" required></label>
      <label><span>Nooca</span><select name="kind"><option value="mobile" ${v.kind === 'mobile' ? 'selected' : ''}>Mobile money</option><option value="betting" ${v.kind === 'betting' ? 'selected' : ''}>Akoon sharad</option></select></label>
      <label><span>Lambarkayaga / akoonkayaga (halka lacagta loo diro)</span><input name="account_number" value="${esc(v.account_number)}"></label>
      <label><span>Magaca goobta isticmaalaha</span><input name="account_label" value="${esc(v.account_label)}"></label>
      <label><span>Khidmadda dhigashada (%)</span><input name="deposit_fee_pct" type="number" step="0.01" value="${v.deposit_fee_pct}"></label>
      <label><span>Khidmadda la bixidda (%)</span><input name="withdraw_fee_pct" type="number" step="0.01" value="${v.withdraw_fee_pct}"></label>
      <label><span>Ugu yaraan ($)</span><input name="min_amount" type="number" step="0.01" value="${v.min_amount}"></label>
      <label><span>Ugu badnaan ($)</span><input name="max_amount" type="number" step="0.01" value="${v.max_amount}"></label>
      <label><span>Midabka asalka</span><input name="color" type="color" value="${esc(v.color)}"></label>
      <label><span>Midabka qoraalka</span><input name="text_color" type="color" value="${esc(v.text_color)}"></label>
      <label class="full"><span>Logo URL (ikhtiyaari — isticmaal kaliya logo aad xaq u leedahay)</span><input name="logo_url" value="${esc(v.logo_url)}" placeholder="https://…"></label>
      <label class="full"><span>SMS keywords — erayada lagu garto SMS-ka habkan (kala saar comma). Haddii la buuxiyo, dhigashadu way toos noqoneysaa.</span><input name="sms_keywords" value="${esc(v.sms_keywords || '')}" placeholder="EVCPlus,192"></label>
      <label class="full"><span>USSD lacag dirid ({number} iyo {amount})</span><input name="ussd_template" value="${esc(v.ussd_template || '')}" placeholder="*712*{number}*{amount}#"></label>
      <label class="full"><span>Tilmaamaha isticmaalaha</span><textarea name="instructions" rows="3">${esc(v.instructions)}</textarea></label>
      <label class="chk"><input type="checkbox" name="deposit_enabled" ${v.deposit_enabled ? 'checked' : ''}> Dhigasho furan</label>
      <label class="chk"><input type="checkbox" name="withdraw_enabled" ${v.withdraw_enabled ? 'checked' : ''}> La bixid furan</label>
      <label><span>Kala horreynta</span><input name="sort" type="number" value="${v.sort}"></label>
      </form><p class="err" id="me"></p>
      <div class="foot"><button class="b" data-close>Jooji</button><button class="b pri" id="mgo">Kaydi</button></div>`, (el) => {
      el.querySelector('#mgo').onclick = async () => {
        const f = el.querySelector('#mf');
        const body = Object.fromEntries(new FormData(f));
        body.deposit_enabled = f.deposit_enabled.checked; body.withdraw_enabled = f.withdraw_enabled.checked;
        try { await api(m ? `/admin/methods/${m.id}` : '/admin/methods', { method: m ? 'PATCH' : 'POST', body }); closeModal(); toast('Waa la kaydiyay'); methods(); }
        catch (err) { el.querySelector('#me').textContent = err.message; }
      };
    });
  }

  // ---------- notifications ----------
  async function notifications() {
    const rows = await api('/admin/notifications');
    $('#main').innerHTML = `<h2>Ogeysiisyada</h2>
      <div class="panel"><h3>U dir ogeysiis dhammaan isticmaalayaasha</h3><form class="form" id="nf">
        <label class="full"><span>Cinwaan</span><input name="title" required></label>
        <label class="full"><span>Fariin</span><textarea name="body" rows="3"></textarea></label>
        <div><button class="b pri">Dir</button></div></form></div>
      <div class="panel"><h3>Kuwii hore</h3>${rows.length ? `<table><tbody>${rows.map((n) => `<tr><td><b>${esc(n.title)}</b><div class="sub">${esc(n.body)}</div></td><td class="sub" style="white-space:nowrap">${when(n.created_at)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Ma jiro.</div>'}</div>`;
    $('#nf').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/admin/notifications', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Waa la diray'); notifications(); } catch (err) { toast(err.message, true); }
    };
  }

  // ---------- settings ----------
  async function settings() {
    const s = await api('/admin/settings');
    const L = { app_name: 'Magaca app-ka', whatsapp: 'WhatsApp-ka taageerada (lambar caalami ah, tusaale 2526…)', announcement: 'Ogeysiiska bogga hore', points_per_dollar: 'Dhibco $1 kasta', point_value: 'Qiimaha 1 dhibic ($)', min_redeem_points: 'Ugu yaraan dhibcaha la beddeli karo', referral_points: 'Dhibcaha promocode-ka (casuumaad)', sms_match_window_minutes: 'SMS: muddada codsiga lagu xiri karo (daqiiqo)', sms_incoming_words: 'SMS: erayada lacag soo gashay (comma)', onexbet_currency_id: '1xBet currencyId (USD) — ka hel "Hubi" ee Guudmar' };
    $('#main').innerHTML = `<h2>Dejinta</h2><div class="panel"><form class="form" id="sf">
      ${Object.entries(L).map(([k, l]) => `<label class="${k === 'announcement' || k === 'sms_incoming_words' ? 'full' : ''}"><span>${l}</span><input name="${k}" value="${esc(s[k])}"></label>`).join('')}
      <div><button class="b pri">Kaydi</button></div></form></div>
      <div class="panel"><h3>Password-kaaga</h3><form class="form" id="pwf">
        <label><span>Password-kii hore</span><input name="old_password" type="password" required></label>
        <label><span>Password cusub</span><input name="new_password" type="password" minlength="6" required></label>
        <div><button class="b pri">Beddel</button></div></form></div>`;
    $('#sf').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/admin/settings', { method: 'PATCH', body: Object.fromEntries(new FormData(e.target)) }); toast('Waa la kaydiyay'); } catch (err) { toast(err.message, true); }
    };
    $('#pwf').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/me/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Password-ka waa la beddelay'); e.target.reset(); } catch (err) { toast(err.message, true); }
    };
  }

  // Poll for new pending requests.
  setInterval(async () => {
    if (!state.token || document.hidden || !$('#modal').hidden) return;
    try {
      const s = await api('/admin/stats');
      if (s.pending > state.pending) toast(`${s.pending - state.pending} codsi cusub!`);
      setPending(s.pending);
      if (state.tab === 'pending' || state.tab === 'dashboard') go(state.tab);
    } catch { /* ignore */ }
  }, 15000);

  // ---------- boot ----------
  (async () => {
    if (!state.token) return renderLogin();
    try { const r = await api('/me'); if (r.user.role !== 'admin') throw new Error(); state.me = r.user; shell(); }
    catch { state.token = null; localStorage.removeItem('admin_token'); renderLogin(); }
  })();
})();
