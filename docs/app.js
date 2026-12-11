const $ = s => document.querySelector(s);
let book, current = -1; // -1 = halaman sampul
let busy = false, aborter = null, saveTimer = null;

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

// ---------- Tab untuk layar HP ----------
function showView(view) {
  document.body.dataset.view = view;
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === view));
}
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => showView(b.dataset.tab));

// ---------- Simpan otomatis ----------
function changed() {
  $('#status').textContent = 'Belum tersimpan…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 600);
}
async function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    await api('/api/books/' + book.id, 'PUT', book);
    $('#status').textContent = 'Tersimpan';
    await loadList();
  } catch (e) {
    $('#status').textContent = 'Gagal menyimpan. Penyimpanan browser penuh atau diblokir.';
  }
}
async function loadList() {
  const list = await (await api('/api/books')).json();
  $('#bookList').replaceChildren(...list.map(b => new Option(b.title, b.id, false, b.id === book?.id)));
}
async function openBook(id) {
  if (saveTimer) await save();
  book = await (await api('/api/books/' + id)).json();
  current = -1;
  render();
  await loadList();
}

// ---------- Tampilan ----------
const words = t => (t.trim().match(/\S+/g) || []).length;

function drawCover() {
  const c = $('#cover').getContext('2d'), m = book.meta;
  c.fillStyle = m.color || '#1f3a5f'; c.fillRect(0, 0, 800, 1200);
  const [r, g, b] = (m.color || '#1f3a5f').match(/\w\w/g).map(h => parseInt(h, 16));
  const ink = r * .299 + g * .587 + b * .114 > 150 ? '#111' : '#fff';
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
}

function renderOutline() {
  $('#chapterList').replaceChildren(...book.chapters.map((ch, i) => {
    const li = document.createElement('li'), btn = document.createElement('button'), small = document.createElement('small');
    btn.className = 'item' + (i === current ? ' active' : '');
    btn.textContent = `${i + 1}. ${ch.title}`;
    small.textContent = ch.content ? `${words(ch.content)} kata` : 'kosong';
    btn.append(small);
    btn.onclick = () => { current = i; refresh(); showView('editor'); };
    li.append(btn);
    return li;
  }));
  $('#coverTab').classList.toggle('active', current === -1);
}

function renderEditor() {
  const ch = book.chapters[current];
  $('#coverView').hidden = !!ch;
  $('#chapterView').hidden = !ch;
  if (!ch) {
    document.querySelectorAll('[data-meta]').forEach(el => el.value = book.meta[el.dataset.meta] || '');
    return drawCover();
  }
  $('#chTitle').value = ch.title;
  $('#chSummary').value = ch.summary;
  $('#chContent').value = ch.content;
  $('#preview').innerHTML = MD.toHTML(ch.content);
  $('#count').textContent = `${words(ch.content)} kata`;
  $('#undo').disabled = busy || ch.previous === null;
  $('#writeBtn').textContent = ch.content ? 'Tulis ulang dengan AI' : 'Tulis dengan AI';
}

function addBubble(role, text) {
  const div = document.createElement('div');
  div.className = 'msg ' + role;
  div.textContent = text;
  $('#messages').append(div);
  $('#messages').scrollTop = 1e9;
  return div;
}
function renderChat() {
  $('#messages').replaceChildren();
  addBubble('ai', 'Halo! Ceritakan ebook yang mau kamu buat: topiknya apa, untuk siapa, dan gayanya seperti apa.');
  book.chat.forEach(m => addBubble(m.role, m.text));
  if (!book.chat.length) addSuggestions();
}
// Contoh perintah: klik untuk mengisi kotak chat (belum langsung dikirim, supaya bisa diubah dulu).
function addSuggestions() {
  const box = document.createElement('div');
  box.className = 'suggestions';
  ['Ebook resep masakan anak kos, 5 bab, gaya santai',
    'Panduan jualan online untuk pemula, 6 bab',
    'Kumpulan cerita anak tentang kejujuran, 4 cerita'].forEach(text => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = text;
    btn.onclick = () => { $('#chatInput').value = text; $('#chatInput').focus(); };
    box.append(btn);
  });
  $('#messages').append(box);
}
function render() { renderOutline(); renderEditor(); renderChat(); }
function refresh() { renderOutline(); renderEditor(); }

// Selama AI bekerja, kunci tombol yang bisa mengubah susunan buku.
function setBusy(value) {
  busy = value;
  document.querySelectorAll('header button, header select, #outline button#addChapter, .tools button:not(#previewBtn), #sendBtn').forEach(el => el.disabled = value);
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
  $('#status').textContent = `AI menulis bab ${index + 1}…`;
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
  catch (e) {
    addBubble('error', e.name === 'AbortError' ? 'Dihentikan.' : e.message);
  } finally {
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
      data = await (await fetchChat()).json();
    } finally { waiting.remove(); }
    const reply = data.reply || 'Oke.';
    book.chat.push({ role: 'ai', text: reply });
    addBubble('ai', reply);
    await runActions(data.actions);
  });
};
async function fetchChat() {
  const res = await fetch('/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: aborter.signal,
    body: JSON.stringify({ book, history: book.chat }),
  });
  if (!res.ok) throw new Error((await res.json()).error);
  return res;
}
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
$('#previewBtn').onclick = () => {
  const show = $('#preview').hidden;
  $('#preview').innerHTML = MD.toHTML($('#chContent').value);
  $('#preview').hidden = !show;
  $('#chContent').hidden = show;
  $('#previewBtn').textContent = show ? 'Edit' : 'Pratinjau';
};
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
const move = step => {
  const to = current + step, list = book.chapters;
  if (to < 0 || to >= list.length) return;
  [list[current], list[to]] = [list[to], list[current]];
  current = to;
  refresh(); changed();
};
$('#up').onclick = () => move(-1);
$('#down').onclick = () => move(1);
$('#removeChapter').onclick = () => {
  if (!confirm('Hapus bab ini?')) return;
  book.chapters.splice(current, 1);
  current = -1;
  refresh(); changed();
};
$('#addChapter').onclick = () => { book.chapters.push(newChapter()); current = book.chapters.length - 1; refresh(); changed(); showView('editor'); };
$('#coverTab').onclick = () => { current = -1; refresh(); showView('editor'); };

// ---------- Buku ----------
$('#bookList').onchange = e => openBook(e.target.value);
$('#newBook').onclick = async () => {
  if (saveTimer) await save();
  book = blankBook(); current = -1;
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

// ---------- Ekspor ----------
document.querySelectorAll('[data-export]').forEach(btn => btn.onclick = async () => {
  drawCover();
  const format = btn.dataset.export, cover = $('#cover').toDataURL('image/png');
  const empty = book.chapters.filter(c => !c.content).length;
  if (empty && !confirm(`${empty} bab masih kosong. Tetap ekspor?`)) return;
  if (format === 'pdf') {
    // PDF dibuat lewat fitur cetak browser: pilih "Save as PDF".
    $('#print').innerHTML = `<img src="${cover}" alt="Sampul">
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
  } catch (e) { alert(e.message); }
});

// ---------- Pengaturan ----------
async function openSettings() {
  const c = await (await api('/api/config')).json();
  $('#apiKey').value = '';
  $('#apiKey').placeholder = c.hasKey ? 'Sudah tersimpan (kosongkan jika tidak diganti)' : 'Tempel API key di sini';
  $('#model').value = c.model;
  $('#settings').returnValue = '';
  $('#settings').showModal();
}
$('#openSettings').onclick = openSettings;
$('#settings').onclose = async () => {
  if ($('#settings').returnValue !== 'save') return;
  await api('/api/config', 'POST', { apiKey: $('#apiKey').value, model: $('#model').value });
  $('#status').textContent = 'Pengaturan tersimpan';
};

$('#forgetKey').onclick = () => {
  localStorage.removeItem('bk_config');
  $('#settings').close();
  $('#status').textContent = 'API key dihapus dari browser ini';
};

// ---------- Mulai ----------
(async () => {
  const list = await (await api('/api/books')).json();
  if (list.length) await openBook(list[0].id);
  else { book = blankBook(); render(); await save(); }
  if (!(await (await api('/api/config')).json()).hasKey) openSettings();
})();
