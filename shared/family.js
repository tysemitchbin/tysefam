/* ════════════════════════════════════════════════════════════════
   FAMILY HELPERS — shared by every tool. Load after site.js:

     <script src="../../site.js"></script>
     <script src="../../shared/family.js"></script>

   What you get on window.Family:
     Family.store('tool-id')  shared data that syncs between devices
     Family.me()              who is using this device (e.g. "Mitch")
     Family.forMe(tool)       false for a site.js tool marked `only` for other people
     Family.entries(obj)      [id, item] pairs sorted oldest-first
     Family.esc(text)         make text safe to put in innerHTML
     Family.url('tools/x/')   link relative to the site root
     Family.client()          the signed-in Supabase client (null when Supabase is off)
     Family.peek()            the client only if someone is already signed in (no sign-in card)
     Family.call(fn, route, body)  call an edge function as the signed-in person
     Family.signOut()
     Family.archived() / setArchived(ids)  the tools this person has archived (hidden from home + menu)

   Saving data:
     • Supabase filled in (site.js)  → family sign-in, live sync on every device
     • Supabase left blank           → saves in this browser only

   A page with <body data-tool="tool-id"> also gets the family menu bar
   at the top, linking back home and to every other tool.
═════════════════════════════════════════════════════════════════ */
(function () {
  const SITE = window.SITE || { name: 'Family', tools: [], people: [] };
  const ROOT = new URL('..', document.currentScript.src).href;   // this file lives in /shared/
  const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';

  const esc = s => String(s ?? '').replace(/[&<>"']/g, m =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  const url = path => new URL(path || '', ROOT).href;
  const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const entries = obj => Object.entries(obj || {}).sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0));

  let member = null;   // { user_id, name } once signed in to Supabase
  function me() {
    if (member) return member.name;
    return localStorage.getItem('family_me') || (SITE.people || [])[0] || 'Someone';
  }
  // Remember who signed in on this device, so me() is right on the next visit before Supabase answers.
  function setMember(m) {
    member = m;
    try { localStorage.setItem('family_me', m.name); } catch (e) { /* private window: fine */ }
  }
  /* Is this tool for the person on this device? Tools with `only: ['Mitch']` in site.js are
     just for those people; everything else is for everyone. */
  const forMe = tool => !tool.only || tool.only.includes(me());

  /* ───────── Supabase connection + family sign-in ───────── */
  let clientPromise = null, plainClient = null;
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  /* The Supabase client, without signing in. null when Supabase is off or won't load. */
  function makeClient() {
    if (plainClient) return plainClient;
    const cfg = SITE.supabase || {};
    if (!cfg.url || !cfg.key) return (plainClient = Promise.resolve(null));
    return (plainClient = (async () => {
      try {
        if (!window.supabase) await loadScript(SUPABASE_JS);
      } catch (e) {
        console.warn('Could not load Supabase, saving on this device only.', e);
        return null;
      }
      return window.supabase.createClient(cfg.url, cfg.key);
    })());
  }
  /* Resolves to a signed-in Supabase client, or null when the site runs on this device only. */
  function connect() {
    if (clientPromise) return clientPromise;
    clientPromise = (async () => {
      const sb = await makeClient();
      if (sb) await signIn(sb);
      return sb;
    })();
    return clientPromise;
  }
  /* The signed-in client if a family member is ALREADY signed in on this device, otherwise null.
     Never shows the sign-in card: for extras like the home page's "Coming up" box. */
  async function peek() {
    const sb = await makeClient();
    if (!sb) return null;
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return null;
    if (!member) {
      const m = await lookupMember(sb);
      if (!m || m.notMember) return null;
      setMember(m);
    }
    return sb;
  }

  /* Call one of the site's edge functions (supabase/functions/<name>) as the signed-in person.
       await Family.call('calendar', 'events?days=14')            → GET
       await Family.call('calendar', 'connect', { url, name })    → POST
     Pass a client from Family.peek() as the last argument to skip the sign-in card. */
  async function call(name, route, body, client) {
    const sb = client || await connect();
    if (!sb) throw new Error('This needs Supabase switched on in site.js.');
    const { data: { session } } = await sb.auth.getSession();
    const res = await fetch(`${SITE.supabase.url}/functions/v1/${name}/${route}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${session?.access_token}`,
        apikey: SITE.supabase.key,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || out.message || `Something went wrong (${res.status})`);
    return out;
  }

  /* Who's signed in, and are they on the family guest list (public.allowed_emails)? */
  async function lookupMember(sb) {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data: name, error } = await sb.rpc('family_whoami');
    if (error) console.error('Family: could not check the guest list', error);
    return name ? { user_id: user.id, name } : { notMember: true, email: user.email, id: user.id };
  }
  // Supabase's error messages, in plain words.
  function friendly(err) {
    const m = String((err && err.message) || err);
    return /database error|not invited/i.test(m) ? 'That email isn\u2019t on the family guest list yet.'
      : /already registered/i.test(m) ? 'You already have an account. Sign in instead.'
      : /invalid login/i.test(m) ? 'Email or password didn\u2019t match.'
      : /password should be/i.test(m) ? 'Please use at least 6 characters.'
      : /rate|too many/i.test(m) ? 'Too many tries. Wait a minute and try again.'
      : m;
  }

  /* Shows the sign-in card until a family member is signed in. */
  async function signIn(sb) {
    let m = await lookupMember(sb);
    if (m && !m.notMember) { setMember(m); renderUser(); return; }
    const ui = authCard();
    await new Promise(resolve => {
      const showNotMember = m => {
        ui.box.innerHTML = `
          <h2>Almost there 🌱</h2>
          <p>You're signed in as <b>${esc(m.email)}</b>, but this email isn't on the family guest list.</p>
          <p>Ask whoever runs the site to add it. They'll need this:</p>
          <code>${esc(m.email)}</code>
          <div class="fam-acts"><button class="fam-btn ghost" data-act="retry">I've been added</button>
          <button class="fam-btn ghost" data-act="out">Sign out</button></div>`;
        ui.box.querySelector('[data-act=retry]').onclick = check;
        ui.box.querySelector('[data-act=out]').onclick = async () => { await sb.auth.signOut(); showForm(); };
      };
      const check = async () => {
        const m = await lookupMember(sb);
        if (!m) return showForm();
        if (m.notMember) return showNotMember(m);
        setMember(m); ui.close(); renderUser(); resolve();
      };
      const showForm = (msg = '') => {
        ui.box.innerHTML = `
          <h2>🏔️ ${esc(SITE.name)}</h2>
          <p>Sign in to see the family's stuff. It's the same email and password as Wanderlings, and you only need to do it once on each device.</p>
          <form>
            <label>Email<input type="email" name="email" autocomplete="email" required></label>
            <label>Password<input type="password" name="password" autocomplete="current-password" required minlength="6"></label>
            <p class="fam-msg">${msg}</p>
            <div class="fam-acts">
              <button class="fam-btn" type="submit">Sign in</button>
              <button class="fam-btn ghost" type="button" data-act="new">First time? Create a password</button>
            </div>
          </form>`;
        const f = ui.box.querySelector('form');
        const say = t => { f.querySelector('.fam-msg').textContent = t; };
        const email = () => f.email.value.trim().toLowerCase();
        f.onsubmit = async e => {
          e.preventDefault();
          say('Signing in…');
          const { error } = await sb.auth.signInWithPassword({ email: email(), password: f.password.value });
          if (error) return say(friendly(error));
          check();
        };
        f.querySelector('[data-act=new]').onclick = async () => {
          if (!f.reportValidity()) return;
          say('Creating your account…');
          const { data, error } = await sb.auth.signUp({ email: email(), password: f.password.value });
          if (error) return say(friendly(error));
          if (!data.session) return say('Almost! "Confirm email" is still switched on in Supabase (see README).');
          check();
        };
      };
      if (m && m.notMember) showNotMember(m); else showForm();
    });
  }

  async function signOut() {
    const sb = await connect();
    if (sb) { await sb.auth.signOut(); location.reload(); }
  }

  /* ───────── store: one API, cloud (Supabase) or this device (localStorage) ─────────
     Data is organised as  tool → collection → items.  Every item is a plain
     object; add() stamps it with ts (time added) and by (who added it).

       const store = Family.store('chore-chart');
       store.watch('chores', chores => draw(chores));   // { id: item, … }, live
       const id = await store.add('chores', { text: 'Bins', done: false });
       store.update('chores', id, { done: true });
       store.remove('chores', id);                                          */
  function store(toolId) {
    if (!toolId) throw new Error('Family.store needs a tool id');
    const s = { mode: 'connecting' };
    const localKey = 'family:' + toolId;
    let sb = null;
    let data = {};               // { collection: { id: item } }
    const watchers = [];         // [collection, callback]

    const notify = () => watchers.forEach(([c, cb]) => cb(clone(data[c] || {})));
    const saveLocal = () => { if (!sb) localStorage.setItem(localKey, JSON.stringify(data)); };
    const put = (c, id, item) => { (data[c] = data[c] || {})[id] = item; };
    const drop = (c, id) => { if (data[c]) delete data[c][id]; };
    const loadLocal = () => {
      try { data = JSON.parse(localStorage.getItem(localKey)) || {}; } catch (e) { data = {}; }
    };
    // In the cloud an item is found by tool + collection + id together, so ids can be friendly
    // names ('Mitch', 'theme') without clashing with other tools or collections.
    const only = (query, collection, id) => query.eq('tool', toolId).eq('collection', collection).eq('id', id);

    async function loadCloud() {
      const { data: rows, error } = await sb.from('family_items').select('id,collection,data').eq('tool', toolId);
      if (error) { console.error('Family: could not load data', error); return; }
      data = {};
      rows.forEach(r => put(r.collection, r.id, r.data));
      notify();
    }
    // Write failed? Say so and reload what's really saved, so the page doesn't lie.
    const check = ({ error }) => { if (error) { console.error('Family: save failed', error); alert('Sorry, that didn\'t save: ' + error.message); loadCloud(); } };

    s.ready = connect().then(async client => {
      sb = client;
      s.mode = sb ? 'cloud' : 'local';
      if (sb) {
        await loadCloud();
        sb.channel('family:' + toolId)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'family_items' }, p => {
            const r = p.eventType === 'DELETE' ? p.old : p.new;
            if (r.tool !== toolId) return;
            if (p.eventType === 'DELETE') drop(r.collection, r.id); else put(r.collection, r.id, r.data);
            notify();
          })
          .subscribe(status => { if (status === 'SUBSCRIBED') loadCloud(); });   // catch anything missed while connecting
      } else {
        loadLocal();
        window.addEventListener('storage', e => { if (e.key === localKey) { loadLocal(); notify(); } });
      }
      return s;
    });

    /* Call cb(items) now and every time that collection changes, on any device. Returns an unsubscribe fn. */
    s.watch = (collection, cb) => {
      const w = [collection, cb];
      watchers.push(w);
      s.ready.then(() => { if (watchers.includes(w)) cb(clone(data[collection] || {})); });
      return () => { const i = watchers.indexOf(w); if (i >= 0) watchers.splice(i, 1); };
    };
    /* One-time read of a whole collection, or one item. */
    s.get = async (collection, id) => {
      await s.ready;
      const items = data[collection] || {};
      return clone(id ? items[id] : items);
    };
    /* Add a new item. Returns its id. */
    s.add = async (collection, item) => {
      await s.ready;
      const id = uid();
      const obj = Object.assign({ ts: Date.now(), by: me() }, clone(item));
      put(collection, id, obj); saveLocal(); notify();
      if (sb) check(await sb.from('family_items').insert({ id, tool: toolId, collection, data: obj }));
      return id;
    };
    /* Change some fields of an item, keeping the rest. */
    s.update = async (collection, id, fields) => {
      await s.ready;
      const obj = Object.assign({}, (data[collection] || {})[id], clone(fields));
      put(collection, id, obj); saveLocal(); notify();
      if (sb) check(await only(sb.from('family_items').update({ data: obj }), collection, id));
    };
    /* Replace an item completely (creates it if it doesn't exist). Handy for settings: set('settings', 'theme', {...}). */
    s.set = async (collection, id, item) => {
      await s.ready;
      const obj = clone(item);
      put(collection, id, obj); saveLocal(); notify();
      if (sb) check(await sb.from('family_items').upsert({ id, tool: toolId, collection, data: obj }, { onConflict: 'tool,collection,id' }));
    };
    s.remove = async (collection, id) => {
      await s.ready;
      drop(collection, id); saveLocal(); notify();
      if (sb) check(await only(sb.from('family_items').delete(), collection, id));
    };
    return s;
  }

  /* ───────── archived tools: each person can tuck away tools they don't use ─────────
     A list of tool ids per person, saved in family_items (tool 'home', collection 'archived',
     id = their name) so it follows them to every device. This device keeps a copy so the
     home page and ☰ menu can hide them straight away, before Supabase has answered.
       Family.archivedNow()          the copy on this device, right now: ['packing', …]
       await Family.archived()       the saved list (fetched fresh when signed in)
       await Family.setArchived([…]) save a new list
     Never shows the sign-in card: when nobody is signed in it just uses this device. */
  const ARCHIVE_KEY = 'family_archived';
  function archivedNow() {
    try { return JSON.parse(localStorage.getItem(ARCHIVE_KEY)) || []; } catch (e) { return []; }
  }
  function keepArchived(ids) {
    try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(ids)); } catch (e) { /* private window: fine */ }
  }
  const archiveRow = sb => sb.from('family_items').select('data')
    .eq('tool', 'home').eq('collection', 'archived').eq('id', member.name).maybeSingle();
  async function saveArchivedCloud(sb, ids) {
    const { error } = await sb.from('family_items').upsert(
      { id: member.name, tool: 'home', collection: 'archived', data: { tools: ids } },
      { onConflict: 'tool,collection,id' });
    if (error) console.error('Family: could not save archived tools', error);
  }
  async function archived() {
    const sb = await peek().catch(() => null);
    if (!sb) return archivedNow();
    const { data: row, error } = await archiveRow(sb);
    if (error) { console.error('Family: could not load archived tools', error); return archivedNow(); }
    if (!row) {
      // Nothing saved for this person yet: keep whatever this device had and save it for them.
      const ids = archivedNow();
      if (ids.length) await saveArchivedCloud(sb, ids);
      return ids;
    }
    const ids = (row.data && row.data.tools) || [];
    keepArchived(ids);
    return ids;
  }
  async function setArchived(ids) {
    ids = [...new Set(ids)];
    keepArchived(ids);
    const sb = await peek().catch(() => null);
    if (sb) await saveArchivedCloud(sb, ids);
    return ids;
  }

  /* ───────── page chrome: menu bar + sign-in card (self-contained styles) ───────── */
  const CSS = `
    .fam-bar{position:relative;z-index:200;display:flex;align-items:center;gap:10px;
      padding:4px 10px;background:#3f5e44;color:#fff;font:700 .88rem 'Nunito',system-ui,sans-serif;}
    .fam-bar a{color:#fff;text-decoration:none;}
    .fam-home{display:flex;align-items:center;gap:6px;padding:9px 10px;border-radius:999px;transition:.15s;}
    .fam-home:hover{background:rgba(255,255,255,.14);}
    .fam-sp{flex:1;}
    .fam-user{opacity:.9;font-weight:700;}
    .fam-user button{border:none;background:none;color:#fff;font:inherit;text-decoration:underline;cursor:pointer;opacity:.8;}
    .fam-menu{position:relative;}
    .fam-menu>button{border:none;background:rgba(255,255,255,.14);color:#fff;font:inherit;
      padding:10px 14px;border-radius:999px;cursor:pointer;}
    .fam-menu>button:hover{background:rgba(255,255,255,.24);}
    .fam-list{display:none;position:absolute;right:0;top:calc(100% + 6px);min-width:220px;max-width:80vw;
      background:#fffdf7;border:1px solid #e9e2d2;border-radius:14px;padding:6px;
      box-shadow:0 14px 40px rgba(80,90,60,.22);}
    .fam-menu.open .fam-list{display:block;}
    .fam-list{max-height:calc(100vh - 70px);overflow:auto;}
    .fam-list a{display:flex;align-items:center;gap:9px;color:#3c4138;padding:10px 10px;border-radius:10px;}
    .fam-group{font-size:.68rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#6f7468;
      padding:10px 10px 2px;border-top:1px dashed #e9e2d2;margin-top:4px;}
    .fam-list a:hover{background:#eef6ea;}
    .fam-list a.cur{background:#7fa874;color:#fff;}
    .fam-list a.fam-arch{color:#6f7468;font-weight:600;border-top:1px dashed #e9e2d2;border-radius:0 0 10px 10px;margin-top:4px;}
    .fam-auth{position:fixed;inset:0;z-index:300;background:rgba(251,247,238,.96);display:flex;
      align-items:center;justify-content:center;padding:16px;font-family:'Nunito',system-ui,sans-serif;color:#3c4138;}
    .fam-card{background:#fffdf7;border:1px solid #e9e2d2;border-radius:22px;padding:24px;max-width:400px;width:100%;
      box-shadow:0 14px 40px rgba(80,90,60,.16);}
    .fam-card h2{margin:0 0 6px;font-family:'Fredoka',sans-serif;color:#3f5e44;}
    .fam-card p{color:#6f7468;margin:0 0 12px;line-height:1.4;}
    .fam-card label{display:block;font-weight:800;font-size:.82rem;color:#6f7468;margin:10px 0 0;}
    .fam-card input{display:block;width:100%;box-sizing:border-box;margin-top:5px;border:2px solid #e9e2d2;border-radius:12px;
      padding:10px;font:inherit;outline:none;}
    .fam-card input:focus{border-color:#7fa874;}
    .fam-card code{display:block;background:#eef0e8;padding:8px 10px;border-radius:10px;word-break:break-all;}
    .fam-msg{min-height:1.2em;font-weight:700;color:#e89b6f !important;margin:10px 0 0 !important;}
    .fam-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;}
    .fam-btn{border:none;border-radius:12px;padding:10px 16px;font:700 1rem 'Nunito',system-ui,sans-serif;color:#fff;
      background:#7fa874;cursor:pointer;}
    .fam-btn:hover{background:#5d8a5f;}
    .fam-btn.ghost{background:#fff;color:#3f5e44;border:2px solid #e9e2d2;}`;
  let styled = false;
  function addStyles() {
    if (styled) return; styled = true;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  }

  function authCard() {
    addStyles();
    const wrap = document.createElement('div');
    wrap.className = 'fam-auth';
    wrap.innerHTML = '<div class="fam-card"></div>';
    document.body.appendChild(wrap);
    return { box: wrap.firstChild, close: () => wrap.remove() };
  }

  function renderUser() {
    const slot = document.querySelector('.fam-user');
    if (!slot || !member) return;
    slot.innerHTML = `👤 ${esc(member.name)} · <button type="button">sign out</button>`;
    slot.querySelector('button').onclick = signOut;
  }

  function injectNav() {
    const toolId = document.body && document.body.dataset.tool;
    if (!toolId) return;
    addStyles();
    const bar = document.createElement('div');
    bar.className = 'fam-bar';
    bar.innerHTML = `
      <a class="fam-home" href="${esc(url(''))}">🏔️ ${esc(SITE.name)}</a>
      <span class="fam-sp"></span>
      <span class="fam-user"></span>
      <div class="fam-menu">
        <button type="button" aria-haspopup="true">☰ Tools</button>
        <div class="fam-list"></div>
      </div>`;
    // The tool list, leaving out hidden, archived and other people's tools (but always the page you're on).
    const fillList = archivedIds => {
      const tools = (SITE.tools || []).filter(t => t.id === toolId || (!t.hidden && forMe(t) && !archivedIds.includes(t.id)));
      // Listed under the group headings from site.js (Food, House & family…), like the home page's "All" panel.
      const link = t => `<a href="${esc(url('tools/' + t.id + '/'))}"${t.id === toolId ? ' class="cur"' : ''}>${esc(t.emoji || '🧩')} ${esc(t.name)}</a>`;
      const groups = [...(SITE.groups || []), { id: '', name: 'More', emoji: '🧩' }];
      const inGroup = g => tools.filter(t => g.id ? t.group === g.id : !groups.some(x => x.id && x.id === t.group));
      bar.querySelector('.fam-list').innerHTML = `
        <a href="${esc(url(''))}">🏔️ Home</a>
        ${groups.map(g => inGroup(g).length ? `<div class="fam-group">${esc(g.emoji)} ${esc(g.name)}</div>${inGroup(g).map(link).join('')}` : '').join('')}
        ${archivedIds.length ? `<a class="fam-arch" href="${esc(url('#archived'))}">📦 Archived tools</a>` : ''}`;
    };
    fillList(archivedNow());
    archived().then(fillList);
    document.body.prepend(bar);
    renderUser();
    const menu = bar.querySelector('.fam-menu');
    menu.querySelector('button').onclick = e => { e.stopPropagation(); menu.classList.toggle('open'); };
    document.addEventListener('click', () => menu.classList.remove('open'));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') menu.classList.remove('open'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectNav);
  else injectNav();

  /* ───────── the Tyse logo on the browser tab, and "install as an app" ─────────
     The icons live in /icons/ and the app details in /manifest.webmanifest.
     A page that sets its own icon (like Wanderlings' egg) keeps it. */
  function addAppTags() {
    const head = document.head;
    const add = (tag, attrs) => {
      const el = document.createElement(tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      head.appendChild(el);
    };
    if (!head.querySelector('link[rel~="icon"]')) {
      add('link', { rel: 'icon', type: 'image/svg+xml', href: url('icons/favicon.svg') });
      add('link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: url('icons/favicon-32.png') });
    }
    if (!head.querySelector('link[rel="manifest"]')) add('link', { rel: 'manifest', href: url('manifest.webmanifest') });
    if (!head.querySelector('link[rel="apple-touch-icon"]')) add('link', { rel: 'apple-touch-icon', href: url('icons/apple-touch-icon.png') });
    if (!head.querySelector('meta[name="theme-color"]')) add('meta', { name: 'theme-color', content: '#3f5e44' });
  }
  addAppTags();

  window.Family = { site: SITE, store, client: connect, peek, call, me, forMe, entries, esc, uid, url, signOut,
    archived, archivedNow, setArchived };
})();
