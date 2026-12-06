/* Wallet app — vanilla JS single-page app (Somali UI). */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const root = $('#root');
  const state = {
    token: localStorage.getItem('token'),
    me: null, unread: 0, pending: 0, pointsCfg: null,
    config: {}, methods: [], txs: [],
    view: 'home', hide: localStorage.getItem('hide') === '1', actFilter: 'all',
  };

  // ---------- utils ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n, d = 2) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
  const when = (s) => {
    const d = new Date(s.replace(' ', 'T') + 'Z');
    const today = new Date().toDateString() === d.toDateString();
    const t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return today ? t : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} · ${t}`;
  };
  const TYPE = { deposit: 'Dhigasho', withdraw: 'La Bixid', redeem: 'Dhibco → Lacag', adjust: 'Hagaajin' };
  const STATUS = { completed: 'completed', pending: 'sugaya', rejected: 'la diiday' };

  async function api(path, opts = {}) {
    const res = await fetch(`/api${path}`, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && state.token) { logout(true); }
    if (!res.ok) throw new Error(data.error || 'Cilad ayaa dhacday.');
    return data;
  }

  let toastT;
  function toast(msg, bad = false) {
    const t = $('#toast'); t.textContent = msg; t.className = bad ? 'bad' : ''; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2800);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Waa la koobiyeeyay'); } catch { toast(text); }
  }

  const ICON = {
    eye: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/></svg>',
    up: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#3ddc84" stroke-width="2.4"><circle cx="12" cy="12" r="10"/><path d="M12 17V7M7.5 11.5 12 7l4.5 4.5"/></svg>',
    down: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#e03131" stroke-width="2.4"><circle cx="12" cy="12" r="10"/><path d="M12 7v10M7.5 12.5 12 17l4.5-4.5"/></svg>',
    copy: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    wallet: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M16 12h2"/></svg>',
    tag: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" opacity=".8"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-6z"/></svg>',
    home: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>',
    bell: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/></svg>',
    clock: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    user: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    swap: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
    wa: '<svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.6.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z"/></svg>',
    brand: '<svg width="34" height="34" viewBox="0 0 96 96"><circle cx="48" cy="48" r="30" fill="none" stroke="#5a0000" stroke-width="10"/><path d="M34 48l10 10 18-20" fill="none" stroke="#5a0000" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };

  const mlogo = (m, cls = 'mlogo') => !m ? `<div class="${cls}" style="background:var(--brand-soft);color:var(--brand)">★</div>`
    : m.logo_url ? `<div class="${cls}"><img src="${esc(m.logo_url)}" alt=""></div>`
      : `<div class="${cls}" style="background:${esc(m.color)};color:${esc(m.text_color)}">${esc(m.name)}</div>`;

  // ---------- data ----------
  async function loadAll() {
    const [me, txs, methods] = await Promise.all([api('/me'), api('/transactions?limit=50'), api('/methods')]);
    state.me = me.user; state.unread = me.unread; state.pending = me.pending; state.pointsCfg = me.points;
    state.txs = txs; state.methods = methods;
  }
  async function refresh() {
    if (!state.token) return;
    try { await loadAll(); if ($('#sheet').hidden) render(); } catch { /* offline */ }
  }

  function logout(silent) {
    if (!silent && state.token) api('/auth/logout', { method: 'POST' }).catch(() => {});
    state.token = null; state.me = null; localStorage.removeItem('token');
    closeSheet(); render();
  }

  // ---------- views ----------
  function render() {
    if (!state.token || !state.me) return renderAuth();
    const v = { home: viewHome, notifications: viewNotifications, activity: viewActivity, profile: viewProfile }[state.view] || viewHome;
    root.innerHTML = v() + nav() + `<a class="wa" href="https://wa.me/${esc(state.config.whatsapp || '')}" target="_blank" rel="noopener" aria-label="WhatsApp">${ICON.wa}</a>`;
    if (state.view === 'notifications') loadNotifications();
  }

  function renderAuth(mode = 'login') {
    root.innerHTML = `
      <div class="auth">
        <div class="logo"><svg width="40" height="40" viewBox="0 0 96 96"><circle cx="48" cy="48" r="30" fill="none" stroke="#fff" stroke-width="10"/><path d="M34 48l10 10 18-20" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
        <h1>${esc(state.config.app_name || 'Wallet')}</h1>
        <p class="sub">Dhigasho iyo la bixid degdeg ah.</p>
        <div class="tabs"><button data-mode="login" class="${mode === 'login' ? 'on' : ''}">Soo gal</button><button data-mode="register" class="${mode === 'register' ? 'on' : ''}">Is diiwaangeli</button></div>
        <form id="auth-form" autocomplete="on">
          ${mode === 'register' ? '<label class="field"><span>Magaca oo buuxa</span><input name="name" required autocomplete="name"></label>' : ''}
          <label class="field"><span>Lambarka taleefanka</span><input name="phone" required inputmode="tel" placeholder="252 61 xxx xxxx" autocomplete="tel"></label>
          <label class="field"><span>Password</span><input name="password" type="password" required minlength="6" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>
          ${mode === 'register' ? '<label class="field"><span>Promocode (ikhtiyaari)</span><input name="promo_code" style="text-transform:uppercase"></label>' : ''}
          <p class="err" id="auth-err"></p>
          <button class="btn" type="submit">${mode === 'login' ? 'Soo gal' : 'Samee akoon'}</button>
        </form>
      </div>`;
    root.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => renderAuth(b.dataset.mode)));
    $('#auth-form').onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        const body = Object.fromEntries(new FormData(e.target));
        const r = await api(`/auth/${mode}`, { method: 'POST', body });
        state.token = r.token; localStorage.setItem('token', r.token);
        await loadAll(); state.view = 'home'; render();
      } catch (err) { $('#auth-err').textContent = err.message; btn.disabled = false; }
    };
  }

  function txRow(t) {
    const sign = t.type === 'withdraw' || (t.type === 'adjust' && t.amount < 0) ? '-' : '+';
    const title = t.method ? `${TYPE[t.type]} · ${esc(t.method.name)}` : TYPE[t.type];
    const badge = sign === '+' ? `<span class="badge" style="background:var(--green)">+</span>` : `<span class="badge" style="background:var(--red)">−</span>`;
    return `<button class="tx" data-tx="${t.id}">
        <div class="ic">${mlogo(t.method)}${badge}</div>
        <div class="mid"><b>${title}</b><small>${esc(t.ref)} • ${when(t.created_at)}</small></div>
        <div class="right"><b class="${sign === '+' ? 'plus' : 'minus'}">${sign}${money(Math.abs(t.amount))}</b><span class="st ${t.status}">${STATUS[t.status]}</span></div>
      </button>`;
  }

  function viewHome() {
    const u = state.me;
    const bal = state.hide ? '••••••' : Number(u.balance).toFixed(4);
    return `
      <header class="top">
        <div class="avatar">${ICON.brand}</div>
        <div class="who"><small>KU SOO DHAWOOW</small><h2>${esc(u.name)}</h2></div>
        <div class="pill"><b>CODSIYADA</b><span>${state.pending} sugaya</span></div>
      </header>
      <section class="balance">
        <div class="row"><span class="label">LACAGTA KUU TAALO</span><span class="chip">${ICON.wallet} ${esc(u.wallet_id)}</span></div>
        <div class="row">
          <div class="amount"><sup>$</sup>${bal}</div>
          <button class="eye" id="eye" aria-label="Qari/muuji">${state.hide ? ICON.eyeOff : ICON.eye}</button>
        </div>
        <div class="subs">
          <div class="sub"><small>XANIBAN</small><b>${state.hide ? '••' : money(u.frozen)}</b></div>
          <button class="sub gold" id="points"><small>DHIBCO ›</small><b>${u.points}</b></button>
        </div>
        <button class="promo" id="promo"><span>${ICON.tag}</span><small>PROMOCODE:</small><b>${esc(u.promo_code)}</b>${ICON.copy}</button>
      </section>
      ${state.config.announcement ? `<div class="announce">${esc(state.config.announcement)}</div>` : ''}
      <div class="actions">
        <button class="btn" data-act="deposit">${ICON.up} Dhigasho</button>
        <button class="btn ghost" data-act="withdraw">${ICON.down} La Bixid</button>
      </div>
      <div class="section-head"><h3>Dhaqdhaqaaqii U Dambeeyay</h3><button class="link-btn" data-go="activity">Dhamaan Arag</button></div>
      ${state.txs.length ? state.txs.slice(0, 5).map(txRow).join('') : '<div class="empty">Weli wax dhaqdhaqaaq ah ma jiro.</div>'}`;
  }

  function viewActivity() {
    const f = state.actFilter;
    const list = state.txs.filter((t) => f === 'all' || t.type === f || t.status === f);
    const chip = (k, l) => `<button data-filter="${k}" class="${f === k ? 'on' : ''}">${l}</button>`;
    return `<h1 class="page-title">Dhaqdhaqaaqa</h1>
      <div class="filters">${chip('all', 'Dhammaan')}${chip('deposit', 'Dhigasho')}${chip('withdraw', 'La Bixid')}${chip('pending', 'Sugaya')}${chip('rejected', 'La diiday')}</div>
      ${list.length ? list.map(txRow).join('') : '<div class="empty">Wax lama helin.</div>'}`;
  }

  function viewNotifications() {
    return `<h1 class="page-title">Ogeysiisyada</h1><div id="notes"><div class="empty">Waa la soo rarayaa…</div></div>`;
  }
  async function loadNotifications() {
    try {
      const notes = await api('/notifications');
      const el = $('#notes'); if (!el) return;
      el.innerHTML = notes.length ? notes.map((n) => `<div class="note ${n.unread ? 'unread' : ''}"><b>${esc(n.title)}</b><p>${esc(n.body)}</p><small>${when(n.created_at)}</small></div>`).join('')
        : '<div class="empty">Ogeysiis ma jiro.</div>';
      if (state.unread) { await api('/notifications/read', { method: 'POST' }); state.unread = 0; const d = $('.nav .dot'); if (d) d.remove(); }
    } catch (e) { toast(e.message, true); }
  }

  function viewProfile() {
    const u = state.me;
    return `<div class="profile-card"><div class="avatar">${esc(u.name.trim()[0] || '?').toUpperCase()}</div><h2>${esc(u.name)}</h2><p>+${esc(u.phone)}</p></div>
      <div class="menu">
        <div>Wallet ID <span>${esc(u.wallet_id)}</span></div>
        <button id="promo">Promocode <span>${esc(u.promo_code)} ⧉</span></button>
        <button id="points">Dhibco <span>${u.points} ›</span></button>
        <div>Xubin laga soo bilaabo <span>${esc(u.created_at.slice(0, 10))}</span></div>
      </div>
      <div class="menu">
        <button id="chpw">Beddel password-ka <span>›</span></button>
        <a href="https://wa.me/${esc(state.config.whatsapp || '')}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none">La xiriir taageerada <span>WhatsApp ›</span></a>
        ${u.role === 'admin' ? '<a href="/admin/" style="color:inherit;text-decoration:none">Admin panel <span>›</span></a>' : ''}
      </div>
      <button class="btn ghost" id="logout" style="color:var(--red)">Ka bax</button>`;
  }

  function nav() {
    const b = (k, icon, label) => `<button data-go="${k}" class="${state.view === k ? 'on' : ''}">${icon}${k === 'notifications' && state.unread ? '<span class="dot"></span>' : ''}${label}</button>`;
    return `<nav class="nav">${b('home', ICON.home, 'HOME')}${b('notifications', ICON.bell, 'NOTIFICATIONS')}
      <button class="center" id="quick" aria-label="Adeegyada"><span class="c">${ICON.swap}</span></button>
      ${b('activity', ICON.clock, 'ACTIVITY')}${b('profile', ICON.user, 'PROFILE')}</nav>`;
  }

  // ---------- sheets ----------
  function openSheet(title, html, after) {
    const s = $('#sheet');
    s.innerHTML = `<div class="grab"></div><div class="sh-head"><h3>${title}</h3><button class="x" data-close aria-label="Xir">✕</button></div>${html}`;
    s.hidden = false; $('#sheet-backdrop').hidden = false;
    s.querySelector('[data-close]').onclick = closeSheet;
    if (after) after(s);
  }
  function closeSheet() { $('#sheet').hidden = true; $('#sheet-backdrop').hidden = true; }

  function sheetMethods(type) {
    const ok = (m) => (type === 'deposit' ? m.deposit_enabled : m.withdraw_enabled);
    const card = (m) => `<button class="mcard" data-m="${m.id}" ${ok(m) ? '' : 'disabled'}>
        <div class="art" style="background:${m.logo_url ? '#fff' : esc(m.color)};color:${esc(m.text_color)}">${m.logo_url ? `<img src="${esc(m.logo_url)}" alt="">` : esc(m.name)}</div>
        <div class="nm">${esc(m.name)}</div></button>`;
    const mobile = state.methods.filter((m) => m.kind === 'mobile');
    const betting = state.methods.filter((m) => m.kind === 'betting');
    openSheet(`${TYPE[type]} · Noocyada lacagta`, `
      ${mobile.length ? `<div class="group-title">MOBILE MONEY</div><div class="grid">${mobile.map(card).join('')}</div>` : ''}
      ${betting.length ? `<div class="group-title">AKOONADA SHARADKA</div><div class="grid">${betting.map(card).join('')}</div>` : ''}`,
    (s) => s.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => sheetForm(type, state.methods.find((m) => m.id === Number(b.dataset.m))))));
  }

  function sheetForm(type, m) {
    const isDep = type === 'deposit';
    const fee = isDep ? m.deposit_fee_pct : m.withdraw_fee_pct;
    openSheet(`${TYPE[type]} · ${esc(m.name)}`, `
      ${m.api ? `<div class="paybox"><small style="color:var(--green);font-weight:800">⚡ SI TOOS AH · ${esc(m.name)}</small>
          <p style="margin-top:4px">${isDep
            ? `1. ${esc(m.name)}-ka ka samee <b>la bixid (withdraw)</b>, dooro cashdesk-kayaga.<br>2. Geli ID-gaaga iyo code-ka aad heshay.<br>3. Lacagta isla markiiba ayaa wallet-kaaga lagu shubayaa.`
            : `Geli ID-ga ${esc(m.name)} iyo lacagta. Isla markiiba ayay akoonkaaga ${esc(m.name)} ku dhacaysaa.<br>Haraaga: <b>${money(state.me.balance, 2)}</b>`}</p>
          ${m.instructions ? `<p>${esc(m.instructions)}</p>` : ''}</div>`
      : isDep && m.auto ? `<div class="paybox"><small style="color:var(--green);font-weight:800">⚡ SI TOOS AH</small>
          <p style="margin-top:4px">1. Geli lacagta iyo lambarka aad ka dirayso, kadib gudbi.<br>2. Lacagta u dir lambarkan hoose.<br>3. Isla markiiba ayaa laguugu shubayaa — sug daqiiqad.</p>
          <small style="color:var(--muted);font-weight:700">U DIR LACAGTA:</small>
          <div class="num"><span>${esc(m.account_number || '— (admin-ka ha geliyo)')}</span>${m.account_number ? `<button class="x" id="cp" aria-label="Koobiyee">${ICON.copy}</button>` : ''}</div></div>`
      : isDep ? `<div class="paybox"><small style="color:var(--muted);font-weight:700">U DIR LACAGTA:</small>
          <div class="num"><span>${esc(m.account_number || '— (admin-ka ha geliyo)')}</span>${m.account_number ? `<button class="x" id="cp" aria-label="Koobiyee">${ICON.copy}</button>` : ''}</div>
          <p>${esc(m.instructions)}</p></div>`
        : `<div class="paybox"><small style="color:var(--muted);font-weight:700">LACAGTA KUU TAALO</small><div class="num">${money(state.me.balance, 4)}</div><p>${esc(m.instructions)}</p></div>`}
      <form id="txf">
        ${m.api && isDep ? '' : `<label class="field"><span>Lacagta ($)</span><input name="amount" type="number" inputmode="decimal" step="0.01" min="${m.min_amount}" max="${m.max_amount}" required placeholder="${m.min_amount} – ${m.max_amount}"></label>`}
        <label class="field"><span>${esc(m.account_label)}</span><input name="account" required ${m.kind === 'mobile' ? `inputmode="tel" value="${esc(state.me.phone)}"` : 'inputmode="numeric"'}>
          ${m.api ? '<small id="who" style="display:block;margin-top:6px;font-weight:700;min-height:18px"></small>' : ''}</label>
        ${isDep && !m.auto ? `<label class="field"><span>${m.kind === 'mobile' ? 'ID-ga macaamilka (SMS-ka)' : 'Withdraw code-ka'}</span><input name="proof" required></label>` : ''}
        <div class="summary" ${m.api && isDep ? 'hidden' : ''}><span>Khidmad (${fee}%)</span><b id="s-fee">$0.00</b><span>${isDep ? 'Waxaa lagugu shubayaa' : 'Waxaad helaysaa'}</span><b id="s-net">$0.00</b></div>
        <p class="err" id="tx-err"></p>
        <button class="btn" type="submit">Gudbi codsiga</button>
      </form>`, (s) => {
      const cp = s.querySelector('#cp'); if (cp) cp.onclick = () => copy(m.account_number);
      const f = s.querySelector('#txf');
      if (m.api) {
        const who = s.querySelector('#who');
        f.account.onchange = async () => {
          const id = f.account.value.replace(/\D/g, ''); if (!id) { who.textContent = ''; return; }
          who.style.color = 'var(--muted)'; who.textContent = 'Waa la hubinayaa…';
          try { const p = await api(`/onexbet/player/${id}`); who.style.color = 'var(--green)'; who.textContent = `✓ ${p.name}`; }
          catch (err) { who.style.color = 'var(--red)'; who.textContent = err.message; }
        };
      }
      if (f.amount) f.amount.oninput = () => {
        const a = Number(f.amount.value) || 0; const fe = a * fee / 100;
        s.querySelector('#s-fee').textContent = money(fe); s.querySelector('#s-net').textContent = money(a - fe);
      };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
        if (m.api) btn.textContent = 'Waa la socodsiinayaa…';
        try {
          const body = { ...Object.fromEntries(new FormData(f)), type, method_id: m.id };
          const t = await api('/transactions', { method: 'POST', body });
          await loadAll(); render();
          if (isDep && m.auto && t.status === 'pending') sheetSendMoney(t, m); else sheetTx(t, true);
        } catch (err) { s.querySelector('#tx-err').textContent = err.message; btn.disabled = false; btn.textContent = 'Gudbi codsiga'; }
      };
    });
  }

  // ---------- auto deposit: tell the customer where to send, then wait for the SMS agent ----------
  let watchT;
  function ussdLink(m, amount) {
    if (!m.ussd_template || !m.account_number) return '';
    const amt = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
    const code = m.ussd_template.replace('{number}', m.account_number.replace(/\D/g, '')).replace('{amount}', amt);
    return `tel:${code.replace(/#/g, '%23')}`;
  }
  function sheetSendMoney(t, m) {
    const ussd = ussdLink(m, t.amount);
    openSheet(`Dir lacagta · ${esc(m.name)}`, `
      <div class="paybox" style="text-align:center">
        <small style="color:var(--muted);font-weight:700">U DIR</small>
        <div style="font-size:38px;font-weight:800;color:var(--brand);margin:4px 0">${money(t.amount)}</div>
        <small style="color:var(--muted);font-weight:700">LAMBARKA</small>
        <div class="num" style="justify-content:center;gap:10px"><span>${esc(m.account_number || '—')}</span>${m.account_number ? `<button class="x" id="cpn" aria-label="Koobiyee">${ICON.copy}</button>` : ''}</div>
        <p>Ka dir lambarka <b>${esc(t.account)}</b>. Haddii aad lambar kale ka dirto si toos ah looma aqoonsan karo.</p>
      </div>
      ${ussd ? `<a class="btn" href="${esc(ussd)}" style="text-decoration:none;margin-bottom:12px">📞 Dir hadda (${esc(m.name)})</a>` : ''}
      <div class="paybox" id="wait" style="text-align:center">
        <div class="spinner"></div>
        <b>Waxaan sugeynaa lacagtaada…</b>
        <p>Marka aan helno, si toos ah ayaa laguugu shubayaa. Waxaad xiri kartaa boggan — ogeysiis ayaad heli doontaa.</p>
        <small class="mono" style="color:var(--muted)">${esc(t.ref)}</small>
      </div>`, (s) => {
      const c = s.querySelector('#cpn'); if (c) c.onclick = () => copy(m.account_number);
      watchTx(t.id);
    });
  }
  function watchTx(id) {
    clearInterval(watchT);
    watchT = setInterval(async () => {
      const w = $('#wait');
      if (!w || $('#sheet').hidden) return clearInterval(watchT);
      try {
        const t = await api(`/transactions/${id}`);
        if (t.status === 'pending') return;
        clearInterval(watchT);
        await loadAll(); render();
        w.innerHTML = t.status === 'completed'
          ? `<div class="okmark">✓</div><b>🎉 Hambalyo! Lacagta waan xaqiijinnay</b><p>${money(t.net, 2)} ayaa lagugu daray — eeg haraagaaga.</p>`
          : `<div class="okmark bad">✕</div><b>Codsiga waa la diiday</b><p>${esc(t.note)}</p>`;
      } catch { /* keep waiting */ }
    }, 2000);
  }

  function sheetTx(t, fresh = false) {
    openSheet(fresh ? (t.status === 'pending' ? 'Codsiga waa la gudbiyay ✓' : TYPE[t.type]) : 'Faahfaahinta', `
      ${fresh ? (t.status === 'completed' ? '<div class="okmark">✓</div><p style="margin:0 0 14px;text-align:center;font-weight:700">🎉 Hambalyo! Lacagta waan xaqiijinnay — eeg haraagaaga.</p>'
        : t.status === 'rejected' ? `<div class="okmark bad">✕</div><p style="margin:0 0 14px;text-align:center;font-weight:700">${esc(t.note || 'Waa la diiday')}</p>`
        : '<p style="margin:0 0 14px;color:var(--muted)">Codsigaaga waa la helay. Waxaa lagu ansixin doonaa dhawaan — ogeysiis ayaad heli doontaa.</p>') : ''}
      <div class="paybox"><div class="kv">
        <span>Nooca</span><b>${TYPE[t.type]}${t.method ? ' · ' + esc(t.method.name) : ''}</b>
        <span>Ref</span><b>${esc(t.ref)}</b>
        <span>Lacagta</span><b>${money(Math.abs(t.amount), 4)}</b>
        ${t.fee ? `<span>Khidmad</span><b>${money(t.fee, 4)}</b><span>Net</span><b>${money(t.net, 4)}</b>` : ''}
        ${t.account ? `<span>Akoonka</span><b>${esc(t.account)}</b>` : ''}
        ${t.proof ? `<span>ID / Code</span><b>${esc(t.proof)}</b>` : ''}
        <span>Xaaladda</span><b class="st ${t.status}">${STATUS[t.status]}</b>
        <span>Taariikhda</span><b>${when(t.created_at)}</b>
        ${t.note ? `<span>Fiiro</span><b>${esc(t.note)}</b>` : ''}
      </div></div>
      ${t.type === 'deposit' && t.status === 'pending' && autoMethod(t) ? '<button class="btn" id="again" style="margin-bottom:10px">Sida loo diro lacagta</button>' : ''}
      <button class="btn ghost" id="cpref">${ICON.copy} Koobiyee Ref</button>`,
    (s) => {
      s.querySelector('#cpref').onclick = () => copy(t.ref);
      const a = s.querySelector('#again'); if (a) a.onclick = () => sheetSendMoney(t, autoMethod(t));
    });
  }
  function autoMethod(t) {
    const m = t.method && state.methods.find((x) => x.code === t.method.code);
    return m && m.auto ? m : null;
  }

  function sheetPoints() {
    const c = state.pointsCfg; const u = state.me;
    openSheet('Dhibcahaaga', `
      <div class="paybox" style="text-align:center"><div style="font-size:44px;font-weight:800;color:var(--brand)">${u.points}</div>
        <p>Qiimaha: ${money(u.points * c.value, 4)} · Waxaad helaysaa ${c.per_dollar} dhibcood $1 kasta oo la dhammeeyo.<br>
        Saaxiibbadaa ku casuum promocode-kaaga <b>${esc(u.promo_code)}</b> si aad dhibco dheeraad ah u hesho.</p></div>
      <p class="err" id="p-err"></p>
      <button class="btn" id="redeem" ${u.points < c.min_redeem ? 'disabled' : ''}>U beddel lacag ${u.points < c.min_redeem ? `(ugu yaraan ${c.min_redeem})` : ''}</button>`,
    (s) => {
      s.querySelector('#redeem').onclick = async () => {
        try { const r = await api('/points/redeem', { method: 'POST' }); toast(`+${money(r.credited, 4)} waa lagu shubay`); await loadAll(); closeSheet(); render(); }
        catch (e) { s.querySelector('#p-err').textContent = e.message; }
      };
    });
  }

  function sheetPassword() {
    openSheet('Beddel password-ka', `<form id="pwf">
      <label class="field"><span>Password-kii hore</span><input name="old_password" type="password" required autocomplete="current-password"></label>
      <label class="field"><span>Password cusub</span><input name="new_password" type="password" minlength="6" required autocomplete="new-password"></label>
      <p class="err" id="pw-err"></p><button class="btn">Kaydi</button></form>`, (s) => {
      s.querySelector('#pwf').onsubmit = async (e) => {
        e.preventDefault();
        try { await api('/me/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('Password-ka waa la beddelay'); closeSheet(); }
        catch (err) { s.querySelector('#pw-err').textContent = err.message; }
      };
    });
  }

  function sheetQuick() {
    openSheet('Adeegyada', `<div class="grid">
        <button class="btn" data-act="deposit">${ICON.up} Dhigasho</button>
        <button class="btn ghost" data-act="withdraw">${ICON.down} La Bixid</button>
      </div><div style="height:12px"></div><button class="btn ghost" id="q-points">★ Dhibco</button>`,
    (s) => {
      s.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => sheetMethods(b.dataset.act)));
      s.querySelector('#q-points').onclick = sheetPoints;
    });
  }

  // ---------- events (delegated) ----------
  root.addEventListener('click', (e) => {
    const t = e.target.closest('button, a'); if (!t) return;
    if (t.dataset.go) { state.view = t.dataset.go; render(); window.scrollTo(0, 0); return; }
    if (t.dataset.act) return sheetMethods(t.dataset.act);
    if (t.dataset.tx) return sheetTx(state.txs.find((x) => x.id === Number(t.dataset.tx)));
    if (t.dataset.filter) { state.actFilter = t.dataset.filter; render(); return; }
    switch (t.id) {
      case 'eye': state.hide = !state.hide; localStorage.setItem('hide', state.hide ? '1' : '0'); render(); break;
      case 'promo': copy(state.me.promo_code); break;
      case 'points': sheetPoints(); break;
      case 'quick': sheetQuick(); break;
      case 'chpw': sheetPassword(); break;
      case 'logout': logout(); break;
    }
  });
  $('#sheet-backdrop').onclick = closeSheet;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden && $('#sheet').hidden) refresh(); }, 20000);

  // ---------- boot ----------
  (async () => {
    try { state.config = await api('/config'); document.title = state.config.app_name; } catch { /* ignore */ }
    if (state.token) { try { await loadAll(); } catch { state.token = null; localStorage.removeItem('token'); } }
    render();
  })();
})();
