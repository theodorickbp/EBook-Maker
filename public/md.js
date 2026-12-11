// Pengubah Markdown sederhana. Dipakai browser (pratinjau/PDF) dan server (ekspor).
(function (root) {
  const esc = s => String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Pecah jadi blok: {type: h2|h3|p|quote|ul|ol|hr, text}
  function blocks(md) {
    const out = [];
    let open = null;
    for (const raw of String(md || '').split(/\r?\n/)) {
      const line = raw.trim();
      let m;
      if (!line) { open = null; continue; }
      if ((m = line.match(/^(#{1,6})\s+(.*)/))) out.push({ type: m[1].length <= 2 ? 'h2' : 'h3', text: m[2] }), open = null;
      else if (/^(-{3,}|\*{3,})$/.test(line)) out.push({ type: 'hr', text: '' }), open = null;
      else if ((m = line.match(/^[-*+]\s+(.*)/))) out.push({ type: 'ul', text: m[1] }), open = null;
      else if ((m = line.match(/^\d+[.)]\s+(.*)/))) out.push({ type: 'ol', text: m[1] }), open = null;
      else if ((m = line.match(/^>\s?(.*)/))) {
        if (open?.type === 'quote') open.text += ' ' + m[1];
        else out.push(open = { type: 'quote', text: m[1] });
      } else if (open?.type === 'p') open.text += ' ' + line;
      else out.push(open = { type: 'p', text: line });
    }
    return out;
  }

  // Pecah teks jadi potongan tebal / miring.
  function runs(text) {
    return String(text).split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map(part =>
      /^\*\*[^*]+\*\*$/.test(part) ? { text: part.slice(2, -2), b: true }
        : /^\*[^*\s][^*]*\*$/.test(part) ? { text: part.slice(1, -1), i: true }
          : { text: part });
  }

  const inline = t => runs(t).map(r => r.b ? `<strong>${esc(r.text)}</strong>` : r.i ? `<em>${esc(r.text)}</em>` : esc(r.text)).join('');

  function toHTML(md) {
    let html = '', list = null;
    for (const b of blocks(md)) {
      const isList = b.type === 'ul' || b.type === 'ol';
      if (list && list !== b.type) { html += `</${list}>`; list = null; }
      if (isList && !list) { list = b.type; html += `<${list}>`; }
      if (isList) html += `<li>${inline(b.text)}</li>`;
      else if (b.type === 'hr') html += '<hr/>';
      else if (b.type === 'quote') html += `<blockquote><p>${inline(b.text)}</p></blockquote>`;
      else html += `<${b.type}>${inline(b.text)}</${b.type}>`;
    }
    return list ? html + `</${list}>` : html;
  }

  const api = { esc, blocks, runs, toHTML };
  if (typeof module !== 'undefined') module.exports = api; else root.MD = api;
})(this);
