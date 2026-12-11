// ===== Firebase тохиргоо =====
// Firebase Console → Project settings → Your apps → Web app → SDK setup and configuration
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCQUm0MwzFqbjn4ZWhjyFFuzmtmUeLVPho',
  authDomain: 'govisaikhan-mn.firebaseapp.com',
  projectId: 'govisaikhan-mn',
  storageBucket: 'govisaikhan-mn.firebasestorage.app',
  messagingSenderId: '232510767810',
  appId: '1:232510767810:web:67eec0f388413cf664715b'
};

// ===== Helpers =====
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));

function toast(msgEl, text, ok=true){
  if(!msgEl) return;
  const lang = localStorage.getItem('lang') || 'mn';
  const successMsg = lang === 'mn' ? 'Санал амжилттай илгээгдлээ.' : 'Feedback submitted successfully.';
  const errorMsg = lang === 'mn' ? 'Алдаа гарлаа.' : 'Error occurred.';
  const networkError = lang === 'mn' ? 'Сүлжээний алдаа.' : 'Network error.';
  
  if (ok) {
    msgEl.textContent = text || successMsg;
    msgEl.className = 'text-sm text-green-600';
  } else {
    msgEl.textContent = text || errorMsg;
    msgEl.className = 'text-sm text-red-600';
  }
  
  // Network алдааны тохиолдол
  if (text === 'Сүлжээний алдаа.' || text === 'Network error.') {
    msgEl.textContent = networkError;
  }
  
  setTimeout(() => { msgEl.textContent = ''; }, 5000);
}

// HTML-д оруулахын өмнө тэмдэгтүүдийг аюулгүй болгоно
function esc(v){
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
// Зөвхөн http(s) холбоос зөвшөөрнө
function safeUrl(u, fallback='#'){
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : fallback;
}

// --- 2. Firestore (REST) ---
// Нийтийн хуудсууд SDK ачаалалгүй Firestore REST API-аар уншина
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;

function fsValue(v){
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsValue);
  if ('mapValue' in v) return fsFields(v.mapValue.fields);
  return null;
}
function fsFields(f){
  const o = {};
  Object.keys(f || {}).forEach(k => { o[k] = fsValue(f[k]); });
  return o;
}

// news/reels: огноогоор шинэ нь эхэндээ, projects: order-оор
function sortItems(coll, rows){
  if (coll === 'projects') return rows.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function fsQuery(coll){
  const query = { from: [{ collectionId: coll }], limit: 1000 };
  // Нийтлэгдээгүй (ноорог) бичлэгийг дүрмээр хаасан тул шүүлтүүр заавал хэрэгтэй
  if (coll !== 'projects') query.where = { fieldFilter: { field: { fieldPath: 'published' }, op: 'EQUAL', value: { booleanValue: true } } };
  return fetch(`${FS_BASE}:runQuery?key=${FIREBASE_CONFIG.apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: query })
  }).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(rows => rows.filter(x => x.document).map(x => ({ id: x.document.name.split('/').pop(), ...fsFields(x.document.fields) })));
}

// GitHub Action-ийн бэлдсэн data/<coll>.json-оос уншина: Firestore-ийн өдрийн уншилтын хязгаарт хүрэхгүй.
// ?v= нь минут тутам солигдож CDN-ийн хуучин хуулбарыг алгасна. Файл байхгүй бол Firestore руу шууд хандана.
function snapshotGet(coll){
  return fetch(`./data/${coll}.json?v=${Math.floor(Date.now() / 60000)}`).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then(rows => { if (!Array.isArray(rows)) throw new Error('bad snapshot'); return rows; });
}

// Нэг хуудсанд ижил цуглуулгыг олон удаа татахгүйн тулд хадгална
const _fsCache = {};
function fsGet(coll){
  if (!_fsCache[coll]) {
    _fsCache[coll] = snapshotGet(coll).catch(() => fsQuery(coll))
      .then(data => ({ ok: true, data: sortItems(coll, data) }))
      .catch(e => { delete _fsCache[coll]; throw e; });
  }
  return _fsCache[coll];
}

// Санал илгээх: createdAt-ийг серверийн цагаар тавина (дүрэм үүнийг шалгана)
async function submitFeedbackFs(p){
  const id = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join('');
  const fields = {
    name: { stringValue: String(p.name || '').trim().slice(0, 100) },
    phone: { stringValue: String(p.phone || '').trim().slice(0, 30) },
    email: { stringValue: String(p.email || '').trim().slice(0, 120) },
    message: { stringValue: String(p.message || '').trim().slice(0, 3000) },
    page: { stringValue: String(p.page || '').slice(0, 200) },
    rating: { integerValue: String(Math.min(5, Math.max(1, Number(p.rating) || 5))) }
  };
  const r = await fetch(`${FS_BASE}:commit?key=${FIREBASE_CONFIG.apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes: [{
      update: { name: `projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents/feedback/${id}`, fields },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false }
    }] })
  });
  return { ok: r.ok };
}

// ===== Facebook share =====
// n/<id>.html нь GitHub Actions-ээр үүсгэгддэг, Facebook-т зориулсан OG tag-тай хуудас
function newsPageUrl(id){ return new URL('./news.html?id=' + encodeURIComponent(id), location.href).href; }
function newsShareUrl(id){ return new URL('./n/' + encodeURIComponent(id) + '.html', location.href).href; }

function shareFacebook(id){
  const win = window.open('about:blank', 'fbshare', 'width=640,height=560');
  const open = url => {
    const fb = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url);
    if (win) win.location.href = fb; else location.href = fb;
  };
  // Хуудас хараахан үүсээгүй бол энгийн холбоосоор хуваалцана
  fetch(newsShareUrl(id), { method: 'HEAD' })
    .then(r => open(r.ok ? newsShareUrl(id) : newsPageUrl(id)))
    .catch(() => open(newsPageUrl(id)));
}

const FB_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.32l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07"/></svg>`;

function fbButton(id){
  return `<button type="button" class="fb-share" data-share="${esc(id)}" title="Facebook-т хуваалцах">${FB_ICON}<span>Хуваалцах</span></button>`;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-share]');
  if (b) { e.preventDefault(); shareFacebook(b.getAttribute('data-share')); }
});

// ===== Theme =====
function initTheme(){
  const html = document.documentElement;
  const saved = localStorage.getItem('theme');
  if(saved === 'dark'){ html.classList.add('dark'); }
  $('#themeToggle')?.addEventListener('click', () => {
    html.classList.toggle('dark');
    localStorage.setItem('theme', html.classList.contains('dark') ? 'dark' : 'light');
  });
}

// ===== i18n =====
const I18N = {
  mn: {
    title_home: "М.Говьсайхан",
    title_projects: "Төслийн сан ",
    title_news: "Мэдээ — Санал хүсэлт",
    nav_home:"НҮҮР", nav_projects:"ТӨСӨЛ", nav_news:"МЭДЭЭ", nav_book:"👍🏻САНАЛ ӨГӨХ",
    badge_exec:"ОНӨААТҮГ-ын Дарга",
    hero_title:"Нийслэлийн хөрөнгө оруулалтын газрын дарга <span class='grad'>М.Говьсайхан</span>",
    hero_desc:"Хүрээлэн буй орчинд ээлтэй чанарыг эрхэмлэсэн бүтээн байгуулалтыг цогцлооно.",
    cta_meeting:"👍🏻 Санал өгөх", cta_projects:"Төслийн санг үзэх",
    kpi_exp_n:"22+ жил", kpi_exp_t:"Туршлага", kpi_done_n:"22+ төсөл", kpi_done_t:"Хэрэгжүүлж буй", kpi_cs_n:"92%", kpi_cs_t:"Ханын материал ОСТ Газар чөлөөлөлт",
    bio_title:"Нийгэмд хийж хэрэгжүүлсэн төсөл хөтөлбөр", bio_name:"М.Говьсайхан", bio_role:"ОНӨААТҮГ-ын Дарга",
    bio_desc:"Нийслэлд анх удаа дотоод бонд гаргаж 2.000 орчим иргэнийг орон сууцанд оруулсан.",
    bio_point1:"Улаанбаатар хотын дэд төвүүдийг хөгжүүлэхээр ‘’Улаанбаатар хотын түгжрэлийг бууруулж, гэр хорооллыг орон сууцжуулах’’ тухай хуулийг батлуулжээ.",
    bio_point2:"Сэлбэ дэд төвийг түшиглэн гэр хорооллыг орон сууцжуулах төслийн хүрээнд 12 мянган айлын орон сууцны төслийг эхлүүлжээ.",
    bio_point3:"Улаанбаатар хотод түрээсийн орон сууцны олон талт хэлбэрийг амжилттай хэрэгжүүлжээ.",
    bio_point4:"Ашиглалтын шаардлага хангахгүй орон сууцнуудыг буулгаж, дахин төлөвлөн иргэдийг эрүүл аюулгүй орчинд амьдрах нөхцөлөөр хангажээ.",
    bio_point5:"Эрчим хүчний хэмнэлттэй төслүүдийг дэмжиж Улаанбаатар хотод анх удаа дулааны төлбөр төлөхгүйгээр амьдарч болох загвар орон сууцыг ашиглалтад оруулжээ.",
    bio_point6:"Улаанбаатар хотын шинэ суурьшлын бүсийг тэлэх ажлын хүрээнд Төр, хувийн хэвшлийн түншлэлтэй хамтран томоохон төслүүдийг эхлүүлэв.",
    bio_point7:"Улаанбаатар хотод орлогод нийцсэн ногоон орон сууцны төслийг хэрэгжүүлж 800 айлын орон сууцыг барьж эхэлсэн.",
    featured_title:"Онцлох төслүүд", featured_all:"Бүгдийг харах →", latest_news:"Сүүлийн мэдээ", latest_news_desc:"Шинэ нийтлэлүүд мэдээний хуудсаас автоматаар татагдана.", see_all_news:"Бүгдийг харах →",
    projects_title:"Төслийн сан", projects_desc:"Мэдээлэл татаж байна.",
    all_categories:"Бүх ангилал", all_status:"Бүх төлөв", view_grid:"Grid", view_list:"List",
    news_title:"Мэдээ мэдээлэл", news_desc:"Мэдээлэл татаж байна.",
    tab_news:"Мэдээ", tab_feedback:"Санал",
    no_results:"Илэрц олдсонгүй.", all:"Бүгд",
    search:"Хайлт...", name_ph:"Нэр *", phone_ph:"Утас *", email_ph:"И-мэйл",
    detail_ph:"Дэлгэрэнгүй...", send:"Илгээх",
    name_opt_ph:"Нэр", phone_opt_ph:"Утас", email_opt_ph:"И-мэйл", fb_ph:"Таны санал...",
    rating:"Үнэлгээ:",
    feedback_desc:"Та саналаа үлдээнэ үү. Бид таны саналыг анхааралтай хүлээн авч, шийдвэрлэх болно."
  },
  en: {
    title_home:"M.Govisaikhan",
    title_projects:"Projects — Executive Portfolio",
    title_news:"News — Feedback — Executive",
    nav_home:"Home", nav_projects:"Projects", nav_news:"News", nav_book:"👍🏻Vote",
    badge_exec:"NOSK LLC",
    hero_title:"<span class='grad'>M.Govisaikhan</span> Head of the Capital Investment Department",
    hero_desc:"We will establish a development project that operates in an environmentally friendly manner.",
    cta_meeting:"👍🏻 Give Feedback", cta_projects:"Browse projects",
    kpi_exp_n:"22+ yrs", kpi_exp_t:"Experience", kpi_done_n:"22+ projects", kpi_done_t:"Delivered", kpi_cs_n:"92%", kpi_cs_t:"Wall material OST land clearance",
    bio_title:"Projects implemented in the community", bio_name:"M.Govisakhan", bio_role:"Ceo",
    bio_desc:"For the first time in the capital, domestic bonds were issued and approximately 2,000 citizens were placed in housing.",
    bio_point1:"The law on Reducing congestion in Ulaanbaatar and housing ger districts was approved to develop sub-centers in Ulaanbaatar.",
    bio_point2:"A housing project for 12,000 families has been launched as part of the housing project for ger districts, based on the Selbe sub-center.",
    bio_point3:"A variety of rental housing options have been successfully implemented in Ulaanbaatar.",
    bio_point4:"Unusable apartments were demolished and redesigned to provide citizens with a healthy and safe living environment.",
    bio_point5:"In support of energy-efficient projects, a model apartment where you can live without paying heating bills has been put into operation for the first time in Ulaanbaatar.",
    bio_point6:"As part of the expansion of the new residential area of Ulaanbaatar, major projects have been launched in collaboration with the public-private partnership.",
    bio_point7:"The implementation of an income-friendly green housing project in Ulaanbaatar has begun, with the construction of 800 apartments.",
    featured_title:"Featured Projects", featured_all:"View all →", latest_news:"Latest News", latest_news_desc:"Newest posts are pulled from the news page.", see_all_news:"View all →",
    projects_title:"Projects", projects_desc:"Data is loading",
    all_categories:"All categories", all_status:"All status", view_grid:"Grid", view_list:"List",
    news_title:"News & Updates", news_desc:"Loading...",
    tab_news:"News", tab_feedback:"Feedback",
    no_results:"No results.", all:"All",
    search:"Search...", name_ph:"Name *", phone_ph:"Phone *", email_ph:"Email",
    detail_ph:"Details...", send:"Send",
    name_opt_ph:"Name", phone_opt_ph:"Phone", email_opt_ph:"Email", fb_ph:"Your feedback...",
    rating:"Rating:",
    feedback_desc:"Please leave your feedback. We will carefully review and address your suggestions."
  }
};

function applyI18n(){
  const lang = localStorage.getItem('lang') || 'mn';
  // text nodes
  $$('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    const html = I18N[lang]?.[key];
    if(html != null){ el.innerHTML = html; }
  });
  // placeholders
  $$('[data-i18n-ph]').forEach(el => {
    const key = el.getAttribute('data-i18n-ph');
    const val = I18N[lang]?.[key];
    if(val != null){ el.setAttribute('placeholder', val); }
  });
  // title
  const tkey = $('title')?.getAttribute('data-i18n');
  if(tkey && I18N[lang]?.[tkey]) document.title = I18N[lang][tkey];
  // button label
  const btn = $('#langToggle'); if(btn) btn.textContent = (lang==='mn' ? 'MN' : 'EN');
}

function initLang(){
  applyI18n();
  $('#langToggle')?.addEventListener('click', () => {
    const cur = localStorage.getItem('lang') || 'mn';
    const next = cur === 'mn' ? 'en' : 'mn';
    localStorage.setItem('lang', next);
    applyI18n();
  });
}

// ===== Skeletons =====
function newsSkeleton(n=6){
  return Array.from({length:n}).map(()=>`
    <article class="news-card">
      <div class="skel" style="height:360px"></div>
      <div class="news-body">
        <div class="skel" style="height:14px;width:60%"></div>
        <div class="skel" style="height:18px;width:85%;margin-top:10px"></div>
        <div class="skel" style="height:60px;width:100%;margin-top:10px"></div>
      </div>
    </article>
  `).join('');
}

function projectSkeletonGrid(n=6){
  return Array.from({length:n}).map(()=>`
    <article class="news-card">
      <div class="skel" style="height:360px"></div>
      <div class="news-body">
        <div class="skel" style="height:18px;width:70%"></div>
        <div class="skel" style="height:14px;width:40%;margin-top:8px"></div>
      </div>
    </article>
  `).join('');
}

function projectSkeletonList(n=6){
  return Array.from({length:n}).map(()=>`
    <div class="row">
      <div class="skel" style="width:80px;height:56px;border-radius:.5rem"></div>
      <div class="skel" style="height:18px;width:60%"></div>
      <div class="skel" style="height:14px;width:40%"></div>
      <div class="skel" style="height:14px;width:40%"></div>
      <div class="skel" style="height:14px;width:60px"></div>
    </div>
  `).join('');
}

// ===== News card template =====
// Мэдээ бүр сайтын дэлгэрэнгүй хуудсаар нээгдэнэ (Facebook пост бол тэнд embed хийнэ)
function hasDetail(item){
  return !!item.id;
}

function newsCard(item) {
  const img = safeUrl(item.image, 'https://images.unsplash.com/photo-1503387762-592deb58ef4e?q=80&w=1200&auto=format&fit=crop');
  const detail = hasDetail(item);
  const link = detail ? './news.html?id=' + encodeURIComponent(item.id) : safeUrl(item.link);
  const target = detail ? '' : ' target="_blank" rel="noopener"';
  return `
  <article class="news-card">
    <a href="${esc(link)}"${target}><img class="news-cover" src="${esc(img)}" alt="${esc(item.title || 'cover')}" loading="lazy"></a>
    <div class="news-body">
      <div class="news-meta">${esc(item.date)} • ${esc(item.category || 'Мэдээ')}</div>
      <h3 class="news-title mt-1">${esc(item.title || 'Гарчиг')}</h3>
      <p class="text-gray-600 mt-2">${esc(item.summary)}</p>
      <div class="flex items-center justify-between gap-3 mt-3">
        <a class="text-blue-600 font-semibold" href="${esc(link)}"${target}>Дэлгэрэнгүй →</a>
        ${item.id ? fbButton(item.id) : ''}
      </div>
    </div>
  </article>`;
}

// ===== News detail (news.html?id=...) =====
function videoEmbed(url){
  const u = safeUrl(url, '');
  if (!u) return '';
  const yt = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([^&?\/\s]+)/);
  const drive = u.match(/drive\.google\.com\/file\/d\/([^\/?]+)/);
  let src = '';
  if (yt) src = `https://www.youtube.com/embed/${yt[1]}?rel=0`;
  else if (drive) src = `https://drive.google.com/file/d/${drive[1]}/preview`;
  else if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(u)) return `<video class="detail-video" src="${esc(u)}" controls playsinline preload="metadata"></video>`;
  else src = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u)}&show_text=false`;
  return `<div class="detail-video"><iframe src="${esc(src)}" allowfullscreen allow="autoplay; encrypted-media; picture-in-picture; web-share"></iframe></div>`;
}

// ===== Хэлбэржүүлсэн текст =====
// Админы засварлагч HTML хадгална. Зөвхөн доорх шошго, text-align, http(s) холбоосыг үлдээж, бусдыг цэвэрлэнэ.
const RICH_TAGS = { P:1, BR:1, B:1, STRONG:1, I:1, EM:1, U:1, S:1, H2:1, H3:1, UL:1, OL:1, LI:1, A:1, BLOCKQUOTE:1 };
const RICH_DROP = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|NOSCRIPT|SVG|MATH|HEAD|TITLE|META|LINK|FORM|INPUT|BUTTON|TEXTAREA|SELECT|VIDEO|AUDIO)$/;
const RICH_BLOCK = 'p,div,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,table';

function cleanHtml(html){
  const src = new DOMParser().parseFromString(String(html || ''), 'text/html').body;
  const out = document.createElement('div');
  const walk = (from, to) => from.childNodes.forEach(n => {
    if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.nodeValue)); return; }
    if (n.nodeType !== 1 || RICH_DROP.test(n.tagName)) return;
    let tag = n.tagName;
    if (tag === 'H1') tag = 'H2';
    if (/^H[4-6]$/.test(tag)) tag = 'H3';
    // Chrome Enter дээр <div> үүсгэдэг: дотроо блокгүй бол догол мөр болгоно
    if (tag === 'DIV' && !n.querySelector(RICH_BLOCK)) tag = 'P';
    // Word / Google Docs тод, налуу текстийг span-ийн style-аар илэрхийлдэг
    if (tag === 'SPAN') {
      const st = n.style;
      let inner = to;
      [[/^(bold|[6-9]00)$/.test(st.fontWeight), 'B'], [st.fontStyle === 'italic', 'I'], [/underline/.test(st.textDecoration), 'U']]
        .forEach(([on, t]) => { if (on) { const el = document.createElement(t); inner.appendChild(el); inner = el; } });
      walk(n, inner);
      return;
    }
    // Зураг: зөвхөн http(s) хаягтай (Word-оос хуулсан file:/data: зургийг алгасна)
    if (tag === 'IMG') {
      const s = safeUrl(n.getAttribute('src'), '');
      if (s) { const img = document.createElement('img'); img.src = s; img.alt = n.getAttribute('alt') || ''; img.loading = 'lazy'; to.appendChild(img); }
      return;
    }
    if (!RICH_TAGS[tag]) { walk(n, to); return; }
    const el = document.createElement(tag);
    if (tag === 'A') {
      const href = safeUrl(n.getAttribute('href'), '');
      if (!href) { walk(n, to); return; }
      el.href = href; el.target = '_blank'; el.rel = 'noopener';
    }
    const align = (n.style && n.style.textAlign) || n.getAttribute('align') || '';
    if (/^(left|center|right|justify)$/i.test(align) && /^(P|H2|H3|LI|BLOCKQUOTE)$/.test(tag)) el.style.textAlign = align.toLowerCase();
    walk(n, el);
    to.appendChild(el);
  });
  walk(src, out);
  return out.innerHTML;
}

function isRichHtml(text){
  return /<(p|br|div|b|strong|i|em|u|s|h[1-6]|ul|ol|li|a|blockquote|img)[\s>\/]/i.test(String(text || ''));
}

function bodyHtml(text){
  if (isRichHtml(text)) return cleanHtml(text);
  // Энгийн текст: догол мөр бүрийг <p> болгож, холбоосыг идэвхтэй болгоно
  return String(text || '').split(/\n{2,}/).map(p =>
    '<p>' + esc(p).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>') + '</p>'
  ).join('');
}

// facebook.com/share/... холбоосын жинхэнэ хаяг (GitHub Action үүсгэдэг n/fbposts.json)
function fbPostUrl(it){
  return fetch('./n/fbposts.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}))
    .then(map => map[it.id]?.url || (/facebook\.com\/[^/]+\/posts\//.test(it.link || '') ? it.link : ''));
}

// Facebook-ийн JS SDK нь embed-ийн өндрийг агуулгад нь тааруулдаг
function renderFbEmbeds(root){
  if (window.FB) { FB.XFBML.parse(root); return; }
  if (document.getElementById('facebook-jssdk')) return;
  if (!document.getElementById('fb-root')) document.body.insertAdjacentHTML('afterbegin', '<div id="fb-root"></div>');
  const s = document.createElement('script');
  s.id = 'facebook-jssdk';
  s.async = true; s.defer = true; s.crossOrigin = 'anonymous';
  s.src = 'https://connect.facebook.net/mn_MN/sdk.js#xfbml=1&version=v21.0';
  document.body.appendChild(s);
}

async function loadNewsDetail(){
  const box = $('#newsDetail');
  const id = new URLSearchParams(location.search).get('id');
  if (!box || !id) return false;
  $$('.tabs, .tab-pane').forEach(el => { el.style.display = 'none'; });
  box.classList.remove('hidden');
  box.innerHTML = `<div class="skel" style="height:360px"></div>`;
  try {
    const res = await fsGet('news');
    const it = (res?.data ?? []).find(x => String(x.id) === id);
    if (!it) { box.innerHTML = `<p class="text-gray-500">Мэдээ олдсонгүй. <a class="text-blue-600" href="./news.html">← Бүх мэдээ</a></p>`; return true; }
    document.title = it.title + ' — М.Говьсайхан';
    const gallery = (it.gallery || []).map(safeUrl).filter(u => u !== '#');
    const fbUrl = safeUrl(await fbPostUrl(it), '');
    box.innerHTML = `
      <a class="text-sm font-semibold text-blue-600" href="./news.html">← Бүх мэдээ</a>
      <article class="card detail mt-4">
        <div class="news-meta">${esc(it.date)} • ${esc(it.category || 'Мэдээ')}</div>
        <h1 class="text-2xl md:text-4xl font-extrabold mt-2 leading-tight">${esc(it.title)}</h1>
        <div class="mt-4">${fbButton(it.id)}</div>
        ${it.image ? `<img class="detail-cover mt-5" src="${esc(safeUrl(it.image))}" alt="${esc(it.title)}">` : ''}
        ${it.summary ? `<p class="detail-lead mt-5">${esc(it.summary)}</p>` : ''}
        <div class="detail-body mt-4">${bodyHtml(it.body)}</div>
        ${fbUrl ? `<div class="detail-fb mt-6"><div class="fb-post" data-href="${esc(fbUrl)}" data-width="${Math.min(750, box.clientWidth || 500)}" data-show-text="true"></div></div>` : ''}
        ${it.video ? `<div class="mt-6">${videoEmbed(it.video)}</div>` : ''}
        ${gallery.length ? `<div class="detail-gallery mt-6">${gallery.map(g => `<a href="${esc(g)}" target="_blank" rel="noopener"><img src="${esc(g)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}
        ${safeUrl(it.link) !== '#' ? `<a class="inline-block mt-6 text-blue-600 font-semibold" href="${esc(safeUrl(it.link))}" target="_blank" rel="noopener">${fbUrl ? 'Facebook дээр үзэх →' : 'Эх сурвалж →'}</a>` : ''}
        <div class="mt-8 pt-5 border-t border-gray-100 flex items-center gap-3"><span class="text-sm text-gray-500">Энэ мэдээг хуваалцах:</span>${fbButton(it.id)}</div>
      </article>`;
    if (fbUrl) renderFbEmbeds(box);
  } catch (e) {
    console.error(e);
    box.innerHTML = `<p class="text-gray-500">Мэдээлэл татахад алдаа гарлаа.</p>`;
  }
  return true;
}

// ===== Pagination =====
const GRID_DATA = {};
const PER_PAGE = 9;

function initPagination(gridId) {
  document.getElementById(gridId + '_prev')?.addEventListener('click', () => {
    const d = GRID_DATA[gridId];
    if (d && d.page > 1) { d.page--; drawPage(gridId); }
  });
  document.getElementById(gridId + '_next')?.addEventListener('click', () => {
    const d = GRID_DATA[gridId];
    if (!d) return;
    const total = Math.ceil(d.items.length / PER_PAGE);
    if (d.page < total) { d.page++; drawPage(gridId); }
  });
}

function setupGrid(gridId, items, renderFn) {
  if (!GRID_DATA[gridId]) initPagination(gridId);
  GRID_DATA[gridId] = { items, renderFn, page: 1 };
  drawPage(gridId);
}

function drawPage(gridId) {
  const d = GRID_DATA[gridId];
  if (!d) return;
  const total = Math.max(1, Math.ceil(d.items.length / PER_PAGE));
  const p = d.page;
  const slice = d.items.slice((p - 1) * PER_PAGE, p * PER_PAGE);
  const grid = document.getElementById(gridId);
  if (grid) grid.innerHTML = slice.map(d.renderFn).join('');
  const nav = document.getElementById(gridId + '_nav');
  if (nav) nav.style.display = total > 1 ? 'flex' : 'none';
  const prevBtn = document.getElementById(gridId + '_prev');
  const nextBtn = document.getElementById(gridId + '_next');
  const info = document.getElementById(gridId + '_info');
  if (prevBtn) prevBtn.disabled = p <= 1;
  if (nextBtn) nextBtn.disabled = p >= total;
  if (info) info.textContent = `${p} / ${total}`;
}

// ===== News =====
// ===== Дээд мөр: огноо, цаг, цаг агаар, ханш, сошиал =====
const SOCIAL_NETS = [
  ['facebook', 'Facebook', '<path d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"/>'],
  ['youtube', 'YouTube', '<path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>'],
  ['x', 'X', '<path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/>'],
  ['instagram', 'Instagram', '<rect x="2.5" y="2.5" width="19" height="19" rx="5.5" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="4.3" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="17.6" cy="6.4" r="1.4"/>']
];
const MN_WEEKDAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];

function ubParts(d = new Date()){
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).forEach(x => { p[x.type] = x.value; });
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  return { y: p.year, m: p.month, d: p.day, wd, time: `${p.hour}:${p.minute}` };
}

// Open-Meteo-ийн WMO код → дүрс, тайлбар
function weatherLabel(code, isDay){
  if (code === 0) return [isDay ? '☀️' : '🌙', 'Цэлмэг'];
  if (code <= 2) return [isDay ? '🌤️' : '☁️', 'Багавтар үүлтэй'];
  if (code === 3) return ['☁️', 'Үүлэрхэг'];
  if (code <= 48) return ['🌫️', 'Манантай'];
  if (code <= 57) return ['🌦️', 'Шиврээ'];
  if (code <= 67) return ['🌧️', 'Бороо'];
  if (code <= 77) return ['🌨️', 'Цас'];
  if (code <= 82) return ['🌧️', 'Аадар бороо'];
  if (code <= 86) return ['🌨️', 'Цасан шуурга'];
  return ['⛈️', 'Аянга цахилгаан'];
}

// Гадаад API-г зочин бүр дахин дахин дуудахгүйн тулд 30 минут хадгална
async function cachedJson(key, url, ttlMin = 30){
  try {
    const c = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (c && Date.now() - c.t < ttlMin * 60000) return c.v;
  } catch (_) {}
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const v = await r.json();
  try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch (_) {}
  return v;
}

// Сошиал хаяг: Action-ийн бэлдсэн data/site.json, байхгүй бол Firestore config/social
function siteConfig(){
  return fetch(`./data/site.json?v=${Math.floor(Date.now() / 60000)}`).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).catch(() =>
    fetch(`${FS_BASE}/config/social?key=${FIREBASE_CONFIG.apiKey}`).then(r => (r.ok ? r.json() : {})).then(d => ({ social: fsFields(d.fields) })).catch(() => ({})));
}

function initTopbar(){
  const header = document.querySelector('body > header');
  if (!header || document.getElementById('dashView')) return;  // админ хуудсанд биш
  header.insertAdjacentHTML('beforebegin', `
    <div class="topbar" role="region" aria-label="Өдрийн мэдээлэл">
      <div class="max-w-7xl mx-auto px-5 topbar-in">
        <div class="topbar-info">
          <span class="tb-item" id="tbDate"></span>
          <span class="tb-item tb-time" id="tbTime"></span>
          <span class="tb-item" id="tbWeather" hidden></span>
          <span class="tb-item" id="tbRate" hidden></span>
        </div>
        <div class="topbar-social" id="tbSocial"></div>
      </div>
    </div>`);

  const tick = () => {
    const t = ubParts();
    $('#tbDate').textContent = `📅 ${t.y} оны ${t.m} сарын ${t.d}, ${MN_WEEKDAYS[t.wd]} гараг`;
    $('#tbTime').textContent = `🕒 ${t.time}`;
  };
  tick();
  setInterval(tick, 20000);

  cachedJson('tb_weather', 'https://api.open-meteo.com/v1/forecast?latitude=47.9184&longitude=106.9177&current=temperature_2m,weather_code,is_day&timezone=Asia%2FUlaanbaatar')
    .then(j => {
      const c = j.current, [icon, text] = weatherLabel(c.weather_code, c.is_day);
      const el = $('#tbWeather');
      el.textContent = `${icon} Улаанбаатар ${Math.round(c.temperature_2m)}°C`;
      el.title = text;
      el.hidden = false;
    }).catch(() => {});

  cachedJson('tb_rate', 'https://open.er-api.com/v6/latest/USD', 180)
    .then(j => {
      const mnt = j.rates && j.rates.MNT;
      if (!mnt) return;
      const el = $('#tbRate');
      el.textContent = `💵 1$ = ${Math.round(mnt).toLocaleString('en-US')}₮`;
      el.title = 'Ам.долларын зах зээлийн ханш (open.er-api.com)';
      el.hidden = false;
    }).catch(() => {});

  siteConfig().then(cfg => {
    const s = cfg.social || {};
    $('#tbSocial').innerHTML = SOCIAL_NETS.filter(([k]) => safeUrl(s[k], '')).map(([k, name, path]) =>
      `<a class="tb-social tb-${k}" href="${esc(safeUrl(s[k]))}" target="_blank" rel="noopener" aria-label="${name}" title="${name}"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">${path}</svg></a>`).join('');
  });
}

// ===== Нүүр хуудасны онцлох мэдээ =====
// Хуучин импортолсон мэдээний createdAt нь импортын өдөр тул огноо таарвал л цагийг нь ашиглана
function timeAgo(it){
  const ub = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(d);
  const created = it.createdAt ? new Date(it.createdAt) : null;
  const now = new Date();
  if (created && !isNaN(created) && (!it.date || ub(created) === it.date)) {
    const m = Math.floor((now - created) / 60000);
    if (m < 1) return 'Дөнгөж сая';
    if (m < 60) return `${m} минутын өмнө`;
    if (m < 1440) return `${Math.floor(m / 60)} цагийн өмнө`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || '')) return '';
  const days = Math.round((new Date(ub(now)) - new Date(it.date)) / 86400000);
  if (days <= 0) return 'Өнөөдөр';
  if (days === 1) return 'Өчигдөр';
  if (days < 30) return `${days} өдрийн өмнө`;
  return it.date;
}

function readMinutes(it){
  const text = (isRichHtml(it.body) ? String(it.body).replace(/<[^>]*>/g, ' ') : String(it.body || '')) + ' ' + (it.summary || '');
  return Math.max(1, Math.round(text.split(/\s+/).filter(Boolean).length / 200));
}

const CLOCK_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

async function loadHighlightNews(){
  const box = document.getElementById('highlightNews');
  if (!box) return;
  try {
    const all = (await fsGet('news')).data || [];
    const lead = all.find(x => x.featured === true) || all[0];
    if (!lead) return;
    const side = all.filter(x => x !== lead).slice(0, 3);
    const href = it => './news.html?id=' + encodeURIComponent(it.id);
    const img = it => esc(safeUrl(it.image, 'https://i.postimg.cc/ZRqFBQZw/G7.jpg'));
    const meta = it => `<div class="hl-meta">${CLOCK_ICON}<span>${esc(timeAgo(it))}</span>${it.category ? `<span class="hl-cat">${esc(it.category)}</span>` : ''}</div>`;
    box.querySelector('.hl-grid').innerHTML = `
      <a class="hl-lead" href="${href(lead)}">
        <div class="hl-lead-media">
          <img src="${img(lead)}" alt="${esc(lead.title)}">
          <span class="hl-read">⏳ ~${readMinutes(lead)} мин уншина</span>
          ${lead.featured ? '<span class="hl-badge"><span class="hl-dot"></span>Онцлох</span>' : ''}
        </div>
        <h3 class="hl-lead-title">${esc(lead.title)}</h3>
        ${lead.summary ? `<p class="hl-sum">${esc(lead.summary)}</p>` : ''}
        ${meta(lead)}
      </a>
      <div class="hl-side">
        ${side.map(it => `
          <a class="hl-item" href="${href(it)}">
            <div class="hl-thumb"><img src="${img(it)}" alt="${esc(it.title)}" loading="lazy"></div>
            <div class="hl-item-body">
              <h4 class="hl-item-title">${esc(it.title)}</h4>
              ${meta(it)}
            </div>
          </a>`).join('')}
      </div>`;
    box.hidden = false;
  } catch (e) { /* мэдээ ачаалагдахгүй бол хэсэг харагдахгүй */ }
}

async function loadNews(){
  const grid = $('#newsGrid');
  const empty = $('#newsEmpty');
  if(!grid) return;
  grid.innerHTML = newsSkeleton(6);
  try{
    const q = $('#q')?.value?.trim()?.toLowerCase() || '';
    const catVal = $('#cat')?.value || '';
    const res = await fsGet('news');
    const all = res?.data ?? [];
    // categories
    const cats = Array.from(new Set(all.map(x => x.category).filter(Boolean)));
    if($('#cat')){
      const lang = localStorage.getItem('lang') || 'mn';
      const allTxt = I18N[lang].all;
      $('#cat').innerHTML = `<option value="">${allTxt}</option>` + cats.map(c => `<option ${c===catVal?'selected':''}>${esc(c)}</option>`).join('');
    }
    // filter
    const items = all.filter(x => (catVal ? x.category===catVal : true))
                     .filter(x => (q ? (x.title?.toLowerCase().includes(q) || x.summary?.toLowerCase().includes(q)) : true));
    if(items.length === 0){
      grid.innerHTML = '';
      empty?.classList.remove('hidden');
      return;
    }
    empty?.classList.add('hidden');
    setupGrid('newsGrid', items, newsCard);
  }catch(e){
    console.error(e);
    grid.innerHTML = '';
    empty?.classList.remove('hidden');
  }
}

// ===== Projects =====
async function loadProjects(){
  const g = $('#projectsGrid');
  const l = $('#projectsList');
  if(!g && !l) return;
  const isGrid = !l || l.classList.contains('hidden');
  if(g) g.innerHTML = projectSkeletonGrid(6);
  if(l && !isGrid) l.innerHTML = projectSkeletonList(6);
  try{
    const q = $('#p_q')?.value?.trim()?.toLowerCase() || '';
    const catVal = $('#p_cat')?.value || '';
    const statusVal = $('#p_status')?.value || '';
    const res = await fsGet('projects');
    const all = res?.data ?? [];
    // fill cats
    const cats = Array.from(new Set(all.map(x => x.category).filter(Boolean)));
    if($('#p_cat')){
      const lang = localStorage.getItem('lang') || 'mn';
      const allTxt = I18N[lang].all_categories;
      $('#p_cat').innerHTML = `<option value="">${allTxt}</option>` + cats.map(c => `<option ${c===catVal?'selected':''}>${esc(c)}</option>`).join('');
    }
    // filter
    const items = all.filter(x => (catVal ? x.category===catVal : true))
                     .filter(x => (statusVal ? x.status===statusVal : true))
                     .filter(x => (q ? (x.title?.toLowerCase().includes(q) || x.location?.toLowerCase().includes(q)) : true));

    if(items.length === 0){
      if(g) g.innerHTML = '';
      if(l) l.innerHTML = '';
      $('#p_empty')?.classList.remove('hidden');
      return;
    }
    $('#p_empty')?.classList.add('hidden');

    if(g) setupGrid('projectsGrid', items, projectCard);
    if(l) l.innerHTML = items.map(it => projectRow(it)).join('');
  }catch(e){
    console.error(e);
    if(g) g.innerHTML = '';
    if(l) l.innerHTML = '';
    $('#p_empty')?.classList.remove('hidden');
  }
}

function projectCard(p){
  const img = safeUrl(p.cover, 'https://images.unsplash.com/photo-1494526585095-c41746248156?q=80&w=1200&auto=format&fit=crop');
  const link = safeUrl(p.link);
  return `
  <article class="news-card">
    <img class="news-cover" src="${esc(img)}" alt="${esc(p.title||'project')}" loading="lazy">
    <div class="news-body">
      <div class="news-meta">${esc(p.startDate)} • ${esc(p.status)} • ${esc(p.category)}</div>
      <h3 class="news-title mt-1">${esc(p.title || 'Project')}</h3>
      <p class="text-gray-600 mt-2">${esc(p.location)}</p>
      <a class="inline-block mt-3 text-blue-600 font-semibold" href="${esc(link)}" target="_blank" rel="noopener">Дэлгэрэнгүй →</a>
    </div>
  </article>`;
}

function projectRow(p){
  const img = safeUrl(p.cover, 'https://images.unsplash.com/photo-1494526585095-c41746248156?q=80&w=1200&auto=format&fit=crop');
  const link = safeUrl(p.link);
  return `
  <div class="row">
    <img src="${esc(img)}" alt="${esc(p.title||'project')}"/>
    <div class="font-bold">${esc(p.title || 'Project')} <div class="text-sm text-gray-500">${esc(p.location)}</div></div>
    <div class="text-sm">${esc(p.category)}</div>
    <div class="text-sm">${esc(p.status)}</div>
    <div class="text-right"><a class="text-blue-600 font-semibold" href="${esc(link)}" target="_blank" rel="noopener">Link</a></div>
  </div>`;
}

// Featured on homepage
async function loadFeatured(){
  const el = $('#featuredGrid');
  if(!el) return;
  el.innerHTML = projectSkeletonGrid(3);
  try{
    const res = await fsGet('projects');
    const items = (res?.data ?? []).filter(x => x.featured === true).slice(0,3);
    if(items.length === 0){ el.innerHTML = ''; return; }
    el.innerHTML = items.map(projectCard).join('');
  }catch(e){
    console.error(e);
    el.innerHTML = '';
  }
}

// ===== Feedback =====
function bindFeedback(){
  const form = $('#feedbackForm'); 
  if(!form) return;
  
  const btn = $('#fbBtn'); 
  const msg = $('#fbMsg');
  const stars = $('#stars'); 
  let rating = 5;
  
  // Одны үнэлгээг эхлээд идэвхтэй болгох
  if (stars) {
    $$('[data-v]', stars).forEach(b => b.classList.add('active'));
  }
  
  // Одны үнэлгээг сонгох
  stars?.addEventListener('click', (e) => {
    if(e.target.closest('.star')){
      rating = Number(e.target.dataset.v);
      $$('[data-v]', stars).forEach(b => b.classList.toggle('active', Number(b.dataset.v) <= rating));
      if (form.querySelector('[name="rating"]')) {
        form.querySelector('[name="rating"]').value = String(rating);
      }
    }
  });
  
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    // Хэлний тохиргоог авах
    const lang = localStorage.getItem('lang') || 'mn';
    const sendingText = I18N[lang]?.send || 'Илгээх';
    
    // Товчны текстийг өөрчлөх
    btn.disabled = true; 
    btn.textContent = sendingText + '...';
    
    try {
      const fd = new FormData(form);
      const payload = Object.fromEntries(fd.entries());
      
      // Хоосон талбаруудыг шалгах
      if (!payload.name || !payload.phone) {
        toast(msg, lang === 'mn' ? 'Нэр болон утасны дугаар оруулна уу.' : 'Please enter name and phone.', false);
        btn.disabled = false;
        btn.textContent = sendingText;
        return;
      }
      
      // Firestore руу илгээх
      const res = await submitFeedbackFs({ ...payload, page: location.pathname });
      
      if(res.ok){
        // Формыг цэвэрлэх
        form.reset();
        
        // Одны үнэлгээг дахин 5 болгох
        if (stars) {
          rating = 5;
          $$('[data-v]', stars).forEach(b => b.classList.toggle('active', Number(b.dataset.v) <= rating));
          if (form.querySelector('[name="rating"]')) {
            form.querySelector('[name="rating"]').value = '5';
          }
        }
        
        toast(msg, lang === 'mn' ? 'Санал амжилттай илгээгдлээ.' : 'Feedback submitted successfully.', true);
      } else {
        toast(msg, lang === 'mn' ? 'Алдаа гарлаа. Талбаруудаа шалгана уу.' : 'Error occurred.', false);
      }
    } catch(err) {
      console.error('Feedback error:', err);
      
      toast(msg, lang === 'mn' ? 'Сүлжээний алдаа.' : 'Network error.', false);
    } finally { 
      btn.disabled = false; 
      btn.textContent = sendingText; 
    }
  });
}

// ===== Tabs =====
function initTabs(){
  const tabs = $$('.tab');
  if(!tabs.length) return;
  tabs.forEach(t => t.addEventListener('click', () => {
    tabs.forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    const id = t.dataset.tab;
    $$('.tab-pane').forEach(p => p.classList.add('hidden'));
    $('#'+id)?.classList.remove('hidden');
  }));
}

// ===== View toggles =====
function initProjectViewToggle(){
  const gbtn = $('#viewGrid'); const lbtn = $('#viewList');
  const g = $('#projectsGrid'); const l = $('#projectsList');
  if(!gbtn || !lbtn) return;
  gbtn.addEventListener('click', () => {
    gbtn.classList.add('active'); lbtn.classList.remove('active');
    g?.classList.remove('hidden'); l?.classList.add('hidden');
    loadProjects();
  });
  lbtn.addEventListener('click', () => {
    lbtn.classList.add('active'); gbtn.classList.remove('active');
    l?.classList.remove('hidden'); g?.classList.add('hidden');
    loadProjects();
  });
}

// ===== Facebook Reels (Firestore) — robust with fallbacks =====
function reelsSkeleton(n=3){
  return Array.from({length:n}).map(() => `
    <article class="news-card">
      <div class="skel" style="height:320px"></div>
      <div class="news-body">
        <div class="skel" style="height:14px;width:40%"></div>
      </div>
    </article>
  `).join('');
}

// Босоо (reel, shorts) видео 9:16, бусад нь 16:9 — бүтнээрээ харагдаж, гарчиг нь видеоны яг доор байрлана
function isVerticalVideo(url){
  return /facebook\.com\/(?:reel|share\/r)\/|youtube\.com\/shorts\//.test(url);
}

// ratio: видеоны жинхэнэ өргөн/өндөр (GitHub Action Facebook-оос уншиж data/reels.json-д хадгалдаг)
function reelCard(media, vertical, title, ratio){
  const r = Number(ratio);
  const style = r > 0.3 && r < 3 ? ` style="aspect-ratio:${r.toFixed(4)}"` : '';
  return `
    <article class="news-card">
      <div class="reel-frame${vertical ? ' vertical' : ''}"><div class="reel-box"${style}>${media}</div></div>
      ${title ? `<div class="news-body"><div class="news-title" title="${title}">${title}</div></div>` : ''}
    </article>`;
}

function renderReel(url, title='', ratio=0){
  try{
    url = safeUrl(url, '');
    if(!url) return '';
    title = esc(title);
    const label = title || 'Видео';
    const iframe = src => `<iframe src="${esc(src)}" allowfullscreen scrolling="no"
      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" title="${label}"></iframe>`;

    // Google Drive (хуучин байршуулсан видео)
    const driveMatch = url.match(/drive\.google\.com\/file\/d\/([^\/?]+)/);
    if(driveMatch) return reelCard(iframe(`https://drive.google.com/file/d/${encodeURIComponent(driveMatch[1])}/preview`), false, title);

    // YouTube
    const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([^&?\/\s]+)/);
    if(ytMatch) return reelCard(iframe(`https://www.youtube.com/embed/${ytMatch[1]}?playsinline=1&rel=0`), isVerticalVideo(url), title);

    // Шууд видео файл: чиглэлийг ачаалагдах үед жинхэнэ хэмжээгээр нь тогтооно
    if(/\.(mp4|webm|ogg|mov)(\?|$)/i.test(url)){
      const fit = `const f=this.closest('.reel-frame');f.classList.toggle('vertical',this.videoHeight>this.videoWidth)`;
      return reelCard(`<video src="${esc(url)}" controls playsinline preload="metadata" title="${label}" onloadedmetadata="${fit}"></video>`, false, title);
    }

    // Facebook Reel / Video: src-ийг fitFbVideos() хайрцагны жинхэнэ хэмжээгээр тавина
    const fb = `<iframe data-fb="${esc(url)}" allowfullscreen scrolling="no"
      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" title="${label}"></iframe>`;
    // Харьцаа мэдэгдэж байвал түүгээр, үгүй бол холбоосоос таамаглана
    const r = Number(ratio);
    return reelCard(fb, r > 0 ? r < 1 : isVerticalVideo(url), title, r);
  }catch(e){
    return '';
  }
}

// Facebook-ийн plugin width/height өгөхгүй бол ~500px өргөнөөр зурж, жижиг хайрцагт видеог таслана.
// Хайрцаг видеоны жинхэнэ харьцаатай байх ёстой: өөр харьцаа өгвөл Facebook эхний зургийг сунгадаг.
function fitFbVideos(root=document){
  root.querySelectorAll('iframe[data-fb]').forEach(f => {
    const w = Math.round(f.clientWidth), h = Math.round(f.clientHeight);
    if(!w || !h || f.dataset.size === w + 'x' + h) return;
    f.dataset.size = w + 'x' + h;
    f.src = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(f.dataset.fb)}&show_text=false&t=0&width=${w}&height=${h}`;
  });
}

let fbFitTimer;
window.addEventListener('resize', () => {
  clearTimeout(fbFitTimer);
  fbFitTimer = setTimeout(() => fitFbVideos(), 400);
});

function parseManualReels(){
  // HTML-д шууд оруулах:
  // data-reels='["url1","url2"]'  — жагсаалт
  // data-reels='[{"url":"...","title":"..."},...]'  — title-тэй
  const grid = document.getElementById('reelsGrid');
  if(!grid) return [];
  try{
    const raw = grid.getAttribute('data-reels') || '[]';
    const arr = JSON.parse(raw);
    if(!Array.isArray(arr)) return [];
    return arr.filter(Boolean).map(item =>
      typeof item === 'string' ? {url: item, title: ''} : {url: item.url || '', title: item.title || ''}
    ).filter(x => x.url);
  }catch(e){ return []; }
}

function filterNewsAsReels(items){
  if(!Array.isArray(items)) return [];
  return items.filter(it => {
    const link = (it.link || it.LinkURL || '').toString();
    const cat = (it.category || it.Category || '').toString().toLowerCase();
    return link.includes('facebook.com/') && (link.includes('/reels/') || link.includes('/videos/')) ||
           ['reel','reels','fb','facebook'].includes(cat);
  }).map(it => ({ url: it.link || it.LinkURL, title: it.title || it.Title || '' }));
}

async function tryListReels(){
  try{
    const r = await fsGet('reels');
    if(r && r.data && r.data.length){
      return r.data.filter(x => x && x.url).map(x => ({url:x.url, title:x.title || '', ratio:x.ratio}));
    }
    return [];
  }catch(e){ return []; }
}

async function tryNewsFallback(){
  try{
    const r = await fsGet('news');
    return filterNewsAsReels(r && r.data ? r.data : []);
  }catch(e){ return []; }
}

async function loadReelsFromSheet(){
  const grid  = document.getElementById('reelsGrid');
  const empty = document.getElementById('reelsEmpty');
  if(!grid) return;

  // data-no-api="true" бол зөвхөн HTML-д оруулсан data-reels ашиглана (API дуудахгүй)
  if(grid.getAttribute('data-no-api') === 'true'){
    const items = parseManualReels();
    const limitAttr = grid.getAttribute('data-limit');
    const limit = limitAttr ? parseInt(limitAttr, 10) : 0;
    const showing = (Number.isFinite(limit) && limit > 0) ? items.slice(0, limit) : items;
    if(!showing.length){
      grid.innerHTML = '';
      if(empty) empty.classList.remove('hidden');
    } else {
      if(empty) empty.classList.add('hidden');
      grid.innerHTML = showing.map(it => renderReel(it.url, it.title, it.ratio)).join('');
      fitFbVideos(grid);
    }
    return;
  }

  // skeleton
  grid.innerHTML = reelsSkeleton(3);

  // 1) Firestore: reels
  let items = await tryListReels();

  // 2) Fallback: News дотроос FB reel/video холбоос
  if(!items.length) items = await tryNewsFallback();

  // 3) Manual fallback: data-reels
  if(!items.length) items = parseManualReels();

  // Хоосон бол
  if(!items.length){
    grid.innerHTML = '';
    if (empty) empty.classList.remove('hidden');
    console.warn('Reels not found: check listReels endpoint, News links, or data-reels.');
    return;
  }

  // ▼ НҮҮРТ ЗӨВХӨН 3-ХАН ХАРАГДУУЛАХ
  const limitAttr = grid.getAttribute('data-limit');
  const limit = limitAttr ? parseInt(limitAttr, 10) : 0;
  if(Number.isFinite(limit) && limit > 0){
    items = items.slice(0, limit);
  }

  if (empty) empty.classList.add('hidden');
  grid.innerHTML = items.map(it => renderReel(it.url, it.title, it.ratio)).join('');
  fitFbVideos(grid);
}


// ===== Home Latest News =====
async function loadHomeNews(){
  const el = $('#homeNewsGrid');
  if(!el) return;
  el.innerHTML = newsSkeleton(3);
  try{
    const res = await fsGet('news');
    const items = (res?.data ?? []).slice(0,3);
    if(items.length === 0){ el.innerHTML = ''; return; }
    el.innerHTML = items.map(newsCard).join('');
  }catch(e){
    console.error(e);
    el.innerHTML = '';
  }
}

// ===== Ангилалаар мэдээ татах (СБД МАН + НОСК ХК хоёр хуудас зэрэг) =====
// categories: string эсвэл array — аль нэг ангилалтай мэдээ бүгд гарна
async function loadCategoryNews(categories, gridId){
  const el = document.getElementById(gridId);
  if(!el) return;
  const cats = Array.isArray(categories)
    ? categories.map(c => c.trim().toLowerCase())
    : [categories.trim().toLowerCase()];
  el.innerHTML = newsSkeleton(3);
  try{
    const res = await fsGet('news');
    const all = res?.data ?? [];
    const items = all
      .filter(x => {
        const cat = (x.category || '').trim().toLowerCase();
        return cats.some(tc => cat === tc || cat.includes(tc));
      })
    if(!items.length){
      el.innerHTML = '';
      return;
    }
    setupGrid(gridId, items, newsCard);
  }catch(e){
    console.error(e);
    el.innerHTML = '';
  }
}

// ===== Hamburger Menu =====
const ICON_MENU  = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`;
const ICON_CLOSE = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

function initHamburger(){
  const btn  = document.getElementById('hamburger');
  const menu = document.getElementById('mobileMenu');
  if(!btn || !menu) return;
  btn.innerHTML = ICON_MENU;
  btn.addEventListener('click', () => {
    const open = menu.classList.toggle('mob-open');
    btn.innerHTML = open ? ICON_CLOSE : ICON_MENU;
  });
  menu.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', () => {
      menu.classList.remove('mob-open');
      btn.innerHTML = ICON_MENU;
    });
  });
}

// ===== Page Init =====
document.addEventListener('DOMContentLoaded', () => {
  initTopbar();
  initTheme();
  initLang();
  initTabs();
  initProjectViewToggle();
  initHamburger();

  // Wire inputs
  $('#q')?.addEventListener('input', loadNews);
  $('#cat')?.addEventListener('change', loadNews);
  $('#p_q')?.addEventListener('input', loadProjects);
  $('#p_cat')?.addEventListener('change', loadProjects);
  $('#p_status')?.addEventListener('change', loadProjects);

  // Load data
  loadNewsDetail().then(isDetail => { if(!isDetail) loadNews(); });
  loadProjects();
  loadFeatured();
  loadHighlightNews();
  loadReelsFromSheet();

  // Forms
  bindFeedback();
  
  // Homepage news
  loadHomeNews();

  // Ангилалаар мэдээ — аль хоёр ангилал ч гарна
  if(document.getElementById('sbdNewsGrid'))  loadCategoryNews('СБД МАН', 'sbdNewsGrid');
  if(document.getElementById('noskNewsGrid')) loadCategoryNews('НОСК ХК', 'noskNewsGrid');

});
