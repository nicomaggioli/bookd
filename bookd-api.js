(function () {
var cfg = window.BOOKD_CONFIG || {};
var lib = window.supabase;
var ready = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && lib && lib.createClient);
var hash = String(location.hash || '');
var arrived = /[#&]type=recovery\b/.test(hash) ? 'recovery' : (/[#&]type=invite\b/.test(hash) ? 'invite' : (/[#&]error(_code)?=/.test(hash) ? 'expired' : ''));
var query = String(location.search || '');
var linkToken = /[?&]token_hash=([A-Za-z0-9_-]{8,200})(?:&|$)/.exec(query);
var linkType = /[?&]type=(signup|email|recovery|invite|email_change)(?:&|$)/.exec(query);
var link = linkToken && linkType ? { token_hash: linkToken[1], type: linkType[1] } : null;
if (link && (link.type === 'recovery' || link.type === 'invite')) arrived = link.type;
var BOOKD = window.BOOKD = { ready: ready, arrived: arrived, who: null, auth: {}, contact: {}, apply: {}, next: {} };
BOOKD.cameBy = link ? link.type : '';
var NEXT = 'bookd.next';
function nextOk(v) { return typeof v === 'string' && v.length <= 200 && /^[A-Za-z0-9][A-Za-z0-9._-]*(#[A-Za-z0-9._~%\/=&+-]*)?$/.test(v); }
BOOKD.next.set = function () {
var file = String(location.pathname || '').split('/').pop() || 'index.html', h = String(location.hash || '');
var v = file + (h.length > 1 ? h : '');
if (!nextOk(v)) v = nextOk(file) ? file : '';
if (!v || /^login(\.html)?$/i.test(file)) return '';
var kept = false;
try { sessionStorage.setItem(NEXT, v); kept = sessionStorage.getItem(NEXT) === v; } catch (e) {}
try { localStorage.setItem(NEXT, JSON.stringify({ v: v, t: Date.now() })); kept = true; } catch (e) {}
return kept ? v : '';
};
BOOKD.next.take = function () {
var v = null, o = null;
try { v = sessionStorage.getItem(NEXT); sessionStorage.removeItem(NEXT); } catch (e) {}
try { o = JSON.parse(localStorage.getItem(NEXT) || 'null'); localStorage.removeItem(NEXT); } catch (e) { o = null; }
if (!nextOk(v)) v = o && typeof o === 'object' && Date.now() - Number(o.t) < 864e5 ? o.v : null;
return nextOk(v) ? v : '';
};
if (!ready) return;
var WHO = 'bookd.who';
function remember(me) {
BOOKD.who = me ? { name: me.name || '', role: me.role || 'host' } : null;
try { if (BOOKD.who) localStorage.setItem(WHO, JSON.stringify(BOOKD.who)); else localStorage.removeItem(WHO); } catch (e) {}
return me;
}
try { var w = JSON.parse(localStorage.getItem(WHO) || 'null'); if (w && typeof w.role === 'string') BOOKD.who = { name: String(w.name || ''), role: w.role }; } catch (e) {}
var sb = lib.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'bookd.auth' }
});
var landed = Promise.resolve({ ok: true });
if (link) {
var linkDone = function () { try { history.replaceState(history.state, '', location.pathname + location.hash); } catch (e) {} };
landed = sb.auth.verifyOtp(link).then(function (r) {
if (!r || !r.error) { linkDone(); return { ok: true }; }
var c = code(r.error);
if (c === 'offline') return { ok: false, code: c };
linkDone(); BOOKD.arrived = 'expired';
return { ok: false, code: 'expired' };
}, function (err) { return { ok: false, code: code(err) }; });
}
BOOKD.landed = landed;
var CLAIM = 'bookd.claim';
try { var cm = /[#&]claim=([0-9a-f]{16})(?![0-9a-f])/.exec(location.hash); if (cm) localStorage.setItem(CLAIM, cm[1]); } catch (e) {}
function claimCode() { try { var c = localStorage.getItem(CLAIM) || ''; return /^[0-9a-f]{16}$/.test(c) ? c : ''; } catch (e) { return ''; } }
var CLAIM_ASKED = 'bookd.claim.asked';
function dropClaim() { try { localStorage.removeItem(CLAIM); sessionStorage.removeItem(CLAIM_ASKED); } catch (e) {} }
function claimNow(user) {
var c = claimCode();
if (!c || !user) return Promise.resolve(false);
var asked = user.id + ':' + c;
try { if (sessionStorage.getItem(CLAIM_ASKED) === asked) return Promise.resolve(false); } catch (e) {}
return sb.rpc('claim_profile', { p_code: c }).then(function (r) {
if (!r || r.error) return false;
if (r.data === true) { dropClaim(); return true; }
try { sessionStorage.setItem(CLAIM_ASKED, asked); } catch (e) {}
return false;
}, function () { return false; });
}
BOOKD.auth.linkWaiting = function () { return !!claimCode(); };
function settle(me) { if (me && me.role === 'dj' && claimCode()) dropClaim(); return me; }
function page(file) { return location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '') + file; }
function code(err) {
if (!err) return 'unknown';
var c = String(err.code || ''), m = String(err.message || '').toLowerCase(), s = err.status || 0;
if (c === 'invalid_credentials' || m.indexOf('invalid login') >= 0) return 'badLogin';
if (c === 'email_not_confirmed' || m.indexOf('not confirmed') >= 0) return 'unconfirmed';
if (c === 'user_already_exists' || c === 'email_exists' || m.indexOf('already registered') >= 0) return 'taken';
if (c === 'same_password' || m.indexOf('different from the old') >= 0) return 'samePw';
if (c === 'weak_password' || m.indexOf('password should') >= 0) return 'weak';
if (s === 429 || c === 'BK429' || c.indexOf('rate_limit') >= 0 || m.indexOf('rate limit') >= 0) return 'rate';
if (c === '23514' || c === '23502' || c === '22001') return 'invalid';
if (c === 'otp_expired' || c === 'session_not_found' || m.indexOf('session missing') >= 0) return 'expired';
if (err.name === 'AuthRetryableFetchError' || err.status === 0 || s === 0 && err.name === 'TypeError') return 'offline';
if (m.indexOf('failed to fetch') >= 0 || m.indexOf('load failed') >= 0 || m.indexOf('fetch failed') >= 0 || m.indexOf('network') >= 0 || m.indexOf('internet connection') >= 0) return 'offline';
return 'unknown';
}
function fail(err) { return { ok: false, code: code(err) }; }
function guard(p) { return p.then(function (r) { return r; }, fail); }
function describe(user) {
if (!user) return Promise.resolve(remember(null));
var meta = user.user_metadata || {};
var me = { id: user.id, email: user.email || '', name: meta.name || '', role: 'host' };
return sb.from('profiles').select('role, display_name').eq('id', user.id).maybeSingle().then(function (r) {
if (!r || r.error) throw (r && r.error ? { code: r.error.code, message: r.error.message, status: r.status } : { message: 'no answer' });
if (r.data) { me.role = r.data.role || 'host'; me.name = r.data.display_name || me.name; }
return remember(me);
});
}
function arrive(user) {
return describe(user).then(function (me) {
if (!me || me.role !== 'host' || !claimCode()) return settle(me);
return claimNow(user).then(function (got) { return got ? describe(user) : me; });
});
}
BOOKD.auth.current = function () {
return guard(landed.then(function () { return sb.auth.getSession(); }).then(function (r) {
var u = r && r.data && r.data.session ? r.data.session.user : null;
return arrive(u).then(function (me) { return { ok: true, user: me }; });
}));
};
BOOKD.auth.signUp = function (o) {
o = o || {};
return guard(sb.auth.signUp({
email: o.email, password: o.password,
options: { data: claimCode() ? { name: o.name || '', claim: claimCode() } : { name: o.name || '' }, emailRedirectTo: page('login.html') }
}).then(function (r) {
if (r.error) return fail(r.error);
var u = r.data && r.data.user;
if (u && u.identities && u.identities.length === 0) return { ok: false, code: 'taken' };
if (!r.data.session) return { ok: true, needsConfirm: true };
return describe(u).then(function (me) { return { ok: true, needsConfirm: false, user: me }; });
}));
};
BOOKD.auth.signIn = function (o) {
o = o || {};
return guard(sb.auth.signInWithPassword({ email: o.email, password: o.password }).then(function (r) {
if (r.error) return fail(r.error);
try { sessionStorage.removeItem(CLAIM_ASKED); } catch (e) {}
return arrive(r.data.user).then(function (me) { return { ok: true, user: me }; });
}));
};
BOOKD.auth.signOut = function () {
remember(null);
return guard(sb.auth.signOut().then(function (r) { return r.error ? fail(r.error) : { ok: true }; }));
};
BOOKD.auth.sendReset = function (email) {
return guard(sb.auth.resetPasswordForEmail(email, { redirectTo: page('login.html') }).then(function (r) {
if (r.error) return fail(r.error);
return { ok: true };
}));
};
BOOKD.auth.setPassword = function (password) {
return guard(sb.auth.updateUser({ password: password }).then(function (r) {
if (r.error) return fail(r.error);
var u = r.data.user;
if (claimCode() && u && u.email) {
return sb.auth.signInWithPassword({ email: u.email, password: password }).then(function (again) {
if (again.error || !again.data || !again.data.user) return describe(u).then(function (me) { return { ok: true, user: me }; });
try { sessionStorage.removeItem(CLAIM_ASKED); } catch (e) {}
return arrive(again.data.user).then(function (me) { return { ok: true, user: me }; });
});
}
return describe(u).then(function (me) { return { ok: true, user: me }; });
}));
};
function add(table, row) {
return guard(sb.from(table).insert(row).then(function (r) {
if (!r.error) return { ok: true };
return fail({ code: r.error.code, message: r.error.message, status: r.status });
}));
}
function clip(v, n) { return String(v == null ? '' : v).trim().slice(0, n); }
function isEmail(v) { v = String(v == null ? '' : v); return v.length <= 200 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v); }
BOOKD.contact.send = function (o) {
o = o || {};
return add('contact_messages', {
name: clip(o.name, 120) || 'No name given', email: clip(o.email, 200),
who: /^(host|dj|agent|other)$/.test(o.who) ? o.who : 'other', message: clip(o.message, 4000)
});
};
BOOKD.apply.send = function (o) {
o = o || {};
return add('dj_applications', {
name: clip(o.name, 120), email: clip(o.email, 200), set_links: clip(o.links, 2000),
home_city: clip(o.city, 120), upcoming: clip(o.next, 500), fee_range: clip(o.fee, 120)
});
};
BOOKD._ = { sb: sb, guard: guard, fail: fail, clip: clip, isEmail: isEmail, describe: describe,
BUCKET: 'dj-photos', forget: function () { remember(null); },
bad: function (r) { return r && r.error ? fail({ code: r.error.code, message: r.error.message, status: r.status }) : null; } };
BOOKD.auth.current();
})();
(function () {
var W = typeof window !== 'undefined' ? window : {};
var B = W.BOOKD = W.BOOKD || { ready: false };
var LIVE = !!(B.ready && B._ && B._.sb);
var MODE = LIVE ? 'database' : 'device';
var PREFIX = 'bookd.roster.v1';
var KEY = PREFIX + '.artists';
var PHOTO_DB = PREFIX, PHOTO_STORE = 'photos';
var BUCKET = LIVE ? B._.BUCKET : 'dj-photos';
var FILE = 'bookd-roster.json';
var GENRES = ['Afro / Amapiano', 'House / Tech house', 'Techno / EBM', 'Disco', 'R&B', 'Rap'];
var BGS = ['red', 'black', 'cream'];
var PLACES = [
{ key: 'nyc', names: ['new york', 'nyc', 'brooklyn', 'manhattan', 'queens', 'bronx', 'bushwick', 'williamsburg', 'greenpoint', 'bed stuy', 'harlem', 'soho', 'tribeca', 'astoria'] },
{ key: 'bos', names: ['boston', 'cambridge', 'somerville', 'allston', 'brookline'] },
{ key: 'atl', names: ['atlanta', 'atl', 'decatur', 'buckhead'] },
{ key: 'chi', names: ['chicago', 'chi', 'evanston', 'wicker park', 'logan square'] }
];
var L = { slug: 60, name: 120, first: 24, tag: 60, genres: 6, home: 120, alt: 200, bioParas: 8, bioChars: 2000,
sets: 4, setTitle: 120, url: 500, findLabel: 60, links: 8, linkLabel: 40, rider: 12, riderLine: 160, riderNote: 160 };
var SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
var NEEDED = ['tag', 'home', 'img', 'bio'];
function str(v) { return v == null ? '' : String(v); }
function one(v) { return str(v).replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
function homeKey(home) {
var q = ' ' + str(home).toLowerCase().replace(/[^a-z]+/g, ' ') + ' ', i, j;
for (i = 0; i < PLACES.length; i++) for (j = 0; j < PLACES[i].names.length; j++) if (q.indexOf(' ' + PLACES[i].names[j] + ' ') >= 0) return PLACES[i].key;
return '';
}
function https(v) {
var s = str(v).replace(/^\s+|\s+$/g, '');
if (!s || s.length > L.url || /[\s"'<>\\]/.test(s) || !/^https:\/\//i.test(s)) return '';
try { var u = new URL(s); if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return ''; } catch (e) { return ''; }
return s;
}
function isSoundCloud(url) {
try { var h = new URL(url).hostname.toLowerCase(); return h === 'soundcloud.com' || /\.soundcloud\.com$/.test(h); } catch (e) { return false; }
}
var EMOJI = null;
try { EMOJI = new RegExp('\\p{Extended_Pictographic}', 'u'); } catch (e) { EMOJI = /[\u2600-\u27bf\ud83c-\ud83e]/; }
function hints(field, text, out) {
if (!text) return;
if (/[\u2012-\u2015]|\s-{1,2}\s|--/.test(text)) out.push({ field: field, code: 'dash' });
if (EMOJI.test(text)) out.push({ field: field, code: 'emoji' });
if (/\bbooked\b/i.test(text)) out.push({ field: field, code: 'booked' });
}
function byName(a, b) {
var x = str(a.name), y = str(b.name), r = 0;
try { r = x.localeCompare(y, 'en', { sensitivity: 'base' }); } catch (e) { r = x.toLowerCase() < y.toLowerCase() ? -1 : x.toLowerCase() > y.toLowerCase() ? 1 : 0; }
return r || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
}
function tidy(input, opt) {
opt = opt || {};
var strict = !!opt.strict, x = input || {}, bad = [], notes = [], a = {}, i, s, n;
function flag(field, why) { bad.push({ field: field, why: why }); }
function text(v, max, field) {
var t = one(v);
if (t.length > max) { if (strict) flag(field, 'long'); t = t.slice(0, max).replace(/ $/, ''); }
return t;
}
function link(v, field) {
var raw = str(v).replace(/^\s+|\s+$/g, ''), t = raw;
if (!raw) return '';
if (strict) { if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = 'https://' + t; t = t.replace(/^http:\/\//i, 'https://'); }
var ok = https(t);
if (!ok && strict) flag(field, t.length > L.url ? 'long' : 'https');
return ok;
}
function rows(v) { return Array.isArray(v) ? v : []; }
a.slug = str(x.slug).replace(/^\s+|\s+$/g, '').toLowerCase();
if (a.slug && (!SLUG.test(a.slug) || a.slug.length > L.slug)) { flag('slug', 'format'); a.slug = ''; }
a.name = text(x.name, L.name, 'name');
if (!a.name) flag('name', 'required');
a.first = text(x.first, L.first, 'first') || a.name.split(' ')[0].slice(0, L.first);
a.tag = text(x.tag, L.tag, 'tag');
a.genres = [];
rows(x.genres).forEach(function (g) {
g = one(g).slice(0, 40);
if (!g || a.genres.indexOf(g) >= 0) return;
if (GENRES.indexOf(g) < 0 && strict) { flag('genres', 'choice'); return; }
if (a.genres.length < (strict ? L.genres : 12)) a.genres.push(g);
});
if (strict) a.genres.sort(function (p, q) { return GENRES.indexOf(p) - GENRES.indexOf(q); });
a.home = text(x.home, L.home, 'home');
a.homeKey = homeKey(a.home);
a.img = str(x.img).replace(/^\s+|\s+$/g, '');
a.alt = text(x.alt, L.alt, 'alt') || a.name;
s = /^(\d{1,3})% (\d{1,3})%$/.exec(one(x.pos));
if (s && +s[1] <= 100 && +s[2] <= 100) a.pos = (+s[1]) + '% ' + (+s[2]) + '%';
else { if (strict && one(x.pos)) flag('pos', 'format'); a.pos = '50% 50%'; }
var paras = (Array.isArray(x.bio) ? x.bio : str(x.bio).split(/\n\s*\n/)).map(one).filter(Boolean);
if (paras.length > L.bioParas) { if (strict) flag('bio', 'many'); paras = paras.slice(0, L.bioParas); }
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
var title = text(r.title, L.setTitle, 'sets.' + k + '.title'), raw = one(r.url);
if (!title && !raw) return;
var url = link(raw, 'sets.' + k + '.url');
if (!raw && strict) flag('sets.' + k + '.url', 'required');
if (url && !isSoundCloud(url)) { if (strict) flag('sets.' + k + '.url', 'soundcloud'); url = ''; }
if (!title && strict) flag('sets.' + k + '.title', 'required');
if (!title || !url) return;
if (a.sets.length >= L.sets) { if (strict && !over) { flag('sets', 'many'); over = true; } return; }
a.sets.push({ title: title, url: url });
});
a.find = null;
if (x.find && typeof x.find === 'object') {
var fl = text(x.find.label, L.findLabel, 'find.label'), fraw = one(x.find.url), fu = link(fraw, 'find.url');
if (fl && !fraw && strict) flag('find.url', 'required');
if (!fl && fraw && strict) flag('find.label', 'required');
if (fl && fu) a.find = { label: fl, url: fu };
}
a.links = [];
over = false;
rows(x.links).forEach(function (r, k) {
r = r || {};
var label = text(r.label, L.linkLabel, 'links.' + k + '.label'), raw = one(r.url);
if (!label && !raw) return;
var url = link(raw, 'links.' + k + '.url');
if (!raw && strict) flag('links.' + k + '.url', 'required');
if (!label && strict) flag('links.' + k + '.label', 'required');
if (!label || !url) return;
if (a.links.length >= L.links) { if (strict && !over) { flag('links', 'many'); over = true; } return; }
a.links.push({ label: label, url: url });
});
a.rider = [];
over = false;
(Array.isArray(x.rider) ? x.rider : str(x.rider).split('\n')).forEach(function (r, k) {
var line = text(r, L.riderLine, 'rider.' + k);
if (!line) return;
if (a.rider.length >= L.rider) { if (strict && !over) { flag('rider', 'many'); over = true; } return; }
a.rider.push(line);
});
a.riderNote = text(x.riderNote, L.riderNote, 'riderNote');
a.riderLink = link(x.riderLink, 'riderLink');
var lk = x.look && typeof x.look === 'object' ? x.look : {}, bg = one(lk.bg), sign = one(lk.sign);
if (bg && BGS.indexOf(bg) < 0) { if (strict) flag('look.bg', 'choice'); bg = ''; }
if (sign && sign !== 'left' && sign !== 'right') { if (strict) flag('look.sign', 'choice'); sign = ''; }
a.look = { bg: bg || 'red', image: str(lk.image).replace(/^\s+|\s+$/g, ''), record: str(lk.record).replace(/^\s+|\s+$/g, ''), sign: sign || 'left' };
s = one(x.status);
if (s && s !== 'live' && s !== 'draft') { if (strict) flag('status', 'choice'); s = ''; }
a.status = s || (strict ? 'draft' : 'live');
var missing = [];
for (i = 0; i < NEEDED.length; i++) if (!(NEEDED[i] === 'bio' ? a.bio.length : a[NEEDED[i]])) missing.push(NEEDED[i]);
if (strict && a.status === 'live') for (i = 0; i < missing.length; i++) flag(missing[i], 'required');
hints('tag', a.tag, notes); hints('alt', a.alt, notes); hints('riderNote', a.riderNote, notes);
for (i = 0; i < a.bio.length; i++) hints('bio.' + i, a.bio[i], notes);
for (i = 0; i < a.rider.length; i++) hints('rider.' + i, a.rider[i], notes);
if (a.find) hints('find.label', a.find.label, notes);
n = { artist: a, missing: missing, notes: notes };
if (bad.length) { n.ok = false; n.code = 'invalid'; n.field = bad[0].field; n.problems = bad; } else n.ok = true;
return n;
}
function plain(a) { return tidy(a).artist; }
function fixedList(fixed) {
var out = [], seen = {};
(Array.isArray(fixed) ? fixed : []).forEach(function (f) {
var t = tidy(f);
if (!t.ok || !t.artist.slug || seen[t.artist.slug]) return;
seen[t.artist.slug] = 1; out.push(t.artist);
});
return out.sort(byName);
}
function live(list) { return list.filter(function (a) { return a.status === 'live'; }); }
function noDates(list) { list.forEach(function (a) { a.dates = []; }); return list; }
function picId(v) { var m = /([0-9a-f]{32})/.exec(str(v)); return m ? m[1] : str(v); }
function canon(a) {
var c = plain(a);
c.img = picId(c.img); c.look.image = picId(c.look.image); c.look.record = picId(c.look.record);
return JSON.stringify(c);
}
function print(a) {
var s = canon(a), h = 2166136261, i;
for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
return ('0000000' + h.toString(16)).slice(-8);
}
function linesOf(row) {
var own = Array.isArray(row.rider_lines) ? row.rider_lines.filter(Boolean) : [];
if (own.length) return own;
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
if (https(t.url) && isSoundCloud(t.url)) sets.push({ title: t.title, url: t.url });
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
function fail(code, more) { var o = { ok: false, code: code }; if (more) for (var k in more) o[k] = more[k]; return o; }
function isQuota(e) { return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014); }
function safe(p) {
return Promise.resolve(p).then(function (r) { return r; }, function (e) {
return fail(e && e.bookd ? e.bookd : isQuota(e) ? 'full' : 'unknown');
});
}
function oops(code) { var e = new Error(code); e.bookd = code; return e; }
function run(fn) { try { return safe(fn()); } catch (e) { return Promise.resolve(fail(e && e.bookd ? e.bookd : 'unknown')); } }
function within(p, ms, code) {
return new Promise(function (resolve, reject) {
var t = setTimeout(function () { reject(oops(code)); }, ms);
p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
});
}
var HANDED = {};
var URLS = {};
function box() { try { return W.localStorage || null; } catch (e) { return null; } }
function readStore() {
var st = box(), raw;
if (!st) return { ok: false, code: 'blocked', artists: {} };
try { raw = st.getItem(KEY); } catch (e) { return { ok: false, code: 'blocked', artists: {} }; }
if (!raw) return { ok: true, artists: {} };
try {
var d = JSON.parse(raw);
if (d && d.v === 1 && d.artists && typeof d.artists === 'object') return { ok: true, artists: d.artists };
} catch (e) {}
try { st.setItem(KEY + '.damaged', raw); st.removeItem(KEY); } catch (e) {}
return { ok: true, artists: {} };
}
var dbP = null;
function idb() {
if (dbP) return dbP;
var p = within(new Promise(function (resolve, reject) {
var f = null, rq;
try { f = W.indexedDB; } catch (e) {}
if (!f) return reject(oops('blocked'));
try { rq = f.open(PHOTO_DB, 1); } catch (e) { return reject(oops('blocked')); }
rq.onupgradeneeded = function () { if (!rq.result.objectStoreNames.contains(PHOTO_STORE)) rq.result.createObjectStore(PHOTO_STORE, { keyPath: 'id' }); };
rq.onsuccess = function () { var d = rq.result; d.onversionchange = function () { try { d.close(); } catch (e) {} dbP = null; }; resolve(d); };
rq.onerror = function () { reject(oops(isQuota(rq.error) ? 'full' : 'blocked')); };
rq.onblocked = function () { reject(oops('blocked')); };
}), 5000, 'blocked');
dbP = p;
p.then(null, function () { if (dbP === p) dbP = null; });
return p;
}
function photos(mode, run) {
return idb().then(function (d) {
return new Promise(function (resolve, reject) {
var tx, rq = null;
try { tx = d.transaction(PHOTO_STORE, mode); rq = run(tx.objectStore(PHOTO_STORE)); }
catch (e) { return reject(oops(isQuota(e) ? 'full' : 'blocked')); }
tx.oncomplete = function () { resolve(rq ? rq.result : undefined); };
tx.onabort = tx.onerror = function () { reject(oops(isQuota(tx.error) || isQuota(rq && rq.error) ? 'full' : 'blocked')); };
});
});
}
function photoGet(id) { return photos('readonly', function (s) { return s.get(id); }); }
function urlOf(id, rec) {
if (URLS[id]) return URLS[id];
try { URLS[id] = W.URL.createObjectURL(new W.Blob([rec.bytes], { type: rec.type || 'image/jpeg' })); } catch (e) { return ''; }
HANDED[URLS[id]] = 'device:' + id;
return URLS[id];
}
function showDevice(ref) {
var m = /^device:([0-9a-f]{32})$/.exec(ref || '');
if (!m) return Promise.resolve(ref || '');
if (URLS[m[1]]) return Promise.resolve(URLS[m[1]]);
return photoGet(m[1]).then(function (rec) { return rec && rec.bytes ? urlOf(m[1], rec) : ''; }, function () { return ''; });
}
function storedPic(v) { return /^device:[0-9a-f]{32}$/.test(v) || /^assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v) || /^\/_blob\/[0-9a-f]{32}$/.test(v) ? v : ''; }
function fromStore(r) {
var t = r && r.a && typeof r.a === 'object' ? tidy(r.a) : null;
if (!t || !t.ok) return null;
t.artist.img = storedPic(t.artist.img); t.artist.look.image = storedPic(t.artist.look.image); t.artist.look.record = storedPic(t.artist.look.record);
return t;
}
function merged(fixed) {
var fx = fixedList(fixed), st = readStore(), recs = st.artists, out = [], seen = {}, stale = [];
fx.forEach(function (f) {
seen[f.slug] = 1;
var r = recs[f.slug], t = fromStore(r);
if (t) {
t.artist.slug = f.slug;
if (canon(t.artist) !== canon(f)) {
var c = plain(t.artist); c.status = f.status;
out.push({ a: t.artist, fixed: f, origin: 'builtin', at: r.at || '',
changed: canon(c) === canon(f) && t.artist.status === 'draft' ? 'hidden' : 'edited',
siteChanged: !!(r.base && r.base !== print(f)) });
return;
}
stale.push(f.slug);
} else if (r) stale.push(f.slug);
out.push({ a: f, fixed: f, origin: 'builtin', changed: '', siteChanged: false, at: '' });
});
for (var slug in recs) {
if (seen[slug]) continue;
var r2 = recs[slug], t2 = fromStore(r2);
if (!t2 || !SLUG.test(slug)) continue;
t2.artist.slug = slug;
out.push({ a: t2.artist, fixed: null, origin: 'device', changed: 'added', siteChanged: false, at: r2.at || '' });
}
out.sort(function (p, q) { return byName(p.a, q.a); });
return { ok: st.ok, code: st.code, items: out, recs: recs, stale: stale };
}
function shown(item) {
var a = plain(item.a), f = item.fixed, lost = [];
return Promise.all([showDevice(a.img), showDevice(a.look.image), showDevice(a.look.record)]).then(function (u) {
if (a.img && !u[0]) { lost.push('img'); u[0] = f ? f.img : ''; }
if (a.look.image && !u[1]) { lost.push('look.image'); u[1] = f ? f.look.image : ''; }
if (a.look.record && !u[2]) { lost.push('look.record'); u[2] = f ? f.look.record : ''; }
a.img = u[0]; a.look.image = u[1]; a.look.record = u[2];
return { artist: a, lost: lost };
});
}
function hasChanges(m) { for (var i = 0; i < m.items.length; i++) if (m.items[i].changed) return true; return false; }
function deviceList(fixed) {
var m = merged(fixed);
if (!hasChanges(m)) return Promise.resolve({ ok: true, mode: MODE, source: 'fixed', artists: noDates(live(m.items.map(function (i) { return i.a; }))) });
return Promise.all(m.items.filter(function (i) { return i.a.status === 'live'; }).map(shown)).then(function (list) {
return { ok: true, mode: MODE, source: 'device', artists: noDates(list.map(function (s) { return s.artist; })) };
});
}
var sb = LIVE ? B._.sb : null;
var PUBLIC = 'name, slug, first_name, sound, genres, home_city, bio, cover_path, cover_alt, cover_pos, find_label, find_url, links, ' +
'rider_lines, rider_note, rider_link, plays_on, room_needs, table_needs, arrival, hospitality, soundcloud_url, mixcloud_url, youtube_url, ' +
'look_bg, look_image, look_record, look_sign, status, open_to_requests, dj_tracks(position, title, url), tour_dates(city, starts_on, ends_on)';
function showDb(path) {
if (!path) return '';
if (/^assets\//.test(path)) return path;
if (/^https:\/\//.test(path)) return '';
var url = '';
try { url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl || ''; } catch (e) {}
if (url) HANDED[url] = path;
return url;
}
function err(r) { return B._.bad(r); }
function datesOf(row) {
var t = new Date(), today = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2), out = [];
(row.tour_dates || row.dates || []).forEach(function (d) {
var from = str(d.starts_on), to = str(d.ends_on || d.starts_on), city = one(d.city).slice(0, 120);
if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || !city || to < today) return;
out.push({ city: city, from: from, to: to });
});
return out.sort(function (p, q) { return p.from < q.from ? -1 : p.from > q.from ? 1 : 0; }).slice(0, 60);
}
function dbList() {
return within(sb.from('djs').select(PUBLIC).eq('status', 'live').order('name').then(function (r) {
var b = err(r); if (b) return b;
var list = [];
(r.data || []).forEach(function (d) { var a = fromRow(d, showDb); if (a) { a.dates = datesOf(d); a.asks = d.open_to_requests === true; list.push(a); } });
return { ok: true, artists: list.sort(byName) };
}), 8000, 'offline');
}
function fallback(fixed, why) { return { ok: true, mode: MODE, source: 'fallback', why: why, artists: noDates(live(fixedList(fixed))) }; }
var A = B.artists = {
version: 1,
mode: MODE,
genres: GENRES.slice(),
backgrounds: BGS.slice(),
limits: L,
file: FILE,
storage: { prefix: PREFIX, text: KEY, photos: PHOTO_DB + ' / ' + PHOTO_STORE },
list: function (fixed) {
if (!LIVE) return run(function () { return deviceList(fixed); }).then(function (r) { return r.ok ? r : { ok: true, mode: MODE, source: 'fixed', artists: noDates(live(fixedList(fixed))) }; });
return run(dbList).then(function (r) { return r.ok ? { ok: true, mode: MODE, source: 'database', artists: r.artists } : fallback(fixed, r.code); });
},
get: function (slug, fixed) {
slug = str(slug).toLowerCase();
return A.list(fixed).then(function (r) {
var hit = null;
r.artists.forEach(function (a) { if (a.slug === slug) hit = a; });
return { ok: true, mode: r.mode, source: r.source, artist: hit };
});
},
peek: function (fixed) {
var base = noDates(live(fixedList(fixed)));
if (LIVE) return { final: false, artists: base };
try { return { final: !hasChanges(merged(fixed)), artists: base }; } catch (e) { return { final: false, artists: base }; }
},
_: { tidy: tidy, fixedList: fixedList, homeKey: homeKey, https: https, isSoundCloud: isSoundCloud,
picId: picId, canon: canon, fromRow: fromRow, byName: byName, PUBLIC: PUBLIC, NEEDED: NEEDED,
W: W, KEY: KEY, str: str, plain: plain, print: print, fail: fail, isQuota: isQuota, safe: safe, oops: oops, run: run,
HANDED: HANDED, box: box, photos: photos, photoGet: photoGet, urlOf: urlOf, merged: merged, shown: shown,
showDb: showDb, datesOf: datesOf }
};
})();
(function () {
if (typeof document === 'undefined' || typeof window === 'undefined') return;
var root = document.documentElement, mine = false;
function nativeWorks() {
if (mine) return false;
var z = parseFloat(getComputedStyle(root).zoom);
return !(window.innerWidth > 1441 && (!z || z === 1));
}
function apply() {
if (!mine && nativeWorks()) return;
var w = window.innerWidth, h = window.innerHeight;
var bz = w > 1440 ? Math.max(1, Math.min(w / 1440, h / 680)) : 1;
var s = root.style;
if (bz === 1) {
if (mine) ['zoom', '--bz', '--vw', '--vh', '--svh', '--dvh', '--lvh', '--q'].forEach(function (p) { s.removeProperty(p); });
mine = false;
return;
}
mine = true;
var vw = (w / 100 / bz).toFixed(3) + 'px', vh = (h / 100 / bz).toFixed(3) + 'px';
s.setProperty('--bz', bz.toFixed(5));
s.setProperty('--vw', vw);
s.setProperty('--vh', vh); s.setProperty('--svh', vh); s.setProperty('--dvh', vh); s.setProperty('--lvh', vh);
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
if (typeof document === 'undefined' || typeof window === 'undefined' || !window.matchMedia) return;
if (!window.matchMedia('(hover:hover) and (pointer:fine)').matches) return;
var PICK = 'button,a.btn,.btn,label.btn,.go,.ink,.paper,.ghost,.btn-main,.btn-quiet,.btn-pale,.btn-ink,.btn-red,.btn-ghost';
var SKIP = '[aria-pressed],[aria-current],[role="tab"],[role="switch"],[aria-checked],.navmenu,.tvs,.k6trk,.k6tplay,.qf-day,.qf-f,.lg-knob';
var BLACK = '#000000', RED = '#d31110', CREAM = '#fffde9', WHITE = '#ffffff';
var held = null;
function parse(c) {
var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/.exec(c || '');
if (!m) return null;
return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}
function name(c) {
var p = parse(c);
if (!p || p.a < 0.9) return '';
if (p.r < 24 && p.g < 24 && p.b < 24) return 'black';
if (p.r > 150 && p.g < 70 && p.b < 70) return 'red';
if (p.r > 215 && p.g > 215 && p.b > 190) return 'light';
return '';
}
function behind(el) {
for (var e = el.parentElement; e; e = e.parentElement) {
var hint = e.getAttribute ? e.getAttribute('data-bg') : '';
if (hint === 'light' || hint === 'black' || hint === 'red') return hint;
var p = parse(getComputedStyle(e).backgroundColor);
if (p && p.a >= 0.5) return name(getComputedStyle(e).backgroundColor);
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
function put(el, prop, val) { el.style.setProperty(prop, val, 'important'); }
function leave() {
if (!held) return;
var h = held; held = null;
if (h.had === null) h.el.removeAttribute('style'); else h.el.setAttribute('style', h.had);
}
function enter(el) {
if (held && held.el === el) return;
leave();
if (el.matches(SKIP) || off(el)) return;
var had = el.getAttribute('style');
var rest = el.getAttribute('data-rest');
if (!rest) return;
var to = target(rest, behind(el));
if (!to) return;
held = { el: el, had: had };
put(el, 'background', to === 'black' ? BLACK : to === 'red' ? RED : to === 'deep' ? '#a50d0c' : CREAM);
put(el, 'color', to === 'light' ? BLACK : WHITE);
put(el, 'opacity', '1');
put(el, 'box-shadow', 'none');
}
function note() {
var all = document.querySelectorAll(PICK);
for (var i = 0; i < all.length; i++) {
var el = all[i];
if ((held && held.el === el) || el.matches(':hover')) continue;
var n = name(getComputedStyle(el).backgroundColor);
if (el.getAttribute('data-rest') !== n) { if (n) el.setAttribute('data-rest', n); else el.removeAttribute('data-rest'); }
}
}
var wait = 0;
function soon() { clearTimeout(wait); wait = setTimeout(note, 180); }
document.addEventListener('mouseover', function (ev) {
var el = ev.target && ev.target.closest ? ev.target.closest(PICK) : null;
if (el) enter(el); else leave();
}, true);
document.documentElement.addEventListener('mouseleave', leave);
window.addEventListener('blur', leave);
document.addEventListener('click', function () { setTimeout(function () { leave(); note(); }, 0); }, true);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', note); else note();
window.addEventListener('load', soon);
if (window.MutationObserver) {
new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-disabled', 'aria-busy', 'data-bg'] });
}
})();
(function () {
var B = window.BOOKD; if (!B || !B.ready) return;
var _ = B._, sb = _.sb;
B.me = {
city: function () {
return _.guard(sb.auth.getSession().then(function (r) {
var u = r && r.data && r.data.session ? r.data.session.user : null;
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
var css = '@media (min-width:761px) and (max-width:899px){header:has(.navlogin:not([href*="ogin"])) .navbook{display:none !important}}';
try {
var st = document.createElement('style');
st.setAttribute('data-bookd', 'navfit');
st.textContent = css;
(document.head || document.documentElement).appendChild(st);
} catch (e) {}
})();
(function () {
if (typeof document === 'undefined' || typeof window === 'undefined') return;
if (/^\/(login|account|admin|requests|inbox|dashboard|enter|waitlist|messages|cancel|build)(\.html)?\/?$/.test(location.pathname)) return;
var PAPER = '/assets/cf699f6d9a6dbdaeda4a3bf15b059089.webp';
var INK = '/assets/4ee977fd2a36a4622cc8b5daf4397af7.webp';
var INK_K = '/assets/405e93944cc776c647a72c223516ece6.webp';
var T = 512;
var PINNED = '.reveal-stage';
var EASE_IN = '#how, .hc-chaos';
var VEIL = { k: 'linear-gradient(#000000 0,rgba(0,0,0,.86) 60px,rgba(0,0,0,.5) 150px,rgba(0,0,0,.16) 230px,rgba(0,0,0,0) 300px)' };
var LOOK = {
l: { img: 'url(' + PAPER + ')', blend: 'multiply', n: 1 },
r: { img: 'url(' + INK + '),url(' + PAPER + ')', blend: 'screen,multiply', n: 2 },
k: { img: 'url(' + INK_K + ')', blend: 'screen', n: 1 }
};
var seen = typeof WeakSet === 'function' ? new WeakSet() : { has: function () { return false; }, add: function () {} };
var done = [];
function kind(c) {
var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/.exec(c || '');
if (!m || (m[4] !== undefined && +m[4] < 0.95)) return '';
var r = +m[1], g = +m[2], b = +m[3];
if (r < 20 && g < 20 && b < 20) return 'k';
if (r > 180 && g < 50 && b < 50) return 'r';
if (r > 235 && g > 235 && b > 215) return 'l';
return '';
}
function layers(v) {
var out = [], depth = 0, cur = '';
for (var i = 0; i < v.length; i++) {
var ch = v.charAt(i);
if (ch === '(') depth++; else if (ch === ')') depth--;
if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
}
if (cur.trim()) out.push(cur.trim());
return out;
}
function fill(v, n) { var a = layers(v), out = []; for (var i = 0; i < n; i++) out.push(a[i % a.length] || a[0]); return out; }
function rep(v, n) { var out = []; for (var i = 0; i < n; i++) out.push(v); return out; }
function put(el, p, v) { el.style.setProperty(p, v, 'important'); }
function where(el) {
var x = 0, y = 0;
for (var e = el; e; e = e.offsetParent) { x += e.offsetLeft || 0; y += e.offsetTop || 0; }
return { x: x, y: y };
}
function mod(v) { return ((Math.round(v) % T) + T) % T; }
function dress(el, k, fade) {
var L = LOOK[k], cs = getComputedStyle(el), g = fade ? layers(fade) : [];
var rest = g.length ? fill(cs.backgroundPosition, g.length) : [];
var veil = VEIL[k] && el.matches(EASE_IN) ? [VEIL[k]] : [];
put(el, 'background-image', veil.concat([L.img], g).join(','));
put(el, 'background-size', rep('100% 300px', veil.length).concat(rep(T + 'px ' + T + 'px', L.n),g.length ? fill(cs.backgroundSize, g.length) : []).join(','));
put(el, 'background-repeat', rep('no-repeat', veil.length).concat(rep('repeat', L.n),g.length ? fill(cs.backgroundRepeat, g.length) : []).join(','));
put(el, 'background-blend-mode', rep('normal', veil.length).concat([L.blend], rep('normal', g.length)).join(','));
el.style.setProperty('--pp-img', L.img);
el.style.setProperty('--pp-blend', L.blend);
el.setAttribute('data-paper', k);
var held = false;
for (var p = el.parentElement; p && !held; p = p.parentElement) { var pp = getComputedStyle(p).position; held = pp === 'sticky' || pp === 'fixed'; }
done.push({ el: el, n: L.n, rest: rest, bg: true, pre: rep('0px 0px', veil.length), pin: held });
}
function line() {
for (var i = 0; i < done.length; i++) {
var d = done[i];
if (!d.el.isConnected) continue;
var w = where(d.el), x = -mod(w.x) + 'px', y = -mod(w.y) + 'px';
if (d.pin) { x = '0px'; y = '0px'; }
if (d.bg) put(d.el, 'background-position', (d.pre || []).concat(rep(x + ' ' + y, d.n), d.rest).join(','));
d.el.style.setProperty('--pp-x', x);
d.el.style.setProperty('--pp-y', y);
}
}
function mark() {
var all = document.querySelectorAll('body, section, footer, header, main, div');
var vw = document.documentElement.clientWidth;
for (var i = 0; i < all.length; i++) {
var el = all[i];
if (seen.has(el)) continue;
var isRip = el.classList.contains('rip'), pin = el.matches(PINNED);
if (el !== document.body) {
var r = el.getBoundingClientRect();
if (!r.width) continue;
seen.add(el);
if (!isRip && (r.width < vw * 0.9 || r.height < 140)) continue;
} else seen.add(el);
if (!pin && el.closest(PINNED)) continue;
var cs = getComputedStyle(el);
if (isRip) {
var probe = document.createElement('i'); probe.style.color = cs.getPropertyValue('--rip') || '#000'; el.appendChild(probe);
var rk = kind(getComputedStyle(probe).color); el.removeChild(probe);
if (rk) { el.style.setProperty('--pp-img', LOOK[rk].img); el.style.setProperty('--pp-blend', LOOK[rk].blend); done.push({ el: el, n: 0, rest: [], bg: false }); }
continue;
}
if (pin) { put(el, 'background-color', '#000000'); dress(el, 'k', ''); done[done.length - 1].pin = true; continue; }
if (cs.position === 'fixed' || cs.position === 'sticky') continue;
var img = cs.backgroundImage, k = kind(cs.backgroundColor);
if (img === 'none') { if (k) dress(el, k, ''); continue; }
var ours = img.indexOf(PAPER) > -1 || img.indexOf(INK) > -1;
if (ours) {
dress(el, img.indexOf(INK) > -1 ? (img.indexOf(PAPER) > -1 ? 'r' : 'k') : 'l', '');
continue;
}
if (img.indexOf('url(') > -1) continue;
if (!k) {
k = kind((/rgba?\([^)]*\)/.exec(img) || [''])[0]);
if (k) put(el, 'background-color', k === 'k' ? '#000000' : k === 'r' ? '#d31110' : '#fffde9');
}
if (k) dress(el, k, img);
}
line();
}
var wait = 0;
function soon() { clearTimeout(wait); wait = setTimeout(mark, 200); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mark); else mark();
window.addEventListener('load', soon);
window.addEventListener('resize', soon);
if (window.MutationObserver) new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
if (window.ResizeObserver && document.body) new ResizeObserver(soon).observe(document.body);
})();
(function () {
var B = window.BOOKD; if (!B || !B.ready) return;
var _ = B._, sb = _.sb;
function whole(v) {
var m = /(\d[\d.,]*)\s*(k\b)?/i.exec(String(v == null ? '' : v));
if (!m) return null;
var t = m[1].replace(/[.,]+$/, '').replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
var n = parseFloat(t);
if (!isFinite(n)) return null;
n = Math.round(m[2] ? n * 1000 : n);
return n >= 1 && n <= 10000000 ? n : null;
}
B.requests = {
whole: whole,
send: function (o) {
o = o || {};
return _.guard(sb.auth.getSession().then(function (s) {
var u = s && s.data && s.data.session ? s.data.session.user : null;
if (!u) return { ok: false, code: 'signedOut' };
var date = String(o.date || '');
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !_.clip(o.where, 120) || !_.clip(o.slug, 60)) return { ok: false, code: 'invalid' };
return sb.from('booking_requests').insert({
dj_slug: _.clip(o.slug, 60).toLowerCase(), party_date: date, place: _.clip(o.where, 120),
guests: whole(o.guests), budget: whole(o.budget), note: _.clip(o.note, 2000)
}).select('id').single().then(function (r) {
if (!r.error) return { ok: true, id: r.data.id };
var c = String(r.error.code || ''), m = String(r.error.message || '');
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
var W = typeof window !== 'undefined' ? window : {};
var B = W.BOOKD = W.BOOKD || { ready: false };
var CW = 952, CH = 1176;
var made = {};
function hash(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function lat(seed, i) { var h = Math.imul(i ^ seed, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; }
function n1(seed, x) { var i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lat(seed, i) * (1 - u) + lat(seed, i + 1) * u; }
function rip(seed, x) {
return (n1(seed, x / 170) - .5) * 1.5 + (n1(seed + 11, x / 46) - .5) * .7 + (n1(seed + 23, x / 13) - .5) * .34 + (n1(seed + 37, x / 4) - .5) * .16;
}
function speckTile(rand, lo, hi, alpha) {
var c = document.createElement('canvas'); c.width = c.height = 128;
var x = c.getContext('2d'), d = x.createImageData(128, 128);
for (var i = 0; i < d.data.length; i += 4) { var v = lo + rand() * (hi - lo); d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = alpha * 255 * rand(); }
x.putImageData(d, 0, 0); return c;
}
function outline(ctx, p, grow) {
var s = p.seed, x, y, st = 3;
var edge = function (k, t) {
if (!grow) return 0;
var n = n1(s + 300 + k * 17, t / 60), f = n1(s + 340 + k * 17, t / 5);
return p.white[k] * (1.1 + 9 * Math.max(0, n - .56) * 2.4 + f * 1.3);
};
ctx.beginPath();
for (x = p.l; x <= p.r; x += st) { y = p.t + rip(s + 1, x) * p.amp - edge(0, x); if (x === p.l) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
for (y = p.t; y <= p.b; y += st) ctx.lineTo(p.r + (y - p.t) * p.sr + rip(s + 2, y) * p.side + edge(1, y), y);
for (x = p.r + (p.b - p.t) * p.sr; x >= p.l + (p.b - p.t) * p.sl; x -= st) ctx.lineTo(x, p.b + rip(s + 3, x) * p.amp + edge(2, x));
for (y = p.b; y >= p.t; y -= st) ctx.lineTo(p.l + (y - p.t) * p.sl + rip(s + 4, y) * p.side - edge(3, y), y);
ctx.closePath();
}
function draw(img, seedText, pos, pieces, ratio) {
var seed = hash(seedText), rand = rng(seed);
var PH = ratio > 0 ? Math.round(800 / Math.min(3, Math.max(.4, ratio))) : 1064, CH = PH + 112;
var out = document.createElement('canvas'); out.width = CW; out.height = CH;
var ctx = out.getContext('2d');
var off = document.createElement('canvas'); off.width = CW; off.height = CH;
var o = off.getContext('2d');
var X0 = 76, Y0 = 56, PW = 800;
var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
var sc = Math.max(PW / iw, PH / ih), sw = PW / sc, sh = PH / sc;
var m = /(-?[\d.]+)%\s+(-?[\d.]+)%/.exec(pos || ''), px = m ? +m[1] / 100 : .5, py = m ? +m[2] / 100 : .5;
var sx = (iw - sw) * Math.min(1, Math.max(0, px)), sy = (ih - sh) * Math.min(1, Math.max(0, py));
var paper = speckTile(rand, 150, 255, .16), grain = speckTile(rand, 0, 255, .09);
var whole = pieces === 1;
var n = pieces >= 1 && pieces <= 8 ? Math.round(pieces) : 5 + (rand() < .45 ? 1 : 0), cuts = [0], i, sum = 0, hs = [];
for (i = 0; i < n; i++) { hs.push(.7 + rand() * .9); sum += hs[i]; }
for (i = 0; i < n - 1; i++) cuts.push(cuts[i] + hs[i] / sum * PH);
cuts.push(PH);
for (i = 0; i < n; i++) {
var first = i === 0, last = i === n - 1;
var p = {
seed: seed + i * 977,
t: Y0 + cuts[i] - (first ? 0 : 8 + rand() * 16),
b: Y0 + cuts[i + 1] + (last ? 0 : rand() < .3 ? -2 - rand() * 6 : 6 + rand() * 14),
l: X0 + (!whole && rand() < .45 ? 20 + rand() * 110 : rand() * 16),
r: X0 + PW - (!whole && rand() < .45 ? 20 + rand() * 110 : rand() * 16),
amp: 9 + rand() * 8, side: 5 + rand() * 5, sl: (rand() - .5) * (whole ? .03 : .3), sr: (rand() - .5) * (whole ? .03 : .3),
white: whole ? [1.5 + rand(), 1.1 + rand() * .8, 1.3 + rand(), 1.2 + rand() * .8] : [1.3 + rand() * 1.1, .5 + rand() * .7, .6 + rand() * .9, .9 + rand() * .9]
};
var dx = whole ? 0 : (rand() - .5) * 54, dy = whole ? 0 : (rand() - .5) * 8, rot = (rand() - .5) * (whole ? .03 : .05);
o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, CW, CH);
o.save(); outline(o, p, 1); o.clip();
o.fillStyle = '#f3eee3'; o.fillRect(0, 0, CW, CH);
o.fillStyle = o.createPattern(paper, 'repeat'); o.globalCompositeOperation = 'multiply'; o.fillRect(0, 0, CW, CH);
o.restore();
o.save(); outline(o, p, 0); o.clip();
o.drawImage(img, sx, sy, sw, sh, X0, Y0, PW, PH);
o.globalAlpha = 1; o.globalCompositeOperation = 'overlay'; o.fillStyle = o.createPattern(grain, 'repeat'); o.fillRect(0, 0, CW, CH);
o.globalCompositeOperation = 'source-over';
var g = o.createLinearGradient(0, p.t, 0, p.b);
g.addColorStop(0, 'rgba(255,255,255,.07)'); g.addColorStop(.2, 'rgba(255,255,255,0)'); g.addColorStop(.82, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.13)');
o.fillStyle = g; o.fillRect(0, 0, CW, CH);
o.restore();
var cx = (p.l + p.r) / 2, cy = (p.t + p.b) / 2;
ctx.save();
ctx.translate(cx + dx, cy + dy); ctx.rotate(rot); ctx.translate(-cx, -cy);
ctx.shadowColor = 'rgba(0,0,0,.42)'; ctx.shadowBlur = 20; ctx.shadowOffsetX = 5; ctx.shadowOffsetY = 11;
ctx.drawImage(off, 0, 0);
ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 3; ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 2;
ctx.drawImage(off, 0, 0);
ctx.restore();
}
return out;
}
function tear(url, opts) {
opts = opts || {};
var key = url + '|' + (opts.seed || '') + '|' + (opts.pos || '') + '|' + (opts.pieces || '') + '|' + (opts.ratio || '');
if (made[key]) return made[key];
made[key] = new Promise(function (done) {
if (!url || typeof document === 'undefined' || !W.Promise) { done(''); return; }
var img = new Image();
if (!/^(data|blob):/.test(url)) img.crossOrigin = 'anonymous';
img.onerror = function () {
if (!img.crossOrigin) { done('none'); return; }
var plain = new Image();
plain.onload = function () { done(''); }; plain.onerror = function () { done('none'); };
plain.src = url;
};
img.onload = function () {
try {
var c = draw(img, opts.seed || url, opts.pos, opts.pieces, opts.ratio);
if (!c.toBlob) { done(c.toDataURL('image/png')); return; }
c.toBlob(function (b) { done(b ? URL.createObjectURL(b) : ''); }, 'image/webp', .92);
} catch (e) { done(''); }
};
img.src = url;
});
return made[key];
}
B.tear = tear;
})();
(function () {
var B = window.BOOKD; if (!B || !B.ready) return;
var _ = B._, sb = _.sb;
B.waitlist = {
join: function (o) {
return _.guard(sb.rpc('join_waitlist', { p_email: _.clip(o && o.email, 200), p_who: o && o.who === 'dj' ? 'dj' : 'host' }).then(function (r) {
return _.bad(r) || { ok: true };
}));
}
};
})();
(function () {
if (typeof document === 'undefined' || typeof window === 'undefined' || !window.NodeFilter) return;
var BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, dd, dt, blockquote, figcaption, label, .lede, [class*="lede"], [class*="-sub"], [class*="-hint"], [class*="-note"]';
var SKIP = 'input, textarea, select, option, script, style, svg, code, pre, [contenteditable], [contenteditable] *, [aria-hidden="true"], .vh, .sr-only';
var NB = ' ';
var seen = typeof WeakMap === 'function' ? new WeakMap() : null;
function textNodes(el) {
var out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
acceptNode: function (n) {
var p = n.parentElement;
if (!p || (p !== el && p.closest(SKIP)) || p.closest('input, textarea, select, script, style, svg, [contenteditable]')) return NodeFilter.FILTER_REJECT;
return NodeFilter.FILTER_ACCEPT;
}
});
for (var n = w.nextNode(); n; n = w.nextNode()) out.push(n);
return out;
}
function bind(el) {
var nodes = textNodes(el);
if (!nodes.length) return false;
var full = nodes.map(function (n) { return n.data; }).join('');
var trimmed = full.replace(/\s+$/, '');
if (trimmed.split(/\s+/).length < 3) return false;
var end = trimmed.length, i = end - 1;
while (i >= 0 && !/\s/.test(trimmed.charAt(i))) i--;
if (i < 0) return false;
if (trimmed.charAt(i) === NB) return false;
var lastWord = trimmed.slice(i + 1), prev = trimmed.slice(0, i).replace(/\s+$/, ''), j = prev.length - 1;
while (j >= 0 && !/\s/.test(prev.charAt(j))) j--;
var pair = prev.slice(j + 1) + ' ' + lastWord;
if (pair.length > 26) return false;
var at = 0;
for (var k = 0; k < nodes.length; k++) {
var d = nodes[k].data;
if (i < at + d.length) {
var off = i - at;
nodes[k].data = d.slice(0, off) + NB + d.slice(off + 1);
break;
}
at += d.length;
}
if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && getComputedStyle(el).overflowX !== 'visible') {
for (var m = 0; m < nodes.length; m++) {
var p2 = nodes[m].data.lastIndexOf(NB);
if (p2 > -1) { nodes[m].data = nodes[m].data.slice(0, p2) + ' ' + nodes[m].data.slice(p2 + 1); break; }
}
return false;
}
return true;
}
function run() {
var els = document.querySelectorAll(BLOCKS);
for (var i = 0; i < els.length; i++) {
var el = els[i];
if (el.closest(SKIP)) continue;
if (el.querySelector(BLOCKS)) continue;
var sig = el.textContent;
if (seen && seen.get(el) === sig) continue;
bind(el);
if (seen) seen.set(el, el.textContent);
}
}
var wait = 0;
function soon() { clearTimeout(wait); wait = setTimeout(run, 120); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
window.addEventListener('load', soon);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon);
if (window.MutationObserver) new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
})();