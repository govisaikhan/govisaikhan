// Мэдээ бүрд Facebook-т зориулсан OG tag-тай n/<id>.html хуудас үүсгэнэ.
// Facebook JavaScript ажиллуулдаггүй тул мэдээний гарчиг, зургийг статик HTML-д бичих шаардлагатай.
// - Зургийг n/img/-д хуулж өөрийн домэйноос өгнө, хэмжээг og:image:width/height-д бичнэ
//   (хэмжээгүй бол Facebook эхний share дээр зургийг харуулдаггүй, том карт гаргадаггүй)
// - facebook.com/share/p/... богино холбоосыг жинхэнэ постын хаяг руу задалж n/fbposts.json-д хадгална
//   (мэдээний хуудас тэр постыг вэб дээр шууд embed хийнэ)
// Ажиллуулах: node scripts/build-share-pages.mjs
import { readFile, writeFile, readdir, unlink, mkdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';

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
const exists = p => access(p).then(() => true, () => false);
const DEFAULT_IMG = 'https://i.postimg.cc/ZRqFBQZw/G7.jpg';
const FB_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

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
  return { id: x.document.name.split('/').pop(), title: val(f.title), summary: val(f.summary), body: val(f.body), image: val(f.image), link: val(f.link) };
}).filter(x => /^[\w-]+$/.test(x.id));

const dir = new URL('n/', root), imgDir = new URL('n/img/', root);
await mkdir(imgDir, { recursive: true });

// ===== Зургийн хэмжээ (JPEG / PNG / WebP / GIF толгойноос) =====
function imageSize(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: 'image/png', ext: 'png' };
  if (b[0] === 0x47 && b[1] === 0x49) return { w: b.readUInt16LE(6), h: b.readUInt16LE(8), type: 'image/gif', ext: 'gif' };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = b.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3), type: 'image/webp', ext: 'webp' };
    if (chunk === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff, type: 'image/webp', ext: 'webp' };
    if (chunk === 'VP8L') { const n = b.readUInt32LE(21); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1, type: 'image/webp', ext: 'webp' }; }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i < b.length - 9) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5), type: 'image/jpeg', ext: 'jpg' };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

// Зургийг нэг удаа татаж n/img/-д хадгална (эх хаягийн hash-аар нэрлэнэ)
const usedImages = new Set();
async function localImage(src) {
  const hash = createHash('sha1').update(src).digest('hex').slice(0, 12);
  for (const ext of ['jpg', 'png', 'webp', 'gif']) {
    const p = new URL(`${hash}.${ext}`, imgDir);
    if (await exists(p)) { usedImages.add(`${hash}.${ext}`); return { file: `${hash}.${ext}`, ...imageSize(await readFile(p)) }; }
  }
  try {
    const r = await fetch(src, { headers: { 'User-Agent': FB_UA } });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    const size = imageSize(buf);
    if (!size || buf.length > 8 * 1024 * 1024) return null;
    const file = `${hash}.${size.ext}`;
    await writeFile(new URL(file, imgDir), buf);
    usedImages.add(file);
    return { file, ...size };
  } catch { return null; }
}

// ===== Facebook постын жинхэнэ хаяг =====
const fbFile = new URL('fbposts.json', dir);
const oldFb = JSON.parse(await readFile(fbFile, 'utf8').catch(() => '{}'));
const fbPosts = {};
const isFbPost = u => /facebook\.com\/(?:[^/]+\/posts\/|permalink\.php|share\/p\/|[^/]+\/videos\/|share\/v\/|reel\/|photo)/.test(u);
async function resolveFb(link) {
  if (!/facebook\.com\/share\//.test(link)) return /permalink\.php/.test(link) ? link : link.split('?')[0];
  try {
    const r = await fetch(link, { redirect: 'manual', headers: { 'User-Agent': FB_UA } });
    const loc = r.headers.get('location');
    return loc && !/login/.test(loc) ? loc.split('?')[0] : '';
  } catch { return ''; }
}

const keep = new Set(['fbposts.json']);
for (const it of items) {
  const file = `${it.id}.html`;
  keep.add(file);

  if (isFbPost(it.link)) {
    const cached = oldFb[it.id];
    const url = cached && cached.src === it.link ? cached.url : await resolveFb(it.link);
    if (url) fbPosts[it.id] = { src: it.link, url };
  }

  const page = `${SITE_URL}/n/${file}`;
  const target = `../news.html?id=${encodeURIComponent(it.id)}`;
  const desc = String(it.summary || it.body || '').replace(/\s+/g, ' ').slice(0, 200);
  const src = http(it.image) || DEFAULT_IMG;
  const img = await localImage(src);
  const imgUrl = img ? `${SITE_URL}/n/img/${img.file}` : src;
  const imgMeta = img ? `
<meta property="og:image:secure_url" content="${esc(imgUrl)}">
<meta property="og:image:type" content="${img.type}">
<meta property="og:image:width" content="${img.w}">
<meta property="og:image:height" content="${img.h}">` : '';
  const html = `<!DOCTYPE html>
<html lang="mn">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(it.title)} — М.Говьсайхан</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:locale" content="mn_MN">
<meta property="og:site_name" content="М.Говьсайхан">
<meta property="og:title" content="${esc(it.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(imgUrl)}">${imgMeta}
<meta property="og:image:alt" content="${esc(it.title)}">
<meta property="og:url" content="${esc(page)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(imgUrl)}">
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

const fbJson = JSON.stringify(fbPosts, null, 1) + '\n';
if ((await readFile(fbFile, 'utf8').catch(() => '')) !== fbJson) await writeFile(fbFile, fbJson);

// Устгагдсан мэдээний хуудас, ашиглагдахгүй зургийг арилгана
for (const f of await readdir(dir)) {
  if ((f.endsWith('.html') || f.endsWith('.json')) && !keep.has(f)) await unlink(new URL(f, dir));
}
for (const f of await readdir(imgDir)) {
  if (!usedImages.has(f)) await unlink(new URL(f, imgDir));
}
console.log(`${items.length} хуудас, ${usedImages.size} зураг, ${Object.keys(fbPosts).length} Facebook пост бэлэн (${SITE_URL}/n/)`);
