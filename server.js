// Server aplikasi. Jalankan: node server.js  lalu buka http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const gemini = require('./lib/gemini');
const prompts = require('./lib/prompts');
const exporter = require('./lib/export');

const PORT = Number(process.env.PORT) || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const BOOKS = path.join(DATA, 'books');
const CONFIG = path.join(DATA, 'config.json');
fs.mkdirSync(BOOKS, { recursive: true });

const readJSON = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
function writeJSON(file, value) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2));
  fs.renameSync(file + '.tmp', file);
}
const getConfig = () => {
  const c = readJSON(CONFIG, {});
  return { apiKey: process.env.GEMINI_API_KEY || c.apiKey || '', model: c.model || 'gemini-3.8-flash' };
};
const bookFile = id => {
  if (!/^[a-z0-9-]{8,40}$/.test(id)) throw new Error('ID buku tidak valid');
  return path.join(BOOKS, id + '.json');
};

function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > 8e6) throw new Error('Data terlalu besar');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/md.js': ['md.js', 'text/javascript; charset=utf-8'],
  '/ui.js': ['ui.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

async function handle(req, res) {
  // Hanya menerima akses dari komputer sendiri, supaya API key tidak bisa dipakai orang/situs lain.
  const host = req.headers.host || '';
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(res, 403, { error: 'Ditolak' });
  if (req.method !== 'GET' && (!(req.headers['content-type'] || '').startsWith('application/json') ||
    (req.headers.origin && req.headers.origin !== `http://${host}`))) return send(res, 403, { error: 'Ditolak' });

  const { pathname } = new URL(req.url, 'http://localhost');
  const route = `${req.method} ${pathname}`;

  if (req.method === 'GET' && STATIC[pathname]) {
    const [file, type] = STATIC[pathname];
    return send(res, 200, fs.readFileSync(path.join(__dirname, 'public', file)), type);
  }

  if (route === 'GET /api/config') {
    const c = getConfig();
    return send(res, 200, { hasKey: !!c.apiKey, model: c.model }); // key tidak pernah dikirim ke browser
  }
  if (route === 'POST /api/config') {
    const { apiKey, model } = await readBody(req);
    const old = readJSON(CONFIG, {});
    writeJSON(CONFIG, { apiKey: apiKey?.trim() || old.apiKey || '', model: model?.trim() || old.model });
    return send(res, 200, { ok: true });
  }

  if (route === 'DELETE /api/config') {
    const old = readJSON(CONFIG, {});
    writeJSON(CONFIG, { model: old.model });
    return send(res, 200, { ok: true });
  }
  if (route === 'DELETE /api/data') { // hapus semua buku dan pengaturan
    fs.rmSync(BOOKS, { recursive: true, force: true });
    fs.mkdirSync(BOOKS, { recursive: true });
    fs.rmSync(CONFIG, { force: true });
    return send(res, 200, { ok: true });
  }

  if (route === 'GET /api/books') {
    const list = fs.readdirSync(BOOKS).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(BOOKS, f))).filter(Boolean)
      .sort((a, b) => b.updated - a.updated).map(b => ({ id: b.id, title: b.meta.title }));
    return send(res, 200, list);
  }
  const m = pathname.match(/^\/api\/books\/([^/]+)$/);
  if (m) {
    const file = bookFile(m[1]);
    if (req.method === 'GET') {
      const book = readJSON(file);
      return book ? send(res, 200, book) : send(res, 404, { error: 'Buku tidak ditemukan' });
    }
    if (req.method === 'PUT') {
      const book = await readBody(req);
      writeJSON(file, { ...book, id: m[1], updated: Date.now() });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'DELETE') {
      fs.rmSync(file, { force: true });
      return send(res, 200, { ok: true });
    }
  }

  if (route === 'POST /api/chat') {
    const { book, history } = await readBody(req);
    const contents = history.slice(-12).map(h => ({ role: h.role === 'ai' ? 'model' : 'user', parts: [{ text: h.text }] }));
    const system = `${prompts.CHAT_SYSTEM}\n\nKeadaan buku sekarang:\n${prompts.bookContext(book)}`;
    const { data, model } = await gemini.generateJSON(getConfig(), system, contents);
    return send(res, 200, { reply: String(data.reply || ''), actions: Array.isArray(data.actions) ? data.actions : [], model });
  }

  if (route === 'POST /api/write') {
    const { book, index, instruction } = await readBody(req);
    if (!book.chapters[index]) throw new Error('Bab tidak ditemukan');
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    // Satu baris = satu objek JSON: {t: potongan teks} | {done} | {error}
    const line = obj => {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
      res.write(JSON.stringify(obj) + '\n');
    };
    try {
      await gemini.streamText(getConfig(), prompts.WRITE_SYSTEM, prompts.writePrompt(book, index, instruction), t => line({ t }), abort.signal);
      line({ done: true });
    } catch (e) {
      line({ error: e.message });
    }
    return res.end();
  }

  if (route === 'POST /api/export') {
    const { book, format, cover } = await readBody(req);
    const png = cover ? Buffer.from(cover.split(',')[1], 'base64') : null;
    const make = {
      epub: () => [exporter.toEPUB(book, png), 'application/epub+zip'],
      docx: () => [exporter.toDOCX(book, png), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      md: () => [exporter.toMarkdown(book), 'text/markdown; charset=utf-8'],
    }[format];
    if (!make) throw new Error('Format tidak dikenal');
    const [data, type] = make();
    return send(res, 200, data, type);
  }

  send(res, 404, { error: 'Tidak ditemukan' });
}

http.createServer((req, res) => {
  handle(req, res).catch(e => {
    console.error(e.message);
    if (!res.headersSent) send(res, 400, { error: e.message });
    else res.end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`Aplikasi jalan. Buka http://localhost:${PORT}`));
