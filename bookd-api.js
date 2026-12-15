(function () {
var cfg = window.BOOKD_CONFIG || {};
var lib = window.supabase;
var ready = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && lib && lib.createClient);
var hash = String(location.hash || '');
var arrived = /[#&]type=recovery\b/.test(hash)
? 'recovery'
: /[#&]type=invite\b/.test(hash)
? 'invite'
: /[#&]error(_code)?=/.test(hash)
? 'expired'
: '';
var query = String(location.search || '');
var linkToken = /[?&]token_hash=([A-Za-z0-9_-]{8,200})(?:&|$)/.exec(query);
var linkType = /[?&]type=(signup|email|recovery|invite|email_change)(?:&|$)/.exec(query);
var link = linkToken && linkType ? { token_hash: linkToken[1], type: linkType[1] } : null;
if (link && (link.type === 'recovery' || link.type === 'invite')) arrived = link.type;
var BOOKD = window.BOOKD = {
ready: ready,
arrived: arrived,
cameBy: link ? link.type : '',
who: null,
auth: {},
contact: {},
apply: {},
next: {}
};
var NEXT = 'bookd.next';
var DAY = 864e5;
function nextOk(v) {
return typeof v === 'string' && v.length <= 200 && /^[A-Za-z0-9][A-Za-z0-9._-]*(#[A-Za-z0-9._~%\/=&+-]*)?$/.test(v);
}
BOOKD.next.set = function () {
var file = String(location.pathname || '').replace(/\/+$/, '').split('/').pop() || 'index.html';
var h = String(location.hash || '');
var v = file + (h.length > 1 ? h : '');
if (!nextOk(v)) v = nextOk(file) ? file : '';
if (!v || /^login(\.html)?$/i.test(file)) return '';
var kept = false;
try { sessionStorage.setItem(NEXT, v); kept = sessionStorage.getItem(NEXT) === v; } catch (e) {}
try { localStorage.setItem(NEXT, JSON.stringify({ v: v, t: Date.now() })); kept = true; } catch (e) {}
return kept ? v : '';
};
BOOKD.next.take = function () {
var v = null;
var o = null;
try { v = sessionStorage.getItem(NEXT); sessionStorage.removeItem(NEXT); } catch (e) {}
try { o = JSON.parse(localStorage.getItem(NEXT) || 'null'); localStorage.removeItem(NEXT); } catch (e) { o = null; }
if (!nextOk(v)) v = o && typeof o === 'object' && Date.now() - Number(o.t) < DAY ? o.v : null;
return nextOk(v) ? v : '';
};
if (!ready) return;
var WHO = 'bookd.who';
var authSeq = 0;
function remember(me, seq) {
if (seq !== undefined && seq !== authSeq) return me;
BOOKD.who = me ? { name: me.name || '', role: me.role || 'host' } : null;
try {
if (BOOKD.who) localStorage.setItem(WHO, JSON.stringify(BOOKD.who));
else localStorage.removeItem(WHO);
} catch (e) {}
return me;
}
try {
var cached = JSON.parse(localStorage.getItem(WHO) || 'null');
if (cached && typeof cached.role === 'string') {
BOOKD.who = { name: String(cached.name || ''), role: cached.role };
}
} catch (e) {}
var sb = lib.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'bookd.auth' }
});
var landed = Promise.resolve({ ok: true });
if (link) {
var stripSearch = function () {
try { if (typeof history !== 'undefined' && history.replaceState) history.replaceState(history.state, '', location.pathname + location.hash); } catch (e) {}
};
landed = sb.auth.verifyOtp(link).then(function (r) {
if (!r.error) {
stripSearch();
return { ok: true };
}
var c = code(r.error);
if (c === 'offline' || c === 'rate') return { ok: false, code: c };
stripSearch();
BOOKD.arrived = 'expired';
return { ok: false, code: 'expired' };
}, fail);
}
BOOKD.landed = landed;
var CLAIM = 'bookd.claim';
var CLAIM_ASKED = 'bookd.claim.asked';
try {
var cm = /[#&]claim=([0-9a-f]{16})(?![0-9a-f])/.exec(location.hash);
if (cm) {
localStorage.setItem(CLAIM, cm[1]);
var cleanHash = location.hash.replace(/([#&])claim=[0-9a-f]{16}(?![0-9a-f])(&?)/, function (_, pre, post) {
return pre === '#' ? (post ? '#' : '') : (post ? '&' : '');
});
if (typeof history !== 'undefined' && history.replaceState) {
history.replaceState(history.state, '', location.pathname + location.search + cleanHash);
}
}
} catch (e) {}
function claimCode() {
try {
var c = localStorage.getItem(CLAIM) || '';
return /^[0-9a-f]{16}$/.test(c) ? c : '';
} catch (e) {
return '';
}
}
function dropClaim() {
try {
localStorage.removeItem(CLAIM);
sessionStorage.removeItem(CLAIM_ASKED);
} catch (e) {}
}
function claimNow(user) {
var c = claimCode();
if (!c || !user) return Promise.resolve(false);
var asked = user.id + ':' + c;
try { if (sessionStorage.getItem(CLAIM_ASKED) === asked) return Promise.resolve(false); } catch (e) {}
return sb.rpc('claim_profile', { p_code: c }).then(function (r) {
if (r.error) return false;
if (r.data === true) {
dropClaim();
return true;
}
try { sessionStorage.setItem(CLAIM_ASKED, asked); } catch (e) {}
return false;
}, function () { return false; });
}
BOOKD.auth.linkWaiting = function () { return !!claimCode(); };
function settle(me) {
if (me && me.role === 'dj' && claimCode()) dropClaim();
return me;
}
function page(file) {
return location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '') + file;
}
function code(err) {
if (!err) return 'unknown';
var c = String(err.code || '');
var m = String(err.message || '').toLowerCase();
var s = err.status || 0;
if (c === 'invalid_credentials' || m.indexOf('invalid login') >= 0) return 'badLogin';
if (c === 'email_not_confirmed' || m.indexOf('not confirmed') >= 0) return 'unconfirmed';
if (c === 'user_already_exists' || c === 'email_exists' || m.indexOf('already registered') >= 0) return 'taken';
if (c === 'same_password' || m.indexOf('different from the old') >= 0) return 'samePw';
if (c === 'weak_password' || m.indexOf('password should') >= 0) return 'weak';
if (s === 429 || c === 'BK429' || c.indexOf('rate_limit') >= 0 || m.indexOf('rate limit') >= 0) return 'rate';
if (c === '23514' || c === '23502' || c === '22001') return 'invalid';
if (c === 'otp_expired' || c === 'session_not_found' || m.indexOf('session missing') >= 0) return 'expired';
if (err.name === 'AuthRetryableFetchError' || err.status === 0) return 'offline';
if (m.indexOf('failed to fetch') >= 0 || m.indexOf('load failed') >= 0 || m.indexOf('fetch failed') >= 0 || m.indexOf('network') >= 0 || m.indexOf('internet connection') >= 0) return 'offline';
return 'unknown';
}
function fail(err) {
var c = code(err);
if (c === 'unknown') {
console.error('BOOKD:', err && (err.code || err.status) ? [err.name, err.code, err.status].filter(Boolean).join(' ') : err);
}
return { ok: false, code: c };
}
function guard(p) { return p.then(null, fail); }
function dbError(r) { return { code: r.error.code, message: r.error.message, status: r.status }; }
function bad(r) { return r && r.error ? fail(dbError(r)) : null; }
function session() {
return sb.auth.getSession().then(function (r) {
if (r.error) throw r.error;
return r.data.session ? r.data.session.user : null;
});
}
function describe(user, seq) {
if (!user) return Promise.resolve(remember(null, seq));
var meta = user.user_metadata || {};
var me = { id: user.id, email: user.email || '', name: meta.name || '', role: 'host' };
return sb.from('profiles').select('role, display_name').eq('id', user.id).maybeSingle().then(function (r) {
if (r.error) throw dbError(r);
if (r.data) {
me.role = r.data.role || 'host';
me.name = r.data.display_name || me.name;
}
return remember(me, seq);
});
}
function arrive(user, seq) {
return describe(user, seq).then(function (me) {
if (!me || me.role !== 'host' || !claimCode()) return settle(me);
return claimNow(user).then(function (got) { return got ? describe(user, seq) : me; });
});
}
var asking = null;
BOOKD.auth.current = function () {
if (asking) return asking;
var seq = authSeq;
asking = guard(landed.then(session).then(function (u) {
return arrive(u, seq).then(function (me) { return { ok: true, user: me }; });
}));
asking.then(function () { if (asking) asking = null; });
return asking;
};
BOOKD.auth.signUp = function (o) {
o = o || {};
var data = { name: o.name || '' };
var claim = claimCode();
if (claim) data.claim = claim;
var seq = ++authSeq;
asking = null;
return guard(sb.auth.signUp({
email: o.email,
password: o.password,
options: { data: data, emailRedirectTo: page('login.html') }
}).then(function (r) {
if (r.error) return fail(r.error);
var u = r.data.user;
if (u && u.identities && u.identities.length === 0) return { ok: false, code: 'taken' };
if (!r.data.session) return { ok: true, needsConfirm: true };
return describe(u, seq).then(settle).then(function (me) {
return { ok: true, needsConfirm: false, user: me };
});
}));
};
BOOKD.auth.signIn = function (o) {
o = o || {};
var seq = ++authSeq;
asking = null;
return guard(sb.auth.signInWithPassword({ email: o.email, password: o.password }).then(function (r) {
if (r.error) return fail(r.error);
try { sessionStorage.removeItem(CLAIM_ASKED); } catch (e) {}
return arrive(r.data.user, seq).then(function (me) { return { ok: true, user: me }; });
}));
};
BOOKD.auth.signOut = function () {
++authSeq;
asking = null;
remember(null);
return guard(sb.auth.signOut({ scope: 'local' }).then(function (r) {
return r.error ? fail(r.error) : { ok: true };
}));
};
BOOKD.auth.sendReset = function (email) {
return guard(sb.auth.resetPasswordForEmail(email, { redirectTo: page('login.html') }).then(function (r) {
return r.error ? fail(r.error) : { ok: true };
}));
};
BOOKD.auth.setPassword = function (password) {
var seq = ++authSeq;
asking = null;
return guard(sb.auth.updateUser({ password: password }).then(function (r) {
if (r.error) return fail(r.error);
var u = r.data.user;
var fallback = function () {
return describe(u, seq).then(function (me) { return { ok: true, user: me }; });
};
if (claimCode() && u && u.email) {
return sb.auth.signInWithPassword({ email: u.email, password: password }).then(function (again) {
if (again.error || !again.data.user) return fallback();
try { sessionStorage.removeItem(CLAIM_ASKED); } catch (e) {}
return arrive(again.data.user, seq).then(function (me) { return { ok: true, user: me }; });
}, fallback);
}
return fallback();
}));
};
function add(table, row) {
return guard(sb.from(table).insert(row).then(function (r) { return bad(r) || { ok: true }; }));
}
function clip(v, n) { return String(v == null ? '' : v).trim().slice(0, n); }
function isEmail(v) {
v = String(v == null ? '' : v).trim();
return v.length <= 200 && /^[^@\s?&'"<>\\,;]+@[^@\s?&'"<>\\,;]+\.[^@\s?&'"<>\\,;]+$/.test(v);
}
function today() {
var t = new Date();
return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
}
function isDate(v) {
var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
if (!m) return false;
var y = +m[1], mo = +m[2], d = +m[3];
if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
var dt = new Date(y, mo - 1, d);
return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}
BOOKD.contact.send = function (o) {
o = o || {};
var email = String(o.email == null ? '' : o.email).trim();
if (!isEmail(email)) return Promise.resolve({ ok: false, code: 'invalid' });
return add('contact_messages', {
name: clip(o.name, 120) || 'No name given',
email: email,
who: /^(host|dj|agent|collab|other)$/.test(o.who) ? o.who : 'other',
message: clip(o.message, 4000)
});
};
BOOKD.apply.send = function (o) {
o = o || {};
var email = String(o.email == null ? '' : o.email).trim();
if (!isEmail(email)) return Promise.resolve({ ok: false, code: 'invalid' });
return add('dj_applications', {
name: clip(o.name, 120),
email: email,
set_links: clip(o.links, 2000),
home_city: clip(o.city, 120),
upcoming: clip(o.next, 500),
fee_range: clip(o.fee, 120)
});
};
BOOKD._ = {
sb: sb,
guard: guard,
fail: fail,
bad: bad,
clip: clip,
isEmail: isEmail,
today: today,
isDate: isDate,
describe: describe,
session: session,
BUCKET: 'dj-photos',
forget: function () { ++authSeq; asking = null; remember(null); }
};
BOOKD.auth.current();
})();
(function () {
var W = typeof window !== 'undefined' ? window : {};
var B = W.BOOKD = W.BOOKD || { ready: false };
var LIVE = !!B.ready;
var MODE = LIVE ? 'database' : 'preview';
var GENRES = ['Afro / Amapiano', 'House / Tech house', 'Techno / EBM', 'Disco', 'R&B'];
var BGS = ['red', 'black', 'cream'];
var PLACES = [
{ key: 'nyc', names: ['new york', 'nyc', 'brooklyn', 'manhattan', 'queens', 'bronx', 'bushwick', 'williamsburg', 'greenpoint', 'bed stuy', 'harlem', 'soho', 'tribeca', 'astoria'] },
{ key: 'bos', names: ['boston', 'cambridge', 'somerville', 'allston', 'brookline'] },
{ key: 'atl', names: ['atlanta', 'atl', 'decatur', 'buckhead'] },
{ key: 'chi', names: ['chicago', 'chi town', 'evanston', 'wicker park', 'logan square'] }
];
var L = {
slug: 60, name: 120, first: 24, tag: 60, genres: 5, genreChars: 40, genresStored: 12,
home: 120, alt: 200, bioParas: 8, bioChars: 2000, sets: 4, setTitle: 120, url: 500,
findLabel: 60, links: 8, linkLabel: 40, rider: 12, riderLine: 160, riderNote: 160,
tourCity: 120, photoMB: 40
};
var SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var ASSET_PATH = /^assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
var NEEDED = ['tag', 'home', 'img', 'bio'];
var EMOJI = /\p{Extended_Pictographic}/u;
function str(v) { return v == null ? '' : String(v); }
function one(v) { return str(v).replace(/\s+/g, ' ').trim(); }
function homeKey(home) {
var q = ' ' + str(home).toLowerCase().replace(/[^a-z]+/g, ' ') + ' ';
for (var i = 0; i < PLACES.length; i++) {
for (var j = 0; j < PLACES[i].names.length; j++) {
if (q.indexOf(' ' + PLACES[i].names[j] + ' ') >= 0) return PLACES[i].key;
}
}
return '';
}
function https(v) {
var s = str(v).trim();
if (!s || s.length > L.url || /[\x00-\x1f\x7f\s"'<>\\]/.test(s) || !/^https:\/\//i.test(s)) return '';
try {
var u = new URL(s);
if (u.protocol !== 'https:' || !u.hostname || u.hostname.indexOf('.') <= 0 || u.username || u.password) return '';
} catch (e) {
return '';
}
return s;
}
function hostIs(url, name) {
try {
var h = new URL(url).hostname.toLowerCase();
return h === name || h.slice(-name.length - 1) === '.' + name;
} catch (e) {
return false;
}
}
function hints(field, text, out) {
if (!text) return;
if (/[\u2012-\u2015]|\s-{1,2}\s|--/.test(text)) out.push({ field: field, code: 'dash' });
if (EMOJI.test(text)) out.push({ field: field, code: 'emoji' });
if (/\bbooked\b/i.test(text)) out.push({ field: field, code: 'booked' });
}
function byName(a, b) {
return str(a.name).localeCompare(str(b.name), 'en', { sensitivity: 'base' }) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}
function tidy(input, opt) {
opt = opt || {};
var strict = !!opt.strict;
var x = input || {};
var bad = [];
var notes = [];
var a = {};
var i, s, n;
function flag(field, why) { bad.push({ field: field, why: why }); }
function text(v, max, field) {
var t = one(v);
if (t.length > max) {
if (strict) flag(field, 'long');
t = t.slice(0, max).trimEnd();
}
return t;
}
function link(v, field) {
var raw = str(v).trim();
var t = raw;
if (!raw) return '';
if (strict) {
if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = 'https://' + t;
t = t.replace(/^http:\/\//i, 'https://');
}
var ok = https(t);
if (!ok && strict) flag(field, t.length > L.url ? 'long' : 'https');
return ok;
}
function rows(v) { return Array.isArray(v) ? v : []; }
a.slug = str(x.slug).trim().toLowerCase();
if (a.slug && (!SLUG.test(a.slug) || a.slug.length > L.slug)) {
flag('slug', 'format');
a.slug = '';
}
a.name = text(x.name, L.name, 'name');
if (!a.name) flag('name', 'required');
a.first = text(x.first, L.first, 'first') || a.name.split(' ')[0].slice(0, L.first);
a.tag = text(x.tag, L.tag, 'tag');
a.genres = [];
rows(x.genres).forEach(function (g) {
g = one(g).slice(0, L.genreChars);
if (!g || a.genres.indexOf(g) >= 0) return;
if (GENRES.indexOf(g) < 0 && strict) {
flag('genres', 'choice');
return;
}
if (a.genres.length < (strict ? L.genres : L.genresStored)) a.genres.push(g);
});
if (strict) a.genres.sort(function (p, q) { return GENRES.indexOf(p) - GENRES.indexOf(q); });
a.home = text(x.home, L.home, 'home');
a.homeKey = homeKey(a.home);
a.img = str(x.img).trim();
a.alt = text(x.alt, L.alt, 'alt') || a.name;
s = /^(\d{1,3})% (\d{1,3})%$/.exec(one(x.pos));
if (s && +s[1] <= 100 && +s[2] <= 100) {
a.pos = (+s[1]) + '% ' + (+s[2]) + '%';
} else {
if (strict && one(x.pos)) flag('pos', 'format');
a.pos = '50% 50%';
}
var paras = (Array.isArray(x.bio) ? x.bio : str(x.bio).split(/\n\s*\n/)).map(one).filter(Boolean);
if (paras.length > L.bioParas) {
if (strict) flag('bio', 'many');
paras = paras.slice(0, L.bioParas);
}
var size = function (list) { return list.join('\n\n').length; };
if (size(paras) > L.bioChars) {
if (strict) flag('bio', 'long');
while (paras.length > 1 && size(paras) > L.bioChars) paras.pop();
if (size(paras) > L.bioChars) paras = [paras[0].slice(0, L.bioChars)];
}
a.bio = paras;
a.sets = [];
var over = false;
rows(x.sets).forEach(function (r, k) {
r = r || {};
var title = text(r.title, L.setTitle, 'sets.' + k + '.title');
var raw = one(r.url);
if (!title && !raw) return;
var url = link(raw, 'sets.' + k + '.url');
if (!raw && strict) flag('sets.' + k + '.url', 'required');
if (url && !hostIs(url, 'soundcloud.com')) {
if (strict) flag('sets.' + k + '.url', 'soundcloud');
url = '';
}
if (!title && strict) flag('sets.' + k + '.title', 'required');
if (!title || !url) return;
if (a.sets.length >= L.sets) {
if (strict && !over) { flag('sets', 'many'); over = true; }
return;
}
a.sets.push({ title: title, url: url });
});
a.find = null;
if (x.find && typeof x.find === 'object') {
var fl = text(x.find.label, L.findLabel, 'find.label');
var fraw = one(x.find.url);
var fu = link(fraw, 'find.url');
if (fl && !fraw && strict) flag('find.url', 'required');
if (!fl && fraw && strict) flag('find.label', 'required');
if (fl && fu) a.find = { label: fl, url: fu };
}
a.links = [];
over = false;
rows(x.links).forEach(function (r, k) {
r = r || {};
var label = text(r.label, L.linkLabel, 'links.' + k + '.label');
var raw = one(r.url);
if (!label && !raw) return;
var url = link(raw, 'links.' + k + '.url');
if (!raw && strict) flag('links.' + k + '.url', 'required');
if (!label && strict) flag('links.' + k + '.label', 'required');
if (!label || !url) return;
if (a.links.length >= L.links) {
if (strict && !over) { flag('links', 'many'); over = true; }
return;
}
a.links.push({ label: label, url: url });
});
a.rider = [];
over = false;
(Array.isArray(x.rider) ? x.rider : str(x.rider).split('\n')).forEach(function (r, k) {
var line = text(r, L.riderLine, 'rider.' + k);
if (!line) return;
if (a.rider.length >= L.rider) {
if (strict && !over) { flag('rider', 'many'); over = true; }
return;
}
a.rider.push(line);
});
a.riderNote = text(x.riderNote, L.riderNote, 'riderNote');
a.riderLink = link(x.riderLink, 'riderLink');
var lk = x.look && typeof x.look === 'object' ? x.look : {};
var bg = one(lk.bg);
var sign = one(lk.sign);
if (bg && BGS.indexOf(bg) < 0) { if (strict) flag('look.bg', 'choice'); bg = ''; }
if (sign && sign !== 'left' && sign !== 'right') { if (strict) flag('look.sign', 'choice'); sign = ''; }
a.look = { bg: bg || 'red', image: str(lk.image).trim(), record: str(lk.record).trim(), sign: sign || 'left' };
s = one(x.status);
if (s && s !== 'live' && s !== 'draft') { if (strict) flag('status', 'choice'); s = ''; }
a.status = s || (strict ? 'draft' : 'live');
var missing = [];
for (i = 0; i < NEEDED.length; i++) {
if (!(NEEDED[i] === 'bio' ? a.bio.length : a[NEEDED[i]])) missing.push(NEEDED[i]);
}
if (strict && a.status === 'live') {
for (i = 0; i < missing.length; i++) flag(missing[i], 'required');
}
hints('tag', a.tag, notes);
hints('alt', a.alt, notes);
hints('riderNote', a.riderNote, notes);
for (i = 0; i < a.bio.length; i++) hints('bio.' + i, a.bio[i], notes);
for (i = 0; i < a.rider.length; i++) hints('rider.' + i, a.rider[i], notes);
if (a.find) hints('find.label', a.find.label, notes);
n = { artist: a, missing: missing, notes: notes };
if (bad.length) {
n.ok = false;
n.code = 'invalid';
n.field = bad[0].field;
n.problems = bad;
} else {
n.ok = true;
}
return n;
}
function plain(a) { return tidy(a).artist; }
function fixedList(fixed) {
var out = [];
var seen = {};
(Array.isArray(fixed) ? fixed : []).forEach(function (f) {
var t = tidy(f);
if (!t.ok || !t.artist.slug || seen[t.artist.slug]) return;
seen[t.artist.slug] = 1;
out.push(t.artist);
});
return out.sort(byName);
}
function live(list) { return list.filter(function (a) { return a.status === 'live'; }); }
function own(fixed) {
var list = live(fixedList(fixed));
list.forEach(function (a) { a.dates = []; });
return list;
}
function linesOf(row) {
var ownLines = Array.isArray(row.rider_lines) ? row.rider_lines.filter(Boolean) : [];
if (ownLines.length) return ownLines;
return [row.plays_on, row.room_needs, row.table_needs, row.arrival, row.hospitality].map(one).filter(Boolean);
}
function fromRow(row, pic) {
row = row || {};
pic = pic || function (p) { return p || ''; };
var tracks = (row.dj_tracks || row.tracks || []).slice().sort(function (p, q) { return p.position - q.position; });
var links = Array.isArray(row.links) ? row.links.slice() : [];
if (!links.length) {
if (row.soundcloud_url) links.push({ label: 'SoundCloud', url: row.soundcloud_url });
if (row.mixcloud_url) links.push({ label: 'Mixcloud', url: row.mixcloud_url });
if (row.youtube_url) links.push({ label: 'YouTube', url: row.youtube_url });
}
var sets = [];
tracks.forEach(function (t) {
if (https(t.url) && hostIs(t.url, 'soundcloud.com')) sets.push({ title: t.title, url: t.url });
else if (https(t.url)) links.push({ label: one(t.title).slice(0, L.linkLabel), url: t.url });
});
var t = tidy({
slug: row.slug, name: row.name, first: row.first_name, tag: row.sound, genres: row.genres, home: row.home_city,
img: pic(row.cover_path), alt: row.cover_alt, pos: row.cover_pos, bio: row.bio, sets: sets,
find: row.find_url ? { label: row.find_label, url: row.find_url } : null, links: links,
rider: linesOf(row), riderNote: row.rider_note, riderLink: row.rider_link,
look: { bg: row.look_bg, image: pic(row.look_image), record: pic(row.look_record), sign: row.look_sign },
status: row.status === 'live' ? 'live' : 'draft'
});
return t.ok && t.artist.slug ? t.artist : null;
}
function fail(code, more) {
var o = { ok: false, code: code };
if (more) for (var k in more) o[k] = more[k];
return o;
}
function oops(code) {
var e = new Error(code);
e.bookd = code;
return e;
}
function why(e) {
if (e && e.bookd) return e.bookd;
console.error('BOOKD roster:', e);
return 'unknown';
}
function safe(p) { return Promise.resolve(p).then(null, function (e) { return fail(why(e)); }); }
function run(fn) { try { return safe(fn()); } catch (e) { return Promise.resolve(fail(why(e))); } }
function within(p, ms, code) {
return new Promise(function (resolve, reject) {
var t = setTimeout(function () { reject(oops(code)); }, ms);
p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
});
}
var HANDED = {};
var ROSTER_WAIT = 8000;
var sb = LIVE ? B._.sb : null;
var PUBLIC = 'name, slug, first_name, sound, genres, home_city, bio, cover_path, cover_alt, cover_pos, find_label, find_url, links, ' +
'rider_lines, rider_note, rider_link, plays_on, room_needs, table_needs, arrival, hospitality, soundcloud_url, mixcloud_url, youtube_url, ' +
'look_bg, look_image, look_record, look_sign, status, open_to_requests, dj_tracks(position, title, url), tour_dates(city, starts_on, ends_on)';
function showDb(path) {
if (!path) return '';
if (ASSET_PATH.test(path)) return path;
if (/^assets\//.test(path)) return '';
var url = '';
try { url = sb.storage.from(B._.BUCKET).getPublicUrl(path).data.publicUrl || ''; } catch (e) {}
if (url) HANDED[url] = path;
return url;
}
function datesOf(row) {
var today = B._.today();
var out = [];
(row.tour_dates || row.dates || []).forEach(function (d) {
var from = str(d.starts_on);
var to = str(d.ends_on || d.starts_on);
var city = one(d.city).slice(0, L.tourCity);
if (!B._.isDate(from) || !B._.isDate(to) || !city || to < today) return;
out.push({ city: city, from: from, to: to });
});
return out.sort(function (p, q) { return p.from < q.from ? -1 : p.from > q.from ? 1 : 0; }).slice(0, 60);
}
function hydrate(d) {
var a = fromRow(d, showDb);
if (!a) return null;
a.dates = datesOf(d);
a.asks = d.open_to_requests === true;
return a;
}
function rosterRows() {
var ask = function () { return sb.from('djs').select(PUBLIC).eq('status', 'live').order('name'); };
var e = typeof window !== 'undefined' ? window.BOOKD_EARLY : null, pre = e && e.djs;
if (!pre || typeof pre.then !== 'function') return Promise.resolve(ask());
e.djs = null;
return pre.then(function (rows) { return Array.isArray(rows) ? { data: rows, error: null, status: 200 } : ask(); }, ask);
}
function dbList() {
return within(rosterRows().then(function (r) {
var b = B._.bad(r);
if (b) return b;
var list = [];
(r.data || []).forEach(function (d) {
var a = hydrate(d);
if (a) list.push(a);
});
return { ok: true, artists: list.sort(byName) };
}), ROSTER_WAIT, 'offline');
}
function dbOne(slug) {
return within(sb.from('djs').select(PUBLIC).eq('slug', slug).eq('status', 'live').maybeSingle().then(function (r) {
var b = B._.bad(r);
if (b) return b;
return { ok: true, artist: r.data ? hydrate(r.data) : null };
}), ROSTER_WAIT, 'offline');
}
function dbPreview(token) {
return within(sb.rpc('preview_artist', { p_token: token }).then(function (r) {
var b = B._.bad(r);
if (b) return b;
var a = r.data ? hydrate(r.data) : null;
if (a) a.asks = false;
return { ok: true, artist: a };
}), ROSTER_WAIT, 'offline');
}
var A = B.artists = {
mode: MODE,
genres: GENRES.slice(),
backgrounds: BGS.slice(),
limits: L,
list: function (fixed) {
if (!LIVE) return run(function () { return { ok: true, mode: MODE, source: 'fixed', artists: own(fixed) }; });
return run(dbList).then(function (r) {
return r.ok
? { ok: true, mode: MODE, source: 'database', artists: r.artists }
: { ok: true, mode: MODE, source: 'fallback', why: r.code, artists: own(fixed) };
});
},
get: function (slug, fixed) {
slug = str(slug).toLowerCase();
var fromFixed = function () {
var list = own(fixed);
for (var i = 0; i < list.length; i++) if (list[i].slug === slug) return list[i];
return null;
};
if (!LIVE) return run(function () { return { ok: true, mode: MODE, source: 'fixed', artist: fromFixed() }; });
if (!slug || !SLUG.test(slug)) return Promise.resolve({ ok: true, mode: MODE, source: 'database', artist: null });
return run(function () { return dbOne(slug); }).then(function (r) {
return r.ok
? { ok: true, mode: MODE, source: 'database', artist: r.artist }
: { ok: true, mode: MODE, source: 'fallback', why: r.code, artist: fromFixed() };
});
},
preview: function (token) {
token = str(token).trim().toLowerCase();
if (!LIVE) return run(function () { return { ok: false, mode: MODE, code: 'unsupported', artist: null }; });
if (!/^[0-9a-f]{24}$/.test(token)) return Promise.resolve({ ok: true, mode: MODE, source: 'database', artist: null });
return run(function () { return dbPreview(token); }).then(function (r) {
return r.ok
? { ok: true, mode: MODE, source: 'database', artist: r.artist }
: { ok: false, mode: MODE, code: r.code || 'offline', artist: null };
});
},
peek: function (fixed) {
return LIVE ? { final: false, artists: [] } : { final: true, artists: own(fixed) };
},
_: {
tidy: tidy, fromRow: fromRow, byName: byName, plain: plain, hostIs: hostIs, https: https,
str: str, fail: fail, safe: safe, oops: oops, run: run, HANDED: HANDED, showDb: showDb, datesOf: datesOf
}
};
})();
(function () {
if (typeof document === 'undefined') return;
if (typeof CSS !== 'undefined' && CSS.supports && !CSS.supports('zoom', '2')) return;
var DESIGN = 1440;
var MIN_H = 680;
var root = document.documentElement;
var mine = false;
function nativeWorks() {
var z = parseFloat(getComputedStyle(root).zoom);
return !(window.innerWidth > DESIGN + 1 && (!z || z === 1));
}
function apply() {
if (!mine && nativeWorks()) return;
var w = window.innerWidth, h = window.innerHeight;
var bz = w > DESIGN ? Math.max(1, Math.min(w / DESIGN, h / MIN_H)) : 1;
var s = root.style;
if (bz === 1) {
if (mine) ['zoom', '--bz', '--vw', '--vh', '--svh', '--dvh', '--lvh', '--q'].forEach(function (p) { s.removeProperty(p); });
mine = false;
return;
}
mine = true;
var vw = (w / 100 / bz).toFixed(3) + 'px';
var vh = (h / 100 / bz).toFixed(3) + 'px';
s.setProperty('--bz', bz.toFixed(5));
s.setProperty('--vw', vw);
s.setProperty('--vh', vh);
s.setProperty('--svh', vh);
s.setProperty('--dvh', vh);
s.setProperty('--lvh', vh);
if (root.classList.contains('cqz')) s.setProperty('--q', (1 / bz).toFixed(5));
s.zoom = bz.toFixed(5);
}
var wait = 0;
function soon() { clearTimeout(wait); wait = setTimeout(apply, 60); }
apply();
window.addEventListener('resize', soon);
window.addEventListener('load', apply);
})();
(function () {
var B = window.BOOKD;
if (typeof document === 'undefined' || !B) return;
var PAGES = ['index', 'roster', 'about', 'artists', 'contact', 'waitlist', 'terms'];
var page = (location.pathname.split('/').pop() || 'index').replace(/\.html$/, '') || 'index';
var inStudio = false;
var inPreview = false, previewRows = null;
try { inStudio = window.name === 'bookd-studio' && window.parent !== window; } catch (e) {}
try {
inPreview = window.name === 'bookd-preview' && window.parent !== window && typeof window.parent.bookdPreviewRows === 'function';
if (inPreview) previewRows = window.parent.bookdPreviewRows(page) || [];
} catch (e) { inPreview = false; }
var SKIP = 'script, style, noscript, x-dc, svg, select, option, textarea, input, [contenteditable], .vh, .sr-only, .skip, header, nav, footer, a[href="/__backend-off"], .tcard, .lineup, .rt, .rg-grid, [aria-live], [data-noedit]';
function norm(s) { return String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim(); }
function wordy(s) { return s.length >= 2 && /[A-Za-z]/.test(s); }
function fileOf(u) { return String(u || '').split(/[?#]/)[0].split('/').pop(); }
function skipped(el) { return !el || !el.closest || !!el.closest(SKIP); }
function wordGroup(el) {
if (!el || el.nodeType !== 1) return null;
var head = /^H[1-4]$/.test(el.tagName), c, out = [];
for (c = el.firstChild; c; c = c.nextSibling) {
if (c.nodeType === 3) { if (/\S/.test(c.data.replace(/ /g, ' '))) { if (!head) return null; out.push(c); } continue; }
if (c.nodeType !== 1) return null;
if (c.tagName === 'BR') { if (!head) return null; continue; }
if (c.tagName !== 'SPAN' || c.childNodes.length !== 1 || c.firstChild.nodeType !== 3) return null;
out.push(c.firstChild);
}
return out.length >= 2 ? out : null;
}
function groupText(nodes) { return norm(nodes.map(function (n) { return n.data.replace(/​/g, ''); }).join(' ')); }
function groupOf(n) {
var pe = n.parentElement, g;
if (!pe) return null;
g = wordGroup(pe);
if (g && g.indexOf(n) >= 0) return { el: pe, nodes: g };
if (pe.tagName === 'SPAN' && pe.parentElement) { g = wordGroup(pe.parentElement); if (g && g.indexOf(n) >= 0) return { el: pe.parentElement, nodes: g }; }
return null;
}
function textNodes(root) {
var out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n;
while ((n = w.nextNode())) if (n.parentElement && !skipped(n.parentElement)) out.push(n);
return out;
}
function scan() {
var seen = {}, out = [], body = document.body;
function label(el) {
for (var p = el.parentElement, h; p && p !== body; p = p.parentElement) {
h = p.querySelector('h1, h2, h3');
if (h && !skipped(h)) return norm(textNodes(h).map(function (n) { return n.data; }).join(' ')).slice(0, 60);
}
return '';
}
function kindOf(el) {
var b = el.closest('h1, h2, h3, h4, button, a, label, li, dt, dd, p');
var t = b ? b.tagName : '';
return /^H[1-4]$/.test(t) ? 'Headline' : t === 'BUTTON' || (t === 'A' && /btn|go|pill/.test(b.className)) ? 'Button' : t === 'A' ? 'Link' : t === 'LABEL' ? 'Label' : 'Text';
}
function boxOf(el) { var r = el.getBoundingClientRect(); return r.width > 8 && r.height > 8 ? [Math.round(r.width), Math.round(r.height)] : null; }
var all = body.querySelectorAll('*'), i, el, c, k;
for (i = 0; i < all.length; i++) {
el = all[i];
if (skipped(el)) continue;
if (el.tagName === 'IMG') {
k = fileOf(el.getAttribute('src'));
if (/^[0-9a-f]{32}\.(jpg|png|webp)$/.test(k) && !seen['i' + k]) { seen['i' + k] = 1; out.push({ kind: 'image', k: k, src: el.currentSrc || el.src, alt: el.alt || '', where: label(el), box: boxOf(el), _el: el }); }
continue;
}
if (el.tagName === 'VIDEO') {
k = fileOf(el.getAttribute('data-src') || el.getAttribute('src'));
if (/^[0-9a-f]{32}\.(mp4|webm)$/.test(k) && !seen['v' + k]) {
seen['v' + k] = 1;
out.push({ kind: 'video', k: k, src: new URL(el.getAttribute('data-src') || el.getAttribute('src'), location.href).href, where: label(el), _el: el });
}
continue;
}
var grp = wordGroup(el);
if (grp) {
k = groupText(grp);
if (wordy(k) && !seen['t' + k]) { seen['t' + k] = 1; out.push({ kind: 'text', k: k, what: kindOf(el), where: label(el), _el: el }); }
continue;
}
if (el.tagName === 'SPAN' && wordGroup(el.parentElement)) continue;
for (c = el.firstChild; c; c = c.nextSibling) {
if (c.nodeType !== 3) continue;
k = norm(c.data);
if (wordy(k) && !seen['t' + k]) { seen['t' + k] = 1; out.push({ kind: 'text', k: k, what: kindOf(el), where: label(el), _el: el }); }
}
}
var main = body.querySelector('main'), secs = [], blks = [];
function count(box) { var n = 0, j; for (j = 0; j < out.length; j++) if (box.contains(out[j]._el)) n++; return n; }
out.forEach(function (u) {
var e = u._el, s = e.closest('section'), q;
if (!s) { for (q = e; q.parentElement && q.parentElement !== main && q.parentElement !== body; q = q.parentElement); s = q; }
if (secs.indexOf(s) < 0) secs.push(s);
u.sec = secs.indexOf(s);
var h = s.querySelector('h1, h2, h3');
u.secHead = h && !skipped(h) ? norm(textNodes(h).map(function (n) { return n.data; }).join(' ')).slice(0, 60) : '';
u.secId = (s.id || '') + '|' + String(s.className || '').split(' ')[0] + '|' + (s.getAttribute('aria-label') || '');
var best = null;
for (q = e.parentElement; q && q !== s && s.contains(q); q = q.parentElement) { var n = count(q); if (n > 6) break; if (n >= 2) best = q; }
if (best) { if (blks.indexOf(best) < 0) blks.push(best); u.blk = blks.indexOf(best); } else u.blk = -1;
});
out.forEach(function (u) { delete u._el; });
return out;
}
B.content = { page: page, pages: PAGES.slice(), norm: norm, scan: scan, studio: inStudio, preview: inPreview };
if (!inStudio && !inPreview && B.ready && B._ && B._.sb && page !== 'studio' && page !== 'admin') {
try {
var host = location.hostname, dnt = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
if (host !== 'localhost' && host !== '127.0.0.1' && !dnt) {
var day = new Date().toISOString().slice(0, 10), first = false, ref = '';
try { first = localStorage.getItem('bookd.visit') !== day; if (first) localStorage.setItem('bookd.visit', day); } catch (e) {}
try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) {}
if (ref === host.replace(/^www\./, '')) ref = '';
B._.sb.rpc('log_visit', { p_path: /^[a-z0-9-]{1,40}$/.test(page) ? page : 'other', p_ref: ref, p_new: first }).then(function () {}, function () {});
}
} catch (e) {}
}
if (inStudio || PAGES.indexOf(page) < 0) return;
var KEY = 'bookd.content.' + page;
var rows = { text: {}, image: {}, video: {}, still: {} };
var putText = new WeakMap();
var builtText = new WeakMap();
var builtAttr = new WeakMap();
function take(list) {
var r = { text: {}, image: {}, video: {}, still: {} };
(list || []).forEach(function (x) { if (x && r[x.kind] && typeof x.k === 'string' && typeof x.v === 'string' && x.v) r[x.kind][x.k] = x.v; });
return r;
}
if (inPreview) rows = take(previewRows);
else try { rows = take(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) {}
var builtGroup = new WeakMap();
function doGroup(el, nodes) {
var b = builtGroup.get(el), now = groupText(nodes), to, words, i, at = 0;
if (b && now !== b.k && now !== b.put && now !== norm(rows.text[b.k] || b.k)) b = undefined;
var k = b ? b.k : now;
to = rows.text[k];
if (to === undefined) {
if (!b) return;
to = b.k; builtGroup.delete(el);
} else if (!b) { b = { k: k, counts: nodes.map(function (n) { return norm(n.data).split(' ').length; }) }; builtGroup.set(el, b); }
if (now === norm(to)) return;
words = norm(to).split(' ');
if (b) b.put = norm(to);
for (i = 0; i < nodes.length; i++) {
var take = i < nodes.length - 1 ? b.counts[i] : words.length, w = words.slice(at, at + take).join(' ') || '​';
at += take;
if (nodes[i].data !== w) nodes[i].data = w;
}
}
function lines(s) { return String(s || '').split('\n').map(norm).join('\n').trim(); }
function showLines(n, on) {
var pe = n.parentElement;
if (!pe) return;
if (on) { if (!pe.hasAttribute('data-lines')) { pe.setAttribute('data-lines', ''); pe.style.whiteSpace = 'pre-line'; } }
else if (pe.hasAttribute('data-lines')) { pe.removeAttribute('data-lines'); pe.style.whiteSpace = ''; }
}
function doText(n) {
var grp = groupOf(n);
if (grp) { doGroup(grp.el, grp.nodes); return; }
var was = builtText.get(n), now = norm(n.data), to;
if (was !== undefined && now !== norm(rows.text[was] || was) && now !== was && now !== putText.get(n)) { was = undefined; builtText.delete(n); }
var k = was !== undefined ? was : now;
if (!wordy(k)) return;
to = rows.text[k];
if (to !== undefined) {
var multi = to.indexOf('\n') >= 0;
if (multi ? lines(n.data) !== lines(to) : now !== norm(to)) { builtText.set(n, k); putText.set(n, norm(to)); n.data = (/^\s/.test(n.data) ? ' ' : '') + (multi ? lines(to) : to) + (/\s$/.test(n.data) ? ' ' : ''); }
else builtText.set(n, k);
showLines(n, multi);
} else if (was !== undefined) {
showLines(n, false);
n.data = (/^\s/.test(n.data) ? ' ' : '') + was + (/\s$/.test(n.data) ? ' ' : '');
builtText.delete(n);
}
}
function setAttr(el, name, v) { if (v == null) el.removeAttribute(name); else if (el.getAttribute(name) !== v) el.setAttribute(name, v); }
function doMedia(el) {
var b = builtAttr.get(el), k, to;
if (el.tagName === 'IMG') {
if (!b) { b = { src: el.getAttribute('src'), srcset: el.getAttribute('srcset') }; builtAttr.set(el, b); }
to = rows.image[fileOf(b.src)];
if (to) { setAttr(el, 'srcset', null); setAttr(el, 'src', to); }
else { setAttr(el, 'src', b.src); setAttr(el, 'srcset', b.srcset); }
return;
}
if (!b) {
b = {};
['src', 'data-src', 'data-src-phone', 'data-still', 'data-still-phone', 'poster'].forEach(function (a) { b[a] = el.getAttribute(a); });
builtAttr.set(el, b);
}
k = fileOf(b['data-src'] || b.src);
to = rows.video[k];
if (to) {
var still = rows.still[k] || null;
setAttr(el, 'data-src-phone', null); setAttr(el, 'data-still-phone', null);
if (b['data-src'] != null) setAttr(el, 'data-src', to);
if (b['data-still'] != null || still) setAttr(el, 'data-still', still);
if (b.poster != null || (still && b['data-still'] == null)) setAttr(el, 'poster', still);
if (el.getAttribute('src') && el.getAttribute('src') !== to) { el.setAttribute('src', to); try { el.load(); if (el.autoplay || !el.paused) el.play().catch(function () {}); } catch (e) {} }
if (still && el.style && /url\(/.test(el.style.backgroundImage || '')) el.style.backgroundImage = 'url("' + still + '")';
} else {
['data-src', 'data-src-phone', 'data-still', 'data-still-phone', 'poster'].forEach(function (a) { setAttr(el, a, b[a]); });
}
}
function sweep(root) {
if (!root) return;
if (root.nodeType === 3) { if (root.parentElement && !skipped(root.parentElement)) doText(root); return; }
if (root.nodeType !== 1 || skipped(root)) return;
textNodes(root).forEach(doText);
var m = root.querySelectorAll ? root.querySelectorAll('img, video') : [], i;
if (root.tagName === 'IMG' || root.tagName === 'VIDEO') doMedia(root);
for (i = 0; i < m.length; i++) if (!skipped(m[i])) doMedia(m[i]);
}
function any() { return Object.keys(rows.text).length || Object.keys(rows.image).length || Object.keys(rows.video).length; }
var watching = false;
function watch() {
if (watching || !document.documentElement) return;
watching = true;
new MutationObserver(function (ms) {
for (var i = 0; i < ms.length; i++) {
var m = ms[i], j;
if (m.type === 'characterData') sweep(m.target);
else if (m.type === 'attributes') { if (!skipped(m.target)) doMedia(m.target); }
else for (j = 0; j < m.addedNodes.length; j++) sweep(m.addedNodes[j]);
}
}).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src', 'data-src', 'data-still'] });
}
function apply() { if (document.body) sweep(document.body); }
if (any()) { watch(); apply(); }
var ring = null, ringTimer = 0;
function find(kind, k) {
var i, list, b;
if (kind === 'text') {
list = textNodes(document.body);
for (i = 0; i < list.length; i++) {
var g = groupOf(list[i]);
if (g) { b = builtGroup.get(g.el); if ((b ? b.k : groupText(g.nodes)) === k) return g.el; continue; }
b = builtText.get(list[i]);
if ((b !== undefined ? b : norm(list[i].data)) === k) return list[i].parentElement;
}
return null;
}
list = document.body.querySelectorAll(kind === 'image' ? 'img' : 'video');
for (i = 0; i < list.length; i++) {
if (skipped(list[i])) continue;
b = builtAttr.get(list[i]);
if (fileOf(b ? (b['data-src'] || b.src) : (list[i].getAttribute('data-src') || list[i].getAttribute('src'))) === k) return list[i];
}
return null;
}
function locate(kind, k) {
var el = find(kind, k);
if (!el) return false;
try { el.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { el.scrollIntoView(); }
if (!ring) {
ring = document.createElement('div');
ring.setAttribute('aria-hidden', 'true'); ring.setAttribute('data-noedit', '');
ring.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #d31110;border-radius:10px;box-shadow:0 0 0 9999px rgba(0,0,0,.28);transition:opacity .3s;';
document.body.appendChild(ring);
}
var until = Date.now() + 6000;
clearInterval(ringTimer);
ring.style.opacity = '1';
ringTimer = setInterval(function () {
var r = el.getBoundingClientRect();
ring.style.left = (r.left - 8) + 'px'; ring.style.top = (r.top - 8) + 'px'; ring.style.width = (r.width + 16) + 'px'; ring.style.height = (r.height + 16) + 'px';
if (Date.now() > until) { clearInterval(ringTimer); ring.style.opacity = '0'; }
}, 60);
return true;
}
B.content.locate = locate;
if (inPreview) { watch(); apply(); return; }
function contentRows() {
var ask = function () { return B._.sb.from('site_content').select('kind, k, v').eq('page', page); };
var e = window.BOOKD_EARLY, pre = e && e.page === page ? e.content : null;
if (!pre || typeof pre.then !== 'function') return Promise.resolve(ask());
e.content = null;
return pre.then(function (rows) { return Array.isArray(rows) ? { data: rows, error: null } : ask(); }, ask);
}
if (B.ready && B._ && B._.sb) {
contentRows().then(function (r) {
if (r.error || !r.data) return;
var fresh = JSON.stringify(r.data), old = null;
try { old = localStorage.getItem(KEY); } catch (e) {}
try { if (r.data.length) localStorage.setItem(KEY, fresh); else localStorage.removeItem(KEY); } catch (e) {}
if (fresh === old || (!r.data.length && !old)) return;
rows = take(r.data);
watch(); apply();
}, function () {});
}
})();
(function () {
if (typeof document === 'undefined') return;
var PICK = 'button,.btn,.btn-main,.btn-quiet,.k6book';
var SKIP = '[aria-pressed],[aria-current],[role="tab"],[role="switch"],[aria-checked],.navmenu,.qf-day,.k6trk,.tile';
var PROPS = ['background', 'color', 'opacity', 'box-shadow', 'outline'];
var BLACK = '#000000', RED = '#d31110', CREAM = '#fffde9', WHITE = '#ffffff', DEEP = '#a50d0c';
var FILL = { black: BLACK, red: RED, deep: DEEP, light: CREAM };
var mouse = window.matchMedia ? window.matchMedia('(hover:hover) and (pointer:fine)') : { matches: true };
var hovered = null, focused = null;
var worn = [];
function parse(css) {
var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/.exec(css || '');
return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
}
function tone(css) {
var p = parse(css);
if (!p || p.a < 0.9) return '';
if (p.r < 24 && p.g < 24 && p.b < 24) return 'black';
if (p.r > 150 && p.g < 70 && p.b < 70) return 'red';
if (p.r > 215 && p.g > 215 && p.b > 190) return 'light';
return '';
}
window.BOOKD.tone = tone;
function behind(el) {
for (var e = el.parentElement; e; e = e.parentElement) {
var hint = e.getAttribute('data-bg');
if (hint === 'light' || hint === 'black' || hint === 'red') return hint;
var bg = getComputedStyle(e).backgroundColor;
var p = parse(bg);
if (p && p.a >= 0.5) return tone(bg);
}
return 'light';
}
function target(own, back) {
if (own === 'red') return back === 'black' ? 'light' : 'black';
if (own === 'black') return back === 'light' ? 'red' : 'light';
if (own === 'light') return back === 'red' ? 'deep' : 'red';
return '';
}
function off(el) {
return el.disabled || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-busy') === 'true';
}
function wearing(el) {
for (var i = 0; i < worn.length; i++) if (worn[i].el === el) return i;
return -1;
}
function wear(el) {
if (wearing(el) >= 0) return;
var to = target(el.getAttribute('data-rest'), behind(el));
if (!to) return;
var saved = {};
for (var i = 0; i < PROPS.length; i++) {
var p = PROPS[i];
saved[p] = [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)];
}
worn.push({ el: el, saved: saved });
el.style.setProperty('background', FILL[to], 'important');
el.style.setProperty('color', to === 'light' ? BLACK : WHITE, 'important');
el.style.setProperty('opacity', '1', 'important');
el.style.setProperty('box-shadow', 'none', 'important');
el.style.setProperty('outline', 'none', 'important');
}
function shed(el) {
var i = wearing(el);
if (i < 0) return;
var saved = worn.splice(i, 1)[0].saved;
for (var j = 0; j < PROPS.length; j++) {
var p = PROPS[j], prev = saved[p];
if (prev[0]) el.style.setProperty(p, prev[0], prev[1]);
else el.style.removeProperty(p);
}
}
function sync(el) {
if (!el) return;
if (el.isConnected && (el === hovered || el === focused) && !el.matches(SKIP) && !off(el)) wear(el);
else shed(el);
}
function note() {
for (var j = worn.length - 1; j >= 0; j--) {
if (!worn[j].el.isConnected) worn.splice(j, 1);
}
var all = document.querySelectorAll(PICK);
var reads = [];
for (var i = 0; i < all.length; i++) {
var el = all[i];
if (el === hovered || el === focused || el.matches(':hover')) continue;
reads.push([el, tone(getComputedStyle(el).backgroundColor)]);
}
for (var k = 0; k < reads.length; k++) {
var item = reads[k][0], n = reads[k][1];
if (item.getAttribute('data-rest') !== n) {
if (n) item.setAttribute('data-rest', n);
else item.removeAttribute('data-rest');
}
}
}
function refresh() {
note();
sync(hovered);
sync(focused);
}
var wait = 0;
function soon() { clearTimeout(wait); wait = setTimeout(refresh, 180); }
document.addEventListener('mouseover', function (ev) {
var el = mouse.matches && ev.target && ev.target.closest ? ev.target.closest(PICK) : null;
if (el === hovered) return;
var was = hovered;
hovered = el;
sync(was);
sync(el);
}, true);
function unhover() {
var was = hovered;
hovered = null;
sync(was);
}
document.documentElement.addEventListener('mouseleave', unhover);
window.addEventListener('blur', unhover);
document.addEventListener('focusin', function (ev) {
var was = focused;
var el = ev.target && ev.target.closest ? ev.target.closest(PICK) : null;
focused = el && ev.target.matches(':focus-visible') ? el : null;
sync(was);
sync(focused);
});
document.addEventListener('focusout', function () {
var was = focused;
focused = null;
sync(was);
});
document.addEventListener('keydown', function () {
setTimeout(function () {
var a = document.activeElement;
var el = a && a.closest ? a.closest(PICK) : null;
if (!el || el === focused || !a.matches(':focus-visible')) return;
var was = focused;
focused = el;
sync(was);
sync(el);
}, 0);
}, true);
document.addEventListener('click', function () { setTimeout(refresh, 0); }, true);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', note);
else note();
window.addEventListener('load', soon);
new MutationObserver(soon).observe(document.documentElement, {
childList: true,
subtree: true,
attributes: true,
attributeFilter: ['class', 'disabled', 'aria-pressed', 'aria-disabled', 'aria-busy', 'data-bg']
});
})();
(function () {
var B = window.BOOKD; if (!B.ready) return;
var _ = B._, sb = _.sb;
B.me = {
city: function () {
return _.guard(_.session().then(function (u) {
if (!u) return { ok: true, city: '' };
return sb.from('profiles').select('city').eq('id', u.id).maybeSingle().then(function (q) {
return _.bad(q) || { ok: true, city: (q.data && q.data.city) || '' };
});
}));
}
};
})();
(function () {
if (typeof document === 'undefined') return;
var st = document.createElement('style');
st.setAttribute('data-bookd', 'navfit');
st.textContent = '@media (min-width:761px) and (max-width:899px){header:has(.navlogin[href]:not([href=""]):not([href*="login" i])) .navbook{display:none !important}}';
document.head.appendChild(st);
})();
(function () {
if (typeof document === 'undefined') return;
if (/(^|\/)(login|account|admin|inbox|enter|waitlist|requests|messages|cancel|build|studio)(\.html)?\/?$/i.test(location.pathname)) return;
var tone = window.BOOKD.tone;
var PAPER = 'assets/cf699f6d9a6dbdaeda4a3bf15b059089.webp';
var INK = 'assets/4ee977fd2a36a4622cc8b5daf4397af7.webp';
var INK_K = 'assets/405e93944cc776c647a72c223516ece6.webp';
var TILE = 512;
var BIG = 0.9;
var TALL = 140;
var PINNED = '.reveal-stage';
var EDIT = '[class^="pe-"], [class*=" pe-"]';
var EASE_IN = '#how, .hc-chaos';
var VEIL = { black: 'linear-gradient(rgba(0,0,0,.6) 0,rgba(0,0,0,.3) 50px,rgba(0,0,0,.1) 100px,rgba(0,0,0,0) 140px)' };
var LOOK = {
light: { img: 'url(' + PAPER + ')', blend: 'multiply', n: 1 },
red: { img: 'url(' + INK + '),url(' + PAPER + ')', blend: 'screen,multiply', n: 2 },
black: { img: 'url(' + INK_K + ')', blend: 'screen', n: 1 }
};
var FLOOR = { black: '#000000', red: '#d31110', light: '#fffde9' };
var seen = new WeakMap();
var done = [];
var mutating = false;
function layers(v) {
var out = [], depth = 0, cur = '';
for (var i = 0; i < v.length; i++) {
var ch = v.charAt(i);
if (ch === '(') depth++;
else if (ch === ')') depth--;
if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; }
else cur += ch;
}
if (cur.trim()) out.push(cur.trim());
return out;
}
function fill(v, n) {
var a = layers(v), out = [];
for (var i = 0; i < n; i++) out.push(a[i % a.length] || a[0]);
return out;
}
function rep(v, n) {
var out = [];
for (var i = 0; i < n; i++) out.push(v);
return out;
}
function put(el, p, v) { el.style.setProperty(p, v, 'important'); }
function where(el) {
var x = 0, y = 0;
for (var e = el; e; e = e.offsetParent) {
x += e.offsetLeft || 0;
y += e.offsetTop || 0;
}
return { x: x, y: y };
}
function mod(v) { return ((Math.round(v) % TILE) + TILE) % TILE; }
var wiped = typeof MutationObserver !== 'undefined' ? new MutationObserver(function () {
for (var i = 0; i < done.length; i++) {
if (done[i].bg && done[i].el.isConnected && !done[i].el.style.getPropertyValue('background-image')) { if (!mutating) { mutating = true; try { line(); } finally { mutating = false; } } return; }
}
}) : null;
function dress(el, k, fade) {
var L = LOOK[k];
var cs = getComputedStyle(el);
var g = fade ? layers(fade) : [];
var rest = g.length ? fill(cs.backgroundPosition, g.length) : [];
var veil = VEIL[k] && el.matches(EASE_IN) ? [VEIL[k]] : [];
put(el, 'background-image', veil.concat([L.img], g).join(','));
put(el, 'background-size', rep('100% 300px', veil.length).concat(rep(TILE + 'px ' + TILE + 'px', L.n), g.length ? fill(cs.backgroundSize, g.length) : []).join(','));
put(el, 'background-repeat', rep('no-repeat', veil.length).concat(rep('repeat', L.n), g.length ? fill(cs.backgroundRepeat, g.length) : []).join(','));
put(el, 'background-blend-mode', rep('normal', veil.length).concat([L.blend], rep('normal', g.length)).join(','));
el.style.setProperty('--pp-img', L.img);
el.style.setProperty('--pp-blend', L.blend);
el.setAttribute('data-paper', k);
if (wiped) wiped.observe(el, { attributes: true, attributeFilter: ['style'] });
var held = false;
for (var p = el.parentElement; p && !held; p = p.parentElement) {
var pp = getComputedStyle(p).position;
held = pp === 'sticky' || pp === 'fixed';
}
var rec = { el: el, n: L.n, rest: rest, bg: true, pre: rep('0px 0px', veil.length), pin: held, k: k, fade: fade };
for (var idx = 0; idx < done.length; idx++) {
if (done[idx].el === el) { if (done[idx].pin) rec.pin = true; done[idx] = rec; return; }
}
done.push(rec);
}
function line() {
var coords = [];
for (var r = 0; r < done.length; r++) {
var o = done[r];
if (o.bg && o.el.isConnected && !o.el.style.getPropertyValue('background-image')) dress(o.el, o.k, o.fade);
}
for (var i = done.length - 1; i >= 0; i--) {
if (!done[i].el.isConnected) { done.splice(i, 1); continue; }
coords.push([done[i], done[i].pin ? { x: 0, y: 0 } : where(done[i].el)]);
}
for (var j = 0; j < coords.length; j++) {
var d = coords[j][0], w = coords[j][1];
var x = d.pin ? '0px' : -mod(w.x) + 'px';
var y = d.pin ? '0px' : -mod(w.y) + 'px';
if (d.bg) put(d.el, 'background-position', (d.pre || []).concat(rep(x + ' ' + y, d.n), d.rest).join(','));
d.el.style.setProperty('--pp-x', x);
d.el.style.setProperty('--pp-y', y);
}
}
function mark() {
mutating = true;
try {
var all = document.querySelectorAll('body, section, footer, header, main, div');
var vw = document.documentElement.clientWidth;
for (var i = 0; i < all.length; i++) {
var el = all[i];
var isRip = el.classList.contains('rip');
var pin = el.matches(PINNED);
var prev = seen.get(el);
if (prev === true) continue;
if (el !== document.body) {
var r = el.getBoundingClientRect();
if (!r.width || (!isRip && (r.width < vw * BIG || r.height < TALL))) continue;
}
if (el.closest(EDIT)) { seen.set(el, true); continue; }
if (!pin && el.closest(PINNED)) { seen.set(el, true); continue; }
var cs = getComputedStyle(el);
if (isRip) {
seen.set(el, true);
var probe = document.createElement('i');
probe.style.color = cs.getPropertyValue('--rip') || '#000';
el.appendChild(probe);
var rk = tone(getComputedStyle(probe).color);
el.removeChild(probe);
if (rk) {
el.style.setProperty('--pp-img', LOOK[rk].img);
el.style.setProperty('--pp-blend', LOOK[rk].blend);
done.push({ el: el, n: 0, rest: [], bg: false });
}
continue;
}
if (pin) {
seen.set(el, true);
put(el, 'background-color', FLOOR.black);
dress(el, 'black', '');
done[done.length - 1].pin = true;
continue;
}
if (cs.position === 'fixed' || cs.position === 'sticky') { seen.set(el, true); continue; }
var img = cs.backgroundImage;
var k = tone(cs.backgroundColor);
if (prev && prev === k) continue;
if (img === 'none') {
if (k) { seen.set(el, k); dress(el, k, ''); }
else seen.set(el, true);
continue;
}
if (img.indexOf(PAPER) > -1 || img.indexOf(INK) > -1 || img.indexOf(INK_K) > -1) {
var kind = k || (img.indexOf(INK_K) > -1 ? 'black' : img.indexOf(INK) > -1 ? 'red' : 'light');
if (prev !== kind) { seen.set(el, kind); dress(el, kind, ''); }
continue;
}
if (img.indexOf('url(') > -1) { seen.set(el, true); continue; }
if (!k) {
k = tone((/rgba?\([^)]*\)/.exec(img) || [''])[0]);
if (k) put(el, 'background-color', FLOOR[k]);
}
if (k) { seen.set(el, k); dress(el, k, img); }
else seen.set(el, true);
}
line();
} finally {
mutating = false;
}
}
var wait = 0;
function soon() {
if (mutating) return;
clearTimeout(wait);
wait = setTimeout(mark, 200);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mark);
else mark();
window.addEventListener('load', soon);
window.addEventListener('resize', soon);
new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(soon).observe(document.body);
})();
(function () {
var B = window.BOOKD;
if (!B.ready) return;
var _ = B._;
var sb = _.sb;
function whole(v) {
var raw = String(v == null ? '' : v);
var m = /(-\s*[$€£]?\s*|[$€£]\s*-\s*)?(\d[\d.,]*)\s*(k\b)?/i.exec(raw);
if (!m || m[1]) return null;
var num = m[2].replace(/[.,]+$/, '');
var hasK = !!m[3];
if (!hasK && /^\s*(?:-|\u2013|\u2014|to)\s*[$\u20ac\u00a3]?\s*\d[\d.,]*\s*k\b/i.test(raw.slice(m.index + m[0].length))) hasK = true;
var t;
if (hasK) {
if ((num.match(/[.,]/g) || []).length > 1) return null;
t = num.replace(',', '.');
} else {
var seps = num.match(/[.,]/g) || [];
if (seps.length > 1 && !/^\d{1,3}([.,]\d{3})+$/.test(num)) return null;
t = num.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
}
var n = parseFloat(t);
if (!isFinite(n)) return null;
n = Math.round(hasK ? n * 1000 : n);
return n >= 1 && n <= 10000000 ? n : null;
}
B.requests = {
whole: whole,
send: function (o) {
o = o || {};
return _.guard(_.session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
var date = String(o.date || '');
if (!_.isDate(date) || !_.clip(o.where, 120) || !_.clip(o.slug, 60)) return { ok: false, code: 'invalid' };
return sb.from('booking_requests').insert({
dj_slug: _.clip(o.slug, 60).toLowerCase(),
party_date: date,
place: _.clip(o.where, 120),
guests: whole(o.guests),
budget: whole(o.budget),
note: _.clip(o.note, 2000)
}).select('id').single().then(function (r) {
if (!r.error) return { ok: true, id: r.data.id };
var c = String(r.error.code || '');
var m = String(r.error.message || '');
if (c === '23505') return { ok: false, code: 'twice' };
if (c === 'BK409') return { ok: false, code: 'notYet' };
if (c === '42501' && /regular account/i.test(m)) return { ok: false, code: 'notHost' };
return _.bad(r);
});
}));
}
};
})();
(function () {
var B = window.BOOKD;
var CW = 952, PW = 800, X0 = (CW - PW) / 2, Y0 = 56, TALL = 1064;
var MAX_CACHE = 48;
var made = {};
var order = [];
function hash(s) {
var h = 2166136261;
s = String(s);
for (var i = 0; i < s.length; i++) {
h ^= s.charCodeAt(i);
h = Math.imul(h, 16777619);
}
return h >>> 0;
}
function rng(a) {
return function () {
a |= 0;
a = (a + 0x6D2B79F5) | 0;
var t = Math.imul(a ^ (a >>> 15), 1 | a);
t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
}
function lat(seed, i) {
var h = Math.imul(i ^ seed, 2654435761);
h ^= h >>> 15;
h = Math.imul(h, 2246822519);
h ^= h >>> 13;
return (h >>> 0) / 4294967296;
}
function n1(seed, x) {
var i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
return lat(seed, i) * (1 - u) + lat(seed, i + 1) * u;
}
function rip(seed, x) {
return (n1(seed, x / 170) - 0.5) * 1.5
+ (n1(seed + 11, x / 46) - 0.5) * 0.7
+ (n1(seed + 23, x / 13) - 0.5) * 0.34
+ (n1(seed + 37, x / 4) - 0.5) * 0.16;
}
function speckTile(rand, lo, hi, alpha) {
var c = document.createElement('canvas');
c.width = c.height = 128;
var x = c.getContext('2d');
var d = x.createImageData(128, 128);
for (var i = 0; i < d.data.length; i += 4) {
var v = lo + rand() * (hi - lo);
d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
d.data[i + 3] = alpha * 255 * rand();
}
x.putImageData(d, 0, 0);
return c;
}
function outline(ctx, p, grow) {
var s = p.seed, x, y, st = 3;
var edge = function (k, t) {
if (!grow) return 0;
var n = n1(s + 300 + k * 17, t / 60);
var f = n1(s + 340 + k * 17, t / 5);
return p.white[k] * (1.1 + 9 * Math.max(0, n - 0.56) * 2.4 + f * 1.3);
};
ctx.beginPath();
for (x = p.l; x <= p.r; x += st) {
y = p.t + rip(s + 1, x) * p.amp - edge(0, x);
if (x === p.l) ctx.moveTo(x, y); else ctx.lineTo(x, y);
}
for (y = p.t; y <= p.b; y += st) ctx.lineTo(p.r + (y - p.t) * p.sr + rip(s + 2, y) * p.side + edge(1, y), y);
for (x = p.r + (p.b - p.t) * p.sr; x >= p.l + (p.b - p.t) * p.sl; x -= st) ctx.lineTo(x, p.b + rip(s + 3, x) * p.amp + edge(2, x));
for (y = p.b; y >= p.t; y -= st) ctx.lineTo(p.l + (y - p.t) * p.sl + rip(s + 4, y) * p.side - edge(3, y), y);
ctx.closePath();
}
function draw(img, seedText, pos, ratio, holes) {
var iw = img.naturalWidth || img.width;
var ih = img.naturalHeight || img.height;
if (!iw || !ih) return null;
var seed = hash(seedText), rand = rng(seed);
var PH = ratio > 0 ? Math.round(PW / Math.min(3, Math.max(0.4, ratio))) : TALL;
var CH = PH + 2 * Y0;
var out = document.createElement('canvas');
out.width = CW;
out.height = CH;
var ctx = out.getContext('2d');
var off = document.createElement('canvas');
off.width = CW;
off.height = CH;
var o = off.getContext('2d');
var sc = Math.max(PW / iw, PH / ih), sw = PW / sc, sh = PH / sc;
var m = /(-?[\d.]+)%\s+(-?[\d.]+)%/.exec(pos || '');
var px = m ? +m[1] / 100 : 0.5;
var py = m ? +m[2] / 100 : 0.5;
var sx = (iw - sw) * Math.min(1, Math.max(0, px));
var sy = (ih - sh) * Math.min(1, Math.max(0, py));
var paper = speckTile(rand, 150, 255, 0.16);
var grain = speckTile(rand, 0, 255, 0.09);
rand();
var p = {
seed: seed, t: Y0, b: Y0 + PH,
l: X0 + rand() * 16, r: X0 + PW - rand() * 16,
amp: 9 + rand() * 8, side: 5 + rand() * 5,
sl: (rand() - 0.5) * 0.03, sr: (rand() - 0.5) * 0.03,
white: [1.5 + rand(), 1.1 + rand() * 0.8, 1.3 + rand(), 1.2 + rand() * 0.8]
};
var rot = (rand() - 0.5) * 0.03;
o.save();
outline(o, p, 1);
o.clip();
o.fillStyle = '#f3eee3';
o.fillRect(0, 0, CW, CH);
o.fillStyle = o.createPattern(paper, 'repeat');
o.globalCompositeOperation = 'multiply';
o.fillRect(0, 0, CW, CH);
o.restore();
o.save();
outline(o, p, 0);
o.clip();
o.drawImage(img, sx, sy, sw, sh, X0, Y0, PW, PH);
o.globalCompositeOperation = 'overlay';
o.fillStyle = o.createPattern(grain, 'repeat');
o.fillRect(0, 0, CW, CH);
o.globalCompositeOperation = 'source-over';
var g = o.createLinearGradient(0, p.t, 0, p.b);
g.addColorStop(0, 'rgba(255,255,255,.07)');
g.addColorStop(0.2, 'rgba(255,255,255,0)');
g.addColorStop(0.82, 'rgba(0,0,0,0)');
g.addColorStop(1, 'rgba(0,0,0,.13)');
o.fillStyle = g;
o.fillRect(0, 0, CW, CH);
o.restore();
if (holes) {
var hc = document.createElement('canvas');
hc.width = CW;
hc.height = CH;
var hx = hc.getContext('2d');
hx.fillRect(X0, Y0, PW, PH);
hx.globalCompositeOperation = 'destination-out';
hx.drawImage(img, sx, sy, sw, sh, X0, Y0, PW, PH);
o.globalCompositeOperation = 'destination-out';
o.drawImage(hc, 0, 0);
o.globalCompositeOperation = 'source-over';
}
var cx = (p.l + p.r) / 2, cy = (p.t + p.b) / 2;
ctx.save();
ctx.translate(cx, cy);
ctx.rotate(rot);
ctx.translate(-cx, -cy);
ctx.shadowColor = 'rgba(0,0,0,.42)';
ctx.shadowBlur = 20;
ctx.shadowOffsetX = 5;
ctx.shadowOffsetY = 11;
ctx.drawImage(off, 0, 0);
ctx.shadowColor = 'rgba(0,0,0,.5)';
ctx.shadowBlur = 3;
ctx.shadowOffsetX = 1;
ctx.shadowOffsetY = 2;
ctx.drawImage(off, 0, 0);
ctx.restore();
return out;
}
function evict() {
while (order.length > MAX_CACHE) {
var oldKey = order.shift();
var entry = made[oldKey];
delete made[oldKey];
if (entry) {
entry.then(function (u) {
if (u && u.indexOf('blob:') === 0) {
try { URL.revokeObjectURL(u); } catch (e) {}
}
});
}
}
}
function tear(url, opts) {
opts = opts || {};
var key = url + '|' + (opts.seed || '') + '|' + (opts.pos || '') + '|' + (opts.ratio || '') + (opts.holes ? '|holes' : '');
if (made[key]) return made[key];
var p = new Promise(function (done) {
if (!url || typeof document === 'undefined') { done(''); return; }
var img = new Image();
if (!/^(data|blob):/.test(url)) img.crossOrigin = 'anonymous';
img.onerror = function () {
if (!img.crossOrigin) { done('none'); return; }
var plain = new Image();
plain.onload = function () { done(''); };
plain.onerror = function () { done('none'); };
plain.src = url;
};
img.onload = function () {
try {
var canvas = draw(img, opts.seed || url, opts.pos, opts.ratio, !!opts.holes);
if (!canvas) { done(''); return; }
canvas.toBlob(function (b) { done(b ? URL.createObjectURL(b) : ''); }, 'image/webp', 0.92);
} catch (e) {
console.error('BOOKD tear:', e);
done('');
}
};
img.src = url;
});
made[key] = p;
order.push(key);
p.then(function (res) {
if (!res || res === 'none') {
if (made[key] === p) delete made[key];
var idx = order.indexOf(key);
if (idx >= 0) order.splice(idx, 1);
} else {
evict();
}
});
return p;
}
B.tear = tear;
})();
(function () {
var B = window.BOOKD;
if (!B.ready) return;
var _ = B._;
var sb = _.sb;
B.waitlist = {
join: function (o) {
var email = String(o && o.email != null ? o.email : '').trim();
if (!_.isEmail(email)) return Promise.resolve({ ok: false, code: 'invalid' });
return _.guard(sb.rpc('join_waitlist', { p_email: email }).then(function (r) {
return _.bad(r) || { ok: true };
}));
}
};
})();
(function () {
if (typeof document === 'undefined') return;
var BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, dd, dt, blockquote, figcaption, label, .lede, [class*="lede"], [class*="-sub"], [class*="-hint"], [class*="-note"], .k6ttitle';
var SKIP = 'input, textarea, select, option, script, style, svg, code, pre, [contenteditable], [contenteditable] *, [aria-hidden="true"], .vh, .sr-only, x-dc';
var NB = '\u00a0';
var MAX_PAIR = 26;
var seen = new WeakMap();
var held = [];
var mutating = false;
function textNodes(el) {
var out = [];
var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
acceptNode: function (n) {
return n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
}
});
for (var n = w.nextNode(); n; n = w.nextNode()) out.push(n);
return out;
}
function spot(el) {
var nodes = textNodes(el);
var text = nodes.map(function (n) { return n.data; }).join('').replace(/\s+$/, '');
if (text.trim().split(/\s+/).length < 3) return null;
var i = text.length - 1;
while (i >= 0 && !/\s/.test(text.charAt(i))) i--;
if (i < 0 || text.charAt(i) === NB) return null;
var start = i;
while (start > 0 && /\s/.test(text.charAt(start - 1)) && text.charAt(start - 1) !== NB) start--;
if (text.slice(start, i + 1).indexOf('\n') >= 0 && el.hasAttribute && el.hasAttribute('data-lines')) return null;
var prev = text.slice(0, start), j = prev.length - 1;
while (j >= 0 && !/\s/.test(prev.charAt(j))) j--;
if (prev.length - j + text.length - i - 1 > MAX_PAIR) return null;
for (var k = 0, at = 0; k < nodes.length; at += nodes[k].data.length, k++) {
var len = nodes[k].data.length;
if (start >= at && i < at + len) return { node: nodes[k], at: start - at, len: i - start + 1 };
if (i < at + len) return { node: nodes[k], at: i - at, len: 1 };
}
return null;
}
function swap(t, ch) {
t.node.data = t.node.data.slice(0, t.at) + ch + t.node.data.slice(t.at + t.len);
t.len = ch.length;
t.data = t.node.data;
}
function run() {
mutating = true;
try {
var els = document.querySelectorAll(BLOCKS);
var todo = [], i, t;
for (i = 0; i < els.length; i++) {
var el = els[i];
if (el.closest(SKIP) || el.querySelector(BLOCKS) || seen.get(el) === el.textContent) continue;
t = spot(el);
if (t) { t.el = el; todo.push(t); }
else seen.set(el, el.textContent);
}
if (!todo.length) return;
for (i = 0; i < todo.length; i++) todo[i].before = todo[i].el.scrollWidth;
for (i = 0; i < todo.length; i++) swap(todo[i], NB);
for (i = 0; i < todo.length; i++) {
t = todo[i];
t.wide = t.el.clientWidth > 0 && t.el.scrollWidth > Math.max(t.before, t.el.clientWidth) + 1;
}
for (i = 0; i < todo.length; i++) {
t = todo[i];
if (t.wide) swap(t, ' ');
else held.push(t);
seen.set(t.el, t.el.textContent);
}
} finally {
mutating = false;
}
}
function redo() {
mutating = true;
try {
for (var i = 0; i < held.length; i++) {
if (held[i].el.isConnected && held[i].node.data === held[i].data) swap(held[i], ' ');
}
held = [];
seen = new WeakMap();
} finally {
mutating = false;
}
run();
}
var wait = 0;
function soon() {
if (mutating) return;
clearTimeout(wait);
wait = setTimeout(run, 120);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
else run();
window.addEventListener('load', soon);
if (document.fonts && document.fonts.addEventListener) {
document.fonts.addEventListener('loadingdone', redo);
}
new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
})();