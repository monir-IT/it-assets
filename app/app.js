/* Mareez IT app. The screens live here (assets.mareez.info/app); the data comes from the Apps Script web app
 * (window.MRZ_API, set in config.js) through POST requests. Management uses the same actions as the website;
 * employees sign in with Iqama + PIN. Works in Chrome on any phone, and inside the Android app. */
'use strict';
const API = window.MRZ_API;
const $ = id => document.getElementById(id);
const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtD = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? (+m[3]) + ' ' + MON[+m[2] - 1] + ' ' + m[1] : (s || ''); };
const fmtT = s => { const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s || ''); return m ? fmtD(s) + ', ' + m[4] + ':' + m[5] : fmtD(s); };
const today = () => { const d = new Date(Date.now() + 3 * 3600e3); return d.toISOString().slice(0, 10); };   // Riyadh
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const ICON = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  dev: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M10 18.5h4"/>',
  scan: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/>',
  hnd: '<path d="M4 7h11l-3-3M20 17H9l3 3"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  req: '<path d="M4 5h16v11H8l-4 4z"/>',
  hist: '<path d="M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 2"/>',
  cat: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  out: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H4"/>',
  chev: '<path d="M9 5l7 7-7 7"/>',
  pin: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
};
const ic = (k, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + ICON[k] + '</svg>';
const CHEV = '<span class="chev">' + ic('chev', ' width="20" height="20"') + '</span>';

/* ---------- state, kept on the phone ---------- */
const S = { mode: '', token: '', sess: '', b: null, emp: null, ho: { nos: [], emp: null, branchId: '' }, busy: 0, kept: {}, pushToken: '' };
const store = {
  get() { try { return JSON.parse(localStorage.getItem('mrz_app') || '{}'); } catch (e) { return {}; } },
  set(o) { try { localStorage.setItem('mrz_app', JSON.stringify(Object.assign(store.get(), o))); } catch (e) {} },
};

/* ---------- inside the Android app: Capacitor plugins, reached through its bridge ---------- */
const CAP = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() ? window.Capacitor : null;
const nat = (plugin, method, opts) => CAP.nativePromise(plugin, method, opts || {});
async function openLink(url) { if (CAP) { try { await nat('Browser', 'open', { url: url }); return; } catch (e) {} } window.open(url, '_blank', 'noopener'); }

/* ---------- talking to the server ---------- */
function loading(on) { S.busy = Math.max(0, S.busy + (on ? 1 : -1)); $('load').classList.toggle('on', S.busy > 0); }
async function post(fn, args, quiet) {
  if (!quiet) loading(true);
  try {
    let res;
    try { res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn: fn, args: args }) }); }
    catch (e) { throw new Error('No connection. Check the internet and try again.'); }
    let r;
    try { r = await res.json(); } catch (e) { throw new Error('The server did not answer properly. Try again.'); }
    return r;
  } finally { if (!quiet) loading(false); }
}
async function api(action, payload, quiet) {
  const r = await post('api', [S.token, action, payload === undefined ? null : payload], quiet);
  if (!r.ok) { if (r.error === 'AUTH') { signedOut('Your session ended. Please sign in again.'); throw new Error('Signed out.'); } throw new Error(r.error); }
  if (r.w) S.kept = {};
  if (r.boot) setBoot(r.boot);
  sendMails(r.data);
  return r.data;
}
async function emp(action, p, quiet) {
  const r = await post('emp', [S.sess, action, p || {}], quiet);
  if (!r.ok) { if (r.error === 'AUTH') { signedOut('You were signed out. Please sign in again.'); throw new Error('Signed out.'); } throw new Error(r.error); }
  if (r.data && r.data.mail && r.data.mail.length) post('sendMail', [r.data.mail], true).catch(() => {});
  return r.data;
}
function sendMails(d) {
  const ids = d && Array.isArray(d.emails) ? d.emails.filter(e => e.status === 'Sending' && e.id).map(e => e.id) : [];
  if (ids.length) post('sendMail', [ids], true).catch(() => {});
}
const mailText = d => (d && d.emails && d.emails.length ? ' · email to ' + d.emails.map(e => e.to).join(', ') : '');

/* ---------- small UI helpers ---------- */
let toastT;
function toast(text, bad) { const t = $('toast'); t.textContent = text; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, bad ? 6000 : 3500); }
function sheet(title, html, onOpen) {
  $('shTitle').textContent = title; $('shBody').innerHTML = html; $('sheet').hidden = false;
  S.sheetBack = document.activeElement;
  if (onOpen) onOpen($('shBody'));
  const f = $('shBody').querySelector('input,select,textarea,button'); (f || $('shClose')).focus();
}
function closeSheet() { $('sheet').hidden = true; $('shBody').innerHTML = ''; if (S.sheetBack && document.contains(S.sheetBack)) S.sheetBack.focus(); }
$('shClose').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('scanner').hidden) closeScanner(); else if (!$('sheet').hidden) closeSheet(); } });
const fld = (label, inner, hint) => '<label class="fld">' + label + (hint ? ' <small>' + hint + '</small>' : '') + inner + '</label>';
const opt = (list, val) => list.map(o => { const v = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('');
function busyBtn(b, text) { const old = b.textContent; b.disabled = true; b.textContent = text; return () => { b.disabled = false; b.textContent = old; }; }
function beep() {
  try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) {}
  try { const C = window.AudioContext || window.webkitAudioContext; S.ac = S.ac || new C(); const o = S.ac.createOscillator(), g = S.ac.createGain(); o.frequency.value = 1150; g.gain.value = 0.08; o.connect(g); g.connect(S.ac.destination); o.start(); o.stop(S.ac.currentTime + 0.09); } catch (e) {}
}

/* ---------- sign in ---------- */
function showSignIn(mode, msg, auto) {
  $('boot').hidden = true; $('shell').hidden = true; $('signin').hidden = false;
  mode = mode || store.get().lastMode || 'emp';
  $('empForm').hidden = mode !== 'emp'; $('mgmtForm').hidden = mode === 'emp';
  const err = mode === 'emp' ? $('empErr') : $('mgmtErr');
  err.hidden = !msg; err.textContent = msg || '';
  bioButtons();
  if (auto && CAP && bioOn(mode)) setTimeout(() => bioSignIn(mode), 300);   // opening the app: ask for the fingerprint straight away
}
$('toMgmt').addEventListener('click', () => { store.set({ lastMode: 'mgmt' }); showSignIn('mgmt'); $('mu').focus(); });
$('toEmp').addEventListener('click', () => { store.set({ lastMode: 'emp' }); showSignIn('emp'); $('ei').focus(); });
$('empForm').addEventListener('submit', async e => {
  e.preventDefault();
  const iq = $('ei').value.replace(/\D/g, ''), pin = $('ep').value.replace(/\D/g, '');
  const err = m => { $('empErr').textContent = m; $('empErr').hidden = false; };
  if (iq.length !== 10) { err('Type your 10-digit Iqama number.'); $('ei').focus(); return; }
  if (pin.length !== 6) { err('Your PIN has 6 digits.'); $('ep').focus(); return; }
  const done = busyBtn($('empBtn'), 'Signing in…');
  try {
    const r = await post('signIn', [iq, pin]);
    if (!r.ok) { err(r.error); $('ep').value = ''; $('ep').focus(); if (S.viaBio && /not right/i.test(r.error)) bioForget('emp'); return; }
    $('ep').value = '';
    S.mode = 'emp'; S.sess = r.data.session; store.set({ mode: 'emp', sess: S.sess, token: '', name: r.data.name, lastMode: 'emp' });
    const viaBio = S.viaBio;
    await startEmp();
    if (!viaBio) bioOffer('emp', iq, pin, r.data.name);
  } catch (x) { err(x.message); } finally { done(); S.viaBio = false; }
});
$('mgmtForm').addEventListener('submit', async e => {
  e.preventDefault();
  const err = m => { $('mgmtErr').textContent = m; $('mgmtErr').hidden = false; };
  if (!$('mu').value.trim() || !$('mp').value) { err('Type your username and password.'); return; }
  const done = busyBtn($('mgmtBtn'), 'Signing in…');
  try {
    const un = $('mu').value.trim(), pw = $('mp').value;
    const r = await post('api', [null, 'login', { username: un, password: pw }]);
    if (!r.ok) { err(r.error); $('mp').value = ''; if (S.viaBio && /password|username/i.test(r.error)) bioForget('mgmt'); return; }
    $('mp').value = '';
    if (!S.viaBio) setTimeout(() => bioOffer('mgmt', un, pw, r.data.user && r.data.user.name), 600);
    S.mode = 'mgmt'; S.token = r.data.token; store.set({ mode: 'mgmt', token: S.token, sess: '', lastMode: 'mgmt' });
    if (r.boot) setBoot(r.boot); else setBoot(await api('bootstrap'));
    startMgmt();
  } catch (x) { err(x.message); } finally { done(); S.viaBio = false; }
});
function signedOut(msg) {
  const mode = S.mode;
  if (msg && CAP && bioOn(mode)) setTimeout(() => bioSignIn(mode), 300);   // the session ended by itself: a fingerprint gets them back in
  S.mode = ''; S.token = ''; S.sess = ''; S.b = null; S.emp = null; S.kept = {}; S.ho = { nos: [], emp: null, branchId: '' };
  store.set({ mode: '', token: '', sess: '', boot: null });
  clearInterval(S.poll);
  closeSheet(); if (!$('scanner').hidden) closeScanner();
  location.hash = '';
  showSignIn(mode || undefined, msg);
}
async function signOut() {
  try {
    if (S.pushToken) await (S.mode === 'emp' ? emp('pushUnreg', { token: S.pushToken }, true) : api('pushUnreg', { token: S.pushToken }, true));   // this phone stops getting their notifications
  } catch (e) {}
  try { if (S.mode === 'emp') await emp('signOut', {}, true); else await api('logout', null, true); } catch (e) {}
  signedOut('');
}

/* ---------- fingerprint sign-in (Android app): the PIN or password is kept in the phone's secure key store ---------- */
const BIO = { emp: 'info.mareez.it.emp', mgmt: 'info.mareez.it.mgmt' };
async function bioAvailable() { if (!CAP) return false; try { return !!(await nat('NativeBiometric', 'isAvailable', {})).isAvailable; } catch (e) { return false; } }
const bioOn = mode => !!((store.get().bio || {})[mode]);
function bioButtons() {
  ['emp', 'mgmt'].forEach(m => {
    const form = $(m + 'Form'), id = m + 'Bio';
    let b = $(id);
    if (!CAP || !bioOn(m)) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.id = id; b.className = 'btn big bio';
      b.addEventListener('click', () => bioSignIn(m));
      form.querySelector('.btn.pri').after(b);
    }
    b.textContent = 'Sign in with fingerprint (' + (store.get().bio || {})[m] + ')';
  });
}
async function bioSignIn(mode) {
  try {
    await nat('NativeBiometric', 'verifyIdentity', { reason: 'Sign in to Mareez IT', title: 'Mareez IT', subtitle: 'Sign in', negativeButtonText: 'Cancel' });
    const c = await nat('NativeBiometric', 'getCredentials', { server: BIO[mode] });
    S.viaBio = true;
    if (mode === 'emp') { $('ei').value = c.username; $('ep').value = c.password; $('empForm').requestSubmit(); }
    else { $('mu').value = c.username; $('mp').value = c.password; $('mgmtForm').requestSubmit(); }
  } catch (e) { S.viaBio = false; }
}
async function bioOffer(mode, username, password, name) {
  if (!CAP || bioOn(mode) || store.get()['bioNo_' + mode] || !(await bioAvailable())) return;
  sheet('Fingerprint sign-in', '<p style="margin-top:0">Next time, sign in with your fingerprint instead of typing your ' + (mode === 'emp' ? 'PIN' : 'password') + '?</p>' +
    '<p style="font-size:14px;color:var(--mute)">It is kept locked on this phone only. Turn it off any time under ' + (mode === 'emp' ? 'Account' : 'More') + '.</p>' +
    '<div class="btns"><button type="button" class="btn pri" id="bioYes">Use fingerprint</button><button type="button" class="btn" id="bioNo">Not now</button></div>', b => {
    b.querySelector('#bioYes').addEventListener('click', async () => {
      try {
        await nat('NativeBiometric', 'verifyIdentity', { reason: 'Turn on fingerprint sign-in', title: 'Mareez IT', negativeButtonText: 'Cancel' });
        await nat('NativeBiometric', 'setCredentials', { server: BIO[mode], username: username, password: password });
        store.set({ bio: Object.assign({}, store.get().bio, { [mode]: mode === 'emp' ? 'Iqama ending ' + username.slice(-4) : username }) });
        closeSheet(); toast('Fingerprint sign-in is on');
      } catch (e) { toast('Fingerprint sign-in was not turned on', true); }
    });
    b.querySelector('#bioNo').addEventListener('click', () => { store.set({ ['bioNo_' + mode]: 1 }); closeSheet(); });
  });
}
async function bioForget(mode) {
  try { await nat('NativeBiometric', 'deleteCredentials', { server: BIO[mode] }); } catch (e) {}
  const b = Object.assign({}, store.get().bio); delete b[mode]; store.set({ bio: b, ['bioNo_' + mode]: 0 });
  bioButtons();
}

/* ---------- notifications (Android app) ---------- */
const VALID_ROUTE = /^(me|home|requests|handovers|devices(\/[\w ]+)?|hnd\/[\w-]+|device\/[\w-]+)$/;
function openRoute(r) {
  r = String(r || '');
  if (!VALID_ROUTE.test(r)) return;
  if (!S.mode) { S.afterSignIn = r; return; }
  if (S.mode === 'emp') { empLoad(true).then(() => go('me')).catch(() => go('me')); return; }
  refreshBoot(true).then(() => go(r));
}
let pushReady = false;
async function pushStart() {
  if (!CAP) return;
  if (!pushReady) {
    pushReady = true;
    try {
      CAP.addListener('PushNotifications', 'registration', t => { S.pushToken = t.value; store.set({ pushToken: t.value }); pushSend(); });
      CAP.addListener('PushNotifications', 'pushNotificationReceived', n => {   // the app is open: show it here and refresh
        toast((n.title || '') + (n.body ? ': ' + n.body : ''));
        if (S.mode === 'emp') empLoad(true).then(() => { if (/^#\/?me/.test(location.hash)) ROUTES.me(); }).catch(() => {});
        else if (S.mode === 'mgmt') refreshBoot(true).then(tabs);
      });
      CAP.addListener('PushNotifications', 'pushNotificationActionPerformed', a => openRoute(a && a.notification && a.notification.data && a.notification.data.route));
      let perm = await nat('PushNotifications', 'checkPermissions');
      if (perm.receive !== 'granted' && perm.receive !== 'denied') perm = await nat('PushNotifications', 'requestPermissions');
      if (perm.receive !== 'granted') return;
      await nat('PushNotifications', 'createChannel', { id: 'mareez', name: 'Mareez IT', description: 'Handovers, requests and return dates', importance: 4, visibility: 1, vibration: true });
      await nat('PushNotifications', 'register');
    } catch (e) { pushReady = false; }
  } else pushSend();
}
function pushSend() {
  if (!S.pushToken) return;
  const p = { token: S.pushToken, device: 'Android' };
  if (S.mode === 'mgmt') api('pushReg', p, true).catch(() => {});
  else if (S.mode === 'emp') emp('pushReg', p, true).catch(() => {});
}

/* ---------- app updates (Android app): download/version.json is written by the build ---------- */
async function checkUpdate() {
  if (!CAP || S.upd !== undefined) return;
  S.upd = null;
  try {
    const [info, v] = await Promise.all([nat('App', 'getInfo'), fetch('download/version.json', { cache: 'no-store' }).then(r => r.json())]);
    if (Number(v.build) > Number(info.build)) {
      S.upd = v;
      const bar = document.createElement('button'); bar.type = 'button'; bar.className = 'updbar'; bar.id = 'updBar';
      bar.textContent = 'A new version of the app is ready (' + v.version + '). Tap to update.';
      bar.addEventListener('click', () => openLink(new URL(v.apk, location.href).href));
      $('shell').insertBefore(bar, $('view'));   // under the header, scrolls with the page
    }
  } catch (e) {}
}

/* ---------- scanner: the phone camera, or the Android app's own scanner ---------- */
const SC = { stream: null, timer: null, detector: null, onCode: null, last: '', lastAt: 0, back: null };
let nativeScan = null;   // null: not checked yet
async function nativeScanReady() {
  if (!CAP) return false;
  if (nativeScan !== null) return nativeScan;
  try {
    nativeScan = !!(await nat('BarcodeScanner', 'isGoogleBarcodeScannerModuleAvailable')).available;
    if (!nativeScan) { nat('BarcodeScanner', 'installGoogleBarcodeScannerModule').catch(() => {}); nativeScan = null; }   // downloads once; the camera below is used meanwhile
  } catch (e) { nativeScan = false; }
  return !!nativeScan;
}
async function openScanner(title, onCode, multi) {
  if (await nativeScanReady()) {   // inside the Android app: Google's fast scanner, one code per opening
    SC.onCode = onCode; SC.multi = !!multi;
    const once = async () => { const r = await nat('BarcodeScanner', 'scan', { formats: [] }); const c = r && r.barcodes && r.barcodes[0]; return c ? String(c.rawValue || c.displayValue || '').trim() : ''; };
    if (!multi) { try { const t = await once(); if (t) { beep(); handleCode(t); } } catch (e) {} return; }
    for (;;) {   // scan, scan, scan… until Back
      let t; try { t = await once(); } catch (e) { break; }
      if (!t) continue;
      beep();
      const r = onCode(t) || {};
      toast(r.text || t, !r.ok);
    }
    const after = SC.onClose; SC.onClose = null; if (after) after();
    return;
  }
  SC.onCode = onCode; SC.multi = !!multi; SC.back = document.activeElement;
  $('scTitle').textContent = title; $('scLast').textContent = ''; $('scLast').className = 'sclast'; $('scText').value = '';
  $('scDone').hidden = !multi; $('scanner').hidden = false; $('scMsg').textContent = 'Starting the camera…';
  try {
    SC.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
    if ($('scanner').hidden) { SC.stream.getTracks().forEach(t => t.stop()); SC.stream = null; return; }   // closed while the camera was starting
    const v = $('scVideo'); v.srcObject = SC.stream; await v.play();
    $('scMsg').textContent = 'Point at the QR sticker or the serial-number barcode';
    await prepDetector();
    SC.timer = setInterval(readFrame, 220);
  } catch (e) {
    $('scMsg').textContent = 'The camera is not available here. Type the asset number or serial below.';
    $('scText').focus();
  }
}
async function prepDetector() {
  if (SC.detector || SC.jsqr) return;
  if ('BarcodeDetector' in window) {
    try {
      const have = await BarcodeDetector.getSupportedFormats();
      const want = ['qr_code', 'code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'data_matrix', 'itf', 'codabar'].filter(f => have.indexOf(f) !== -1);
      if (want.length) { SC.detector = new BarcodeDetector({ formats: want }); return; }
    } catch (e) {}
  }
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); }).catch(() => {});
  SC.jsqr = !!window.jsQR;
}
async function readFrame() {
  const v = $('scVideo');
  if (!v.videoWidth || $('scanner').hidden) return;
  try {
    let text = '';
    if (SC.detector) { const r = await SC.detector.detect(v); if (r && r[0]) text = r[0].rawValue; }
    else if (SC.jsqr) {
      const c = SC.cv || (SC.cv = document.createElement('canvas')); const w = 640, h = Math.round(640 * v.videoHeight / v.videoWidth);
      c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, w, h);
      const r = window.jsQR(x.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' }); if (r) text = r.data;
    }
    if (text) gotCode(text);
  } catch (e) {}
}
function gotCode(text) {
  text = String(text || '').trim();
  if (!text) return;
  if (text === SC.last && Date.now() - SC.lastAt < 2500) return;
  SC.last = text; SC.lastAt = Date.now();
  beep();
  const f = document.querySelector('.frame'); f.classList.add('hit'); setTimeout(() => f.classList.remove('hit'), 400);
  if (!SC.multi) { closeScanner(); handleCode(text); return; }
  const r = SC.onCode(text) || {};
  $('scLast').textContent = r.text || ''; $('scLast').className = 'sclast ' + (r.ok ? 'ok' : 'bad');
}
function handleCode(text) { if (SC.onCode) SC.onCode(text); }
function closeScanner() {
  clearInterval(SC.timer); SC.timer = null;
  if (SC.stream) { SC.stream.getTracks().forEach(t => t.stop()); SC.stream = null; }
  $('scVideo').srcObject = null; $('scanner').hidden = true;
  const after = SC.multi && SC.onClose; SC.onClose = null; if (after) after();
  if (SC.back && document.contains(SC.back)) SC.back.focus();
}
$('scClose').addEventListener('click', closeScanner);
$('scDone').addEventListener('click', closeScanner);
$('scForm').addEventListener('submit', e => { e.preventDefault(); const t = $('scText').value; $('scText').value = ''; SC.last = ''; gotCode(t); });
window.__scan = t => { SC.last = ''; gotCode(t); };   // used by the tests (a camera can't be pointed at anything there)

/* ---------- QR labels: a picture to save, or share straight to the Niimbot app ---------- */
const LABELS = [[40, 20], [50, 30], [70, 50]];
function qrCanvas(text, size) {
  const box = document.createElement('div');
  new QRCode(box, { text: text, width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
  return box.querySelector('canvas');
}
function labelCanvas(a, w, h) {
  const px = 12, W = w * px, H = h * px, pad = Math.round(H * 0.07);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  const q = H - pad * 2, url = scanUrl(a);
  x.imageSmoothingEnabled = false;
  x.drawImage(qrCanvas(url, q), pad, pad, q, q);
  const tx = pad * 2 + q, tw = W - tx - pad;
  x.fillStyle = '#000'; x.textBaseline = 'top';
  const fit = (t, size, weight) => {   // shrink to fit first (down to 65%), cut only if still too long
    let s = String(t || ''), z = size;
    const set = () => { x.font = weight + ' ' + Math.round(z) + 'px Arial, sans-serif'; };
    set(); while (z > size * 0.65 && x.measureText(s).width > tw) { z -= 1; set(); }
    while (s.length > 1 && x.measureText(s).width > tw) s = s.slice(0, -2) + '…';
    return s;
  };
  const big = Math.round(H * 0.17), small = Math.round(H * 0.11);
  const lines = [[h >= 30 ? S.b.config.company || 'Mareez' : 'Mareez IT', small, '400', '#444'], [a.assetNo, big, '700', '#000'], [[a.deviceName, a.model].filter(Boolean).join(' · '), small, '400', '#000']];
  if (h >= 30 && a.serialNo) lines.push(['S/N ' + a.serialNo, small, '400', '#000']);
  let y = Math.round((H - lines.reduce((n, l) => n + l[1] * 1.25, 0)) / 2);
  lines.forEach(l => { x.fillStyle = l[3]; x.fillText(fit(l[0], l[1], l[2]), tx, y); y += Math.round(l[1] * 1.25); });
  return c;
}
const scanUrl = a => (S.b.publicUrl || S.b.webAppUrl || '') + '?a=' + a.qrKey;
function labelSheet(a) {
  let size = store.get().labelSize || '50x30';
  const draw = () => {
    const [w, h] = size.split('x').map(Number);
    const prev = $('lbPrev'); prev.innerHTML = '';
    const c = labelCanvas(a, w, h); c.id = 'lbCanvas'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'QR label for ' + a.assetNo + ', ' + w + ' by ' + h + ' mm');
    prev.appendChild(c);
    document.querySelectorAll('#lbSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.s === size)));
  };
  sheet('QR label · ' + a.assetNo, '<div class="seg" id="lbSeg">' + LABELS.map(l => '<button type="button" data-s="' + l[0] + 'x' + l[1] + '">' + l[0] + ' × ' + l[1] + ' mm</button>').join('') + '</div>' +
    '<div class="label-prev" id="lbPrev"></div><p class="msg info" style="font-size:14px">Share it to the <b>Niimbot</b> app to print, or save the picture. Use the same size as the label roll.</p>' +
    '<div class="btns"><button type="button" class="btn pri" id="lbShare">Share</button><button type="button" class="btn" id="lbSave">Save picture</button></div>', body => {
    body.querySelector('#lbSeg').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; size = b.dataset.s; store.set({ labelSize: size }); draw(); });
    const file = () => new Promise(ok => $('lbCanvas').toBlob(b => ok(new File([b], a.assetNo + '-' + size + 'mm.png', { type: 'image/png' })), 'image/png'));
    body.querySelector('#lbShare').addEventListener('click', async () => {
      const f = await file();
      if (CAP) {   // inside the Android app: the share sheet, e.g. straight to the Niimbot app
        try {
          const data = $('lbCanvas').toDataURL('image/png').split(',')[1];
          const w = await nat('Filesystem', 'writeFile', { path: f.name, data: data, directory: 'CACHE' });
          await nat('Share', 'share', { title: a.assetNo, files: [w.uri], dialogTitle: 'Send the label to' }); return;
        } catch (e) { if (/cancel/i.test(String(e && e.message))) return; }
      }
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: a.assetNo }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      saveFile(f); toast('This phone can’t share pictures from here, so it was saved instead.');
    });
    body.querySelector('#lbSave').addEventListener('click', async () => {
      if (CAP) {   // the Android app saves into Documents
        try { const data = $('lbCanvas').toDataURL('image/png').split(',')[1]; await nat('Filesystem', 'writeFile', { path: 'Mareez IT/' + (await file()).name, data: data, directory: 'DOCUMENTS', recursive: true }); toast('Saved in Documents › Mareez IT'); return; }
        catch (e) { toast('Could not save here. Use Share instead.', true); return; }
      }
      saveFile(await file()); toast('Saved ' + a.assetNo + ' label');
    });
    draw();
  });
}
function saveFile(f) { const u = URL.createObjectURL(f), l = document.createElement('a'); l.href = u; l.download = f.name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); }

/* ---------- shared bits ---------- */
const isAdmin = () => S.b && S.b.user.role === 'Admin';
const can = k => isAdmin() || ((S.b && S.b.user.perms) || []).indexOf(k) !== -1;
const accList = s => String(s || '').split(/\s*(?:,|;|\+|&|\band\b|\n)\s*/i).map(x => x.trim()).filter(x => x && !/^(included|with|none|no|n\/a|-)$/i.test(x)).map(x => x.charAt(0).toUpperCase() + x.slice(1));
const brName = id => ((S.b.branches || []).find(b => b.id === id) || {}).name || '';
const empOf = id => (S.b.employees || []).find(e => e.id === id);
const catName = id => ((S.b.categories || []).find(c => c.id === id) || {}).name || '';
const holder = a => (a.employeeName ? a.employeeName : a.branchId ? brName(a.branchId) : (S.b.config.storeName || 'IT store'));
const overdue = a => a.status === 'Assigned' && /^\d{4}-\d{2}-\d{2}$/.test(a.handoverExpiry || '') && a.handoverExpiry < today();
function statusChip(a) {
  if (overdue(a)) return '<span class="chip c-bad">Overdue ' + daysBetween(a.handoverExpiry, today()) + 'd</span>';
  if (a.status === 'Assigned' && (a.receipt === 'Not received' || a.receipt === 'Partly received')) return '<span class="chip c-bad">' + esc(a.receipt) + '</span>';
  if (a.status === 'Assigned' && a.receipt === 'Pending') return '<span class="chip c-warn">Awaiting receipt</span>';
  return '<span class="chip ' + ({ 'In stock': 'c-ok', Assigned: 'c-ac', 'Under repair': 'c-warn', Lost: 'c-bad', Retired: 'c-none' }[a.status] || 'c-none') + '">' + esc(a.status) + '</span>';
}
function findAsset(text) {
  const t = String(text || '').trim(), all = S.b.assets || [];
  const m = /[?&]a=([A-Za-z0-9_-]+)/.exec(t);
  if (m) return all.find(a => a.qrKey === m[1]) || null;
  const k = t.toLowerCase();
  return all.find(a => a.assetNo.toLowerCase() === k) || all.find(a => a.serialNo && String(a.serialNo).toLowerCase() === k) || null;
}
function setBoot(d) { S.b = d; S.b.at = Date.now(); store.set({ boot: d }); }
async function refreshBoot(quiet) { try { setBoot(await api('bootstrap', null, quiet)); return true; } catch (e) { return false; } }

/* ---------- shell, tabs and routes ---------- */
function setHead(title, opt) {
  opt = opt || {};
  $('title').textContent = title; $('back').hidden = !opt.back; $('barAct').innerHTML = opt.act || '';
  document.title = title + ' · Mareez IT';
}
$('back').addEventListener('click', () => { if (history.length > 1) history.back(); else go(S.mode === 'emp' ? 'me' : 'home'); });
const go = p => { if (location.hash === '#/' + p) route(); else location.hash = '#/' + p; };
function tabs() {
  if (S.mode === 'emp') { $('tabs').hidden = true; return; }
  $('tabs').hidden = false;
  const cur = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'home';
  const sect = { device: 'devices', add: 'devices', edit: 'devices', hnd: 'handovers', history: 'more', requests: 'more', categories: 'more', handover: 'handovers' }[cur] || cur;
  const t = (k, label, icon, badge) => '<button type="button" class="tab" data-go="' + k + '"' + (sect === k ? ' aria-current="page"' : '') + '>' + ic(icon) + label + (badge ? '<span class="dot">' + badge + '</span>' : '') + '</button>';
  $('tabs').innerHTML = t('home', 'Home', 'home') + t('devices', 'Devices', 'dev') +
    '<button type="button" class="tab scan" id="tabScan" aria-label="Scan a device"><span class="disc">' + ic('scan') + '</span>Scan</button>' +
    (can('handovers.view') ? t('handovers', 'Handovers', 'hnd') : '') + t('more', 'More', 'more', S.b.requestsOpen || 0);
}
$('tabs').addEventListener('click', e => {
  if (e.target.closest('#tabScan')) { scanOne(); return; }
  const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go);
});
const ROUTES = {};
function route() {
  if (!S.mode) return;
  const [name, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  const arg = decodeURIComponent(rest.join('/'));
  const fn = ROUTES[name] || ROUTES[S.mode === 'emp' ? 'me' : 'home'];
  closeSheet();
  $('view').onclick = $('view').onchange = null;   // screen-only handlers (the accept screen) end with the screen
  S.nav = (S.nav || 0) + 1;
  window.scrollTo(0, 0);
  fn(arg);
  tabs();
  $('view').focus({ preventScroll: true });
}
window.addEventListener('hashchange', route);
$('view').addEventListener('click', e => {
  const o = e.target.closest('[data-open]'); if (o) { go('device/' + encodeURIComponent(o.dataset.open)); return; }
  const h = e.target.closest('[data-hnd]'); if (h) { go('hnd/' + encodeURIComponent(h.dataset.hnd)); return; }
  const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go);
});
$('barAct').addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go); });
function scanOne() {
  openScanner('Scan a device', text => {
    const a = findAsset(text);
    if (a) { go('device/' + encodeURIComponent(a.assetNo)); return; }
    if (/[?&]a=/.test(text)) { toast('That sticker is not in the system (it may be from before a reset).', true); return; }
    sheet('Not found', '<p class="msg warn">No device with asset no or serial <b>' + esc(text) + '</b>.</p>' +
      (can('devices.edit') ? '<button type="button" class="btn pri big" id="nfAdd">Add it as a new device</button>' : ''), b => {
      const x = b.querySelector('#nfAdd'); if (x) x.addEventListener('click', () => { S.newSerial = text; closeSheet(); go('add'); });
    });
  });
}

/* ---------- management: home ---------- */
ROUTES.home = () => {
  setHead('Mareez IT');
  const A = S.b.assets || [], t = today();
  const out = A.filter(a => a.status === 'Assigned');
  const n = {
    total: A.length, assigned: out.length, stock: A.filter(a => a.status === 'In stock').length, repair: A.filter(a => a.status === 'Under repair').length,
    overdue: out.filter(overdue).length, soon: out.filter(a => a.handoverExpiry && a.handoverExpiry >= t && daysBetween(t, a.handoverExpiry) <= 7).length,
    pending: out.filter(a => a.receipt === 'Pending').length, notrec: out.filter(a => a.receipt === 'Not received' || a.receipt === 'Partly received').length,
    missing: (S.b.missing || []).length, req: S.b.requestsOpen || 0,
  };
  const tile = (k, v, label, cls, to) => '<button type="button" class="tile ' + (v ? cls : '') + '" data-tile="' + k + '"' + (to ? ' data-to="' + to + '"' : '') + '><b>' + v + '</b><span>' + label + '</span></button>';
  const late = out.filter(overdue).sort((x, y) => (x.handoverExpiry < y.handoverExpiry ? -1 : 1)).slice(0, 6);
  $('view').innerHTML = '<p style="margin:2px 4px 12px;color:var(--mute)">Hi ' + esc((S.b.user.name || '').split(' ')[0]) + (S.b.user.branchId ? ' · ' + esc(brName(S.b.user.branchId)) : '') + '</p>' +
    '<div class="tiles">' + tile('all', n.total, 'Devices', 'ac') + tile('Assigned', n.assigned, 'With people', 'ac') + tile('In stock', n.stock, 'In IT store', '') + tile('Under repair', n.repair, 'Under repair', 'warn') +
    tile('overdue', n.overdue, 'Overdue', 'bad') + tile('soon', n.soon, 'Due in 7 days', 'warn') + tile('pending', n.pending, 'Awaiting receipt', 'warn') + tile('notrec', n.notrec, 'Not received', 'bad') +
    (can('handovers.view') ? tile('req', n.req, 'Requests waiting', 'warn', 'requests') : '') + '</div>' +
    '<div class="quick">' + '<button type="button" class="btn" id="qScan">' + ic('scan') + 'Scan</button>' +
    (can('handover') ? '<button type="button" class="btn" data-go="handover">' + ic('hnd') + 'Hand over</button>' : '') +
    (can('devices.edit') ? '<button type="button" class="btn" data-go="add">' + ic('add') + 'Add device</button>' : '') + '</div>' +
    (late.length ? '<h2 class="sec">Overdue</h2><div class="card list">' + late.map(a => devItem(a)).join('') + '</div>' : '');
  $('qScan').addEventListener('click', scanOne);
  $('view').querySelector('.tiles').addEventListener('click', e => {
    const b = e.target.closest('[data-tile]'); if (!b) return;
    if (b.dataset.to) { go(b.dataset.to); return; }
    S.df = b.dataset.tile; S.dq = ''; go('devices');
  });
  if (!S.b.at || Date.now() - S.b.at > 30000) refreshBoot(true).then(ok => { if (ok && location.hash.replace(/^#\/?/, '').split('/')[0] in { '': 1, home: 1 }) { ROUTES.home(); tabs(); } });
};
const devItem = (a, extra) => '<button type="button" class="item" data-open="' + esc(a.assetNo) + '"><div class="t"><span class="no">' + esc(a.assetNo) + '</span><b>' + esc([a.deviceName, a.model].filter(Boolean).join(' · ')) + '</b>' +
  '<small>' + esc(holder(a) + (a.status === 'Assigned' && a.handoverExpiry ? ' · due ' + fmtD(a.handoverExpiry) : '')) + '</small></div>' + (extra || statusChip(a)) + '</button>';

/* ---------- devices ---------- */
const DF = [['all', 'All'], ['In stock', 'In stock'], ['Assigned', 'With people'], ['overdue', 'Overdue'], ['soon', 'Due soon'], ['pending', 'Awaiting receipt'], ['notrec', 'Not received'], ['Under repair', 'Repair'], ['Lost', 'Lost'], ['Retired', 'Retired']];
ROUTES.devices = f => {
  if (f && DF.some(x => x[0] === f)) { S.df = f; S.dq = ''; history.replaceState(null, '', '#/devices'); }
  setHead('Devices', { act: can('devices.edit') ? '<button type="button" class="act" data-go="add">+ Add</button>' : '' });
  S.df = S.df || 'all';
  $('view').innerHTML = '<div class="search"><input type="search" id="dq" placeholder="Search name, asset no, serial, person" aria-label="Search devices" value="' + esc(S.dq || '') + '"></div>' +
    '<div class="filters" id="dfil">' + DF.map(f => '<button type="button" data-f="' + esc(f[0]) + '" aria-pressed="' + (S.df === f[0]) + '">' + esc(f[1]) + '</button>').join('') + '</div><div id="dlist"></div>';
  const draw = () => {
    const q = (S.dq || '').toLowerCase(), f = S.df, t = today();
    const list = (S.b.assets || []).filter(a => {
      if (f === 'overdue' && !overdue(a)) return false;
      if (f === 'soon' && !(a.status === 'Assigned' && a.handoverExpiry && a.handoverExpiry >= t && daysBetween(t, a.handoverExpiry) <= 7)) return false;
      if (f === 'pending' && !(a.status === 'Assigned' && a.receipt === 'Pending')) return false;
      if (f === 'notrec' && !(a.status === 'Assigned' && (a.receipt === 'Not received' || a.receipt === 'Partly received'))) return false;
      if (['In stock', 'Assigned', 'Under repair', 'Lost', 'Retired'].indexOf(f) !== -1 && a.status !== f) return false;
      return !q || [a.assetNo, a.deviceName, a.brand, a.model, a.serialNo, a.employeeName, brName(a.branchId), catName(a.categoryId)].join(' ').toLowerCase().indexOf(q) !== -1;
    });
    $('dlist').innerHTML = list.length ? '<p style="margin:0 4px 8px;font-size:13px;color:var(--mute)">' + list.length + ' device' + (list.length === 1 ? '' : 's') + (list.length > 150 ? ' · showing 150, search to narrow' : '') + '</p>' +
      '<div class="card list">' + list.slice(0, 150).map(a => devItem(a)).join('') + '</div>' : '<p class="empty">No devices match.</p>';
  };
  $('dq').addEventListener('input', () => { S.dq = $('dq').value; draw(); });
  $('dfil').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; S.df = b.dataset.f; document.querySelectorAll('#dfil button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
  draw();
};

/* ---------- one device ---------- */
ROUTES.device = no => {
  const a = (S.b.assets || []).find(x => x.assetNo === no);
  setHead(no || 'Device', { back: true });
  if (!a) { $('view').innerHTML = '<p class="empty">Device not found. It may have been deleted, or it is outside your branch.</p>'; return; }
  const kv = rows => '<dl class="kv">' + rows.filter(r => r[1]).map(r => '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>').join('') + '</dl>';
  const out = a.status === 'Assigned';
  $('view').innerHTML = (S.justAdded === a.assetNo ? '<p class="msg ok">Device added. Make its QR label now so it can be scanned.</p>' : '') +
    '<div class="dhead"><span class="tag">' + esc(a.assetNo) + '</span><h2>' + esc(a.deviceName) + '</h2><p>' + esc([catName(a.categoryId), a.brand, a.model].filter(Boolean).join(' · ')) + '</p></div>' +
    '<div id="dRep"></div>' +
    '<div class="btns" style="margin-bottom:12px"><button type="button" class="btn pri" id="dLabel">QR label</button>' +
    (can('handover') && a.status !== 'Lost' && a.status !== 'Retired' ? '<button type="button" class="btn" id="dHand">' + (out ? 'Transfer' : 'Hand over') + '</button>' : '') +
    (can('handover') && out ? '<button type="button" class="btn" id="dRet">Return</button>' : '') + '</div>' +
    '<h2 class="sec">Now</h2><div class="card">' + kv([['Status', a.status], ['With', out ? holder(a) : (S.b.config.storeName || 'IT store')], ['Branch', out && a.employeeName ? brName(a.branchId) : ''],
      ['Since', out ? fmtD(a.handoverDate) : ''], ['Return by', out ? (a.handoverExpiry ? fmtD(a.handoverExpiry) : 'No date') : ''], ['Receipt', out ? (a.receipt || 'Not asked') : ''], ['Handover', out ? a.hndNo : '']]) + '</div>' +
    '<h2 class="sec">Details</h2><div class="card">' + kv([['Serial no', a.serialNo], ['Condition', a.condition], ['Accessories', a.accessories], ['Purchase date', fmtD(a.purchaseDate)], ['Warranty until', fmtD(a.warrantyUntil)], ['Notes', a.notes]]) + '</div>' +
    '<div class="btns" style="margin-top:14px">' + (can('devices.edit') ? '<button type="button" class="btn" data-go="edit/' + esc(encodeURIComponent(a.assetNo)) + '">Edit</button>' : '') +
    '<button type="button" class="btn" id="dHist">History</button></div>';
  if (S.justAdded === a.assetNo) { S.justAdded = ''; setTimeout(() => labelSheet(a), 150); }
  $('dLabel').addEventListener('click', () => labelSheet(a));
  if ($('dHand')) $('dHand').addEventListener('click', () => { if (S.ho.nos.indexOf(a.assetNo) === -1) S.ho.nos.push(a.assetNo); go('handover'); });
  if ($('dRet')) $('dRet').addEventListener('click', () => returnSheet([a.assetNo]));
  $('dHist').addEventListener('click', () => historySheet(a));
  const seq = S.nav;
  api('getAsset', { assetNo: a.assetNo }, true).then(d => {
    if (seq !== S.nav || !d.reports || !d.reports.length) return;
    $('dRep').innerHTML = '<div class="msg warn"><b>Reported from QR scan:</b> ' + d.reports.map(r => esc(r.kind + ' · ' + r.reason + ' (' + r.holder + (r.items ? ', ' + r.items : '') + ', ' + fmtT(r.createdAt) + ')')).join('<br>') + '</div>';
  }).catch(() => {});
};
async function historySheet(a) {
  sheet('History · ' + a.assetNo, '<p class="empty">Loading…</p>');
  let h; try { h = await api('assetHistory', { assetNo: a.assetNo }); } catch (e) { $('shBody').innerHTML = '<p class="msg bad">' + esc(e.message) + '</p>'; return; }
  $('shBody').innerHTML = '<h2 class="sec" style="margin-top:0">Handovers</h2><div class="card"><ul class="feed">' + (h.handovers.length ? h.handovers.map(x => '<li><b>' + esc(x.type) + '</b> → ' + esc([x.toBranch, x.toEmployee].filter(Boolean).join(' / ')) +
    '<small>' + esc([fmtD(x.handoverDate), x.hndNo, x.handoverExpiry ? 'return by ' + fmtD(x.handoverExpiry) : '', x.receipt].filter(Boolean).join(' · ')) + '</small></li>').join('') : '<li>Never handed over.</li>') + '</ul></div>' +
    (h.log ? '<h2 class="sec">Activity</h2><div class="card"><ul class="feed">' + h.log.slice(0, 60).map(x => '<li><b>' + esc(x.action) + '</b> ' + esc(x.details) + '<small>' + esc(fmtT(x.timestamp) + ' · ' + x.user) + '</small></li>').join('') + '</ul></div>' : '');
}

/* ---------- add / edit a device ---------- */
const FIELDS = ['categoryId', 'deviceName', 'brand', 'model', 'serialNo', 'condition', 'status', 'accessories', 'origin', 'purchaseDate', 'warrantyUntil', 'notes'];
function deviceForm(a) {
  const edit = !!a; a = a || { condition: 'Good' };
  setHead(edit ? 'Edit ' + a.assetNo : 'Add device', { back: true });
  const cats = (S.b.categories || []).filter(c => c.active === 'Yes' || c.id === a.categoryId);
  $('view').innerHTML = '<form id="dForm" novalidate><div class="card pad">' +
    fld('Category', '<select name="categoryId"><option value="">Choose…</option>' + opt(cats.map(c => [c.id, c.name]), a.categoryId) + '</select>') +
    fld('Device name', '<input name="deviceName" value="' + esc(a.deviceName) + '" placeholder="e.g. iPad, Laptop, Router" list="dnames"><datalist id="dnames">' + [...new Set((S.b.assets || []).map(x => x.deviceName))].slice(0, 60).map(x => '<option value="' + esc(x) + '">').join('') + '</datalist>') +
    fld('Brand', '<input name="brand" value="' + esc(a.brand) + '" list="brands"><datalist id="brands">' + (S.b.config.brands || []).map(x => '<option value="' + esc(x) + '">').join('') + '</datalist>') +
    fld('Model', '<input name="model" value="' + esc(a.model) + '">') +
    fld('Serial no', '<span class="row"><input name="serialNo" id="fSerial" value="' + esc(edit ? a.serialNo : (S.newSerial || '')) + '" autocapitalize="characters"><button type="button" class="btn" id="fScan">Scan</button></span>') +
    fld('Condition', '<select name="condition">' + opt(S.b.config.conditions || [], a.condition) + '</select>') +
    (edit && a.status !== 'Assigned' ? fld('Status', '<select name="status">' + opt(['In stock', 'Under repair', 'Lost', 'Retired'], a.status) + '</select>') : '') +
    fld('Accessories', '<input name="accessories" value="' + esc(a.accessories) + '" placeholder="e.g. Charger, Cable">', 'comma separated') +
    fld('Purchase date', '<input type="date" name="purchaseDate" value="' + esc(a.purchaseDate) + '">') +
    fld('Warranty until', '<input type="date" name="warrantyUntil" value="' + esc(a.warrantyUntil) + '">') +
    fld('Notes', '<textarea name="notes">' + esc(a.notes) + '</textarea>') +
    '<p class="err" id="fErr" role="alert" hidden></p><button class="btn pri big" type="submit" id="fSave">' + (edit ? 'Save changes' : 'Add device') + '</button></div></form>';
  S.newSerial = '';
  $('fScan').addEventListener('click', () => openScanner('Scan the serial number', t => {
    if (/[?&]a=/.test(t)) { toast('That is an asset QR sticker, not the serial-number barcode.', true); return; }
    $('fSerial').value = t; toast('Serial filled in: ' + t);
  }));
  $('dForm').addEventListener('submit', async e => {
    e.preventDefault();
    const v = {}; new FormData($('dForm')).forEach((x, k) => { v[k] = String(x).trim(); });
    const err = m => { $('fErr').textContent = m; $('fErr').hidden = false; $('fErr').scrollIntoView({ block: 'center' }); };
    if (!v.categoryId) return err('Choose a category.');
    if (!v.deviceName) return err('Type the device name.');
    const p = {}; FIELDS.forEach(k => { p[k] = v[k] !== undefined ? v[k] : (edit ? a[k] || '' : ''); });
    if (edit) p.assetNo = a.assetNo;
    const done = busyBtn($('fSave'), 'Saving…');
    try {
      const r = await api('saveAsset', p);
      if (!edit) { S.justAdded = r.asset.assetNo; history.replaceState(null, '', '#/device/' + encodeURIComponent(r.asset.assetNo)); route(); }
      else { toast(r.changed ? 'Saved' : 'Nothing changed'); history.back(); }
    } catch (x) { err(x.message); } finally { done(); }
  });
}
ROUTES.add = () => { if (!can('devices.edit')) { go('home'); return; } deviceForm(null); };
ROUTES.edit = no => { const a = (S.b.assets || []).find(x => x.assetNo === no); if (!a || !can('devices.edit')) { go('devices'); return; } deviceForm(a); };

/* ---------- quick handover: scan, scan, scan, pick the person, send ---------- */
function hoAdd(text) {
  const a = findAsset(text);
  if (!a) return { ok: false, text: 'Not found: ' + text };
  if (a.status === 'Lost' || a.status === 'Retired') return { ok: false, text: a.assetNo + ' is marked ' + a.status };
  if (S.ho.nos.indexOf(a.assetNo) !== -1) return { ok: false, text: a.assetNo + ' is already in the list' };
  S.ho.nos.push(a.assetNo);
  return { ok: true, text: '✓ ' + a.assetNo + ' ' + a.deviceName + ' · ' + S.ho.nos.length + ' in the list' };
}
ROUTES.handover = () => {
  if (!can('handover')) { go('home'); return; }
  setHead('Hand over', { back: true });
  const fixed = !isAdmin() && S.b.user.branchId;
  const emps = (S.b.employees || []).filter(e => e.active === 'Yes' && (!fixed || e.branchId === S.b.user.branchId));
  const draw = () => {
    const list = S.ho.nos.map(no => (S.b.assets || []).find(a => a.assetNo === no)).filter(Boolean);
    const e = S.ho.emp ? empOf(S.ho.emp) : null;
    if (e && e.branchId) S.ho.branchId = e.branchId;
    if (fixed) S.ho.branchId = S.b.user.branchId;
    $('view').innerHTML = '<h2 class="sec">1. Devices</h2><div class="picked">' + (list.length ? list.map(a => '<div class="pick"><div class="t"><b>' + esc(a.assetNo + ' · ' + a.deviceName) + '</b><small>' +
      esc(a.status === 'Assigned' ? 'Now with ' + holder(a) + ' (transfer)' : a.status) + '</small></div><button type="button" class="x" data-rm="' + esc(a.assetNo) + '" aria-label="Remove ' + esc(a.assetNo) + '">✕</button></div>').join('') :
      '<p class="empty" style="background:#fff;border-radius:12px">No devices yet. Scan their QR stickers.</p>') + '</div>' +
      '<button type="button" class="btn pri big" id="hoScan">' + ic('scan', ' width="22" height="22"') + (list.length ? 'Scan more' : 'Scan devices') + '</button>' +
      '<h2 class="sec">2. To</h2>' + (e ? '<div class="who"><div class="t"><b>' + esc(e.name) + '</b><small>' + esc([e.empNo ? 'Emp ' + e.empNo : '', e.position, brName(e.branchId), e.iqamaNo ? 'Iqama ending ' + String(e.iqamaNo).replace(/\D/g, '').slice(-4) : ''].filter(Boolean).join(' · ')) + '</small></div><button type="button" class="btn" id="hoChange">Change</button></div>' :
        fld('Employee', '<input type="search" id="hoFind" placeholder="Name, employee no, Iqama or mobile" autocomplete="off">') + '<div class="empres" id="hoRes" hidden></div>') +
      (!fixed && (!e || !e.branchId) ? fld(e ? 'Branch' : 'Or give it to a branch', '<select id="hoBr"><option value="">Choose…</option>' + opt((S.b.branches || []).filter(b => b.active === 'Yes').map(b => [b.id, b.name]), S.ho.branchId) + '</select>') : '') +
      '<h2 class="sec">3. Details</h2><div class="card pad">' + fld('Return by', '<input type="date" id="hoDate" min="' + today() + '" value="' + esc(S.ho.date || '') + '">', 'optional') +
      fld('Note', '<input id="hoNote" value="' + esc(S.ho.note || '') + '">', 'optional') +
      '<label class="agree" style="font-weight:500"><input type="checkbox" id="hoMail"' + (S.ho.mail === false ? '' : ' checked') + '> Email them the handover (they confirm in the email or the app)</label>' +
      '<p class="err" id="hoErr" role="alert" hidden></p><button type="button" class="btn pri big" id="hoSend"' + (list.length ? '' : ' disabled') + '>Hand over ' + (list.length || '') + ' device' + (list.length === 1 ? '' : 's') + '</button></div>';
    $('hoScan').addEventListener('click', () => { SC.onClose = draw; openScanner('Scan devices to hand over', hoAdd, true); });
    $('view').querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { S.ho.nos = S.ho.nos.filter(x => x !== b.dataset.rm); draw(); }));
    if ($('hoChange')) $('hoChange').addEventListener('click', () => { S.ho.emp = null; draw(); $('hoFind').focus(); });
    if ($('hoBr')) $('hoBr').addEventListener('change', () => { S.ho.branchId = $('hoBr').value; });
    const keep = () => { S.ho.date = $('hoDate').value; S.ho.note = $('hoNote').value; S.ho.mail = $('hoMail').checked; };
    ['hoDate', 'hoNote', 'hoMail'].forEach(id => $(id).addEventListener('change', keep));
    if ($('hoFind')) {
      $('hoFind').addEventListener('input', () => {
        const q = $('hoFind').value.trim().toLowerCase(), qd = q.replace(/\D/g, '').replace(/^(966|0)/, '');
        const hit = q.length < 2 ? [] : emps.filter(x => [x.name, x.empNo, x.position].join(' ').toLowerCase().indexOf(q) !== -1 || (qd.length >= 4 && (String(x.iqamaNo || '').replace(/\D/g, '').indexOf(qd) !== -1 || String(x.phone || '').replace(/\D/g, '').indexOf(qd) !== -1))).slice(0, 8);
        $('hoRes').hidden = !hit.length;
        $('hoRes').innerHTML = hit.map(x => '<button type="button" data-emp="' + esc(x.id) + '">' + esc(x.name) + '<small>' + esc([x.empNo ? 'Emp ' + x.empNo : '', x.position, brName(x.branchId)].filter(Boolean).join(' · ')) + '</small></button>').join('');
      });
      $('hoRes').addEventListener('click', ev => { const b = ev.target.closest('[data-emp]'); if (!b) return; keep(); S.ho.emp = b.dataset.emp; draw(); });
    }
    $('hoSend').addEventListener('click', async () => {
      keep();
      const err = m => { $('hoErr').textContent = m; $('hoErr').hidden = false; };
      const br = S.ho.branchId || ($('hoBr') && $('hoBr').value) || '';
      if (!S.ho.nos.length) return err('Scan at least one device.');
      if (!br) return err('Choose the employee or the branch.');
      const done = busyBtn($('hoSend'), 'Sending…');
      try {
        const r = await api('handover', { assetNos: S.ho.nos.slice(), toBranchId: br, toEmployeeId: S.ho.emp || '', handoverExpiry: S.ho.date || '', notes: S.ho.note || '', notify: S.ho.mail !== false });
        const to = S.ho.emp ? empOf(S.ho.emp).name : brName(br), n = S.ho.nos.length;
        S.ho = { nos: [], emp: null, branchId: '' };
        $('view').innerHTML = '<div class="card pad" style="text-align:center"><p style="font-size:44px;margin:4px 0">✓</p><h2 style="margin:0 0 6px">Handed over</h2><p style="color:var(--mute);margin:0 0 16px">' +
          esc(n + ' device' + (n === 1 ? '' : 's') + ' to ' + to + (r.hndNo ? ' · ' + r.hndNo : '')) + esc(mailText(r)) + '</p>' +
          (r.hndNo ? '<button type="button" class="btn big" data-hnd="' + esc(r.hndNo) + '">Open ' + esc(r.hndNo) + '</button><div style="height:10px"></div>' : '') +
          '<button type="button" class="btn pri big" data-go="handover">New handover</button></div>';
      } catch (x) { err(x.message); done(); }
    });
  };
  draw();
};

/* ---------- returns ---------- */
function returnSheet(nos, after) {
  const list = nos.map(no => (S.b.assets || []).find(a => a.assetNo === no)).filter(Boolean);
  sheet('Return to IT', list.map(a => '<div class="acc-item" data-no="' + esc(a.assetNo) + '"><div class="top"><div class="t"><b>' + esc(a.assetNo + ' · ' + a.deviceName) + '</b><small>From ' + esc(holder(a)) + '</small></div></div>' +
    fld('Condition', '<select class="rcond">' + opt(S.b.config.conditions || [], a.condition || 'Good') + '</select>') +
    (accList(a.accessories).length ? '<div style="font-size:14px;font-weight:600">Came back with <small style="font-weight:400;color:var(--mute)">(untick what is missing)</small></div><div class="acc">' + accList(a.accessories).map(x => '<label><input type="checkbox" class="racc" value="' + esc(x) + '" checked> ' + esc(x) + '</label>').join('') + '</div>' : '') + '</div>').join('') +
    fld('Note', '<input id="rNote">', 'optional') + '<label class="agree" style="font-weight:500"><input type="checkbox" id="rMail" checked> Email the person</label>' +
    '<p class="err" id="rErr" role="alert" hidden></p><button type="button" class="btn pri big" id="rGo">Return ' + list.length + ' device' + (list.length === 1 ? '' : 's') + '</button>', b => {
    b.querySelector('#rGo').addEventListener('click', async ev => {
      const items = Array.from(b.querySelectorAll('.acc-item')).map(x => ({ assetNo: x.dataset.no, condition: x.querySelector('.rcond').value,
        missing: Array.from(x.querySelectorAll('.racc')).filter(c => !c.checked).map(c => c.value).join(', ') }));
      const done = busyBtn(ev.target, 'Returning…');
      try {
        const r = await api('returnAsset', { items: items, notes: $('rNote').value, notify: $('rMail').checked });
        closeSheet(); toast('Returned ' + items.map(i => i.assetNo).join(', ') + mailText(r));
        if (after) after(); else route();
      } catch (x) { $('rErr').textContent = x.message; $('rErr').hidden = false; done(); }
    });
  });
}

/* ---------- handovers ---------- */
async function hndList(open) {
  setHead(open ? 'Handovers' : 'Handover history', { back: !open, act: open && can('handover') ? '<button type="button" class="act" data-go="handover">+ New</button>' : '' });
  $('view').innerHTML = '<div class="search"><input type="search" id="hq" placeholder="Search person, HND no, asset no" aria-label="Search handovers" value="' + esc(S.hq || '') + '"></div><div id="hlist"><p class="empty">Loading…</p></div>';
  const seq = S.nav;
  let rows;
  try { rows = S.kept.hnd || (S.kept.hnd = await api('listHnd', {})); } catch (e) { $('hlist').innerHTML = '<p class="msg bad">' + esc(e.message) + '</p>'; return; }
  if (seq !== S.nav) return;
  const draw = () => {
    const q = (S.hq || '').toLowerCase();
    const list = rows.filter(h => (open ? h.out > 0 || h.missingOpen > 0 : h.out === 0 && !h.missingOpen) && (!q || [h.hndNo, h.toEmployee, h.toBranch, h.assetNos].join(' ').toLowerCase().indexOf(q) !== -1));
    $('hlist').innerHTML = list.length ? '<div class="card list">' + list.slice(0, 150).map(h => '<button type="button" class="item" data-hnd="' + esc(h.hndNo) + '"><div class="t"><span class="no">' + esc(h.hndNo) + '</span><b>' + esc(h.toEmployee || h.toBranch) + '</b><small>' +
      esc([fmtD(h.date), (open ? h.out : h.total) + ' device' + ((open ? h.out : h.total) === 1 ? '' : 's'), h.nextExpiry && open ? 'due ' + fmtD(h.nextExpiry) : '', !open && h.closedAt ? 'finished ' + fmtD(h.closedAt) : ''].filter(Boolean).join(' · ')) + '</small></div>' +
      (open ? (h.expired ? '<span class="chip c-bad">Overdue</span>' : h.notReceived + h.partial ? '<span class="chip c-bad">Not received</span>' : h.pending ? '<span class="chip c-warn">Awaiting</span>' : h.missingOpen ? '<span class="chip c-warn">Items missing</span>' : '<span class="chip c-ok">Received</span>') : '<span class="chip c-none">' + esc(h.status) + '</span>') + '</button>').join('') + '</div>' : '<p class="empty">' + (open ? 'No open handovers.' : 'No finished handovers yet.') + '</p>';
  };
  $('hq').addEventListener('input', () => { S.hq = $('hq').value; draw(); });
  draw();
}
ROUTES.handovers = () => hndList(true);
ROUTES.history = () => hndList(false);
ROUTES.hnd = async no => {
  setHead(no, { back: true });
  $('view').innerHTML = '<p class="empty">Loading…</p>';
  const seq = S.nav;
  let h; try { h = await api('getHnd', { hndNo: no }); } catch (e) { $('view').innerHTML = '<p class="msg bad">' + esc(e.message) + '</p>'; return; }
  if (seq !== S.nav) return;
  const open = h.items.filter(i => i.open), act = can('handover');
  const rc = i => (!i.open ? '<span class="chip c-none">' + esc((i.closedNote || 'Closed').split(' ·')[0]) + '</span>' : i.receipt === 'Confirmed' ? '<span class="chip c-ok">Received' + (i.scanned ? ' · scanned' : '') + '</span>' :
    i.receipt === 'Not received' || i.receipt === 'Partly received' ? '<span class="chip c-bad">' + esc(i.receipt) + '</span>' : i.receipt === 'Pending' ? '<span class="chip c-warn">Awaiting</span>' : '<span class="chip c-none">Not asked</span>');
  $('view').innerHTML = '<div class="dhead"><span class="tag">' + esc(h.hndNo) + '</span><h2>' + esc(h.toEmployee || h.toBranch) + '</h2><p>' + esc([h.toEmployee ? h.toBranch : '', h.position, fmtD(h.date), h.status].filter(Boolean).join(' · ')) + '</p></div>' +
    (h.missingText ? '<p class="msg warn">Missing items: ' + esc(h.missingText) + '</p>' : '') +
    '<h2 class="sec">Devices</h2><div class="card list" id="hItems">' + h.items.map(i => '<label class="item"' + (i.open && act ? '' : ' style="cursor:default"') + '>' + (i.open && act ? '<input type="checkbox" value="' + esc(i.assetNo) + '" aria-label="Select ' + esc(i.assetNo) + '">' : '') +
      '<div class="t"><span class="no">' + esc(i.assetNo) + '</span><b>' + esc([i.deviceName, i.model].filter(Boolean).join(' · ')) + '</b><small>' + esc([i.serialNo ? 'S/N ' + i.serialNo : '', i.open && i.expiry ? 'due ' + fmtD(i.expiry) : '', i.missing ? 'missing: ' + i.missing : ''].filter(Boolean).join(' · ')) + '</small></div>' + rc(i) + '</label>').join('') + '</div>' +
    (act && open.length ? '<p style="margin:10px 4px;font-size:13px;color:var(--mute)">Tick devices, then:</p><div class="btns"><button type="button" class="btn" id="hRet" disabled>Return</button><button type="button" class="btn" id="hExt" disabled>Extend</button>' +
      '<button type="button" class="btn" id="hTr" disabled>Transfer</button>' + (open.some(i => i.receipt !== 'Confirmed') ? '<button type="button" class="btn" id="hMark" disabled>Mark received</button>' : '') + '</div>' : '');
  if (!act || !open.length) return;
  const sel = () => Array.from(document.querySelectorAll('#hItems input:checked')).map(x => x.value);
  $('hItems').addEventListener('change', () => { const n = sel().length; ['hRet', 'hExt', 'hTr', 'hMark'].forEach(id => { if ($(id)) $(id).disabled = !n; }); });
  const reload = () => { S.kept = {}; refreshBoot(true); ROUTES.hnd(no); };
  $('hRet').addEventListener('click', () => returnSheet(sel(), reload));
  $('hTr').addEventListener('click', () => { sel().forEach(x => { if (S.ho.nos.indexOf(x) === -1) S.ho.nos.push(x); }); go('handover'); });
  $('hExt').addEventListener('click', () => {
    const nos = sel();
    sheet('Extend ' + nos.length + ' device' + (nos.length === 1 ? '' : 's'), fld('New return date', '<input type="date" id="xDate" min="' + today() + '">') +
      '<label class="agree" style="font-weight:500"><input type="checkbox" id="xMail" checked> Email ' + esc(h.toEmployee || h.toBranch) + '</label><p class="err" id="xErr" hidden></p><button type="button" class="btn pri big" id="xGo">Extend</button>', b => {
      b.querySelector('#xGo').addEventListener('click', async ev => {
        if (!$('xDate').value) { $('xErr').textContent = 'Choose the new date.'; $('xErr').hidden = false; return; }
        const done = busyBtn(ev.target, 'Saving…');
        try { const r = await api('handover', { assetNos: nos, toBranchId: h.toBranchId, toEmployeeId: h.toEmployeeId || '', handoverExpiry: $('xDate').value, notify: $('xMail').checked }); closeSheet(); toast('Extended to ' + fmtD($('xDate') ? $('xDate').value : '') + mailText(r)); reload(); }
        catch (x) { $('xErr').textContent = x.message; $('xErr').hidden = false; done(); }
      });
    });
  });
  if ($('hMark')) $('hMark').addEventListener('click', () => {
    const nos = sel();
    sheet('Mark as received', '<p style="margin-top:0">Use this when ' + esc(h.toEmployee || h.toBranch) + ' confirmed another way, for example by signing the sheet.</p>' + fld('Note', '<input id="mNote">', 'optional') +
      '<p class="err" id="mErr" hidden></p><button type="button" class="btn pri big" id="mGo">Mark ' + nos.length + ' as received</button>', b => {
      b.querySelector('#mGo').addEventListener('click', async ev => {
        const done = busyBtn(ev.target, 'Saving…');
        try { await api('markReceived', { hndNo: h.hndNo, assetNos: nos, note: $('mNote').value }); closeSheet(); toast('Marked as received'); reload(); }
        catch (x) { $('mErr').textContent = x.message; $('mErr').hidden = false; done(); }
      });
    });
  });
};

/* ---------- requests ---------- */
ROUTES.requests = async () => {
  setHead('Requests', { back: true });
  $('view').innerHTML = '<div class="filters" id="rfil"><button type="button" data-f="open" aria-pressed="' + (S.rf !== 'all') + '">Waiting</button><button type="button" data-f="all" aria-pressed="' + (S.rf === 'all') + '">All</button></div><div id="rlist"><p class="empty">Loading…</p></div>';
  const seq = S.nav;
  let rows; try { rows = await api('listRequests', {}); } catch (e) { $('rlist').innerHTML = '<p class="msg bad">' + esc(e.message) + '</p>'; return; }
  if (seq !== S.nav) return;
  const act = can('handover');
  const draw = () => {
    const list = rows.filter(r => S.rf === 'all' || r.status === 'Pending' || r.status === 'Open');
    $('rlist').innerHTML = list.length ? list.map(r => {
      const what = r.type === 'Extension' ? 'More time until ' + fmtD(r.wantedDate) : r.type === 'Scan' ? 'QR scan: ' + r.kind : r.kind + (r.items ? ': ' + r.items : '');
      const btns = !act ? '' : r.type === 'Extension' && r.status === 'Pending' ? '<div class="btns" style="margin-top:10px"><button type="button" class="btn pri" data-ok="' + esc(r.id) + '">Approve</button><button type="button" class="btn" data-no="' + esc(r.id) + '">Decline</button></div>' :
        r.type === 'Scan' && r.status === 'Open' ? '<div class="btns" style="margin-top:10px"><button type="button" class="btn pri" data-close="' + esc(r.id) + '">Close</button></div>' :
        r.type === 'Problem' && r.status === 'Open' ? '<p style="font-size:13.5px;color:var(--mute);margin:10px 0 0">Decide on problem reports on the website (Requests → Decide).</p>' : '';
      return '<div class="card pad" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:8px"><b>' + esc(what) + '</b><span class="chip ' + (r.status === 'Pending' || r.status === 'Open' ? 'c-warn' : r.status === 'Declined' ? 'c-bad' : 'c-ok') + '">' + esc(r.status) + '</span></div>' +
        '<p style="margin:6px 0 0;font-size:14.5px">' + esc(r.holder + ' · ' + r.assetNos) + '</p>' + (r.reason ? '<p style="margin:4px 0 0;font-size:14px;color:var(--mute)">' + esc(r.reason) + '</p>' : '') +
        (r.type === 'Scan' && r.items ? '<p style="margin:4px 0 0;font-size:14px">Phone: <a href="tel:' + esc(r.items) + '">' + esc(r.items) + '</a></p>' : '') +
        (r.choice ? '<p style="margin:4px 0 0;font-size:14px;color:var(--mute)">Will: ' + esc(r.choice) + '</p>' : '') + (r.decisionNote ? '<p style="margin:4px 0 0;font-size:14px">IT: ' + esc(r.decisionNote) + '</p>' : '') +
        '<p style="margin:6px 0 0;font-size:12.5px;color:var(--mute)">' + esc(r.id + ' · ' + fmtT(r.createdAt)) + '</p>' + btns + '</div>';
    }).join('') : '<p class="empty">Nothing waiting.</p>';
  };
  const decide = (id, decision, title, html, getter) => sheet(title, html + '<p class="err" id="qErr" hidden></p><button type="button" class="btn pri big" id="qGo">' + esc(title) + '</button>', b => {
    b.querySelector('#qGo').addEventListener('click', async ev => {
      const done = busyBtn(ev.target, 'Saving…');
      try { const r = await api('decideRequest', Object.assign({ id: id, decision: decision, notify: true }, getter())); closeSheet(); toast(id + ' ' + (decision === 'close' ? 'closed' : r.status.toLowerCase()) + mailText(r)); refreshBoot(true).then(tabs); ROUTES.requests(); }
      catch (x) { $('qErr').textContent = x.message; $('qErr').hidden = false; done(); }
    });
  });
  $('rlist').addEventListener('click', e => {
    const ok = e.target.closest('[data-ok]'), no = e.target.closest('[data-no]'), cl = e.target.closest('[data-close]');
    if (ok) { const r = rows.find(x => x.id === ok.dataset.ok); decide(r.id, 'approve', 'Approve', fld('New return date', '<input type="date" id="qDate" value="' + esc(r.wantedDate) + '" min="' + today() + '">') + fld('Note', '<input id="qNote">', 'optional'), () => ({ date: $('qDate').value, note: $('qNote').value })); }
    if (no) decide(no.dataset.no, 'decline', 'Decline', fld('Reason (sent to them)', '<textarea id="qNote"></textarea>'), () => ({ note: $('qNote').value }));
    if (cl) decide(cl.dataset.close, 'close', 'Close report', fld('What was done', '<input id="qNote">', 'optional'), () => ({ note: $('qNote').value }));
  });
  $('rfil').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; S.rf = b.dataset.f; document.querySelectorAll('#rfil button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
  draw();
};

/* ---------- categories ---------- */
ROUTES.categories = () => {
  const ed = can('masters.edit');
  setHead('Categories', { back: true, act: ed ? '<button type="button" class="act" id="cAdd">+ Add</button>' : '' });
  const count = id => (S.b.assets || []).filter(a => a.categoryId === id).length;
  $('view').innerHTML = '<div class="card list" id="clist">' + (S.b.categories || []).map(c => '<button type="button" class="item" data-cat="' + esc(c.id) + '"><div class="t"><b>' + esc(c.name) + '</b><small>' + esc('Code ' + c.code + ' · ' + count(c.id) + ' device' + (count(c.id) === 1 ? '' : 's')) + '</small></div>' +
    (c.active === 'Yes' ? '' : '<span class="chip c-none">Off</span>') + (ed ? CHEV : '') + '</button>').join('') + '</div>' + (ed ? '' : '<p style="font-size:13px;color:var(--mute);margin:10px 4px">Only admins can change categories.</p>');
  const form = c => sheet(c ? 'Edit category' : 'New category', fld('Name', '<input id="kName" value="' + esc(c ? c.name : '') + '">') + fld('Code', '<input id="kCode" maxlength="5" value="' + esc(c ? c.code : '') + '" autocapitalize="characters">', 'used in asset numbers, e.g. TAB') +
    '<label class="agree" style="font-weight:500"><input type="checkbox" id="kOn"' + (!c || c.active === 'Yes' ? ' checked' : '') + '> In use</label><p class="err" id="kErr" hidden></p><button type="button" class="btn pri big" id="kGo">Save</button>', b => {
    b.querySelector('#kGo').addEventListener('click', async ev => {
      const done = busyBtn(ev.target, 'Saving…');
      try { await api('saveCategory', { id: c ? c.id : '', name: $('kName').value, code: $('kCode').value, active: $('kOn').checked ? 'Yes' : 'No' }); closeSheet(); toast('Saved'); ROUTES.categories(); }
      catch (x) { $('kErr').textContent = x.message; $('kErr').hidden = false; done(); }
    });
  });
  if (ed) {
    $('cAdd').addEventListener('click', () => form(null));
    $('clist').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (b) form((S.b.categories || []).find(c => c.id === b.dataset.cat)); });
  }
};

/* ---------- more ---------- */
ROUTES.more = () => {
  setHead('More');
  const u = S.b.user, row = (k, icon, label, extra) => '<button type="button" class="item" ' + k + '>' + ic(icon) + '<div class="t"><b>' + esc(label) + '</b></div>' + (extra || '') + CHEV + '</button>';
  $('view').innerHTML = '<div class="card pad" style="margin-bottom:12px"><b style="font-size:17px">' + esc(u.name) + '</b><p style="margin:2px 0 0;color:var(--mute)">' + esc(u.role + (u.branchId ? ' · ' + brName(u.branchId) : '')) + '</p></div>' +
    '<div class="card list more">' + (can('handovers.view') ? row('data-go="requests"', 'req', 'Requests', S.b.requestsOpen ? '<span class="chip c-warn">' + S.b.requestsOpen + ' waiting</span>' : '') + row('data-go="history"', 'hist', 'Handover history') : '') +
    row('data-go="categories"', 'cat', 'Categories') + row('id="moWeb"', 'web', 'Open the website') +
    (CAP && bioOn('mgmt') ? row('id="moBio"', 'pin', 'Turn off fingerprint sign-in') : '') +
    (S.upd ? row('id="moUpd"', 'add', 'Update the app to ' + S.upd.version) : '') +
    row('id="moOut"', 'out', 'Sign out') + '</div>' + (CAP ? '<p id="appVer" style="text-align:center;font-size:12.5px;color:var(--mute)"></p>' : '');
  $('moOut').addEventListener('click', signOut);
  $('moWeb').addEventListener('click', () => openLink(S.b.publicUrl || S.b.webAppUrl));
  if ($('moBio')) $('moBio').addEventListener('click', () => { bioForget('mgmt'); toast('Fingerprint sign-in is off'); ROUTES.more(); });
  if ($('moUpd')) $('moUpd').addEventListener('click', () => openLink(new URL(S.upd.apk, location.href).href));
  if (CAP) nat('App', 'getInfo').then(i => { if ($('appVer')) $('appVer').textContent = 'App version ' + i.version + ' (' + i.build + ')'; }).catch(() => {});
};

/* ---------- employee side ---------- */
async function empLoad(quiet) {
  const d = await emp('data', {}, quiet);
  S.emp = d; store.set({ empData: d });
  return d;
}
ROUTES.me = () => {
  const D = S.emp;
  setHead('My devices', { act: '<button type="button" class="act" id="meMenu">Account</button>' });
  if (!D) { $('view').innerHTML = '<p class="empty">Loading…</p>'; return; }
  const d = D.d, sel = S.esel || (S.esel = new Set());
  const due = x => x.left === null ? '<span class="chip c-none">No return date</span>' : x.left < 0 ? '<span class="chip c-bad">Overdue ' + (-x.left) + 'd</span>' : x.left <= 7 ? '<span class="chip c-warn">Due in ' + x.left + 'd</span>' : '<span class="chip c-ok">Due ' + esc(fmtD(x.expiry)) + '</span>';
  $('view').innerHTML = '<p style="margin:2px 4px 12px;color:var(--mute)">' + esc([d.name, d.branch !== d.name ? d.branch : '', d.iqama ? 'Iqama ending ' + d.iqama : ''].filter(Boolean).join(' · ')) + '</p>' +
    (S.empMsg ? '<p class="msg ok" role="status">' + S.empMsg + '</p>' : '') +
    D.acks.map((k, i) => '<div class="card pad" style="margin-bottom:12px;border:2px solid var(--ac)"><b style="font-size:17px">New handover ' + esc(k.hndNo) + '</b><p style="margin:4px 0 12px;color:var(--mute)">' + esc(k.items.length + ' device' + (k.items.length === 1 ? '' : 's') + ' · ' + fmtD(k.date)) + '. Please check and accept.</p>' +
      '<button type="button" class="btn pri big" data-go="accept/' + i + '">Check and accept</button></div>').join('') +
    '<h2 class="sec">With you (' + d.devices.length + ')</h2><div class="card list" id="eDevs">' + (d.devices.length ? d.devices.map(x => '<label class="item"><input type="checkbox" value="' + esc(x.assetNo) + '"' + (sel.has(x.assetNo) ? ' checked' : '') + ' aria-label="Select ' + esc(x.assetNo) + '">' +
      '<div class="t"><span class="no">' + esc(x.assetNo) + '</span><b>' + esc(x.device) + '</b><small>' + esc([x.serial ? 'S/N ' + x.serial : '', x.acc.length ? 'with ' + x.acc.join(', ').toLowerCase() : '', x.since ? 'since ' + fmtD(x.since) : ''].filter(Boolean).join(' · ')) + '</small></div>' + due(x) + '</label>').join('') :
      '<p class="empty">Nothing is registered to you right now.</p>') + '</div>' +
    (d.devices.length ? '<div class="btns" style="margin-top:12px"><button type="button" class="btn" id="eExt"' + (sel.size ? '' : ' disabled') + '>Ask for more time</button><button type="button" class="btn" id="eProb"' + (sel.size ? '' : ' disabled') + '>Report a problem</button></div>' +
      '<p style="font-size:13px;color:var(--mute);margin:8px 4px">Tick devices first.</p>' : '') +
    (d.missing.length ? '<h2 class="sec">Still to return</h2><div class="card"><ul class="feed">' + d.missing.map(m => '<li><b>' + esc(m.items) + '</b> for ' + esc(m.assetNo) + '<small>Missing since ' + esc(fmtD(m.since)) + '</small></li>').join('') + '</ul></div>' : '') +
    (d.requests.length ? '<h2 class="sec">My requests</h2><div class="card"><ul class="feed">' + d.requests.map(r => '<li><b>' + esc(r.type === 'Extension' ? 'More time until ' + fmtD(r.wantedDate) : r.kind + (r.items ? ': ' + r.items : '')) + '</b> · ' + esc(r.assetNos) +
      ' <span class="chip ' + ({ Pending: 'c-warn', Open: 'c-warn', Approved: 'c-ok', Resolved: 'c-ok', Declined: 'c-bad' }[r.status] || 'c-none') + '">' + esc(r.status) + '</span><small>' + esc(r.id + ' · ' + fmtD(r.createdAt) + (r.decisionNote ? ' · IT: ' + r.decisionNote : '')) + '</small></li>').join('') + '</ul></div>' : '');
  S.empMsg = '';
  $('meMenu').addEventListener('click', () => sheet('Account', '<div class="card list"><button type="button" class="item" id="aPin">' + ic('pin') + '<div class="t"><b>Change PIN</b></div>' + CHEV + '</button>' +
    (CAP && bioOn('emp') ? '<button type="button" class="item" id="aBio">' + ic('pin') + '<div class="t"><b>Turn off fingerprint sign-in</b></div>' + CHEV + '</button>' : '') +
    (S.upd ? '<button type="button" class="item" id="aUpd">' + ic('add') + '<div class="t"><b>Update the app to ' + esc(S.upd.version) + '</b></div>' + CHEV + '</button>' : '') +
    '<button type="button" class="item" id="aOut">' + ic('out') + '<div class="t"><b>Sign out</b></div>' + CHEV + '</button></div>', b => {
    b.querySelector('#aOut').addEventListener('click', signOut);
    if (b.querySelector('#aBio')) b.querySelector('#aBio').addEventListener('click', () => { bioForget('emp'); closeSheet(); toast('Fingerprint sign-in is off'); });
    if (b.querySelector('#aUpd')) b.querySelector('#aUpd').addEventListener('click', () => openLink(new URL(S.upd.apk, location.href).href));
    b.querySelector('#aPin').addEventListener('click', pinSheet);
  }));
  if ($('eDevs')) $('eDevs').addEventListener('change', e => { if (e.target.value) { e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value); } ['eExt', 'eProb'].forEach(id => { if ($(id)) $(id).disabled = !sel.size; }); });
  if ($('eExt')) $('eExt').addEventListener('click', () => askSheet([...sel]));
  if ($('eProb')) $('eProb').addEventListener('click', () => problemSheet([...sel]));
};
async function empRequest(p, btn, errEl) {
  const done = busyBtn(btn, 'Sending…');
  try {
    const r = await emp('request', p);
    closeSheet(); S.esel = new Set();
    S.empMsg = (p.type === 'Extension' ? 'Your request <b>' : 'Your report <b>') + esc(r.done) + '</b> was sent to IT. You will be told when they answer.';
    await empLoad(true); ROUTES.me();
  } catch (x) { errEl.textContent = x.message; errEl.hidden = false; done(); }
}
function askSheet(nos) {
  sheet('Ask for more time', '<p style="margin-top:0">For ' + esc(nos.join(', ')) + '</p>' + fld('Keep until', '<input type="date" id="kDate" min="' + today() + '">') + fld('Why do you need more time?', '<textarea id="kWhy"></textarea>') +
    '<p class="err" id="kErr" hidden></p><button type="button" class="btn pri big" id="kGo">Send request</button>', b => {
    b.querySelector('#kGo').addEventListener('click', ev => empRequest({ type: 'Extension', assetNos: nos, date: $('kDate').value, reason: $('kWhy').value }, ev.target, $('kErr')));
  });
}
function problemSheet(nos) {
  const devs = S.emp.d.devices.filter(x => nos.indexOf(x.assetNo) !== -1), accs = [...new Set(devs.flatMap(x => x.acc))];
  sheet('Report a problem', '<p style="margin-top:0">For ' + esc(nos.join(', ')) + '</p><div style="font-weight:600;font-size:14px;margin-bottom:6px">What happened?</div><div class="opts">' +
    ['Lost', 'Stolen', 'Damaged', 'Accessory missing'].map(k => '<label><input type="radio" name="pk" value="' + k + '"> ' + k + '</label>').join('') + '</div>' +
    '<div id="pItems" hidden>' + fld('Which item?', '<select id="pItem">' + opt(accs.length ? accs : ['Charger', 'Cable'], '') + '</select>') + '</div>' +
    fld('What happened', '<textarea id="pNotes"></textarea>') + '<div style="font-weight:600;font-size:14px;margin-bottom:6px">How will you make it right?</div><div class="opts">' +
    [['Replace', 'Replace it with a new one'], ['Compensate', 'Pay compensation'], ['Still looking', 'I am still looking and will return it']].map(c => '<label><input type="radio" name="pc" value="' + c[0] + '"> ' + c[1] + '</label>').join('') + '</div>' +
    '<div class="policy">' + esc(S.emp.d.policy || '') + '</div><label class="agree"><input type="checkbox" id="pAgree"> I have read this and accept responsibility</label>' +
    '<p class="err" id="pErr" hidden></p><button type="button" class="btn pri big" id="pGo">Send report</button>', b => {
    b.querySelectorAll('input[name=pk]').forEach(r => r.addEventListener('change', () => { $('pItems').hidden = r.value !== 'Accessory missing'; }));
    b.querySelector('#pGo').addEventListener('click', ev => {
      const k = b.querySelector('input[name=pk]:checked'), c = b.querySelector('input[name=pc]:checked');
      empRequest({ type: 'Problem', assetNos: nos, kind: k ? k.value : '', items: $('pItem').value, notes: $('pNotes').value, choice: c ? c.value : '', agree: $('pAgree').checked }, ev.target, $('pErr'));
    });
  });
}
function pinSheet() {
  sheet('Change PIN', '<p style="margin-top:0;color:var(--mute)">6 digits. Not 123456, not the same digit six times, not the end of your Iqama number.</p>' +
    fld('Current PIN', '<input type="password" inputmode="numeric" maxlength="6" id="cOld" autocomplete="current-password">') + fld('New PIN', '<input type="password" inputmode="numeric" maxlength="6" id="cNew" autocomplete="new-password">') +
    fld('New PIN again', '<input type="password" inputmode="numeric" maxlength="6" id="cNew2" autocomplete="new-password">') + '<p class="err" id="cErr" hidden></p><button type="button" class="btn pri big" id="cGo">Save new PIN</button>', b => {
    b.querySelector('#cGo').addEventListener('click', async ev => {
      const err = m => { $('cErr').textContent = m; $('cErr').hidden = false; };
      if (!/^\d{6}$/.test($('cNew').value)) return err('The new PIN must be 6 digits.');
      if ($('cNew').value !== $('cNew2').value) return err('The two new PINs are not the same.');
      const done = busyBtn(ev.target, 'Saving…');
      try {
        await emp('changePin', { old: $('cOld').value, pin: $('cNew').value });
        if (CAP && bioOn('emp')) { try { const c = await nat('NativeBiometric', 'getCredentials', { server: BIO.emp }); await nat('NativeBiometric', 'setCredentials', { server: BIO.emp, username: c.username, password: $('cNew').value }); } catch (e) { bioForget('emp'); } }
        closeSheet(); toast('Your PIN is changed');
      } catch (x) { err(x.message); done(); }
    });
  });
}
ROUTES.accept = i => {
  const k = S.emp && S.emp.acks[+i];
  setHead('Accept handover', { back: true });
  if (!k) { go('me'); return; }
  const scanMode = S.emp.mode === 'scan';
  const st = S.acc && S.acc.hnd === k.hndNo ? S.acc : (S.acc = { hnd: k.hndNo, no: new Set(), miss: {}, scanned: new Set(k.items.filter(x => x.scanned).map(x => x.assetNo)) });
  const draw = () => {
    $('view').innerHTML = '<div class="dhead"><span class="tag">' + esc(k.hndNo) + '</span><h2>Check your devices</h2><p>' + (scanMode ? 'Scan the QR sticker on each device, and untick anything that is missing.' : 'Untick anything you did not get. Scanning each sticker is optional.') + '</p></div>' +
      k.items.map(x => { const no = st.no.has(x.assetNo), sc = st.scanned.has(x.assetNo);
        return '<div class="acc-item' + (no ? ' no' : '') + '"><div class="top"><div class="t"><span class="no" style="font-size:12.5px;font-weight:700;color:var(--ac)">' + esc(x.assetNo) + '</span><b>' + esc(x.device) + '</b><small>' + esc([x.serial ? 'S/N ' + x.serial : '', x.condition, x.due ? 'return by ' + fmtD(x.due) : ''].filter(Boolean).join(' · ')) + '</small></div>' +
          (no ? '<span class="chip c-bad">Not received</span>' : sc ? '<span class="chip c-ok">Scanned ✓</span>' : scanMode ? '<span class="chip c-warn">Scan needed</span>' : '') + '</div>' +
          (!no && x.acc.length ? '<div class="acc">' + x.acc.map(c => '<label><input type="checkbox" data-acc="' + esc(x.assetNo) + '" value="' + esc(c) + '"' + ((st.miss[x.assetNo] || []).indexOf(c) === -1 ? ' checked' : '') + '> ' + esc(c) + '</label>').join('') + '</div>' : '') +
          '<div class="row">' + (!no && !sc ? '<button type="button" class="btn" data-sc="' + esc(x.assetNo) + '">' + ic('scan', ' width="20" height="20"') + 'Scan sticker</button>' : '') +
          '<button type="button" class="btn' + (no ? '' : ' danger') + '" data-no="' + esc(x.assetNo) + '">' + (no ? 'I did get it' : 'I did not get this') + '</button></div></div>'; }).join('') +
      '<p class="err" id="aErr" role="alert" hidden></p><button type="button" class="btn pri big" id="aGo">Confirm</button>';
  };
  draw();
  $('view').onclick = async e => {
    const n = e.target.closest('[data-no]'), s = e.target.closest('[data-sc]');
    if (n) { const no = n.dataset.no; st.no.has(no) ? st.no.delete(no) : st.no.add(no); draw(); return; }
    if (s) {
      const want = s.dataset.sc;
      openScanner('Scan the sticker on ' + want, async text => {
        try {
          const r = await emp('ackScan', { token: k.token, text: text });
          if (!r.found) toast('That is not one of our QR stickers.', true);
          else if (r.other) toast(r.assetNo + ' is not in this handover.', true);
          else { st.scanned.add(r.assetNo); toast('✓ ' + r.assetNo + ' scanned'); draw(); }
        } catch (x) { toast(x.message, true); }
      });
      return;
    }
    if (e.target.id === 'aGo') {
      const err = m => { $('aErr').textContent = m; $('aErr').hidden = false; };
      if (scanMode) { const left = k.items.filter(x => !st.no.has(x.assetNo) && !st.scanned.has(x.assetNo)).map(x => x.assetNo); if (left.length) return err('Scan the sticker on ' + left.join(', ') + ', or say you did not get it.'); }
      const missing = {}; Object.keys(st.miss).forEach(no => { if (st.miss[no].length && !st.no.has(no)) missing[no] = st.miss[no].join(', '); });
      const done = busyBtn(e.target, 'Sending…');
      try {
        const r = await emp('ack', { token: k.token, answer: { notReceived: [...st.no], missing: missing } });
        S.emp = r.fresh || S.emp; S.acc = null;
        S.empMsg = r.already ? 'This handover was already answered.' : 'Thank you. ' + (r.confirmed ? r.confirmed + ' device' + (r.confirmed === 1 ? '' : 's') + ' confirmed. ' : '') + (r.notReceived && r.notReceived.length ? 'IT was told about ' + esc(r.notReceived.join(', ')) + '.' : '');
        go('me');
      } catch (x) { err(x.message); done(); }
    }
  };
  $('view').onchange = e => { const c = e.target.closest('[data-acc]'); if (!c) return; const no = c.dataset.acc; const l = st.miss[no] || (st.miss[no] = []); if (c.checked) st.miss[no] = l.filter(x => x !== c.value); else if (l.indexOf(c.value) === -1) l.push(c.value); };
};

/* ---------- Android Back button: closes the scanner or a sheet first, then goes back a screen ---------- */
if (CAP) {
  try {
    CAP.addListener('App', 'backButton', () => {
      if (!$('scanner').hidden) { closeScanner(); return; }
      if (!$('sheet').hidden) { closeSheet(); return; }
      const cur = location.hash.replace(/^#\/?/, '').split('/')[0];
      if (!S.mode || !$('shell') || $('shell').hidden || cur === '' || cur === 'home' || cur === 'me') { nat('App', 'minimizeApp').catch(() => nat('App', 'exitApp')); return; }
      history.back();
    });
  } catch (e) {}
}

/* ---------- start ---------- */
function shellOn() { $('boot').hidden = true; $('signin').hidden = true; $('shell').hidden = false; }
function afterStart() {
  pushStart(); checkUpdate();
  if (S.afterSignIn) { const r = S.afterSignIn; S.afterSignIn = ''; setTimeout(() => openRoute(r), 300); }
}
function startMgmt() {
  shellOn(); afterStart();
  if (!location.hash || /^#\/?(me|accept)/.test(location.hash)) location.hash = '#/home'; else route();
  clearInterval(S.poll);
  S.poll = setInterval(() => { if (!document.hidden && S.mode === 'mgmt') refreshBoot(true).then(ok => { if (ok) { tabs(); const cur = location.hash.replace(/^#\/?/, '').split('/')[0]; if (cur === 'home' || cur === '') ROUTES.home(); } }); }, 60000);
}
async function startEmp() {
  shellOn(); afterStart();
  $('view').innerHTML = '<p class="empty">Loading…</p>';
  if (!location.hash || !/^#\/?(me|accept)/.test(location.hash)) location.hash = '#/me'; else route();
  const had = !!S.emp;
  try { await empLoad(had); if (/^#\/?(me)?$/.test(location.hash)) ROUTES.me(); else if (!had) route(); }   /* redraw without closing a sheet they opened meanwhile */ catch (e) { if (S.mode && !had) $('view').innerHTML = '<p class="msg bad">' + esc(e.message) + '</p>'; }
  clearInterval(S.poll);
  S.poll = setInterval(async () => {   // keep it live: new handovers and answers show up by themselves
    if (document.hidden || S.mode !== 'emp' || !$('sheet').hidden || /^#\/?accept/.test(location.hash)) return;
    const before = JSON.stringify(S.emp);
    try { await empLoad(true); if (JSON.stringify(S.emp) !== before && /^#\/?me|^$/.test(location.hash.replace(/^#/, ''))) ROUTES.me(); } catch (e) {}
  }, 30000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.mode === 'emp' && /^#\/?me/.test(location.hash)) empLoad(true).then(() => ROUTES.me()).catch(() => {}); });
(function start() {
  const st = store.get();
  S.pushToken = st.pushToken || '';
  if (!API) { $('boot').innerHTML = '<p>The app is not set up yet (config.js).</p>'; return; }
  if (st.mode === 'mgmt' && st.token && st.boot) { S.mode = 'mgmt'; S.token = st.token; S.b = st.boot; S.b.at = 0; startMgmt(); refreshBoot(true).then(ok => { if (ok) route(); }); return; }
  if (st.mode === 'emp' && st.sess) { S.mode = 'emp'; S.sess = st.sess; S.emp = st.empData || null; startEmp(); return; }
  showSignIn(undefined, '', true);
})();
