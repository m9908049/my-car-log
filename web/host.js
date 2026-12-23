// 앱 화면(index.html)이 쓰는 저장소·로그인·알람·사진 기능을 Supabase로 제공
(() => {
  const { url, key } = window.APP_CONFIG, sb = supabase.createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'my-car-log' } });
  const fn = (name, o = {}) => fetch(`${url}/functions/v1/${name}`, { ...o, headers: { apikey: key, 'Content-Type': 'application/json', ...o.headers } });
  const bearer = async () => ({ Authorization: 'Bearer ' + ((await sb.auth.getSession()).data.session?.access_token || '') });
  let me = null, entered; const login = new Promise((r) => { entered = r; });

  // ---------- 로그인 화면 ----------
  const box = document.createElement('div'); box.id = 'login'; box.hidden = true;
  box.innerHTML = `<form><img src="icon-192.png?v=2" alt="" width="84" height="84"><h1>내 차 정비일지</h1><p id="lg-d"></p>
<label class="f">이메일<input id="lg-mail" type="email" autocomplete="username" required></label>
<label class="f">비밀번호<input id="lg-pw" type="password" minlength="8" required></label>
<label class="f" id="lg-code-l">초대코드<input id="lg-code" autocomplete="off" autocapitalize="characters"></label>
<p class="msg" role="alert"></p><button class="pri"></button><button type="button" class="txt"></button></form>`;
  document.body.append(box);
  const q = (s) => box.querySelector(s); let join = false;
  const mode = (j) => { join = j; q('#lg-d').textContent = j ? '초대코드를 받은 사람만 가입할 수 있어요. 비밀번호는 8자 이상으로 정해 주세요.' : '이메일과 비밀번호로 로그인하세요.'; q('#lg-code-l').hidden = !j; q('#lg-code').required = j; q('#lg-pw').autocomplete = j ? 'new-password' : 'current-password'; q('.pri').textContent = j ? '가입하고 시작' : '로그인'; q('.txt').textContent = j ? '이미 가입했어요' : '처음이에요, 가입할게요'; q('.msg').textContent = ''; };
  q('.txt').onclick = () => mode(!join);
  q('form').onsubmit = async (e) => {
    e.preventDefault(); const b = q('.pri'), say = (t) => { q('.msg').textContent = t; }; if (b.disabled) return; b.disabled = true; say('');
    const email = q('#lg-mail').value.trim(), password = q('#lg-pw').value;
    try {
      if (join) {
        const r = await fn('signup', { method: 'POST', body: JSON.stringify({ email, password, code: q('#lg-code').value }) }), d = await r.json().catch(() => ({}));
        if (!r.ok) return say({ code: '초대코드가 맞지 않거나 이미 다 쓴 코드예요.', exists: '이미 가입한 이메일이에요. 로그인해 주세요.', password: '비밀번호를 8자 이상으로, 더 어렵게 정해 주세요.', email: '이메일 주소를 확인해 주세요.' }[d.error] || '가입하지 못했어요. 잠시 뒤 다시 해 주세요.');
      }
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) return say(/invalid/i.test(error.message) ? '이메일이나 비밀번호가 맞지 않아요.' : '로그인하지 못했어요. 인터넷 연결을 확인해 주세요.');
      enter(data.user);
    } catch { say('연결하지 못했어요. 인터넷 연결을 확인해 주세요.'); } finally { b.disabled = false; }
  };
  const enter = (u) => { me = u; box.remove(); entered(u); };
  mode(false);
  sb.auth.getSession().then(({ data }) => { if (data.session) enter(data.session.user); else box.hidden = false; });
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && me) location.reload(); });

  // ---------- 저장소: 한 번 읽어 두고, 다른 기기에서 바뀌면 바로 반영 ----------
  const mem = new Map(), subs = new Map(), tab = (c) => mem.get(c) || (mem.set(c, new Map()), mem.get(c));
  const fire = (c) => { const m = tab(c), snap = { docs: [...m].map(([id, d]) => ({ id, data: () => ({ ...d }) })), metadata: { fromCache: false } }; (subs.get(c) || []).forEach((s) => s.ok(snap)); };
  const err = (e) => { throw { code: /JWT|401/.test(e.message + e.code) ? 'session_expired' : e.code === '42501' ? 'permission_denied' : 'unavailable', message: e.message }; };
  let loading = null, at = 0;
  const load = () => loading ||= (async () => {
    const next = new Map();
    for (let from = 0; ; from += 1000) { const { data, error } = await sb.from('docs').select('col,id,data').order('col').order('id').range(from, from + 999); if (error) err(error); for (const r of data) { if (!next.has(r.col)) next.set(r.col, new Map()); next.get(r.col).set(r.id, r.data); } if (data.length < 1000) break; }
    const { data, error } = await sb.from('rules').select('id,data').limit(1000); if (error) err(error);
    next.set('rules', new Map(data.map((r) => [r.id, r.data])));
    mem.clear(); next.forEach((v, k) => mem.set(k, v)); at = Date.now(); subs.forEach((_, c) => fire(c));
  })().finally(() => { loading = null; });
  const db = { collection: (c) => ({
    onSnapshot(ok, bad) { const s = { ok, bad }; subs.set(c, [...(subs.get(c) || []), s]); if (at) fire(c); else load().catch(() => bad?.()); return () => subs.set(c, subs.get(c).filter((x) => x !== s)); },
    doc: (id) => {
      const put = async (data) => { const { error } = await sb.from('docs').upsert({ owner: me.id, col: c, id, data }); if (error) err(error); tab(c).set(id, data); fire(c); };
      return { set: put, update: (p) => put({ ...tab(c).get(id), ...p }), delete: async () => { const { error } = await sb.from('docs').delete().match({ owner: me.id, col: c, id }); if (error) err(error); tab(c).delete(id); fire(c); } };
    } }) };
  const live = () => {
    sb.channel('docs').on('postgres_changes', { event: '*', schema: 'public', table: 'docs', filter: 'owner=eq.' + me.id }, ({ eventType, new: n, old: o }) => {
      if (eventType === 'DELETE') { if (o.owner === me.id && tab(o.col).delete(o.id)) fire(o.col); }
      else if (JSON.stringify(tab(n.col).get(n.id)) !== JSON.stringify(n.data)) { tab(n.col).set(n.id, n.data); fire(n.col); }
    }).subscribe();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && at && Date.now() - at > 30000) load().catch(() => {}); });
  };

  // ---------- 알람 ----------
  const swReady = 'serviceWorker' in navigator ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'go') { const h = new URL(e.data.url, location.href).hash; if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; } });
  const bytes = (s) => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const save = async (s) => { const j = s.toJSON(); const { error } = await sb.from('push_subs').upsert({ owner: me.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }); if (error) err(error); };
  const push = {
    async state() {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (!('PushManager' in window) || !('Notification' in window)) return ios ? 'install' : 'none';
      if (Notification.permission === 'denied') return 'denied';
      const r = await swReady; if (!r) return 'none'; const s = await r.pushManager.getSubscription(); if (s && Notification.permission === 'granted') { save(s).catch(() => {}); return 'on'; } return 'off';
    },
    async enable() { if (await Notification.requestPermission() !== 'granted') throw new Error('denied'); const r = await swReady, k = (await (await fn('notify')).json()).publicKey; await save(await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(k) })); },
    async disable() { const s = await (await swReady)?.pushManager.getSubscription(); if (s) { await sb.from('push_subs').delete().match({ owner: me.id, endpoint: s.endpoint }); await s.unsubscribe(); } },
    async test() { const r = await fn('notify', { method: 'POST', headers: await bearer(), body: '{}' }); return r.ok ? (await r.json()).sent : 0; },
  };

  // ---------- 사진 ----------
  const jpeg = async (f, max, q) => { const b = await createImageBitmap(f), z = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * z); c.height = Math.round(b.height * z); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('image'))), 'image/jpeg', q)); };
  const photo = {
    async url(p) { const { data, error } = await sb.storage.from('cars').createSignedUrl(p, 86400); if (error) throw error; return data.signedUrl; },
    async put(id, f) { const p = `${me.id}/${id}-${Date.now().toString(36)}.jpg`, old = tab('cars').get(id)?.photo; const { error } = await sb.storage.from('cars').upload(p, await jpeg(f, 1200, .82), { contentType: 'image/jpeg' }); if (error) throw error; if (old) sb.storage.from('cars').remove([old]).catch(() => {}); return p; },
  };
  const b64 = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(b); });
  const scan = { limits: async () => ({ images: { maxCount: 5, mediaTypes: ['image/*'] } }), json: async (prompt, { images, signal }) => {
    let im; try { im = await Promise.all([...images].map(async (f) => b64(await jpeg(f, 1568, .85)))); } catch { throw { code: 'image_rejected' }; }
    const r = await fn('scan', { method: 'POST', headers: await bearer(), signal, body: JSON.stringify({ prompt, images: im }) }).catch((e) => { throw { code: e.name === 'AbortError' ? 'cancelled' : 'upstream_error' }; });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw { code: d.error || 'upstream_error' }; return d.value;
  } };

  const kit = login.then((u) => { live(); return { db, push, photo, account: { email: u.email, signOut: async () => { await push.disable().catch(() => {}); await sb.auth.signOut(); } } }; });
  window.APP_HOST = { use: async (k) => { const o = await kit; if (k === 'sample') { const r = await fn('scan').then((x) => x.json()).catch(() => null); return r?.ready ? scan : null; } return o[k] || null; } };
})();
