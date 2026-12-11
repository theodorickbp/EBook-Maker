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
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop();
    lines.forEach(handle);
  }
  handle(buffer);
  if (finish !== 'STOP') throw new Error('Tulisan terpotong sebelum selesai (' + (finish || 'koneksi putus') + '). Klik tulis ulang.');
}

module.exports = { generateJSON, streamText };
