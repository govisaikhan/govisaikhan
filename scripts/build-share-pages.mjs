// Мэдээ бүрд Facebook-т зориулсан OG tag-тай n/<id>.html хуудас үүсгэнэ.
// Facebook JavaScript ажиллуулдаггүй тул мэдээний гарчиг, зургийг статик HTML-д бичих шаардлагатай.
// Ажиллуулах: node scripts/build-share-pages.mjs
import { readFile, writeFile, readdir, unlink, mkdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const appJs = await readFile(new URL('assets/app.js', root), 'utf8');
const projectId = appJs.match(/projectId:\s*'([^']+)'/)?.[1];
const apiKey = appJs.match(/apiKey:\s*'([^']+)'/)?.[1];
if (!projectId || projectId === 'YOUR_PROJECT') {
  console.log('FIREBASE_CONFIG тохируулагдаагүй тул алгаслаа (assets/app.js)');
  process.exit(0);
}

let SITE_URL = process.env.SITE_URL;
if (!SITE_URL) {
  try { SITE_URL = 'https://' + (await readFile(new URL('CNAME', root), 'utf8')).trim(); }
  catch { throw new Error('CNAME файл эсвэл SITE_URL орчны хувьсагч хэрэгтэй'); }
}
SITE_URL = SITE_URL.replace(/\/+$/, '');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const http = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
const DEFAULT_IMG = 'https://i.postimg.cc/ZRqFBQZw/G7.jpg';

// Firestore REST: зөвхөн нийтлэгдсэн мэдээ
const res = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery?key=${apiKey}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: 'news' }],
    where: { fieldFilter: { field: { fieldPath: 'published' }, op: 'EQUAL', value: { booleanValue: true } } },
    limit: 1000
  } })
});
if (!res.ok) throw new Error('Firestore HTTP ' + res.status + ': ' + (await res.text()));
const val = v => v?.stringValue ?? '';
const items = (await res.json()).filter(x => x.document).map(x => {
  const f = x.document.fields || {};
  return { id: x.document.name.split('/').pop(), title: val(f.title), summary: val(f.summary), body: val(f.body), image: val(f.image) };
}).filter(x => /^[\w-]+$/.test(x.id));

const dir = new URL('n/', root);
await mkdir(dir, { recursive: true });

const keep = new Set();
for (const it of items) {
  const file = `${it.id}.html`;
  keep.add(file);
  const page = `${SITE_URL}/n/${file}`;
  const target = `../news.html?id=${encodeURIComponent(it.id)}`;
  const desc = String(it.summary || it.body || '').replace(/\s+/g, ' ').slice(0, 200);
  const html = `<!DOCTYPE html>
<html lang="mn">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(it.title)} — М.Говьсайхан</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="М.Говьсайхан">
<meta property="og:title" content="${esc(it.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(http(it.image) || DEFAULT_IMG)}">
<meta property="og:url" content="${esc(page)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${esc(SITE_URL + '/news.html?id=' + encodeURIComponent(it.id))}">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
</head>
<body>
<p><a href="${esc(target)}">${esc(it.title)}</a></p>
<script>location.replace(${JSON.stringify(target)});</script>
</body>
</html>
`;
  const path = new URL(file, dir);
  const old = await readFile(path, 'utf8').catch(() => '');
  if (old !== html) await writeFile(path, html);
}

// Устгагдсан мэдээний хуудсыг арилгана
for (const f of await readdir(dir)) {
  if (f.endsWith('.html') && !keep.has(f)) await unlink(new URL(f, dir));
}
console.log(`${items.length} хуудас бэлэн (${SITE_URL}/n/)`);
