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

module.exports = { CHAT_SYSTEM, WRITE_SYSTEM, bookContext, writePrompt };
