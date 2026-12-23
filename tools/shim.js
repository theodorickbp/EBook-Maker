
// ---------- Pengganti server: menjawab /api/... langsung di browser ----------
const BKStore = (() => {
  const SESSION = 'bk_session_key';
  const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const store = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  const remember = () => load('bk_consent', null)?.remember === true;
  const sget = () => { try { return sessionStorage.getItem(SESSION) || ''; } catch { return ''; } };
  const sset = v => { try { v ? sessionStorage.setItem(SESSION, v) : sessionStorage.removeItem(SESSION); } catch {} };

  const readKey = () => (remember() ? load('bk_config', {}).apiKey : sget()) || '';
  // API key hanya masuk localStorage kalau pengguna mengizinkan. Selain itu hanya sementara (sessionStorage).
  function writeKey(key) {
    const cfg = load('bk_config', {});
    delete cfg.apiKey;
    if (remember()) { if (key) cfg.apiKey = key; sset(''); } else sset(key);
    store('bk_config', cfg);
  }

  // Versi lama menyimpan key di localStorage tanpa bertanya. Pindahkan ke penyimpanan sementara.
  if (load('bk_consent', null) === null) { const old = load('bk_config', {}).apiKey; if (old) { writeKey(''); sset(old); } }

  const wipe = () => { ['bk_books', 'bk_config', 'bk_consent', 'bk_layout'].forEach(k => localStorage.removeItem(k)); sset(''); };
  return { load, store, readKey, writeKey, wipe, defaultModel: 'gemini-3.8-flash' };
})();
window.BKStore = BKStore;

(() => {
  const realFetch = window.fetch.bind(window);
  const { load, store } = BKStore;
  const getConfig = () => ({ apiKey: BKStore.readKey(), model: load('bk_config', {}).model || BKStore.defaultModel });
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const aborted = signal => new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Dihentikan', 'AbortError'))));

  async function route(method, path, body, signal) {
    const books = load('bk_books', {});
    if (path === '/api/config') {
      if (method === 'DELETE') { BKStore.writeKey(''); return json({ ok: true }); }
      const c = getConfig();
      if (method === 'GET') return json({ hasKey: !!c.apiKey, model: c.model });
      const cfg = load('bk_config', {});
      cfg.model = body.model?.trim() || c.model;
      store('bk_config', cfg);
      BKStore.writeKey(body.apiKey?.trim() || c.apiKey);
      return json({ ok: true });
    }
    if (path === '/api/data' && method === 'DELETE') { BKStore.wipe(); return json({ ok: true }); }
    if (path === '/api/books') return json(Object.values(books).sort((a, b) => b.updated - a.updated).map(b => ({ id: b.id, title: b.meta.title })));
    if (path.startsWith('/api/books/')) {
      const id = path.split('/').pop();
      if (method === 'GET') return books[id] ? json(books[id]) : json({ error: 'Buku tidak ditemukan' }, 404);
      if (method === 'PUT') books[id] = { ...body, id, updated: Date.now() };
      if (method === 'DELETE') delete books[id];
      store('bk_books', books);
      return json({ ok: true });
    }
    if (path === '/api/chat') {
      const contents = body.history.slice(-12).map(h => ({ role: h.role === 'ai' ? 'model' : 'user', parts: [{ text: h.text }] }));
      const system = `${prompts.CHAT_SYSTEM}\n\nKeadaan buku sekarang:\n${prompts.bookContext(body.book)}`;
      const { data } = await Promise.race([gemini.generateJSON(getConfig(), system, contents), aborted(signal)]);
      return json({ reply: String(data.reply || ''), actions: Array.isArray(data.actions) ? data.actions : [] });
    }
    if (path === '/api/write') {
      const enc = new TextEncoder();
      return new Response(new ReadableStream({
        async start(controller) {
          const line = obj => controller.enqueue(enc.encode(JSON.stringify(obj) + '\n'));
          try {
            await gemini.streamText(getConfig(), prompts.WRITE_SYSTEM, prompts.writePrompt(body.book, body.index, body.instruction), t => line({ t }), signal);
            line({ done: true });
          } catch (e) {
            if (e.name === 'AbortError') return controller.error(e);
            line({ error: e.message });
          }
          controller.close();
        },
      }));
    }
    if (path === '/api/export') {
      const png = body.cover ? Uint8Array.from(atob(body.cover.split(',')[1]), c => c.charCodeAt(0)) : null;
      const file = body.format === 'epub' ? exporter.toEPUB(body.book, png)
        : body.format === 'docx' ? exporter.toDOCX(body.book, png) : exporter.toMarkdown(body.book);
      return new Response(file);
    }
    return json({ error: 'Tidak ditemukan' }, 404);
  }

  window.fetch = async (url, init = {}) => {
    if (!String(url).startsWith('/api/')) return realFetch(url, init);
    try {
      return await route(init.method || 'GET', String(url), init.body && JSON.parse(init.body), init.signal);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return json({ error: e.message }, 400);
    }
  };
})();
