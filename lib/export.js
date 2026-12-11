// Membuat file EPUB, DOCX, dan Markdown tanpa library tambahan.
const zlib = require('zlib');
const crypto = require('crypto');
const { esc, blocks, runs, toHTML } = require('../public/md.js');

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// ZIP: EPUB dan DOCX sebenarnya adalah file zip berisi XML.
function zip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content, store] of files) {
    const data = Buffer.from(content), packed = store ? data : zlib.deflateRawSync(data), n = Buffer.from(name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(store ? 0 : 8, 8);
    h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc32(data), 14); h.writeUInt32LE(packed.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(offset, 42);
    local.push(h, n, packed); central.push(c, n);
    offset += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dir, end]);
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

module.exports = { toMarkdown, toEPUB, toDOCX };
