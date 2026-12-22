# Membuat folder docs/ untuk GitHub Pages dari kode aplikasi.
#   docs/              landing page + halaman hukum (dari site/)
#   docs/app/          aplikasi versi browser (dari public/, tanpa server)
# Jalankan: python3 build_pages.py
import os, shutil

def rep(s, old, new):
    assert old in s, old
    return s.replace(old, new)
read = lambda p: open(p, encoding='utf-8').read()
def write(p, s):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, 'w', encoding='utf-8').write(s)

shutil.rmtree('docs', ignore_errors=True)
for f in os.listdir('site'):
    shutil.copy(os.path.join('site', f), os.path.join('docs', f)) if os.path.isdir('docs') else (os.makedirs('docs'), shutil.copy(os.path.join('site', f), os.path.join('docs', f)))

CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src https://generativelanguage.googleapis.com; base-uri 'none'; object-src 'none'"
h = read('public/index.html')
for name in ('style.css', 'md.js', 'ui.js', 'app.js'):
    h = rep(h, '"/' + name + '"', '"' + name + '"')
h = rep(h, '<script src="ui.js">', '<script src="local.js"></script>\n  <script src="ui.js">')
h = rep(h, '<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="' + CSP + '">')
h = rep(h, '<body data-view="chat">', '<body data-view="chat" data-pages>')
h = h.replace(' data-site hidden', ' data-site')  # tampilkan bagian khusus situs
write('docs/app/index.html', h)
for name in ('style.css', 'md.js', 'ui.js', 'app.js'):
    shutil.copy('public/' + name, 'docs/app/' + name)

# local.js: kode server (lib/) dibungkus supaya jalan di browser
g, p, x = read('lib/gemini.js'), read('lib/prompts.js'), read('lib/export.js')
strip = lambda s: s[:s.index('module.exports')]
g = rep(g, 'for await (const chunk of res.body) {', 'const reader = res.body.getReader();\n  for (;;) {\n    const { value: chunk, done } = await reader.read();\n    if (done) break;')
g = rep(g, "} catch (e) {\n      throw new Error('Tidak", "} catch (e) {\n      if (e.name === 'AbortError') throw e;\n      throw new Error('Tidak")
crc = x[x.index('const CRC'):x.index('// ZIP:')]
zip_browser = '''// ZIP tanpa kompresi: EPUB dan DOCX sebenarnya adalah file zip berisi XML.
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

'''
body = x[x.index('const langCode'):x.index('module.exports')]
local = ("// Versi GitHub Pages: tanpa server. Dibuat otomatis oleh build_pages.py, jangan diedit langsung.\n"
  "const gemini = (() => {\nconst process = { env: {} };\n" + strip(g) + "return { generateJSON, streamText };\n})();\n\n"
  "const prompts = (() => {\n" + strip(p) + "return { CHAT_SYSTEM, WRITE_SYSTEM, bookContext, writePrompt };\n})();\n\n"
  "const exporter = (() => {\nconst { esc, blocks, runs, toHTML } = MD;\n" + crc + zip_browser + body + "return { toMarkdown, toEPUB, toDOCX };\n})();\n"
  + read('tools/shim.js'))
write('docs/app/local.js', local)
open('docs/.nojekyll', 'w').close()
print('docs/ siap')
