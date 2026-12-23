const $ = s => document.querySelector(s);
let book, current = -1; // -1 = halaman sampul
let busy = false, aborter = null, saveTimer = null, stagger = false, shownView = null;

async function api(url, method = 'GET', body) {
  const res = await fetch(url, { method, headers: body || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Server bermasalah');
  return res;
}

const blankBook = () => ({
  id: crypto.randomUUID(),
  meta: { title: 'Buku Tanpa Judul', subtitle: '', author: '', language: 'Indonesia', audience: '', tone: '', color: '#1f3a5f' },
  chapters: [], chat: [],
});
const newChapter = (title, summary = '') => ({ title: String(title || 'Bab baru'), summary: String(summary || ''), content: '', previous: null });
const ids = new WeakMap();
let seq = 0;
const idOf = ch => ids.get(ch) || (ids.set(ch, ++seq), seq);

// ---------- Status & simpan otomatis ----------
function setStatus(text, ok = false, pulse = false) {
  $('#statusText').textContent = text;
  $('#status').classList.toggle('ok', ok);
  if (pulse) UI.pulse($('#status'));
}
function changed() {
  setStatus('Belum tersimpan…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 600);
}
async function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    await api('/api/books/' + book.id, 'PUT', book);
    setStatus('Tersimpan', true, true);
    await loadList();
  } catch (e) {
    setStatus('Gagal menyimpan');
  }
}
async function loadList() {
  const list = await (await api('/api/books')).json();
  $('#bookList').replaceChildren(...list.map(b => new Option(b.title, b.id, false, b.id === book?.id)));
}
async function openBook(id) {
  if (saveTimer) await save();
  book = await (await api('/api/books/' + id)).json();
  current = -1; stagger = true;
  render();
  await loadList();
}

// ---------- Tab untuk layar HP ----------
function showView(view) {
  document.body.dataset.view = view;
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === view));
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => UI.vt(() => showView(b.dataset.tab)));

// ---------- Tampilan ----------
const words = t => (t.trim().match(/\S+/g) || []).length;
const setTip = (el, text) => { el.dataset.tip = text; el.setAttribute('aria-label', text); };

// Pilih hitam atau putih, mana yang kontrasnya lebih tinggi terhadap warna sampul.
function inkFor(hex) {
  const lum = hex.match(/\w\w/g).map(h => { const c = parseInt(h, 16) / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
  const L = .2126 * lum[0] + .7152 * lum[1] + .0722 * lum[2];
  return (L + .05) / .05 > 1.05 / (L + .05) ? '#111111' : '#ffffff';
}
function drawCover() {
  const cv = $('#cover'), c = cv.getContext('2d'), m = book.meta, color = /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#1f3a5f';
  c.fillStyle = color; c.fillRect(0, 0, 800, 1200);
  const ink = inkFor(color);
  c.fillStyle = c.strokeStyle = ink; c.lineWidth = 4; c.strokeRect(45, 45, 710, 1110);
  c.textAlign = 'center';
  const wrap = (text, y, size, font) => {
    c.font = `${font} ${size}px Georgia, serif`;
    let line = '';
    for (const w of String(text || '').split(/\s+/)) {
      if (line && c.measureText(line + ' ' + w).width > 620) { c.fillText(line, 400, y, 640); y += size * 1.25; line = w; }
      else line = line ? line + ' ' + w : w;
    }
    c.fillText(line, 400, y, 640);
    return y + size * 1.25;
  };
  const y = wrap(m.title, 300, 76, 'bold');
  c.fillRect(320, y - 30, 160, 5);
  wrap(m.subtitle, y + 50, 36, 'italic');
  wrap(m.author, 1080, 38, '');
  cv.setAttribute('aria-label', `Pratinjau sampul. Judul: ${m.title || 'belum ada'}${m.author ? ', penulis: ' + m.author : ''}`);
}

function renderOutline() {
  $('#chapterList').replaceChildren(...book.chapters.map((ch, i) => {
    const li = document.createElement('li'), btn = document.createElement('button'), small = document.createElement('small');
    li.dataset.id = idOf(ch);
    if (stagger) { li.className = 'enter'; li.style.setProperty('--i', Math.min(i, 12)); }
    btn.className = 'item' + (i === current ? ' active' : '');
    if (i === current) btn.setAttribute('aria-current', 'true');
    btn.textContent = `${i + 1}. ${ch.title}`;
    small.textContent = ch.content ? `${words(ch.content)} kata` : 'kosong';
    btn.append(small);
    btn.onclick = () => UI.vt(() => { current = i; refresh(); showView('editor'); $('#chapterList .active')?.focus(); });
    li.append(btn);
    return li;
  }));
  stagger = false;
  $('#coverTab').classList.toggle('active', current === -1);
  current === -1 ? $('#coverTab').setAttribute('aria-current', 'true') : $('#coverTab').removeAttribute('aria-current');
}

function setPreview(on) {
  const btn = $('#previewBtn');
  $('#preview').hidden = !on;
  $('#chContent').hidden = on;
  btn.dataset.mode = on ? 'edit' : 'view';
  setTip(btn, on ? 'Edit' : 'Pratinjau');
  if (on) $('#preview').innerHTML = MD.toHTML(book.chapters[current]?.content || '');
}

function renderEditor() {
  const ch = book.chapters[current];
  $('#coverView').hidden = !!ch;
  $('#chapterView').hidden = !ch;
  if (!ch) {
    document.querySelectorAll('[data-meta]').forEach(el => el.value = book.meta[el.dataset.meta] || '');
    shownView = -1;
    return drawCover();
  }
  if (shownView !== current) { setPreview(false); shownView = current; }
  $('#chTitle').value = ch.title;
  $('#chSummary').value = ch.summary;
  $('#chContent').value = ch.content;
  $('#count').textContent = `${words(ch.content)} kata`;
  $('#undo').disabled = busy || ch.previous === null;
  setTip($('#writeBtn'), ch.content ? 'Tulis ulang dengan AI' : 'Tulis dengan AI');
}

function addBubble(role, text, i = 0) {
  const div = document.createElement('div');
  div.className = 'msg ' + role;
  div.style.setProperty('--i', Math.min(i, 10));
  div.textContent = text;
  $('#messages').append(div);
  $('#messages').scrollTop = 1e9;
  return div;
}
// Contoh perintah: klik untuk mengisi kotak chat (belum dikirim, supaya bisa diubah dulu).
function addSuggestions() {
  const box = document.createElement('div');
  box.className = 'suggestions';
  ['Ebook resep masakan anak kos, 5 bab, gaya santai',
    'Panduan jualan online untuk pemula, 6 bab',
    'Kumpulan cerita anak tentang kejujuran, 4 cerita'].forEach((text, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = text;
    btn.style.setProperty('--i', i);
    btn.onclick = () => { $('#chatInput').value = text; $('#chatInput').focus(); };
    box.append(btn);
  });
  $('#messages').append(box);
}
function renderChat() {
  $('#messages').replaceChildren();
  addBubble('ai', 'Halo! Ceritakan ebook yang mau kamu buat: topiknya apa, untuk siapa, dan gayanya seperti apa.');
  book.chat.forEach((m, i) => addBubble(m.role, m.text, i + 1));
  if (!book.chat.length) addSuggestions();
}
function render() { renderOutline(); renderEditor(); renderChat(); }
function refresh() { renderOutline(); renderEditor(); }

// Selama AI bekerja, kunci tombol yang bisa mengubah susunan buku.
function setBusy(value) {
  busy = value;
  if (value) UI.closeMenus();
  document.querySelectorAll('header button, header select, #addChapter, .tools button, #sendBtn, .menu button').forEach(el => el.disabled = value);
  document.querySelectorAll('#chTitle, #chSummary, #chContent, [data-meta]').forEach(el => el.readOnly = value);
  $('#stop').hidden = !value;
  if (!value) refresh();
}

// ---------- AI ----------
async function writeChapter(index, instruction = '') {
  const ch = book.chapters[index];
  if (!ch) return;
  const old = ch.content;
  let text = '', finished = false;
  current = index;
  refresh();
  setStatus(`AI menulis bab ${index + 1}…`);
  try {
    const res = await fetch('/api/write', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: aborter.signal,
      body: JSON.stringify({ book, index, instruction }),
    });
    if (!res.ok) throw new Error((await res.json()).error);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        if (msg.error) throw new Error(msg.error);
        if (msg.done) finished = true;
        if (msg.t) {
          text += msg.t;
          if (current === index) { $('#chContent').value = text; $('#chContent').scrollTop = 1e9; }
        }
      }
    }
    if (!finished || !text.trim()) throw new Error('AI tidak mengirim tulisan lengkap. Coba lagi.');
    ch.previous = old;
    ch.content = text.trim();
    await save();
    UI.pulse(document.querySelector(`#chapterList li[data-id="${idOf(ch)}"] button`));
  } finally {
    refresh(); // kalau gagal, isi lama tetap utuh
  }
}

// Bungkus semua pekerjaan AI: tombol Berhenti, pesan error.
async function withAI(job) {
  if (busy) return;
  aborter = new AbortController();
  setBusy(true);
  try { await job(); }
  catch (e) { addBubble('error', e.name === 'AbortError' ? 'Dihentikan.' : e.message); }
  finally {
    setBusy(false);
    await save();
  }
}

async function runActions(actions) {
  const writes = [];
  for (const a of actions) {
    const i = Number(a.number) - 1;
    if (a.type === 'set_meta') {
      for (const k of Object.keys(book.meta)) {
        if (typeof a[k] === 'string' && a[k] && (k !== 'color' || /^#[0-9a-f]{6}$/i.test(a[k]))) book.meta[k] = a[k];
      }
    } else if (a.type === 'set_outline' && Array.isArray(a.chapters)) {
      if (book.chapters.some(c => c.content) && !confirm('AI mau mengganti daftar isi. Bab yang sudah ditulis akan terhapus. Lanjutkan?')) return;
      book.chapters = a.chapters.map(c => newChapter(c.title, c.summary));
      current = book.chapters.length ? 0 : -1;
      stagger = true;
    } else if (a.type === 'add_chapter') {
      const at = Math.min(Math.max((Number(a.position) || book.chapters.length + 1) - 1, 0), book.chapters.length);
      book.chapters.splice(at, 0, newChapter(a.title, a.summary));
    } else if (a.type === 'delete_chapter' && book.chapters[i]) {
      if (confirm(`Hapus bab "${book.chapters[i].title}"?`)) { book.chapters.splice(i, 1); current = -1; }
    } else if (a.type === 'write_chapter' && book.chapters[i]) {
      writes.push([book.chapters[i], a.instruction]);
    } else if (a.type === 'write_all') {
      book.chapters.filter(c => !c.content).forEach(c => writes.push([c, a.instruction]));
    }
    refresh();
    changed();
  }
  for (const [ch, instruction] of writes) {
    if (aborter.signal.aborted) break;
    await writeChapter(book.chapters.indexOf(ch), instruction);
    addBubble('ai', `Selesai: ${ch.title}`);
  }
}

$('#chatForm').onsubmit = e => {
  e.preventDefault();
  const text = $('#chatInput').value.trim();
  if (!text || busy) return;
  $('#chatInput').value = '';
  book.chat.push({ role: 'user', text });
  $('.suggestions')?.remove();
  addBubble('user', text);
  withAI(async () => {
    const waiting = addBubble('ai', 'Sedang berpikir…');
    let data;
    try {
      const res = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: aborter.signal,
        body: JSON.stringify({ book, history: book.chat }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      data = await res.json();
    } finally { waiting.remove(); }
    const reply = data.reply || 'Oke.';
    book.chat.push({ role: 'ai', text: reply });
    addBubble('ai', reply);
    await runActions(data.actions);
  });
};
$('#chatInput').onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#chatForm').requestSubmit(); }
};
$('#stop').onclick = () => aborter?.abort();

// ---------- Tombol editor ----------
$('#writeBtn').onclick = () => {
  const ch = book.chapters[current];
  if (ch.content && !confirm('Tulis ulang bab ini? Versi lama bisa dikembalikan.')) return;
  withAI(() => writeChapter(current, ch.content ? 'Tulis ulang dengan pendekatan yang lebih baik' : ''));
};
document.querySelectorAll('[data-revise]').forEach(btn => btn.onclick = () => {
  if (!book.chapters[current].content) return alert('Bab ini masih kosong.');
  withAI(() => writeChapter(current, btn.dataset.revise));
});
$('#undo').onclick = () => {
  const ch = book.chapters[current];
  [ch.content, ch.previous] = [ch.previous, ch.content];
  refresh(); changed();
};
$('#previewBtn').onclick = () => setPreview($('#preview').hidden);
$('#chTitle').oninput = e => { book.chapters[current].title = e.target.value; renderOutline(); changed(); };
$('#chSummary').oninput = e => { book.chapters[current].summary = e.target.value; changed(); };
$('#chContent').oninput = e => {
  book.chapters[current].content = e.target.value;
  $('#count').textContent = `${words(e.target.value)} kata`;
  renderOutline(); changed();
};
document.querySelectorAll('[data-meta]').forEach(el => el.oninput = () => {
  book.meta[el.dataset.meta] = el.value;
  drawCover(); changed();
});

// Memindah bab bergerak melengkung (arc) dengan easing in-out.
function rects() {
  const m = new Map();
  document.querySelectorAll('#chapterList li').forEach(li => m.set(li.dataset.id, li.getBoundingClientRect()));
  return m;
}
function animateArc(before, movedId) {
  if (UI.reduced()) return;
  document.querySelectorAll('#chapterList li').forEach(li => {
    const b = before.get(li.dataset.id);
    if (!b) return;
    const dy = b.top - li.getBoundingClientRect().top;
    if (!dy) return;
    const bulge = li.dataset.id === movedId ? 14 : -14;
    li.animate([{ transform: `translate(0, ${dy}px)` }, { transform: `translate(${bulge}px, ${dy / 2}px)`, offset: .5 }, { transform: 'none' }],
      { duration: 280, easing: 'cubic-bezier(.65,0,.35,1)' });
  });
}
const move = step => {
  const to = current + step, list = book.chapters;
  if (to < 0 || to >= list.length) return;
  const before = rects(), moved = String(idOf(list[current]));
  [list[current], list[to]] = [list[to], list[current]];
  current = to;
  refresh(); changed();
  animateArc(before, moved);
};
$('#up').onclick = () => move(-1);
$('#down').onclick = () => move(1);
$('#removeChapter').onclick = () => {
  if (!confirm('Hapus bab ini?')) return;
  book.chapters.splice(current, 1);
  current = -1;
  refresh(); changed();
};
$('#addChapter').onclick = () => UI.vt(() => { book.chapters.push(newChapter()); current = book.chapters.length - 1; refresh(); changed(); showView('editor'); });
$('#coverTab').onclick = () => UI.vt(() => { current = -1; refresh(); showView('editor'); $('#coverTab').focus(); });

// ---------- Buku & data ----------
$('#bookList').onchange = e => openBook(e.target.value);
$('#newBook').onclick = async () => {
  if (saveTimer) await save();
  book = blankBook(); current = -1; stagger = true;
  render(); await save();
};
$('#deleteBook').onclick = async () => {
  if (!confirm(`Hapus buku "${book.meta.title}" secara permanen?`)) return;
  clearTimeout(saveTimer); saveTimer = null;
  await api('/api/books/' + book.id, 'DELETE');
  const list = await (await api('/api/books')).json();
  if (list.length) await openBook(list[0].id);
  else { book = blankBook(); current = -1; render(); await save(); }
};
async function deleteAll() {
  if (!confirm('Hapus SEMUA buku, API key, dan pilihan penyimpanan dari browser ini? Tindakan ini tidak bisa dibatalkan.')) return;
  clearTimeout(saveTimer); saveTimer = null;
  try { await api('/api/data', 'DELETE'); } catch (e) { return alert(e.message); }
  try { localStorage.removeItem('bk_layout'); } catch {}
  location.reload();
}
$('#deleteAllMenu').onclick = deleteAll;
$('#deleteAll').onclick = deleteAll;

// ---------- Ekspor ----------
document.querySelectorAll('[data-export]').forEach(btn => btn.onclick = async () => {
  drawCover();
  const format = btn.dataset.export, cover = $('#cover').toDataURL('image/png');
  const empty = book.chapters.filter(c => !c.content).length;
  if (empty && !confirm(`${empty} bab masih kosong. Tetap ekspor?`)) return;
  if (format === 'pdf') {
    // PDF dibuat lewat fitur cetak browser: pilih "Save as PDF".
    $('#print').innerHTML = `<img src="${cover}" alt="Sampul buku ${MD.esc(book.meta.title)}">
      <section><h1>Daftar Isi</h1><ol>${book.chapters.map(c => `<li>${MD.esc(c.title)}</li>`).join('')}</ol></section>
      ${book.chapters.map(c => `<section><article><h1>${MD.esc(c.title)}</h1>${MD.toHTML(c.content)}</article></section>`).join('')}`;
    await $('#print img').decode();
    return window.print();
  }
  try {
    const res = await api('/api/export', 'POST', { book, format, cover });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = `${book.meta.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'ebook'}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    UI.pulse($('#exportBtn'));
  } catch (e) { alert(e.message); }
});

// ---------- Pengaturan ----------
const dlg = $('#settings');
async function openSettings() {
  const c = await (await api('/api/config')).json();
  $('#apiKey').value = '';
  $('#apiKey').placeholder = c.hasKey ? 'Sudah tersimpan (kosongkan jika tidak diganti)' : 'Tempel API key di sini';
  $('#model').value = c.model;
  $('#rememberKey').checked = UI.consent.get()?.remember === true;
  // Dialog tumbuh dari tombol pengaturan dan kembali ke sana saat ditutup.
  const r = $('#openSettings').getBoundingClientRect();
  dlg.style.setProperty('--dx', r.left + r.width / 2 - innerWidth / 2 + 'px');
  dlg.style.setProperty('--dy', r.top + r.height / 2 - innerHeight / 2 + 'px');
  dlg.returnValue = '';
  dlg.showModal();
}
$('#openSettings').onclick = openSettings;
$('#closeSettings').onclick = () => dlg.close('cancel');
$('#forgetKey').onclick = async () => {
  await api('/api/config', 'DELETE');
  $('#apiKey').value = '';
  $('#apiKey').placeholder = 'Tempel API key di sini';
  setStatus('API key dihapus dari browser ini', true, true);
};
dlg.onclose = async () => {
  if (dlg.returnValue !== 'save') return;
  if (UI.SITE) UI.consent.set($('#rememberKey').checked); // simpan pilihan dulu, lalu key mengikuti pilihan itu
  await api('/api/config', 'POST', { apiKey: $('#apiKey').value, model: $('#model').value });
  setStatus('Pengaturan tersimpan', true, true);
};

// ---------- Mulai ----------
(async () => {
  const list = await (await api('/api/books')).json();
  if (list.length) await openBook(list[0].id);
  else { book = blankBook(); stagger = true; render(); await save(); }
  UI.consent.init(openSettings);
  if (location.hash === '#cookie' || !(await (await api('/api/config')).json()).hasKey) openSettings();
})();
