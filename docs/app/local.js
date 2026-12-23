// Versi GitHub Pages: tanpa server. Dibuat otomatis oleh build_pages.py, jangan diedit langsung.
const gemini = (() => {
const process = { env: {} };
// Semua urusan API Gemini ada di file ini.
const BASE = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
// Dicoba berurutan kalau model utama kena kuota / tidak tersedia.
const FALLBACK = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];

function friendly(status, msg) {
  if (status === 429) return 'Kuota API habis atau terlalu cepat. Tunggu sekitar 1 menit, atau coba lagi besok. Cek batasmu di Google AI Studio.';
  if (status === 401 || status === 403 || /api key/i.test(msg)) return 'API key salah atau tidak diizinkan. Buka Pengaturan lalu tempel ulang key-nya.';
  if (status === 404) return 'Model AI tidak ditemukan. Ganti nama model di Pengaturan.';
  if (status >= 500) return 'Server Gemini sedang sibuk. Coba lagi sebentar.';
  return 'Gemini menolak permintaan: ' + msg;
}

async function call(config, method, body, signal) {
  if (!config.apiKey) throw new Error('API key belum diisi. Klik tombol Pengaturan.');
  const models = [...new Set([config.model, ...FALLBACK].filter(Boolean))];
  let first;
  for (const model of models) {
    let res;
    try {
      res = await fetch(`${BASE}/v1beta/models/${encodeURIComponent(model)}:${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new Error('Tidak bisa menghubungi Gemini. Cek koneksi internet.');
    }
    if (res.ok) return { res, model };
    const detail = await res.json().catch(() => ({}));
    const msg = detail?.error?.message || res.statusText;
    first = first || friendly(res.status, msg);
    if (![404, 429, 500, 503].includes(res.status)) break;
  }
  throw new Error(first);
}

function textOf(data) {
  if (data.promptFeedback?.blockReason) throw new Error('Permintaan diblokir filter keamanan Gemini. Ubah instruksinya.');
  return (data.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
}

const request = (system, contents, extra) => ({
  systemInstruction: { parts: [{ text: system }] },
  contents,
  ...extra,
});

// Jawaban utuh berbentuk JSON (dipakai untuk chat).
async function generateJSON(config, system, contents) {
  const { res, model } = await call(config, 'generateContent',
    request(system, contents, { generationConfig: { responseMimeType: 'application/json' } }));
  const raw = textOf(await res.json()).replace(/^```(json)?|```$/g, '').trim();
  try { return { data: JSON.parse(raw), model }; }
  catch { throw new Error('Jawaban AI tidak terbaca. Coba kirim ulang.'); }
}

// Teks yang muncul sedikit demi sedikit (dipakai untuk menulis bab).
async function streamText(config, system, prompt, onText, signal) {
  const { res } = await call(config, 'streamGenerateContent?alt=sse',
    request(system, [{ role: 'user', parts: [{ text: prompt }] }]), signal);
  const decoder = new TextDecoder();
  let buffer = '', finish = '';
  const handle = line => {
    if (!line.startsWith('data:')) return;
    const data = JSON.parse(line.slice(5));
    if (data.error) throw new Error(friendly(data.error.code, data.error.message));
    const t = textOf(data);
    if (t) onText(t);
    finish = data.candidates?.[0]?.finishReason || finish;
  };
  const reader = res.body.getReader();
  for (;;) {
    const { value: chunk, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    lines.forEach(handle);
  }
  handle(buffer);
  if (finish !== 'STOP') throw new Error('Tulisan terpotong sebelum selesai (' + (finish || 'koneksi putus') + '). Klik tulis ulang.');
}

return { generateJSON, streamText };
})();

const prompts = (() => {
// "Otak" aplikasi: instruksi untuk AI. Ubah di sini kalau mau gaya yang berbeda.
const CHAT_SYSTEM = `Kamu asisten pembuat ebook di dalam sebuah aplikasi. Pengguna cukup bilang apa yang dia mau.
Balas HANYA JSON: {"reply": "jawaban singkat untuk pengguna", "actions": [ ... ]}
Aksi yang tersedia:
- {"type":"set_meta","title":"","subtitle":"","author":"","language":"","audience":"","tone":"","color":"#1f3a5f"}  (isi hanya field yang berubah; color = warna sampul)
- {"type":"set_outline","chapters":[{"title":"","summary":"1-2 kalimat isi bab"}]}  (membuat/mengganti seluruh daftar isi)
- {"type":"add_chapter","title":"","summary":"","position":3}
- {"type":"delete_chapter","number":2}
- {"type":"write_chapter","number":1,"instruction":"arahan menulis atau revisi"}
- {"type":"write_all","instruction":""}  (menulis semua bab yang masih kosong)
Aturan:
- Nomor bab mulai dari 1.
- Kalau buku belum punya daftar isi dan topiknya sudah jelas, buat set_meta dan set_outline, lalu tanya apakah daftar isinya cocok. Jangan langsung menulis isi kecuali diminta.
- Kalau topiknya belum jelas, tanya dulu satu hal saja, actions kosong.
- Jangan menulis isi bab di "reply". Isi bab hanya lewat write_chapter / write_all.
- Pakai bahasa yang dipakai pengguna.`;

const WRITE_SYSTEM = `Kamu penulis buku profesional. Tulis HANYA isi satu bab dalam format Markdown.
Jangan tulis judul bab (aplikasi sudah menampilkannya). Pakai "##" dan "###" untuk subjudul, boleh daftar dan kutipan. Jangan pakai tabel atau gambar.
Jangan mengarang statistik, kutipan, atau sumber. Jangan beri komentar pembuka atau penutup di luar isi buku.`;

function bookContext(book) {
  const m = book.meta;
  const outline = book.chapters.map((c, i) =>
    `${i + 1}. ${c.title} — ${c.summary || '-'} (${c.content ? 'sudah ditulis' : 'kosong'})`).join('\n');
  return `Judul: ${m.title || '-'}\nSubjudul: ${m.subtitle || '-'}\nPenulis: ${m.author || '-'}\nBahasa: ${m.language || 'Indonesia'}\nPembaca: ${m.audience || 'umum'}\nGaya: ${m.tone || 'jelas dan ramah'}\nDaftar isi:\n${outline || '(belum ada)'}`;
}

function writePrompt(book, index, instruction) {
  const ch = book.chapters[index];
  const prev = book.chapters[index - 1]?.content || '';
  let p = `${bookContext(book)}\n\n`;
  if (prev) p += `Akhir bab sebelumnya (untuk kesinambungan):\n"""${prev.slice(-1500)}"""\n\n`;
  if (ch.content) p += `Isi bab saat ini:\n"""${ch.content}"""\n\nRevisi bab ${index + 1} "${ch.title}". Kembalikan isi bab LENGKAP setelah revisi.\n`;
  else p += `Tulis bab ${index + 1} "${ch.title}", sekitar 600-900 kata kecuali diminta lain.\n`;
  if (instruction) p += `Arahan: ${instruction}`;
  return p;
}

return { CHAT_SYSTEM, WRITE_SYSTEM, bookContext, writePrompt };
})();

const exporter = (() => {
const { esc, blocks, runs, toHTML } = MD;
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// ZIP tanpa kompresi: EPUB dan DOCX sebenarnya adalah file zip berisi XML.
function zip(files) {
  const enc = new TextEncoder(), local = [], central = [];
  let offset = 0;
  const header = (size, fields) => {
    const b = new Uint8Array(size), v = new DataView(b.buffer);
    for (const [at, bytes, value] of fields) bytes === 4 ? v.setUint32(at, value, true) : v.setUint16(at, value, true);
    return b;
  };
  for (const [name, content] of files) {
    const data = typeof content === 'string' ? enc.encode(content) : content, n = enc.encode(name), crc = crc32(data);
    local.push(header(30, [[0,4,0x04034b50],[4,2,20],[6,2,0x800],[12,2,0x21],[14,4,crc],[18,4,data.length],[22,4,data.length],[26,2,n.length]]), n, data);
    central.push(header(46, [[0,4,0x02014b50],[4,2,20],[6,2,20],[8,2,0x800],[14,2,0x21],[16,4,crc],[20,4,data.length],[24,4,data.length],[28,2,n.length],[42,4,offset]]), n);
    offset += 30 + n.length + data.length;
  }
  const dirSize = central.reduce((s, c) => s + c.length, 0);
  const end = header(22, [[0,4,0x06054b50],[8,2,files.length],[10,2,files.length],[12,4,dirSize],[16,4,offset]]);
  return new Blob([...local, ...central, end]);
}

const langCode = l => /ing|eng/i.test(l || '') ? 'en' : 'id';

function toMarkdown(book) {
  const m = book.meta;
  return `# ${m.title}\n\n${m.subtitle ? `*${m.subtitle}*\n\n` : ''}${m.author ? `Oleh ${m.author}\n\n` : ''}` +
    book.chapters.map(c => `# ${c.title}\n\n${c.content || ''}`).join('\n\n');
}

function toEPUB(book, coverPng) {
  const m = book.meta, lang = langCode(m.language);
  const page = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}">
<head><title>${esc(title)}</title><link rel="stylesheet" href="style.css"/></head><body>${body}</body></html>`;
  const chapters = book.chapters.map((c, i) => [`ch${i + 1}`, c]);
  const files = [
    ['mimetype', 'application/epub+zip', true],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['OEBPS/style.css', 'body{font-family:serif;line-height:1.6}h1{page-break-before:always}img{max-width:100%}blockquote{font-style:italic;margin-left:1.5em}'],
    ['OEBPS/title.xhtml', page(m.title, `<h1>${esc(m.title)}</h1><p>${esc(m.subtitle)}</p><p>${esc(m.author)}</p>`)],
    ['OEBPS/nav.xhtml', page('Daftar Isi', `<nav epub:type="toc"><h1>Daftar Isi</h1><ol>${chapters.map(([id, c]) => `<li><a href="${id}.xhtml">${esc(c.title)}</a></li>`).join('') || '<li><a href="title.xhtml">Judul</a></li>'}</ol></nav>`)],
    ...chapters.map(([id, c]) => [`OEBPS/${id}.xhtml`, page(c.title, `<h1>${esc(c.title)}</h1>${toHTML(c.content)}`)]),
  ];
  if (coverPng) files.push(['OEBPS/cover.png', coverPng], ['OEBPS/cover.xhtml', page('Sampul', '<div><img src="cover.png" alt="Sampul"/></div>')]);
  const ids = [...(coverPng ? ['cover'] : []), 'title', 'nav', ...chapters.map(c => c[0])];
  files.push(['OEBPS/book.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:${crypto.randomUUID()}</dc:identifier>
<dc:title>${esc(m.title)}</dc:title><dc:language>${lang}</dc:language><dc:creator>${esc(m.author || 'Anonim')}</dc:creator>
<meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta></metadata>
<manifest>${ids.map(id => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"${id === 'nav' ? ' properties="nav"' : ''}/>`).join('')}
<item id="css" href="style.css" media-type="text/css"/>${coverPng ? '<item id="img" href="cover.png" media-type="image/png" properties="cover-image"/>' : ''}</manifest>
<spine>${ids.map(id => `<itemref idref="${id}"/>`).join('')}</spine></package>`]);
  return zip(files);
}

function toDOCX(book, coverPng) {
  const m = book.meta;
  const run = r => `<w:r><w:rPr>${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}</w:rPr><w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`;
  const para = (text, style, pageBreak) => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${pageBreak ? '<w:pageBreakBefore/>' : ''}</w:pPr>${runs(text).map(run).join('')}</w:p>`;
  const cover = coverPng ? `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="5029200" cy="7543800"/><wp:docPr id="1" name="Sampul"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="cover.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5029200" cy="7543800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>` : '';
  let body = cover + para(m.title, 'Title', !!coverPng) + (m.subtitle ? para(m.subtitle) : '') + (m.author ? para(m.author) : '');
  const names = { h2: 'Heading2', h3: 'Heading3', quote: 'Quote', ul: 'ListBullet' };
  for (const c of book.chapters) {
    body += para(c.title, 'Heading1', true);
    let n = 0;
    for (const b of blocks(c.content)) {
      n = b.type === 'ol' ? n + 1 : 0;
      body += para(b.type === 'ol' ? `${n}. ${b.text}` : b.type === 'hr' ? '* * *' : b.text, names[b.type]);
    }
  }
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const style = (id, name, size, extra = '', ppr = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="160"/>${ppr}</w:pPr><w:rPr>${extra}<w:sz w:val="${size}"/></w:rPr></w:style>`;
  const styles = `<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="23"/></w:rPr></w:style>
${style('Title', 'Title', 56, '<w:b/>')}${style('Heading1', 'heading 1', 40, '<w:b/>', '<w:outlineLvl w:val="0"/>')}${style('Heading2', 'heading 2', 30, '<w:b/>', '<w:outlineLvl w:val="1"/>')}${style('Heading3', 'heading 3', 26, '<w:b/>', '<w:outlineLvl w:val="2"/>')}
${style('Quote', 'Quote', 23, '<w:i/>', '<w:ind w:left="720"/>')}${style('ListBullet', 'List Bullet', 23, '', '<w:numPr><w:numId w:val="1"/></w:numPr>')}</w:styles>`;
  const files = [
    ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>'],
    ['_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/_rels/document.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${coverPng ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/cover.png"/>' : ''}</Relationships>`],
    ['word/styles.xml', styles],
    ['word/numbering.xml', `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
    ['word/document.xml', `<w:document ${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`],
  ];
  if (coverPng) files.push(['word/media/cover.png', coverPng]);
  return zip(files);
}

return { toMarkdown, toEPUB, toDOCX };
})();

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
