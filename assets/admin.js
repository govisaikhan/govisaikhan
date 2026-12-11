// ===== Админ удирдлага (Firebase) =====
// FIREBASE_CONFIG, $, $$, esc, safeUrl, videoEmbed, sortItems, shareFacebook, FB_ICON нь app.js-ээс ирнэ
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, setPersistence, browserSessionPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  getMultiFactorResolver, multiFactor, TotpMultiFactorGenerator, sendEmailVerification, sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, collection, getDocs, getDoc, doc, setDoc, addDoc, deleteDoc, serverTimestamp, writeBatch, Timestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

// Хуучин Google Apps Script API (зөвхөн импортлоход хэрэглэнэ)
const OLD_API = 'https://script.google.com/macros/s/AKfycby3_ydBjGzG_Arw-QZXBiTCiL0YeAbL4_xBCaB14SbVptlUZ1q6BICSX7HigPPc84Jf/exec';
// Зураг, видеог GitHub репоны media/ хавтсанд хадгалж GitHub Pages-ээр үнэгүй түгээнэ
const MEDIA_REPO = 'govisaikhan/govisaikhan';
const MEDIA_BRANCH = 'main';
const SITE_URL = 'https://govisaikhan.mn/';
const MAX_VIDEO_MB = 25;  // GitHub-ийн хязгаар болон репоны хэмжээг бодолцсон

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
// Таб хаахад автоматаар гарна
setPersistence(auth, browserSessionPersistence);

// Талбаруудын тодорхойлолт: type → [{key, label, kind, ...}]
const SCHEMA = {
  news: {
    title: 'Мэдээ',
    fields: [
      { key: 'title', label: 'Гарчиг', kind: 'text', required: true },
      { key: 'date', label: 'Огноо', kind: 'date' },
      { key: 'category', label: 'Ангилал', kind: 'text', hint: 'Жишээ: Мэдээ, СБД МАН, НОСК ХК' },
      { key: 'summary', label: 'Товч агуулга', kind: 'textarea', rows: 2 },
      { key: 'body', label: 'Дэлгэрэнгүй текст', kind: 'richtext', hint: 'Ctrl+B тод, Ctrl+I налуу, Ctrl+U доогуур зураас. Word-оос хуулж буулгахад хэлбэржилт хадгалагдана.' },
      { key: 'image', label: 'Нүүр зураг', kind: 'image' },
      { key: 'gallery', label: 'Зургийн цомог', kind: 'gallery' },
      { key: 'video', label: 'Видео', kind: 'video', hint: 'YouTube / Facebook холбоос эсвэл файл байршуулна' },
      { key: 'link', label: 'Гадаад холбоос (заавал биш)', kind: 'url' },
      { key: 'published', label: 'Нийтлэх', kind: 'check', dflt: true },
      { key: 'featured', label: '⭐ Нүүр хуудсанд онцлох ("Нийгэмд хийж хэрэгжүүлсэн төсөл хөтөлбөр" хэсэгт тод харагдана)', kind: 'check', dflt: false }
    ],
    row: it => [it.image, it.title, `${it.date || ''} • ${it.category || ''}`, (it.featured ? '⭐ Онцлох · ' : '') + (it.published === false ? 'Ноорог' : 'Нийтлэгдсэн')]
  },
  reels: {
    title: 'Видео',
    fields: [
      { key: 'title', label: 'Гарчиг', kind: 'text' },
      { key: 'url', label: 'Видео', kind: 'video', required: true, hint: 'YouTube / Facebook Reel холбоос эсвэл файл байршуулна' },
      { key: 'date', label: 'Огноо', kind: 'date' },
      { key: 'published', label: 'Нийтлэх', kind: 'check', dflt: true }
    ],
    row: it => ['', it.title || '(гарчиггүй)', it.date || '', it.published === false ? 'Ноорог' : 'Нийтлэгдсэн']
  },
  projects: {
    title: 'Төсөл',
    fields: [
      { key: 'title', label: 'Төслийн нэр', kind: 'text', required: true },
      { key: 'category', label: 'Ангилал', kind: 'text' },
      { key: 'status', label: 'Төлөв', kind: 'select', options: ['Хэрэгжиж байгаа', 'Дууссан', 'Төлөвлөсөн'] },
      { key: 'location', label: 'Байршил', kind: 'text' },
      { key: 'startDate', label: 'Эхэлсэн огноо', kind: 'text' },
      { key: 'cover', label: 'Зураг', kind: 'image' },
      { key: 'link', label: 'Холбоос', kind: 'url' },
      { key: 'featured', label: 'Нүүр хуудсанд онцлох', kind: 'check', dflt: false }
    ],
    row: it => [it.cover, it.title, `${it.status || ''} • ${it.category || ''}`, it.featured ? '★ Онцлох' : '']
  },
  feedback: { title: 'Санал', readonly: true }
};

let state = { type: 'news', items: [], editing: null, resolver: null, secret: null };

const ERRORS = {
  'auth/invalid-credential': 'Имэйл эсвэл нууц үг буруу.',
  'auth/invalid-email': 'Имэйл хаяг буруу байна.',
  'auth/wrong-password': 'Имэйл эсвэл нууц үг буруу.',
  'auth/user-not-found': 'Имэйл эсвэл нууц үг буруу.',
  'auth/user-disabled': 'Энэ хэрэглэгч идэвхгүй болсон.',
  'auth/too-many-requests': 'Олон удаа буруу оролдсон тул түр түгжигдлээ. Хэсэг хугацааны дараа оролдоно уу.',
  'auth/invalid-verification-code': 'Баталгаажуулах код буруу байна.',
  'auth/missing-code': 'Баталгаажуулах кодоо оруулна уу.',
  'auth/network-request-failed': 'Сүлжээний алдаа.',
  'auth/requires-recent-login': 'Аюулгүй байдлын үүднээс дахин нэвтэрнэ үү.',
  'auth/operation-not-allowed': 'Firebase дээр TOTP 2FA идэвхжээгүй байна (README-г үзнэ үү).',
  'auth/unverified-email': 'Эхлээд имэйлээ баталгаажуулна уу.',
  'auth/expired-action-code': 'Холбоосын хугацаа дууссан. Дахин "Нууц үг тохируулах" дарна уу.',
  'auth/invalid-action-code': 'Холбоос хүчингүй эсвэл аль хэдийн ашиглагдсан. Дахин "Нууц үг тохируулах" дарна уу.',
  'auth/weak-password': 'Нууц үг хэт сул байна (8+ тэмдэгт).',
  'permission-denied': 'Эрх хүрэлцэхгүй байна. firestore.rules дахь админ имэйлийг шалгана уу.'
};
function errText(err) { return ERRORS[err?.code] || err?.message || 'Алдаа гарлаа'; }

function notify(text, ok = true) {
  const t = $('#admToast');
  t.textContent = text;
  t.className = 'adm-toast show ' + (ok ? 'ok' : 'err');
  clearTimeout(notify._t);
  notify._t = setTimeout(() => { t.className = 'adm-toast'; }, 3500);
}

function formMsg(form, text, ok = false) {
  const m = $('.adm-msg', form);
  m.textContent = text;
  m.className = 'text-sm text-center mt-3 adm-msg ' + (ok ? 'text-green-600' : 'text-red-600');
}

function busy(btn, on, label) {
  btn.disabled = on;
  if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Түр хүлээнэ үү...'; }
  else if (btn.dataset.label) btn.textContent = btn.dataset.label;
}

// ===== Чиглүүлэлт =====
function show(view) {
  ['loginView', 'actionView', 'enrollView', 'verifyView', 'dashView'].forEach(id => $('#' + id).classList.toggle('hidden', id !== view));
  $('#logoutBtn').classList.toggle('hidden', view === 'loginView' || view === 'actionView');
  $('#importBtn').classList.toggle('hidden', view !== 'dashView');
  $('#settingsBtn').classList.toggle('hidden', view !== 'dashView');
}

function showLoginStep(step) {
  $('#loginForm').classList.toggle('hidden', step !== 'password');
  $('#codeForm').classList.toggle('hidden', step !== 'code');
  (step === 'code' ? $('#lgCode') : $('#lgEmail')).focus();
}

async function route(user) {
  if (!user) {
    show('loginView'); showLoginStep('password');
    if (FIREBASE_CONFIG.projectId === 'YOUR_PROJECT') formMsg($('#loginForm'), 'Firebase тохиргоо хийгдээгүй байна (assets/app.js → FIREBASE_CONFIG).');
    return;
  }
  if (!multiFactor(user).enrolledFactors.length) {
    if (!user.emailVerified) {
      try { await sendEmailVerification(user); } catch (_) { /* хэт олон удаа илгээсэн байж болно */ }
      $('#verifyEmail').textContent = user.email;
      show('verifyView');
      return;
    }
    show('enrollView');
    startEnroll(user);
    return;
  }
  // 2FA бүртгэлтэй ч энэ нэвтрэлт 2FA-гүй бол (жишээ нь бүртгүүлсний дараах) дахин нэвтрүүлнэ
  const tok = await user.getIdTokenResult();
  if (tok.claims.firebase?.sign_in_second_factor !== 'totp') { await signOut(auth); return; }
  show('dashView');
  loadList();
}

// ===== Нэвтрэх =====
function bindLogin() {
  $$('.adm-code').forEach(i => i.addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); }));

  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget, btn = $('#lgBtn');
    busy(btn, true, 'Шалгаж байна...'); formMsg(form, '');
    try {
      await signInWithEmailAndPassword(auth, $('#lgEmail').value.trim(), $('#lgPass').value);
      // 2FA бүртгэлгүй бол onAuthStateChanged → бүртгүүлэх цонх
    } catch (err) {
      if (err.code === 'auth/multi-factor-auth-required') {
        state.resolver = getMultiFactorResolver(auth, err);
        $('#lgCode').value = '';
        showLoginStep('code');
      } else formMsg(form, errText(err));
    } finally {
      busy(btn, false); $('#lgPass').value = '';
    }
  });

  $('#codeForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget, btn = $('#codeBtn');
    const hint = state.resolver?.hints.find(h => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
    if (!hint) { showLoginStep('password'); return; }
    busy(btn, true, 'Шалгаж байна...'); formMsg(form, '');
    try {
      await state.resolver.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(hint.uid, $('#lgCode').value));
      state.resolver = null;
    } catch (err) {
      formMsg(form, errText(err));
      $('#lgCode').value = '';
    } finally { busy(btn, false); }
  });

  $('#resetLink').addEventListener('click', async e => {
    e.preventDefault();
    const form = $('#loginForm'), email = $('#lgEmail').value.trim();
    if (!email) { formMsg(form, 'Эхлээд имэйл хаягаа оруулна уу.'); $('#lgEmail').focus(); return; }
    try {
      await sendPasswordResetEmail(auth, email);
      formMsg(form, 'Нууц үг тохируулах холбоосыг имэйл рүү илгээлээ (Spam хавтсаа ч шалгаарай).', true);
      $('#pasteBox').classList.remove('hidden');
    } catch (err) { formMsg(form, errText(err)); }
  });

  // Имэйлийн холбоосыг энэ хуудсаар боловсруулна (Firebase-ийн хуудас ажиллахгүй үед)
  $('#pasteLink').addEventListener('input', e => {
    try {
      const q = new URL(e.target.value.trim()).searchParams;
      if (q.get('oobCode') && q.get('mode')) location.href = `${location.pathname}?mode=${encodeURIComponent(q.get('mode'))}&oobCode=${encodeURIComponent(q.get('oobCode'))}`;
    } catch (_) { /* бүтэн холбоос болоогүй байна */ }
  });

  $('[data-restart]').addEventListener('click', e => { e.preventDefault(); state.resolver = null; showLoginStep('password'); });
  $('#logoutBtn').addEventListener('click', () => signOut(auth));
  $('#verifyDone').addEventListener('click', () => signOut(auth));
}

// ===== 2FA бүртгүүлэх =====
async function startEnroll(user) {
  const form = $('#enrollForm');
  $('#qrBox').innerHTML = '<div class="skel" style="width:220px;height:220px"></div>';
  $('#secretKey').textContent = '';
  formMsg(form, '');
  try {
    const session = await multiFactor(user).getSession();
    state.secret = await TotpMultiFactorGenerator.generateSecret(session);
    $('#qrBox').innerHTML = '';
    new QRCode($('#qrBox'), { text: state.secret.generateQrCodeUrl(user.email, 'Govisaikhan Admin'), width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
    $('#secretKey').textContent = state.secret.secretKey;
    $('#enCode').focus();
  } catch (err) {
    $('#qrBox').innerHTML = '';
    formMsg(form, errText(err));
    if (err.code === 'auth/requires-recent-login') setTimeout(() => signOut(auth), 2500);
  }
}

function bindEnroll() {
  $('#enrollForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget, btn = $('#enBtn');
    if (!state.secret) return;
    busy(btn, true, 'Шалгаж байна...'); formMsg(form, '');
    try {
      await multiFactor(auth.currentUser).enroll(TotpMultiFactorGenerator.assertionForEnrollment(state.secret, $('#enCode').value), 'Authenticator');
      state.secret = null;
      form.reset();
      notify('2FA амжилттай тохируулагдлаа. Дахин нэвтэрнэ үү.');
      await signOut(auth);
    } catch (err) {
      formMsg(form, errText(err));
      $('#enCode').value = '';
    } finally { busy(btn, false); }
  });
}

// ===== Firestore =====
function fmtTime(v) {
  if (!v?.toDate) return '';
  const d = v.toDate(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function fetchItems(type) {
  const snap = await getDocs(collection(db, type));
  const rows = snap.docs.map(d => {
    const data = d.data();
    return { ...data, id: d.id, timestamp: fmtTime(data.createdAt), createdAt: data.createdAt?.toDate?.().toISOString() || '' };
  });
  if (type === 'feedback') return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return sortItems(type, rows);
}

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date());
}

async function saveItem(type, id, item) {
  if ((type === 'news' || type === 'reels') && !item.date) item.date = today();
  if (id) {
    await setDoc(doc(db, type, id), { ...item, updatedAt: serverTimestamp() }, { merge: true });
  } else {
    const extra = type === 'projects' ? { order: Date.now() } : {};
    await addDoc(collection(db, type), { ...item, ...extra, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
}

// ===== Жагсаалт =====
async function loadList() {
  const box = $('#admList');
  const type = state.type;
  $('#newBtn').classList.toggle('hidden', !!SCHEMA[type].readonly);
  box.innerHTML = `<div class="skel" style="height:64px"></div><div class="skel mt-3" style="height:64px"></div><div class="skel mt-3" style="height:64px"></div>`;
  try {
    const items = await fetchItems(type);
    if (state.type !== type) return;
    state.items = items;
    drawList();
  } catch (err) {
    box.innerHTML = `<p class="text-red-600">${esc(errText(err))}</p>`;
  }
}

function drawList() {
  const box = $('#admList');
  const q = $('#admSearch').value.trim().toLowerCase();
  const items = state.items.filter(it => !q || JSON.stringify(it).toLowerCase().includes(q));
  if (!items.length) { box.innerHTML = `<p class="text-gray-500">Мэдээлэл алга.</p>`; return; }

  if (state.type === 'feedback') {
    box.innerHTML = items.map(f => `
      <div class="card adm-fb">
        <div class="flex flex-wrap justify-between gap-2">
          <div class="font-bold">${esc(f.name)} <span class="text-gray-500 font-normal">· ${esc(f.phone)} ${f.email ? '· ' + esc(f.email) : ''}</span></div>
          <div class="text-sm text-gray-500">${esc(f.timestamp)} · ${'★'.repeat(Number(f.rating) || 0)}</div>
        </div>
        <p class="mt-2 whitespace-pre-line">${esc(f.message)}</p>
      </div>`).join('');
    return;
  }

  const sch = SCHEMA[state.type];
  box.innerHTML = `<div class="adm-table">` + items.map(it => {
    const [img, title, meta, badge] = sch.row(it);
    const thumb = safeUrl(img, '');
    return `
      <div class="adm-row">
        ${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : `<div class="adm-noimg">${state.type === 'reels' ? '▶' : '—'}</div>`}
        <div class="min-w-0">
          <div class="font-bold truncate">${esc(title)}</div>
          <div class="text-sm text-gray-500 truncate">${esc(meta)}</div>
        </div>
        <div class="text-xs text-gray-500 truncate adm-badge">${esc(badge)}</div>
        <div class="flex gap-2 justify-end">
          ${state.type === 'news' && it.published !== false ? `<button class="adm-icon" data-fb="${esc(it.id)}" title="Facebook-т хуваалцах">${FB_ICON}</button>` : ''}
          <button class="btn-soft adm-sm" data-edit="${esc(it.id)}">Засах</button>
          <button class="adm-sm adm-del" data-del="${esc(it.id)}">Устгах</button>
        </div>
      </div>`;
  }).join('') + `</div>`;
}

function bindList() {
  $('#admTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    $$('#admTabs .tab').forEach(x => x.classList.toggle('active', x === b));
    state.type = b.dataset.type;
    $('#admSearch').value = '';
    loadList();
  });
  $('#admSearch').addEventListener('input', drawList);
  $('#newBtn').addEventListener('click', () => openEditor(null));
  $('#admList').addEventListener('click', async e => {
    const ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]'), fb = e.target.closest('[data-fb]');
    if (fb) shareFacebook(fb.dataset.fb);
    if (ed) openEditor(state.items.find(x => String(x.id) === ed.dataset.edit));
    if (del) {
      const it = state.items.find(x => String(x.id) === del.dataset.del);
      if (!confirm(`"${it?.title || 'Энэ бичлэг'}"-ийг устгах уу? Буцаах боломжгүй.`)) return;
      try { await deleteDoc(doc(db, state.type, del.dataset.del)); notify('Устгагдлаа'); requestPublish(); loadList(); }
      catch (err) { notify(errText(err), false); }
    }
  });
}

// ===== Хэлбэржүүлэх самбар (Word шиг) =====
const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${d}</svg>`;
const RT_TOOLS = [
  ['bold', '<b>B</b>', 'Тод (Ctrl+B)'],
  ['italic', '<i>I</i>', 'Налуу (Ctrl+I)'],
  ['underline', '<u>U</u>', 'Доогуур зураас (Ctrl+U)'],
  ['strikeThrough', '<s>S</s>', 'Дундуур зураас'],
  '|',
  ['formatBlock:h2', 'H1', 'Том гарчиг'],
  ['formatBlock:h3', 'H2', 'Жижиг гарчиг'],
  ['formatBlock:p', '¶', 'Энгийн текст'],
  ['formatBlock:blockquote', '❝', 'Ишлэл'],
  '|',
  ['insertUnorderedList', svg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>'), 'Цэгтэй жагсаалт'],
  ['insertOrderedList', svg('<path d="M10 6h10M10 12h10M10 18h10M4 4v4M3 18h3l-3 3h3" stroke-width="1.6"/>'), 'Дугаартай жагсаалт'],
  '|',
  ['justifyLeft', svg('<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>'), 'Зүүн тийш шахах'],
  ['justifyCenter', svg('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'), 'Голлуулах'],
  ['justifyRight', svg('<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>'), 'Баруун тийш шахах'],
  ['justifyFull', svg('<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>'), 'Тэгш шахах'],
  '|',
  ['link', svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'), 'Холбоос оруулах'],
  ['image', svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>'), 'Зураг оруулах (хэдэн ч зураг)'],
  ['unlink', svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1M3 3l18 18"/>'), 'Холбоос арилгах'],
  ['removeFormat', svg('<path d="M6 4h12M12 4l-4 16M15 15l5 5M20 15l-5 5"/>'), 'Хэлбэржилтийг арилгах'],
  '|',
  ['undo', svg('<path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"/>'), 'Буцаах (Ctrl+Z)'],
  ['redo', svg('<path d="m15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3"/>'), 'Дахих (Ctrl+Y)']
];
const RT_STATE = ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList', 'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull'];

// Зураг сонгох цонх нээгдэхэд курсорын байрлал алга болдог тул хадгална
let rtRange = null;

function rtCommand(area, cmd) {
  area.focus();
  if (cmd === 'image') {
    const sel = window.getSelection();
    rtRange = sel.rangeCount && area.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    $(`[data-rt-img="${area.id}"]`).click();
    return;
  }
  if (cmd === 'link') {
    const url = prompt('Холбоосын хаяг (https://...)', 'https://');
    if (!url || !/^https?:\/\/\S+$/i.test(url.trim())) return;
    if (window.getSelection().isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(url.trim())}">${esc(url.trim())}</a>`);
    else document.execCommand('createLink', false, url.trim());
  } else if (cmd.startsWith('formatBlock:')) {
    document.execCommand('formatBlock', false, cmd.split(':')[1]);
  } else {
    document.execCommand(cmd, false, null);
  }
  rtSync();
}

// Курсор байгаа газрын хэлбэржилтийг товчлуур дээр тодруулна
function rtSync() {
  const area = document.activeElement?.closest?.('.rt-area');
  if (!area) return;
  $$(`[data-rt-bar="${area.id}"] [data-cmd]`).forEach(b => {
    let on = false;
    try { on = RT_STATE.includes(b.dataset.cmd) && document.queryCommandState(b.dataset.cmd); } catch (_) {}
    b.classList.toggle('on', on);
  });
}

// Шинэ зураг Pages дээр гарах хүртэл raw холбоосоор харуулдаг: хадгалахдаа жинхэнэ хаяг руу буцаана
function rtValue(el) {
  if (!el.textContent.trim() && !el.querySelector('img')) return '';
  return cleanHtml(el.innerHTML).split(`https://raw.githubusercontent.com/${MEDIA_REPO}/${MEDIA_BRANCH}/media/`).join(SITE_URL + 'media/').trim();
}

// ===== Засварлагч =====
function fieldHtml(f, val) {
  const id = 'f_' + f.key;
  const req = f.required ? ' required' : '';
  const hint = f.hint ? `<span class="adm-hint">${esc(f.hint)}</span>` : '';
  const label = `<span class="adm-label-t">${esc(f.label)}${f.required ? ' *' : ''}</span>`;
  switch (f.kind) {
    case 'textarea':
      return `<label class="adm-label adm-wide">${label}<textarea id="${id}" rows="${f.rows || 3}" class="input w-full"${req}>${esc(val)}</textarea>${hint}</label>`;
    case 'richtext':
      return `<div class="adm-label adm-wide">${label}
        <div class="rt-bar" data-rt-bar="${id}" role="toolbar">${RT_TOOLS.map(t => t === '|' ? '<span class="rt-sep"></span>'
          : `<button type="button" class="rt-btn" data-cmd="${t[0]}" title="${esc(t[2])}" aria-label="${esc(t[2])}">${t[1]}</button>`).join('')}</div>
        <input type="file" accept="image/*" multiple data-rt-img="${id}" hidden>
        <div id="${id}" class="input w-full rt-area" contenteditable="true" role="textbox" aria-multiline="true">${bodyHtml(val)}</div>${hint}</div>`;
    case 'check':
      return `<label class="adm-check adm-wide"><input id="${id}" type="checkbox" ${(val === '' || val == null ? f.dflt : val === true) ? 'checked' : ''}> ${esc(f.label)}</label>`;
    case 'select':
      return `<label class="adm-label">${label}<select id="${id}" class="input w-full">${(val && !f.options.includes(val) ? [val, ...f.options] : f.options).map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    case 'date':
      return `<label class="adm-label">${label}<input id="${id}" type="date" class="input w-full" value="${esc(/^\d{4}-\d{2}-\d{2}$/.test(val) ? val : '')}"></label>`;
    case 'image':
    case 'video':
      return `<div class="adm-label adm-wide">${label}
        <div class="adm-media">
          <input id="${id}" type="url" class="input w-full" placeholder="https://..." value="${esc(val)}"${req}>
          <label class="btn-soft adm-sm adm-upload">Файл сонгох<input type="file" accept="${f.kind === 'image' ? 'image/*' : 'video/mp4,video/webm,video/quicktime'}" data-upload="${f.key}" data-kind="${f.kind}" hidden></label>
        </div>
        <div class="adm-preview" data-preview="${f.key}"></div>${hint}</div>`;
    case 'gallery':
      return `<div class="adm-label adm-wide">${label}
        <input id="${id}" type="hidden" value="${esc((val || []).join('\n'))}">
        <div class="adm-gallery" data-gallery="${f.key}"></div>
        <label class="btn-soft adm-sm adm-upload mt-2">+ Зураг нэмэх<input type="file" accept="image/*" multiple data-upload="${f.key}" data-kind="gallery" hidden></label></div>`;
    default:
      return `<label class="adm-label${f.kind === 'url' ? ' adm-wide' : ''}">${label}<input id="${id}" type="${f.kind === 'url' ? 'url' : 'text'}" class="input w-full" value="${esc(val)}"${req}>${hint}</label>`;
  }
}

function openEditor(item) {
  const sch = SCHEMA[state.type];
  state.editing = item || null;
  $('#edTitle').textContent = (item ? 'Засах: ' : 'Шинэ ') + sch.title.toLowerCase();
  $('#edFields').innerHTML = sch.fields.map(f => fieldHtml(f, item ? item[f.key] : '')).join('');
  $('#edMsg').textContent = '';
  sch.fields.forEach(f => { if (f.kind === 'image' || f.kind === 'video') drawPreview(f.key, f.kind); if (f.kind === 'gallery') drawGallery(f.key); });
  $('#editor').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  $('#edFields input, #edFields textarea')?.focus();
}

function closeEditor() {
  if ($('#edSave').disabled) return; // байршуулж байх үед хаахгүй
  $('#editor').classList.add('hidden');
  document.body.style.overflow = '';
}

function drawPreview(key, kind) {
  const url = safeUrl($('#f_' + key).value, '');
  const box = $(`[data-preview="${key}"]`);
  if (!url) { box.innerHTML = ''; return; }
  box.innerHTML = kind === 'image' ? `<img src="${esc(previewUrl(url))}" alt="">` : `<div style="max-width:420px">${videoEmbed(previewUrl(url))}</div>`;
}

function galleryList(key) { return $('#f_' + key).value.split('\n').filter(Boolean); }

function drawGallery(key) {
  $(`[data-gallery="${key}"]`).innerHTML = galleryList(key).map((u, i) => `
    <div class="adm-gitem"><img src="${esc(previewUrl(safeUrl(u, '')))}" alt=""><button type="button" data-grm="${key}:${i}" aria-label="Устгах">✕</button></div>`).join('');
}

// Зургийг 1600px хүртэл багасгаж JPEG болгоно (GIF-ийг хэвээр)
function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (file.type === 'image/gif') return resolve(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      c.toBlob(b => (b ? resolve(new File([b], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })) : reject(new Error('Зураг боловсруулж чадсангүй'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => reject(new Error('Зураг уншиж чадсангүй'));
    img.src = URL.createObjectURL(file);
  });
}

// GitHub токен Firestore-ийн config/github-д хадгалагдана (зөвхөн 2FA-тай админ уншина)
let ghToken = null;
async function getGhToken() {
  if (ghToken) return ghToken;
  const snap = await getDoc(doc(db, 'config', 'github'));
  ghToken = snap.exists() ? snap.data().token : '';
  return ghToken;
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Файл уншиж чадсангүй'));
    r.readAsDataURL(file);
  });
}

// GitHub Contents API-аар media/ хавтсанд commit хийнэ. XHR нь илгээх явцыг харуулах боломжтой.
function githubPut(path, content, token, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `https://api.github.com/repos/${MEDIA_REPO}/contents/${path}`);
    xhr.setRequestHeader('Authorization', 'Bearer ' + token);
    xhr.setRequestHeader('Accept', 'application/vnd.github+json');
    xhr.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status === 201 || xhr.status === 200) return resolve();
      if (xhr.status === 401 || xhr.status === 403) return reject(new Error('GitHub токен хүчингүй эсвэл эрх хүрэлцэхгүй байна (Тохиргоо цэсийг шалгана уу).'));
      if (xhr.status === 413 || xhr.status === 422) return reject(new Error('Файл хэт том байна.'));
      reject(new Error('GitHub алдаа: ' + xhr.status));
    };
    xhr.onerror = () => reject(new Error('Сүлжээний алдаа.'));
    xhr.send(JSON.stringify({ message: 'Медиа нэмэв: ' + path.split('/').pop(), content, branch: MEDIA_BRANCH }));
  });
}

async function uploadFile(file, kind, onProgress) {
  if (kind === 'video' && file.size > MAX_VIDEO_MB * 1024 * 1024) {
    throw new Error(`Видео ${MAX_VIDEO_MB}MB-аас ихгүй байх ёстой. Том видеог YouTube/Facebook-т байршуулаад холбоосыг нь оруулна уу.`);
  }
  const token = await getGhToken();
  if (!token) { openSettings(); throw new Error('Эхлээд Тохиргоо цэсэнд GitHub токеноо оруулна уу.'); }
  const f = kind === 'video' ? file : await compressImage(file);
  const safe = f.name.toLowerCase().replace(/[^a-z0-9.\-]+/g, '_').slice(-60);
  const now = new Date();
  const path = `media/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${Date.now()}-${safe}`;
  await githubPut(path, await toBase64(f), token, onProgress);
  return SITE_URL + path;
}

// Сайт data/*.json-оос уншдаг. Түүнийг шинэчлэх Action-ийг шууд ажиллуулж 15 минутын хуваарийг хүлээхгүй.
// Олон бичлэг ар араас хадгалахад нэг л удаа дуудна. GitHub ч давхардсан ажиллалтыг нэгтгэдэг.
let publishTimer;
function requestPublish() {
  clearTimeout(publishTimer);
  publishTimer = setTimeout(async () => {
    const token = await getGhToken().catch(() => '');
    if (!token) return;
    const r = await fetch(`https://api.github.com/repos/${MEDIA_REPO}/actions/workflows/share-pages.yml/dispatches`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
      body: JSON.stringify({ ref: MEDIA_BRANCH })
    }).catch(() => null);
    if (r && !r.ok) notify('Сайтад 15 минутын дотор гарна. Шууд гаргахын тулд GitHub токенд Actions: Read and write эрх нэмнэ үү.', false);
  }, 4000);
}

// Шинэ файл GitHub Pages дээр ~1 минутын дараа гарна. Тэр хүртэл урьдчилан харахад raw холбоос ашиглана.
function previewUrl(url) {
  return url.startsWith(SITE_URL + 'media/')
    ? `https://raw.githubusercontent.com/${MEDIA_REPO}/${MEDIA_BRANCH}/${url.slice(SITE_URL.length)}`
    : url;
}

function bindEditor() {
  $('#editor').addEventListener('click', e => { if (e.target.id === 'editor' || e.target.closest('[data-close]')) closeEditor(); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#editor').classList.contains('hidden')) closeEditor();
    $('#importer').classList.add('hidden');
    $('#settings').classList.add('hidden');
  });

  $('#edFields').addEventListener('input', e => {
    const m = e.target.id?.match(/^f_(\w+)$/);
    const f = m && SCHEMA[state.type].fields.find(x => x.key === m[1]);
    if (f && (f.kind === 'image' || f.kind === 'video')) drawPreview(f.key, f.kind);
  });

  // Хэлбэржүүлэх самбар: mousedown-ийг зогсоож сонголтыг алдахгүй
  $('#edFields').addEventListener('mousedown', e => { if (e.target.closest('.rt-btn')) e.preventDefault(); });
  $('#edFields').addEventListener('click', e => {
    const b = e.target.closest('.rt-btn');
    if (b) rtCommand($('#' + b.closest('[data-rt-bar]').dataset.rtBar), b.dataset.cmd);
  });
  $('#edFields').addEventListener('focusin', e => {
    if (e.target.closest('.rt-area')) document.execCommand('defaultParagraphSeparator', false, 'p');
  });
  document.addEventListener('selectionchange', rtSync);
  // Word / вэбээс хуулсан текстийг цэвэрлэж буулгана
  $('#edFields').addEventListener('paste', e => {
    if (!e.target.closest('.rt-area')) return;
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    document.execCommand('insertHTML', false, html ? cleanHtml(html.replace(/<!--[\s\S]*?-->/g, '')) : bodyHtml(text));
  });

  $('#edFields').addEventListener('click', e => {
    const rm = e.target.closest('[data-grm]');
    if (!rm) return;
    const [key, i] = rm.dataset.grm.split(':');
    const list = galleryList(key); list.splice(Number(i), 1);
    $('#f_' + key).value = list.join('\n');
    drawGallery(key);
  });

  // Текст дундах зураг: байршуулаад курсор байсан газарт оруулна
  $('#edFields').addEventListener('change', async e => {
    const inp = e.target.closest('[data-rt-img]');
    if (!inp || !inp.files.length) return;
    const area = $('#' + inp.dataset.rtImg), files = Array.from(inp.files);
    const save = $('#edSave'), msg = $('#edMsg');
    const range = rtRange;
    save.disabled = true;
    const urls = [];
    try {
      for (let i = 0; i < files.length; i++) {
        msg.className = 'text-sm text-gray-500';
        const label = `Зураг байршуулж байна${files.length > 1 ? ` (${i + 1}/${files.length})` : ''}`;
        msg.textContent = label + '...';
        urls.push(await uploadFile(files[i], 'image', p => { msg.textContent = `${label}: ${Math.round(p * 100)}%`; }));
      }
      msg.className = 'text-sm text-green-600'; msg.textContent = 'Байршууллаа';
    } catch (err) {
      msg.className = 'text-sm text-red-600'; msg.textContent = errText(err);
    } finally {
      save.disabled = false; inp.value = '';
    }
    if (!urls.length) return;
    area.focus();
    const sel = window.getSelection();
    sel.removeAllRanges();
    if (range) sel.addRange(range);
    else { const r = document.createRange(); r.selectNodeContents(area); r.collapse(false); sel.addRange(r); }
    document.execCommand('insertHTML', false, urls.map(u => `<p><img src="${esc(previewUrl(u))}" alt=""></p>`).join('') + '<p><br></p>');
  });

  $('#edFields').addEventListener('change', async e => {
    const inp = e.target.closest('[data-upload]');
    if (!inp || !inp.files.length) return;
    const key = inp.dataset.upload, kind = inp.dataset.kind;
    const files = Array.from(inp.files);
    const save = $('#edSave'), msg = $('#edMsg');
    save.disabled = true;
    try {
      for (let i = 0; i < files.length; i++) {
        msg.className = 'text-sm text-gray-500';
        const label = `Байршуулж байна${files.length > 1 ? ` (${i + 1}/${files.length})` : ''}`;
        msg.textContent = label + '...';
        const url = await uploadFile(files[i], kind === 'gallery' ? 'image' : kind, p => { msg.textContent = `${label}: ${Math.round(p * 100)}%`; });
        if (kind === 'gallery') { $('#f_' + key).value = galleryList(key).concat(url).join('\n'); drawGallery(key); }
        else { $('#f_' + key).value = url; drawPreview(key, kind); }
      }
      msg.className = 'text-sm text-green-600'; msg.textContent = 'Байршууллаа';
    } catch (err) {
      msg.className = 'text-sm text-red-600'; msg.textContent = errText(err);
    } finally {
      save.disabled = false; inp.value = '';
    }
  });

  $('#edForm').addEventListener('submit', async e => {
    e.preventDefault();
    const sch = SCHEMA[state.type];
    const item = {};
    sch.fields.forEach(f => {
      const el = $('#f_' + f.key);
      item[f.key] = f.kind === 'check' ? el.checked : f.kind === 'gallery' ? galleryList(f.key) : f.kind === 'richtext' ? rtValue(el) : el.value.trim();
    });
    const save = $('#edSave'), msg = $('#edMsg');
    save.disabled = true; msg.className = 'text-sm text-gray-500'; msg.textContent = 'Хадгалж байна...';
    try {
      await saveItem(state.type, state.editing?.id, item);
      save.disabled = false;
      closeEditor();
      notify(item.published === false ? 'Ноорог хадгалагдлаа' : 'Хадгалагдлаа — сайтад 1–2 минутад гарна');
      requestPublish();
      loadList();
    } catch (err) {
      msg.className = 'text-sm text-red-600'; msg.textContent = errText(err);
      save.disabled = false;
    }
  });
}

// ===== Хуучин мэдээлэл импортлох =====
// Ижил бичлэгт ижил id өгснөөр дахин импортлоход давхардахгүй
async function hashId(text) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return 'm' + Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('').slice(0, 19);
}

// Apps Script огноог (UTC ISO) Улаанбаатарын өдөр болгоно
function toLocalDate(v) {
  const s = String(v || '').trim();
  if (!s || /^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d) ? s : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(d);
}

const truthy = (v, dflt) => (v === '' || v == null ? dflt : v === true || ['true', '1', 'yes', 'тийм'].includes(String(v).trim().toLowerCase()));
const str = v => (v == null ? '' : String(v));

const IMPORT_MAP = {
  news: x => ({
    title: str(x.title), date: toLocalDate(x.date), category: str(x.category), summary: str(x.summary),
    body: str(x.body || x.content), image: str(x.image),
    gallery: Array.isArray(x.gallery) ? x.gallery : str(x.gallery).split(/\s*[\n,]\s*/).filter(Boolean),
    video: str(x.video), link: str(x.link || x.LinkURL), published: truthy(x.published, true)
  }),
  projects: (x, i) => ({
    title: str(x.title), category: str(x.category), status: str(x.status), location: str(x.location),
    startDate: toLocalDate(x.startDate), cover: str(x.cover), link: str(x.link), featured: truthy(x.featured, false), order: i
  }),
  reels: x => ({ title: str(x.title), url: str(x.url), date: toLocalDate(x.date), published: truthy(x.published, true) })
};

function imLog(line) { const el = $('#imLog'); el.textContent += line + '\n'; el.scrollTop = el.scrollHeight; }

async function writeAll(type, rows) {
  // Нэг batch-д 500 хүртэл бичилт зөвшөөрөгдөнө
  for (let i = 0; i < rows.length; i += 400) {
    const batch = writeBatch(db);
    rows.slice(i, i + 400).forEach(({ id, data }) => batch.set(doc(db, type, id), data, { merge: true }));
    await batch.commit();
  }
}

async function importFromSheets() {
  const btn = $('#imRun');
  busy(btn, true, 'Импортлож байна...');
  $('#imLog').textContent = '';
  try {
    for (const [type, action] of [['news', 'listNews'], ['projects', 'listProjects'], ['reels', 'listReels']]) {
      imLog(`${type}: татаж байна...`);
      const res = await fetch(`${OLD_API}?action=${action}`).then(r => r.json());
      const list = (res?.data || []).filter(x => x && (x.title || x.url));
      const rows = [];
      for (let i = 0; i < list.length; i++) {
        const data = IMPORT_MAP[type](list[i], i);
        const id = await hashId(`${type}|${data.title}|${data.url || data.date || ''}`);
        rows.push({ id, data: { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() } });
      }
      await writeAll(type, rows);
      imLog(`${type}: ${rows.length} бичлэг хуулагдлаа ✓`);
    }
    imLog('Дууслаа.');
    notify('Импорт амжилттай');
    loadList();
  } catch (err) {
    imLog('Алдаа: ' + errText(err));
  } finally { busy(btn, false); }
}

// Энгийн CSV задлагч (хашилттай талбар, талбар доторх шинэ мөр дэмжинэ)
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim()));
}

const FB_HEADERS = {
  timestamp: ['timestamp', 'date', 'огноо', 'цаг'], name: ['name', 'нэр'], phone: ['phone', 'утас'],
  email: ['email', 'имэйл', 'и-мэйл'], rating: ['rating', 'үнэлгээ'], message: ['message', 'санал', 'feedback'], page: ['page', 'хуудас']
};

async function importFeedbackCsv(file) {
  $('#imLog').textContent = '';
  try {
    const rows = parseCsv((await file.text()).replace(/^﻿/, ''));
    if (rows.length < 2) throw new Error('CSV хоосон байна');
    const head = rows[0].map(h => h.trim().toLowerCase());
    const col = {};
    Object.entries(FB_HEADERS).forEach(([k, names]) => { col[k] = head.findIndex(h => names.includes(h)); });
    if (col.message < 0) throw new Error('"message" / "санал" багана олдсонгүй');
    const out = [];
    for (const r of rows.slice(1)) {
      const get = k => (col[k] >= 0 ? (r[col[k]] || '').trim() : '');
      const d = new Date(get('timestamp'));
      out.push({
        id: await hashId('feedback|' + r.join('|')),
        data: {
          name: get('name'), phone: get('phone'), email: get('email'), message: get('message'), page: get('page'),
          rating: Math.min(5, Math.max(1, Number(get('rating')) || 5)),
          createdAt: isNaN(d) ? serverTimestamp() : Timestamp.fromDate(d)
        }
      });
    }
    await writeAll('feedback', out);
    imLog(`Санал: ${out.length} бичлэг хуулагдлаа ✓`);
    if (state.type === 'feedback') loadList();
  } catch (err) {
    imLog('Алдаа: ' + errText(err));
  }
}

// ===== Тохиргоо (GitHub токен) =====
const SOCIAL_FIELDS = { facebook: 'soFacebook', youtube: 'soYoutube', x: 'soX', instagram: 'soInstagram' };

function openSettings() {
  $('#settings').classList.remove('hidden');
  $('#ghMsg').textContent = '';
  $('#soMsg').textContent = '';
  getDoc(doc(db, 'config', 'social')).then(snap => {
    const s = snap.exists() ? snap.data() : {};
    Object.entries(SOCIAL_FIELDS).forEach(([k, id]) => { $('#' + id).value = s[k] || ''; });
  }).catch(() => {});
  getGhToken().then(t => { $('#ghState').textContent = t ? 'Токен хадгалагдсан ✓' : 'Токен оруулаагүй байна'; }).catch(() => {});
}

// 2FA-г шинэ утсанд: Firebase нэг бүртгэлд ганц TOTP зөвшөөрдөг тул хуучныг устгаад шинэ QR гаргана.
// Устгасны дараа энэ нэвтрэлт 2FA-гүй болж Firestore-ийн дүрмээр бичих эрхгүй, зөвхөн шинэ утсаа бүртгэж чадна.
// Хагас замд орхивол дараагийн нэвтрэлтэд QR дахин гарна.
async function resetMfa() {
  if (!confirm('Шинэ QR код гаргах уу?\n\nХуучин утасны Authenticator код ажиллахаа болино. Шинэ утсаараа QR-ийг уншуулж, кодоо оруулж дуусгана уу.')) return;
  const btn = $('#mfaReset');
  busy(btn, true, 'Бэлдэж байна...');
  try {
    const mf = multiFactor(auth.currentUser);
    for (const f of [...mf.enrolledFactors]) await mf.unenroll(f);
    $('#settings').classList.add('hidden');
    if (auth.currentUser) { show('enrollView'); startEnroll(auth.currentUser); }
  } catch (err) {
    notify(errText(err), false);
    if (err.code === 'auth/requires-recent-login') setTimeout(() => signOut(auth), 2500);
  } finally { busy(btn, false); }
}

function bindSettings() {
  const modal = $('#settings');
  $('#mfaReset').addEventListener('click', resetMfa);
  $('#socialForm').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = $('#soMsg'), btn = $('#soSave');
    const data = {};
    Object.entries(SOCIAL_FIELDS).forEach(([k, id]) => { data[k] = $('#' + id).value.trim(); });
    const bad = Object.values(data).find(u => u && !/^https:\/\/\S+$/i.test(u));
    if (bad) { msg.className = 'text-sm text-red-600'; msg.textContent = 'Холбоос https://-ээр эхлэх ёстой: ' + bad; return; }
    busy(btn, true, 'Хадгалж байна...');
    try {
      await setDoc(doc(db, 'config', 'social'), { ...data, updatedAt: serverTimestamp() });
      msg.className = 'text-sm text-green-600'; msg.textContent = 'Хадгалагдлаа ✓ Сайтад 1–2 минутад гарна.';
      requestPublish();
    } catch (err) {
      msg.className = 'text-sm text-red-600'; msg.textContent = errText(err);
    } finally { busy(btn, false); }
  });
  $('#settingsBtn').addEventListener('click', openSettings);
  modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-close]')) modal.classList.add('hidden'); });
  $('#ghForm').addEventListener('submit', async e => {
    e.preventDefault();
    const token = $('#ghToken').value.trim(), msg = $('#ghMsg'), btn = $('#ghSave');
    busy(btn, true, 'Шалгаж байна...');
    try {
      // Токен энэ репод бичих эрхтэй эсэхийг шалгана
      const r = await fetch(`https://api.github.com/repos/${MEDIA_REPO}`, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' } });
      const repo = r.ok ? await r.json() : null;
      if (!repo?.permissions?.push) throw new Error('Токен ' + MEDIA_REPO + ' репод бичих эрхгүй байна.');
      await setDoc(doc(db, 'config', 'github'), { token, updatedAt: serverTimestamp() });
      ghToken = token;
      $('#ghForm').reset();
      msg.className = 'text-sm text-green-600'; msg.textContent = 'Хадгалагдлаа ✓';
      $('#ghState').textContent = 'Токен хадгалагдсан ✓';
    } catch (err) {
      msg.className = 'text-sm text-red-600'; msg.textContent = errText(err);
    } finally { busy(btn, false); }
  });
}

function bindImport() {
  const modal = $('#importer');
  $('#importBtn').addEventListener('click', () => modal.classList.remove('hidden'));
  modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-close]')) modal.classList.add('hidden'); });
  $('#imRun').addEventListener('click', importFromSheets);
  $('#imCsv').addEventListener('change', e => { if (e.target.files[0]) importFeedbackCsv(e.target.files[0]); e.target.value = ''; });
}

bindLogin();
bindEnroll();
bindList();
bindEditor();
bindImport();
bindSettings();

// ===== Имэйлийн холбоос (нууц үг шинэчлэх / имэйл баталгаажуулах) =====
// Firebase-ийн өгөгдмөл хуудас Firebase Hosting шаарддаг тул энд өөрсдөө боловсруулна
const action = new URLSearchParams(location.search);
const actionMode = action.get('mode'), actionCode = action.get('oobCode');

function clearAction() { history.replaceState(null, '', location.pathname); }

// Identity Toolkit REST (Firebase SDK-ийн verifyPasswordResetCode / confirmPasswordReset / applyActionCode-ийн цаад API)
const ACTION_ERRORS = { INVALID_OOB_CODE: 'auth/invalid-action-code', EXPIRED_OOB_CODE: 'auth/expired-action-code', USER_DISABLED: 'auth/user-disabled' };
async function identityCall(endpoint, body) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${endpoint}?key=${FIREBASE_CONFIG.apiKey}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const j = await r.json();
  if (j.error) {
    const m = String(j.error.message || '');
    const code = ACTION_ERRORS[m] || (m.startsWith('WEAK_PASSWORD') ? 'auth/weak-password' : '');
    throw Object.assign(new Error(m), { code });
  }
  return j;
}

async function handleAction() {
  show('actionView');
  const form = $('#resetForm');
  if (actionMode === 'verifyEmail') {
    form.classList.add('hidden');
    try { await identityCall('update', { oobCode: actionCode }); notify('Имэйл баталгаажлаа. Нэвтэрнэ үү.'); }
    catch (err) { notify(errText(err), false); }
    clearAction();
    return false;
  }
  if (actionMode !== 'resetPassword') { clearAction(); return false; }
  try {
    const { email } = await identityCall('resetPassword', { oobCode: actionCode });
    $('#resetFor').textContent = email;
    $('#newPass').focus();
  } catch (err) {
    formMsg(form, errText(err));
    $('#resetBtn').disabled = true;
  }
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if ($('#newPass').value !== $('#newPass2').value) { formMsg(form, 'Нууц үгүүд таарахгүй байна.'); return; }
    const btn = $('#resetBtn');
    busy(btn, true, 'Хадгалж байна...');
    try {
      await identityCall('resetPassword', { oobCode: actionCode, newPassword: $('#newPass').value });
      const email = $('#resetFor').textContent;
      clearAction();
      notify('Нууц үг шинэчлэгдлээ. Нэвтэрнэ үү.');
      route(null);
      $('#lgEmail').value = email;
      $('#lgPass').focus();
    } catch (err) { formMsg(form, errText(err)); }
    finally { busy(btn, false); }
  });
  return true;
}

const actionPending = actionMode && actionCode ? handleAction() : Promise.resolve(false);
onAuthStateChanged(auth, async user => {
  // Нууц үг шинэчлэх цонх нээлттэй байх үед бусад цонх руу шилжихгүй
  if (await actionPending && new URLSearchParams(location.search).get('oobCode')) return;
  route(user).catch(err => notify(errText(err), false));
});
