(function () {
var B = window.BOOKD;
if (!B || !B.ready) return;
var _ = B._;
var sb = _.sb;
var session = _.session;
var PHOTO_MAX = 80000;
function signedOut() { return { ok: false, code: 'signedOut' }; }
function phoneOk(v) {
v = String(v == null ? '' : v).trim();
return !v || (/^[0-9 ().+-]+$/.test(v) && v.replace(/[^0-9]/g, '').length >= 7);
}
B.account = {
phoneOk: phoneOk,
photoMax: PHOTO_MAX,
load: function () {
return _.guard(session().then(function (u) {
if (!u) return { ok: true, user: null };
return sb.from('profiles').select('role, display_name, phone, notify_text, notify_email, photo, city').eq('id', u.id).maybeSingle().then(function (r) {
var b = _.bad(r);
if (b) return b;
var p = r.data || {};
var meta = u.user_metadata || {};
return {
ok: true,
user: {
id: u.id,
email: u.email || '',
pendingEmail: u.new_email || '',
name: p.display_name || meta.name || '',
phone: p.phone || '',
role: p.role || 'host',
notifyText: p.notify_text !== false,
notifyEmail: p.notify_email !== false,
photo: p.photo || '',
city: p.city || ''
}
};
});
}));
},
save: function (o) {
o = o || {};
return _.guard(session().then(function (u) {
if (!u) return signedOut();
var row = { display_name: _.clip(o.name, 120), phone: _.clip(o.phone, 40) || null };
if (!phoneOk(row.phone)) return { ok: false, code: 'invalid', field: 'phone' };
if (typeof o.city === 'string') row.city = _.clip(o.city, 80) || null;
var rawEmail = String(o.email == null ? '' : o.email).trim();
var old = String(u.email || '');
if (rawEmail && rawEmail.toLowerCase() !== old.toLowerCase() && !_.isEmail(rawEmail)) {
return { ok: false, code: 'invalid', field: 'email' };
}
return sb.from('profiles').update(row).eq('id', u.id).select('display_name, phone, city').maybeSingle().then(function (r) {
var b = _.bad(r);
if (b) return b;
if (!r.data) return { ok: false, code: 'unknown' };
var saved = { name: r.data.display_name || '', phone: r.data.phone || '', city: r.data.city || '' };
return _.describe(u).then(null, function () {}).then(function () {
var email = rawEmail.toLowerCase();
if (!email || email === old.toLowerCase()) {
return { ok: true, name: saved.name, phone: saved.phone, city: saved.city, email: old, emailSent: false };
}
return sb.auth.updateUser({ email: email }).then(function (e) {
if (e.error) {
var f = _.fail(e.error);
f.part = 'email';
f.name = saved.name;
f.phone = saved.phone;
f.city = saved.city;
return f;
}
var current = e.data && e.data.user ? String(e.data.user.email || '') : old;
var changed = current.toLowerCase() === email;
return {
ok: true,
name: saved.name,
phone: saved.phone,
city: saved.city,
email: changed ? current : old,
emailSent: !changed,
pendingEmail: changed ? '' : email
};
});
});
});
}));
},
setPhoto: function (photo) {
return _.guard(session().then(function (u) {
if (!u) return signedOut();
var v = String(photo || '');
if (v && (v.length > PHOTO_MAX || !/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+\/]+=*$/.test(v))) {
return { ok: false, code: 'invalid' };
}
return sb.from('profiles').update({ photo: v || null }).eq('id', u.id).select('photo').maybeSingle().then(function (r) {
var b = _.bad(r);
if (b) return b;
if (!r.data) return { ok: false, code: 'unknown' };
return { ok: true, photo: r.data.photo || '' };
});
}));
},
resendEmail: function (email) {
var trimmed = String(email == null ? '' : email).trim().toLowerCase();
if (!_.isEmail(trimmed)) return Promise.resolve({ ok: false, code: 'invalid' });
return _.guard(session().then(function (u) {
if (!u) return signedOut();
return sb.auth.updateUser({ email: trimmed }).then(function (e) {
return e.error ? _.fail(e.error) : { ok: true };
});
}));
},
signOutEverywhere: function () {
return _.guard(sb.auth.signOut({ scope: 'global' }).then(function (r) {
if (r.error) return _.fail(r.error);
_.forget();
return { ok: true };
}));
},
remove: function (o) {
return _.guard(session().then(function (u) {
if (!u) return signedOut();
return Promise.all([
sb.from('booking_requests').select('id, status, party_date, payout_status').in('status', ['booked', 'paid']),
sb.from('booking_payments').select('id').eq('status', 'processing').limit(1)
]).then(function (rs) {
var b0 = _.bad(rs[0]), b1 = _.bad(rs[1]);
if (b0) return b0;
if (b1) return b1;
var today = _.today();
var open = (rs[0].data || []).some(function (q) { return q.status === 'booked' || q.payout_status !== 'paid' || String(q.party_date || '') >= today; });
if (open || (rs[1].data || []).length) return { ok: false, code: 'hasBookings' };
return null;
}).then(function (stop) {
if (stop) return stop;
return sb.rpc('delete_my_account', {
p_reason: _.clip(o && o.reason, 40) || null,
p_note: _.clip(o && o.note, 1000) || null
}).then(function (r) {
if (r && r.error) {
if (r.error.code === 'BK403' || /admin account/i.test(String(r.error.message || ''))) {
return { ok: false, code: 'admin' };
}
if (r.error.code === 'BK402') return { ok: false, code: 'hasBookings' };
return _.bad(r);
}
_.forget();
return sb.auth.signOut({ scope: 'local' }).then(function () { return { ok: true }; }, function () { return { ok: true }; });
});
});
}));
},
setNotify: function (o) {
o = o || {};
return _.guard(session().then(function (u) {
if (!u) return signedOut();
var row = {};
if (typeof o.text === 'boolean') row.notify_text = o.text;
if (typeof o.email === 'boolean') row.notify_email = o.email;
if (!Object.keys(row).length) return { ok: false, code: 'invalid' };
return sb.from('profiles').update(row).eq('id', u.id).select('notify_text, notify_email').maybeSingle().then(function (r) {
var b = _.bad(r);
if (b) return b;
if (!r.data) return { ok: false, code: 'unknown' };
return { ok: true, notifyText: r.data.notify_text !== false, notifyEmail: r.data.notify_email !== false };
});
}));
},
changePassword: function (o) {
o = o || {};
var next = String(o.next || '');
if (!next) return Promise.resolve({ ok: false, code: 'weak' });
return _.guard(session().then(function (u) {
if (!u || !u.email) return signedOut();
return sb.auth.signInWithPassword({ email: u.email, password: String(o.current || '') }).then(function (r) {
if (r.error) return _.fail(r.error);
return sb.auth.updateUser({ password: next }).then(function (p) {
return p.error ? _.fail(p.error) : { ok: true };
});
});
}));
}
};
})();
(function () {
var B = window.BOOKD;
if (!B || !B.ready) return;
var _ = B._;
var sb = _.sb;
var L = B.artists.limits;
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function nul(v, n) { var s = _.clip(v, n); return s ? s : null; }
function badEmail(o) {
var ks = ['contact_email', 'agent_email'];
for (var i = 0; i < ks.length; i++) {
var v = String(o && o[ks[i]] != null ? o[ks[i]] : '').trim();
if (v && !_.isEmail(v)) return ks[i];
}
return '';
}
function myId() { return _.session().then(function (u) { return u ? u.id : null; }); }
function feesOf(text) {
var bits = String(text == null ? '' : text).split(/\s+to\s+|\s*[-\u2013\u2014]\s*/i);
if (bits.length > 1 && /\dk\b|\d\s+k\b/i.test(bits[1]) && !/k\b/i.test(bits[0]) && /\d/.test(bits[0])) bits[0] += 'k';
var n = bits.map(B.requests.whole).filter(function (v) { return v != null; });
var lo = n.length ? n[0] : null;
var hi = n.length > 1 ? n[1] : lo;
return lo != null && lo > hi ? { fee_low: hi, fee_high: lo } : { fee_low: lo, fee_high: hi };
}
function readDates(id) {
return sb.from('tour_dates').select('id, dj_id, city, starts_on, ends_on, source').eq('dj_id', id).order('starts_on').then(function (r) {
return _.bad(r) || { ok: true, dates: r.data || [] };
});
}
function answer(appId, status) {
return myId().then(function (me) {
return sb.from('dj_applications').update({
status: status,
reviewed_by: status === 'pending' ? null : me,
reviewed_at: status === 'pending' ? null : new Date().toISOString()
}).eq('id', appId).select('id').then(function (r) {
if (r.error) return _.bad(r);
return r.data && r.data.length ? { ok: true } : { ok: false, code: 'unknown' };
});
});
}
var ART = 'id, owner_id, slug, name, first_name, sound, genres, home_city, bio, cover_path, cover_alt, cover_pos, find_label, find_url, links, ' +
'rider_lines, rider_note, rider_link, plays_on, room_needs, table_needs, arrival, hospitality, soundcloud_url, mixcloud_url, youtube_url, ' +
'look_bg, look_image, look_record, look_sign, status, updated_at';
var ART_WRITE = [
'name', 'first_name', 'sound', 'genres', 'home_city', 'bio', 'cover_path', 'cover_alt', 'cover_pos',
'find_label', 'find_url', 'links', 'rider_lines', 'rider_note', 'rider_link', 'plays_on', 'room_needs',
'table_needs', 'arrival', 'hospitality', 'look_bg', 'look_image', 'look_record', 'look_sign',
'soundcloud_url', 'mixcloud_url', 'youtube_url', 'status'
];
function artRow(row) {
var out = {};
for (var i = 0; i < ART_WRITE.length; i++) {
var k = ART_WRITE[i];
if (row && k in row) out[k] = row[k];
}
if ('status' in out) out.status = out.status === 'live' ? 'live' : 'draft';
return out;
}
function insertArtist(row, base, n) {
var trimmedBase = String(base || 'dj').slice(0, L.slug - 2).replace(/-+$/, '') || 'dj';
var slug = n > 1 ? trimmedBase + '-' + n : String(base || 'dj').slice(0, L.slug);
return sb.from('djs').insert(Object.assign({ slug: slug }, row)).select('id, slug').single().then(function (r) {
if (r.error && r.error.code === '23505' && n < 9) return insertArtist(row, trimmedBase, n + 1);
if (r.error && r.error.code === '23505') return { ok: false, code: 'taken' };
return _.bad(r) || { ok: true, id: r.data.id, slug: r.data.slug };
});
}
function setTracks(id, tracks) {
var rows = (tracks || []).slice(0, L.sets).map(function (t, i) {
return { dj_id: id, position: i, title: _.clip(t.title, L.setTitle), url: _.clip(t.url, L.url) };
});
return sb.from('dj_tracks').delete().eq('dj_id', id).gte('position', rows.length).then(function (r) {
var b = _.bad(r);
if (b) return b;
if (!rows.length) return { ok: true };
return sb.from('dj_tracks').upsert(rows, { onConflict: 'dj_id,position' }).then(function (r2) {
return _.bad(r2) || { ok: true };
});
});
}
function withExtras(rows, tracks, priv, dates) {
var t = {}, p = {}, w = {};
(tracks || []).forEach(function (x) { (t[x.dj_id] = t[x.dj_id] || []).push({ position: x.position, title: x.title, url: x.url }); });
(priv || []).forEach(function (x) { p[x.dj_id] = x; });
(dates || []).forEach(function (x) { (w[x.dj_id] = w[x.dj_id] || []).push({ city: x.city, starts_on: x.starts_on, ends_on: x.ends_on }); });
return rows.map(function (d) { return Object.assign({}, d, { tracks: t[d.id] || [], private: p[d.id] || null, dates: w[d.id] || [] }); });
}
function badFile(r) {
if (!r || !r.error) return null;
var e = r.error;
var s = Number(e.statusCode || e.status || 0);
var m = String(e.message || '').toLowerCase();
if (s === 413 || m.indexOf('exceeded the maximum') >= 0 || m.indexOf('too large') >= 0) return { ok: false, code: 'tooBig' };
if (s === 401 || s === 403 || m.indexOf('row-level security') >= 0 || m.indexOf('unauthorized') >= 0) return { ok: false, code: 'forbidden' };
if (s === 415 || m.indexOf('mime type') >= 0) return { ok: false, code: 'photo' };
return _.fail({ code: e.code, message: e.message, status: s, name: e.name });
}
function clearPhotos(djId, keep) {
var done = function () { return { ok: true }; };
if (!UUID.test(String(djId || ''))) return Promise.resolve(done());
return sb.storage.from(_.BUCKET).list(String(djId), { limit: 100 }).then(function (r) {
if (!r || r.error || !r.data) return done();
var gone = r.data.map(function (f) { return String(djId) + '/' + f.name; }).filter(function (p) { return (keep || []).indexOf(p) < 0; });
return gone.length ? sb.storage.from(_.BUCKET).remove(gone).then(done, done) : done();
}, done);
}
function removeDraft(id) {
return sb.from('djs').delete().eq('id', id).eq('status', 'draft').is('owner_id', null).select('id').then(function (r) {
if (r.error && String(r.error.code) === '23503') return { ok: false, code: 'hasRequests' };
var b = _.bad(r);
if (b) return b;
if (!r.data || !r.data.length) return { ok: false, code: 'kept' };
return clearPhotos(id, []).then(function () { return { ok: true }; });
});
}
function makeDraft(o) {
if (badEmail(o)) return Promise.resolve({ ok: false, code: 'invalid' });
var row = {
name: _.clip(o.name, L.name),
home_city: _.clip(o.home_city, L.home),
soundcloud_url: nul(o.soundcloud_url, L.url),
mixcloud_url: nul(o.mixcloud_url, L.url),
youtube_url: nul(o.youtube_url, L.url),
status: 'draft'
};
return sb.from('djs').select('slug').then(function (s) {
var b = _.bad(s);
if (b) return b;
var R = B.artists._;
var base = R.slugOf(row.name);
return insertArtist(row, R.freeSlug(base, (s.data || []).map(function (d) { return d.slug; })) || base, 1);
}).then(function (a) {
if (!a.ok) return a;
return sb.from('dj_private').upsert(Object.assign({ dj_id: a.id, contact_email: nul(o.contact_email, 200) }, feesOf(o.fee_range)), { onConflict: 'dj_id' }).then(function (r) {
var b = _.bad(r);
return b ? { ok: false, code: b.code, id: a.id } : a;
});
});
}
var PRIV_NEW = 'dj_id, contact_email, agent_name, agent_email, claim_code, preview_token';
var PRIV_OLD = 'dj_id, contact_email, agent_name, agent_email, claim_code';
function readPrivate(id) {
var ask = function (cols) {
var q = sb.from('dj_private').select(cols);
return id ? q.eq('dj_id', id) : q;
};
return ask(PRIV_NEW).then(function (r) {
if (r && r.error && (r.error.code === '42703' || /preview_token/.test(String(r.error.message || '')))) {
return ask(PRIV_OLD);
}
return r;
});
}
B.admin = {
artists: function () {
return _.guard(Promise.all([
sb.from('djs').select(ART).order('name'),
sb.from('dj_tracks').select('dj_id, position, title, url').order('position'),
readPrivate(),
sb.from('tour_dates').select('dj_id, city, starts_on, ends_on').order('starts_on')
]).then(function (rs) {
for (var i = 0; i < rs.length; i++) { var b = _.bad(rs[i]); if (b) return b; }
return { ok: true, rows: withExtras(rs[0].data || [], rs[1].data, rs[2].data, rs[3].data) };
}));
},
artist: function (slug) {
return _.guard(sb.from('djs').select(ART).eq('slug', String(slug || '')).limit(1).then(function (r) {
var b = _.bad(r);
if (b) return b;
var d = r.data && r.data[0];
if (!d) return { ok: true, row: null };
return Promise.all([
sb.from('dj_tracks').select('dj_id, position, title, url').eq('dj_id', d.id).order('position'),
readPrivate(d.id),
sb.from('tour_dates').select('dj_id, city, starts_on, ends_on').eq('dj_id', d.id).order('starts_on')
]).then(function (x) {
var b2 = _.bad(x[0]) || _.bad(x[1]) || _.bad(x[2]);
if (b2) return b2;
return { ok: true, row: withExtras([d], x[0].data, x[1].data, x[2].data)[0] };
});
}));
},
previewToken: function (id) {
if (!UUID.test(String(id || ''))) return Promise.resolve({ ok: false, code: 'invalid' });
return _.guard(sb.rpc('dj_preview_token', { p_id: id }).then(function (r) {
var b = _.bad(r);
if (b) return b;
return r.data ? { ok: true, token: String(r.data) } : { ok: false, code: 'missing' };
}));
},
mine: function (userId) {
return _.guard(sb.from('djs').select(ART).eq('owner_id', String(userId || '')).order('created_at').limit(1).then(function (r) {
var b = _.bad(r);
if (b) return b;
var d = r.data && r.data[0];
if (!d) return { ok: true, row: null };
return Promise.all([
sb.from('dj_tracks').select('dj_id, position, title, url').eq('dj_id', d.id).order('position'),
sb.from('tour_dates').select('dj_id, city, starts_on, ends_on').eq('dj_id', d.id).order('starts_on')
]).then(function (x) {
var b2 = _.bad(x[0]) || _.bad(x[1]);
if (b2) return b2;
return { ok: true, row: withExtras([d], x[0].data, [], x[1].data)[0] };
});
}));
},
saveArtist: function (o) {
o = o || {};
var row = artRow(o.row);
var id = o.id || null;
var slug = null;
var updated = '';
var wrong = o.private ? badEmail(o.private) : '';
function stop(x) {
var out = { ok: false, code: x.code, id: id, slug: slug };
if (updated) out.updated = updated;
return out;
}
if (wrong) return Promise.resolve({ ok: false, code: 'invalid', field: 'private.' + wrong, id: id, slug: slug });
var first = id
? (function () {
var q = sb.from('djs').update(row).eq('id', id);
if (o.expect) q = q.eq('updated_at', o.expect);
return q.select('id, slug, updated_at').then(function (r) {
if (r.error) return _.bad(r);
if (r.data && r.data.length) {
return { ok: true, id: r.data[0].id, slug: r.data[0].slug, updated: r.data[0].updated_at || '' };
}
if (!o.expect) return { ok: false, code: 'forbidden' };
return sb.from('djs').select('id, updated_at').eq('id', id).then(function (fresh) {
if (fresh.error) return _.bad(fresh);
var there = fresh.data && fresh.data.length ? fresh.data[0] : null;
return { ok: false, code: there && there.updated_at !== o.expect ? 'changed' : 'forbidden' };
});
});
})()
: insertArtist(row, B.artists._.slugOf(o.row && o.row.slug || row.name), 1);
return _.guard(first.then(function (a) {
if (!a.ok) return stop(a);
id = a.id;
slug = a.slug;
updated = a.updated || '';
return (o.tracks ? setTracks(id, o.tracks) : Promise.resolve({ ok: true })).then(function (t) {
if (!t.ok) return stop(t);
if (!o.private) return { ok: true, id: id, slug: slug, updated: updated };
return sb.from('dj_private').upsert({
dj_id: id,
contact_email: nul(o.private.contact_email, 200),
agent_name: nul(o.private.agent_name, 120),
agent_email: nul(o.private.agent_email, 200)
}, { onConflict: 'dj_id' }).then(function (r) {
var b = _.bad(r);
if (b) return stop(b);
return { ok: true, id: id, slug: slug, updated: updated };
});
});
}));
},
removeArtist: function (id, o) {
if (!(o && o.withRequests)) return _.guard(removeDraft(id));
return _.guard(sb.rpc('remove_artist_with_requests', { p_id: id }).then(function (r) {
if (r && r.error && r.error.code === 'BK402') return { ok: false, code: 'hasMoney' };
var b = _.bad(r);
if (b) return b;
if (r.data !== true) return { ok: false, code: 'kept' };
return clearPhotos(id, []).then(function () { return { ok: true }; });
}));
},
uploadPhoto: function (djId, name, bytes, type) {
if (!UUID.test(String(djId || ''))) return Promise.resolve({ ok: false, code: 'invalid' });
var mime = type === 'image/png' ? 'image/png' : type === 'image/webp' ? 'image/webp' : 'image/jpeg';
var ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
var safeName = String(name || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64) || 'photo';
var path = String(djId) + '/' + safeName + '.' + ext;
return _.guard(sb.storage.from(_.BUCKET).upload(path, bytes, { contentType: mime, upsert: true, cacheControl: '31536000' }).then(function (r) {
return badFile(r) || { ok: true, path: path };
}));
},
clearPhotos: clearPhotos,
tourDates: function (djId) { return _.guard(readDates(djId)); },
addDate: function (djId, d) {
var row = {
dj_id: djId,
city: _.clip(d && d.city, L.tourCity),
starts_on: d && d.starts_on,
ends_on: (d && d.ends_on) || (d && d.starts_on),
source: 'admin'
};
return _.guard(sb.from('tour_dates').insert(row).then(function (r) { return _.bad(r) || readDates(djId); }));
},
removeDate: function (djId, dateId) {
return _.guard(sb.from('tour_dates').delete().eq('dj_id', djId).eq('id', dateId).then(function (r) { return _.bad(r) || readDates(djId); }));
},
applications: function () {
return _.guard(sb.from('dj_applications').select('id, name, email, set_links, home_city, upcoming, fee_range, status, created_at').order('created_at', { ascending: false }).then(function (r) {
return _.bad(r) || { ok: true, applications: r.data || [] };
}));
},
approve: function (appId, draft) {
return _.guard(makeDraft(draft || {}).then(function (d) {
var undo = function (fail) { var back = function () { return fail; }; return removeDraft(d.id).then(back, back); };
if (!d.ok) return d.id ? undo({ ok: false, code: d.code }) : d;
return answer(appId, 'approved').then(function (a) { return a.ok ? { ok: true, id: d.id, slug: d.slug } : undo(a); });
}));
},
pass: function (appId) { return _.guard(answer(appId, 'passed')); },
reopen: function (appId, djId) {
return _.guard((djId ? removeDraft(djId) : Promise.resolve({ ok: true })).then(function (d) {
return d.ok ? answer(appId, 'pending') : d;
}));
}
};
})();
(function () {
var W = typeof window !== 'undefined' ? window : {};
var B = W.BOOKD, A = B && B.artists, I = A && A._;
if (!I || A.manage) return;
var LIVE = A.mode === 'database', MODE = A.mode, L = A.limits;
var str = I.str, tidy = I.tidy, plain = I.plain, byName = I.byName, fromRow = I.fromRow, showDb = I.showDb, datesOf = I.datesOf;
var hostIs = I.hostIs, refuse = I.fail, safe = I.safe, oops = I.oops, run = I.run, HANDED = I.HANDED;
var PARTS = ['sets', 'about', 'needs', 'request'];
function slugOf(name) {
var s = str(name).toLowerCase();
try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
s = s.replace(/[\u00f8\u0153]/g, 'o').replace(/\u00e6/g, 'ae').replace(/\u00df/g, 'ss').replace(/[\u0111\u00f0]/g, 'd').replace(/\u0142/g, 'l');
s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, L.slug - 2).replace(/-+$/, '');
return s || 'dj';
}
function clash(a, b) {
if (a === b) return true;
for (var i = 0; i < PARTS.length; i++) {
if (a === b + '-' + PARTS[i] || b === a + '-' + PARTS[i]) return true;
}
return false;
}
function freeSlug(base, taken) {
for (var n = 1; n <= 9; n++) {
var s = n > 1 ? base + '-' + n : base;
var hit = false;
for (var i = 0; i < taken.length; i++) if (clash(s, taken[i])) { hit = true; break; }
if (!hit && PARTS.indexOf(s) < 0) return s;
}
return null;
}
var KMD5 = [], SMD5 = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
for (var kk = 0; kk < 64; kk++) KMD5[kk] = (Math.abs(Math.sin(kk + 1)) * 4294967296) | 0;
function md5(bytes) {
var n = bytes.length, w = new Int32Array((((n + 8) >>> 6) + 1) << 4), i, j, f, g, t, x, s;
for (i = 0; i < n; i++) w[i >> 2] |= bytes[i] << ((i % 4) << 3);
w[n >> 2] |= 0x80 << ((n % 4) << 3);
w[w.length - 2] = (n << 3) | 0;
w[w.length - 1] = (n / 536870912) | 0;
var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
for (i = 0; i < w.length; i += 16) {
var oa = a, ob = b, oc = c, od = d;
for (j = 0; j < 64; j++) {
if (j < 16) { f = (b & c) | (~b & d); g = j; }
else if (j < 32) { f = (d & b) | (~d & c); g = (5 * j + 1) % 16; }
else if (j < 48) { f = b ^ c ^ d; g = (3 * j + 5) % 16; }
else { f = c ^ (b | ~d); g = (7 * j) % 16; }
t = d; d = c; c = b;
x = (a + f + KMD5[j] + w[i + g]) | 0;
s = SMD5[(j >> 4) * 4 + (j % 4)];
b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
a = t;
}
a = (a + oa) | 0; b = (b + ob) | 0; c = (c + oc) | 0; d = (d + od) | 0;
}
var hex = '', v = [a, b, c, d];
for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) hex += ('0' + ((v[i] >>> (j * 8)) & 255).toString(16)).slice(-2);
return hex;
}
function toRow(a) {
function first(name) {
for (var i = 0; i < a.links.length; i++) if (hostIs(a.links[i].url, name)) return a.links[i].url;
return null;
}
return {
row: {
slug: a.slug, name: a.name, first_name: a.first, sound: a.tag, genres: a.genres, home_city: a.home,
bio: a.bio.join('\n\n'), cover_path: a.img || null, cover_alt: a.alt, cover_pos: a.pos,
find_label: a.find ? a.find.label : '', find_url: a.find ? a.find.url : null,
links: a.links, rider_lines: a.rider, rider_note: a.riderNote, rider_link: a.riderLink || null,
plays_on: null, room_needs: null, table_needs: null, arrival: null, hospitality: null,
look_bg: a.look.bg, look_image: a.look.image || null, look_record: a.look.record || null, look_sign: a.look.sign,
soundcloud_url: first('soundcloud.com'), mixcloud_url: first('mixcloud.com'), youtube_url: first('youtube.com'),
status: a.status
},
tracks: a.sets.map(function (s, i) { return { position: i, title: s.title, url: s.url }; })
};
}
var PHOTO_MAX_BYTES = L.photoMB * 1024 * 1024;
var JPEG_QUALITY = 0.82;
var MAX_PENDING = 16;
var PENDING = {};
var PENDING_ORDER = [];
function shrink(img, max) {
var doc = W.document;
var w = img.naturalWidth || img.width;
var h = img.naturalHeight || img.height;
if (!w || !h) throw oops('photo');
var k = Math.min(1, max / Math.max(w, h));
var tw = Math.max(1, Math.round(w * k));
var th = Math.max(1, Math.round(h * k));
var src = img, sw = w, sh = h, cv, cx;
while (sw / 2 >= tw * 1.5) {
var nw = Math.round(sw / 2), nh = Math.round(sh / 2);
cv = doc.createElement('canvas'); cv.width = nw; cv.height = nh;
cx = cv.getContext('2d'); cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, nw, nh); cx.drawImage(src, 0, 0, nw, nh);
src = cv; sw = nw; sh = nh;
}
cv = doc.createElement('canvas'); cv.width = tw; cv.height = th;
cx = cv.getContext('2d');
if (!cx) throw oops('photo');
cx.fillStyle = '#ffffff';
cx.fillRect(0, 0, tw, th);
cx.imageSmoothingQuality = 'high';
cx.drawImage(src, 0, 0, tw, th);
return cv;
}
function photo(file, opt) {
var max = opt && opt.max > 0 ? Math.min(Math.round(opt.max), 2400) : 1600;
return safe(new Promise(function (resolve, reject) {
if (!file || !W.document || !W.URL || !W.Image) return reject(oops('photo'));
if (file.size > PHOTO_MAX_BYTES) return reject(oops('tooBig'));
var src, img = new W.Image();
try { src = W.URL.createObjectURL(file); } catch (e) { return reject(oops('photo')); }
function done() { try { W.URL.revokeObjectURL(src); } catch (e) {} }
img.onerror = function () { done(); reject(oops('photo')); };
img.onload = function () {
var cv;
try { cv = shrink(img, max); } catch (e) { done(); return reject(oops('photo')); }
done();
try {
cv.toBlob(function (blob) {
if (!blob || blob.type !== 'image/jpeg') return reject(oops('photo'));
blob.arrayBuffer().then(function (buf) {
var id = md5(new Uint8Array(buf));
var url = W.URL.createObjectURL(blob);
PENDING[url] = { id: id, bytes: buf, type: 'image/jpeg', width: cv.width, height: cv.height };
PENDING_ORDER.push(url);
while (PENDING_ORDER.length > MAX_PENDING) {
var stale = PENDING_ORDER.shift();
if (PENDING[stale]) {
delete PENDING[stale];
try { W.URL.revokeObjectURL(stale); } catch (e) {}
}
}
resolve({ ok: true, url: url, width: cv.width, height: cv.height, bytes: buf.byteLength });
}, reject);
}, 'image/jpeg', JPEG_QUALITY);
} catch (e) { reject(oops('photo')); }
};
img.src = src;
}));
}
var IDS = {};
var SEENAT = {};
function whoAmI() {
return B.auth.current().then(function (r) {
if (!r || !r.ok) return r || refuse('unknown');
if (!r.user) return refuse('signedOut');
return r.user.role === 'admin' ? { ok: true } : refuse('forbidden');
});
}
function dbMeta(row, a) {
var t = tidy(a), p = row.private || null;
IDS[row.slug] = row.id;
if (row.updated_at) SEENAT[row.slug] = row.updated_at;
a.dates = datesOf(row);
a.meta = {
id: row.id,
canRemove: row.status === 'draft' && !row.owner_id,
missing: t.missing,
notes: t.notes,
claimed: !!row.owner_id,
private: {
contact_email: (p && p.contact_email) || '',
agent_name: (p && p.agent_name) || '',
agent_email: (p && p.agent_email) || '',
claim_code: (p && p.claim_code) || '',
preview_token: (p && p.preview_token) || ''
}
};
return a;
}
function dbLoad() {
return whoAmI().then(function (w) {
if (!w.ok) return w;
return B.admin.artists().then(function (r) {
if (!r.ok) return r;
var list = [];
r.rows.forEach(function (row) { var a = fromRow(row, showDb); if (a) list.push(dbMeta(row, a)); });
return { ok: true, mode: MODE, artists: list.sort(byName) };
});
});
}
function idOf(slug) {
if (IDS[slug]) return Promise.resolve({ ok: true, id: IDS[slug] });
return B.admin.artist(slug).then(function (r) {
if (!r.ok) return r;
if (!r.row) return refuse('missing');
IDS[slug] = r.row.id;
return { ok: true, id: r.row.id };
});
}
function dbOne(slug) {
return B.admin.artist(slug).then(function (r) {
if (!r.ok) return r;
var a = r.row ? fromRow(r.row, showDb) : null;
if (!a) return refuse('missing');
return { ok: true, mode: MODE, artist: dbMeta(r.row, a) };
});
}
function sortDb(v) {
if (!v) return { path: '' };
if (PENDING[v]) return { pending: PENDING[v], url: v };
if (HANDED[v]) return { path: HANDED[v] };
if (/^assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v)) return { path: v };
return { bad: true };
}
function privateProblems(p) {
var out = [];
if (!p) return out;
['contact_email', 'agent_email'].forEach(function (k) {
var v = str(p[k]).trim();
if (v && !B._.isEmail(v)) out.push({ field: 'private.' + k, why: v.length > 200 ? 'long' : 'format' });
});
return out;
}
function dbSave(input, again, was) {
var t = tidy(input, { strict: true });
var priv = input && input.meta && input.meta.private ? input.meta.private : undefined;
var bad = (t.problems || []).filter(function (p) { return !(was && p.why === 'required' && was.indexOf(p.field) >= 0); }).concat(privateProblems(priv));
if (bad.length) return Promise.resolve(refuse('invalid', { field: bad[0].field, problems: bad, missing: t.missing, notes: t.notes }));
var a = t.artist, isNew = !a.slug;
var pics = [sortDb(a.img), sortDb(a.look.image), sortDb(a.look.record)];
var names = ['img', 'look.image', 'look.record'];
for (var i = 0; i < 3; i++) {
if (pics[i].bad) return Promise.resolve(refuse('invalid', { field: names[i], problems: [{ field: names[i], why: 'format' }] }));
}
var waiting = pics.filter(function (p) { return !!p.pending; }).length;
function put(status) {
var c = plain(a), known = Object.keys(IDS);
c.img = pics[0].path || '';
c.look.image = pics[1].path || '';
c.look.record = pics[2].path || '';
if (status) c.status = status;
if (!c.slug) c.slug = freeSlug(slugOf(c.name), known) || slugOf(c.name);
var r = toRow(c);
return B.admin.saveArtist({
id: IDS[a.slug] || null,
row: r.row,
tracks: r.tracks,
private: priv,
expect: IDS[a.slug] ? SEENAT[a.slug] : ''
}).then(function (w) {
if (w && w.slug && w.updated) SEENAT[w.slug] = w.updated;
else if (w && w.ok && w.slug) delete SEENAT[w.slug];
return w;
});
}
function upload(id) {
return pics.reduce(function (chain, p) {
return chain.then(function (ok) {
if (!ok.ok || !p.pending) return ok;
return B.admin.uploadPhoto(id, p.pending.id, p.pending.bytes, p.pending.type).then(function (u) {
if (!u.ok) return u;
p.path = u.path;
HANDED[p.url] = u.path;
delete PENDING[p.url];
return ok;
});
});
}, Promise.resolve({ ok: true }));
}
var start = isNew ? Promise.resolve({ ok: true }) : idOf(a.slug);
return start.then(function (s) {
if (!s.ok) return s;
var first = waiting && isNew ? put('draft') : (waiting ? Promise.resolve({ ok: true, id: s.id, slug: a.slug }) : put());
return first.then(function (r) {
if (!r.ok) return r;
a.slug = r.slug;
IDS[r.slug] = r.id;
isNew = false;
var done = !waiting ? Promise.resolve(r) : upload(r.id).then(function (u) {
if (!u.ok) return refuse(u.code, { part: 'photo', slug: r.slug });
return put().then(function (r2) { return r2.ok ? r2 : refuse(r2.code, { part: 'photo', slug: r.slug }); });
});
return done.then(function (d) {
if (!d.ok) return d;
return B.admin.clearPhotos(r.id, pics.map(function (p) { return p.path; }).filter(Boolean)).then(function () { return d; });
});
}).then(function (r) { return r.ok ? (again ? again() : dbOne(r.slug)) : r; });
});
}
function adminSave(input) {
var slug = str(input && input.slug).toLowerCase();
if (!slug || input.status !== 'live') return dbSave(input);
return B.admin.artist(slug).then(function (r) {
if (!r.ok) return r;
if (!r.row) return refuse('missing');
IDS[slug] = r.row.id;
var saved = r.row.status === 'live' ? fromRow(r.row, showDb) : null;
return dbSave(input, null, saved ? tidy(saved).missing : null);
});
}
function mineRow() {
return B.auth.current().then(function (r) {
if (!r || !r.ok) return r || refuse('unknown');
if (!r.user) return refuse('signedOut');
if (r.user.role !== 'dj') return refuse('forbidden');
return B.admin.mine(r.user.id);
});
}
function mineOne() {
return mineRow().then(function (r) {
if (!r.ok) return r;
var a = r.row ? fromRow(r.row, showDb) : null;
if (!a) return { ok: true, mode: MODE, artist: null };
a = dbMeta(r.row, a);
a.meta.canRemove = false;
delete a.meta.private;
return { ok: true, mode: MODE, artist: a };
});
}
function mineSave(input) {
return mineRow().then(function (m) {
if (!m.ok) return m;
if (!m.row) return refuse('missing');
var a = {}, saved = fromRow(m.row, showDb);
for (var k in (input || {})) if (k !== 'meta') a[k] = input[k];
a.slug = m.row.slug;
a.status = m.row.status === 'live' ? 'live' : 'draft';
IDS[m.row.slug] = m.row.id;
if (!SEENAT[m.row.slug] && m.row.updated_at) SEENAT[m.row.slug] = m.row.updated_at;
return dbSave(a, mineOne, saved ? tidy(saved).missing : []);
});
}
function db(fn) { return run(function () { return LIVE ? fn() : refuse('unsupported'); }); }
A.manage = {
mode: MODE,
load: function () { return db(dbLoad); },
save: function (artist) { return db(function () { return whoAmI().then(function (w) { return w.ok ? adminSave(artist) : w; }); }); },
remove: function (slug, o) {
slug = str(slug).toLowerCase();
return db(function () {
return whoAmI().then(function (w) { return w.ok ? idOf(slug) : w; }).then(function (r) {
if (!r.ok) return r;
return B.admin.removeArtist(r.id, o).then(function (d) {
if (d.ok) { delete IDS[slug]; delete SEENAT[slug]; d.mode = MODE; }
return d;
});
});
});
},
previewToken: function (slug) {
slug = str(slug).toLowerCase();
return db(function () {
return whoAmI().then(function (w) { return w.ok ? idOf(slug) : w; }).then(function (r) {
if (!r.ok) return r;
return B.admin.previewToken(r.id).then(function (t) {
if (t.ok) t.mode = MODE;
return t;
});
});
});
},
mine: function () { return db(mineOne); },
saveMine: function (artist) { return db(function () { return mineSave(artist); }); },
photo: photo
};
I.slugOf = slugOf;
I.freeSlug = freeSlug;
I.md5 = md5;
I.toRow = toRow;
})();
(function () {
var B = window.BOOKD;
if (!B || !B.ready) return;
var _ = B._, sb = _.sb, A = B.artists, L = A.limits, https = A._.https;
var COLS = 'id, slug, name, sound, genres, home_city, agency, bio, cover_path, set_length, plays_on, ' +
'room_needs, table_needs, arrival, hospitality, soundcloud_url, mixcloud_url, youtube_url, status';
var TEXT = {
name: L.name, sound: L.tag, home_city: L.home, bio: L.bioChars, set_length: 200,
plays_on: 400, room_needs: 400, table_needs: 400, arrival: 400, hospitality: 400,
soundcloud_url: L.url, mixcloud_url: L.url, youtube_url: L.url
};
var URL_COLS = { soundcloud_url: 1, mixcloud_url: 1, youtube_url: 1 };
var NOT_NULL = ['name', 'sound', 'home_city', 'bio'];
function money(v) {
if (v == null || v === '') return null;
var n = B.requests.whole(v);
return n == null ? NaN : n;
}
function tidyDj(d, priv) {
var agent = priv && priv.agent_name;
return {
id: d.id, slug: d.slug, name: d.name || '', sound: d.sound || '', genres: d.genres || [],
home_city: d.home_city || '', agency: d.agency || '', bio: d.bio || '', cover: A._.showDb(d.cover_path),
fee_low: priv && priv.fee_low != null ? priv.fee_low : null,
fee_high: priv && priv.fee_high != null ? priv.fee_high : null,
set_length: d.set_length || '', plays_on: d.plays_on || '', room_needs: d.room_needs || '',
table_needs: d.table_needs || '', arrival: d.arrival || '', hospitality: d.hospitality || '',
soundcloud_url: https(d.soundcloud_url), mixcloud_url: https(d.mixcloud_url), youtube_url: https(d.youtube_url),
status: d.status || 'draft', agent_name: agent || ''
};
}
function tidyDate(t) { return { id: t.id, city: t.city, from: t.starts_on, to: t.ends_on, source: t.source }; }
function tidyTrack(t) { return { position: t.position, title: t.title, url: t.url }; }
function invalid() { return Promise.resolve({ ok: false, code: 'invalid' }); }
B.dj = {
load: function () {
return B.auth.current().then(function (a) {
if (!a || !a.ok) return a || { ok: false, code: 'unknown' };
var user = a.user;
if (!user) return { ok: true, user: null, dj: null, tracks: [], dates: [] };
if (user.role !== 'dj') return { ok: true, user: user, dj: null, tracks: [], dates: [] };
return _.guard(sb.from('djs').select(COLS).eq('owner_id', user.id).order('created_at').limit(1).then(function (r) {
var e = _.bad(r);
if (e) return e;
var d = r.data && r.data[0];
if (!d) return { ok: true, user: user, dj: null, tracks: [], dates: [] };
return Promise.all([
sb.from('dj_tracks').select('position, title, url').eq('dj_id', d.id).order('position'),
sb.from('tour_dates').select('id, city, starts_on, ends_on, source').eq('dj_id', d.id).order('starts_on'),
sb.from('dj_private').select('agent_name, fee_low, fee_high').eq('dj_id', d.id).limit(1)
]).then(function (x) {
var e2 = _.bad(x[0]) || _.bad(x[1]) || _.bad(x[2]);
if (e2) return e2;
var priv = x[2].data && x[2].data[0];
return {
ok: true,
user: user,
dj: tidyDj(d, priv),
tracks: (x[0].data || []).map(tidyTrack),
dates: (x[1].data || []).map(tidyDate)
};
});
}));
});
},
save: function (id, o) {
o = o || {};
var patch = {}, mine = {}, k, v, n = 0, m = 0;
for (k in TEXT) if (k in o) {
v = _.clip(o[k], TEXT[k]);
if (k === 'name' && !v) return invalid();
if (URL_COLS[k] && v) {
v = https(v);
if (!v) return invalid();
}
patch[k] = v || (NOT_NULL.indexOf(k) >= 0 ? '' : null);
n++;
}
if ('genres' in o) {
if (!Array.isArray(o.genres)) return invalid();
var uniq = [];
o.genres.forEach(function (g) { if (A.genres.indexOf(g) >= 0 && uniq.indexOf(g) < 0) uniq.push(g); });
patch.genres = uniq;
n++;
}
if ('fee_low' in o) { mine.fee_low = money(o.fee_low); m++; }
if ('fee_high' in o) { mine.fee_high = money(o.fee_high); m++; }
if (Number.isNaN(mine.fee_low) || Number.isNaN(mine.fee_high)) return invalid();
if (mine.fee_low != null && mine.fee_high != null && mine.fee_low > mine.fee_high) return invalid();
if ('agent_name' in o) { mine.agent_name = _.clip(o.agent_name, 120) || null; m++; }
if (!id || (!n && !m)) return invalid();
var first = n ? sb.from('djs').update(patch).eq('id', id).select(COLS) : sb.from('djs').select(COLS).eq('id', id).limit(1);
return _.guard(first.then(function (r) {
var e = _.bad(r);
if (e) return e;
var d = r.data && r.data[0];
if (!d) return { ok: false, code: 'forbidden' };
var second = m
? sb.from('dj_private').update(mine).eq('dj_id', id).select('agent_name, fee_low, fee_high')
: sb.from('dj_private').select('agent_name, fee_low, fee_high').eq('dj_id', id).limit(1);
return second.then(function (p) {
var e2 = _.bad(p);
if (e2) return e2;
var priv = p.data && p.data[0];
if (m && !priv) return { ok: false, code: 'unknown' };
return { ok: true, dj: tidyDj(d, priv) };
});
}));
},
addDate: function (djId, o) {
o = o || {};
var city = _.clip(o.city, L.tourCity);
var from = o.from;
var to = o.to || o.from;
if (!djId || !city || !_.isDate(from) || !_.isDate(to) || to < from || from < _.today()) return invalid();
return _.guard(sb.from('tour_dates').insert({ dj_id: djId, city: city, starts_on: from, ends_on: to, source: 'dj' })
.select('id, city, starts_on, ends_on, source').then(function (r) {
var e = _.bad(r);
if (e) return e;
return r.data && r.data[0] ? { ok: true, date: tidyDate(r.data[0]) } : { ok: false, code: 'unknown' };
}));
},
removeDate: function (id) {
if (!id) return invalid();
return _.guard(sb.from('tour_dates').delete().eq('id', id).select('id').then(function (r) {
return _.bad(r) || (r.data && r.data.length ? { ok: true } : { ok: false, code: 'forbidden' });
}));
},
signOut: function () { return B.auth.signOut(); }
};
})();
(function () {
var B = window.BOOKD;
if (!B || !B.ready) return;
var _ = B._, sb = _.sb, session = _.session;
var COLS = 'id, host_id, dj_slug, dj_name, host_name, party_date, place, guests, budget, note, status, fee, closed_by, deposit_cents, balance_cents, platform_fee_cents, deposit_paid_at, balance_paid_at, payout_status, payout_paid_at, cancel_reason, refund_cents, last_side, last_kind, last_text, created_at, updated_at';
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var SEEN_PREFIX = 'bookd.inbox.seen.';
var activeUid = '';
function whoIs(u) {
activeUid = u.id || '';
return _.describe(u);
}
function shape(row, me) {
return {
id: row.id,
side: row.host_id === me.id ? 'host' : (me.role === 'dj' ? 'dj' : 'watch'),
djSlug: row.dj_slug || '',
djName: row.dj_name || '',
hostName: row.host_name || '',
date: String(row.party_date || '').slice(0, 10),
place: row.place || '',
guests: row.guests == null ? null : row.guests,
budget: row.budget == null ? null : row.budget,
note: row.note || '',
status: row.status,
fee: row.fee == null ? null : row.fee,
closedBy: row.closed_by || '',
depositCents: row.deposit_cents == null ? null : row.deposit_cents,
balanceCents: row.balance_cents == null ? null : row.balance_cents,
platformFeeCents: row.platform_fee_cents == null ? null : row.platform_fee_cents,
depositPaidAt: row.deposit_paid_at || '',
balancePaidAt: row.balance_paid_at || '',
payoutStatus: row.payout_status || 'none',
payoutPaidAt: row.payout_paid_at || '',
cancelReason: row.cancel_reason || '',
refundCents: row.refund_cents == null ? null : row.refund_cents,
lastSide: row.last_side || 'host',
lastKind: row.last_kind || 'msg',
lastText: row.last_text || '',
sentAt: row.created_at || '',
at: row.updated_at || row.created_at || ''
};
}
function line(row) {
return { id: row.id, side: row.side, kind: row.kind, text: row.body || '', amount: row.amount == null ? null : row.amount, at: row.created_at || '' };
}
function waitsOn(req) { return req.status === 'sent' ? 'dj' : (req.status === 'offer' ? 'host' : ''); }
function passed(req) { return !!req && _.isDate(req.date) && req.date < _.today(); }
function ts(v) {
var n = Date.parse(String(v || ''));
return isFinite(n) ? n : 0;
}
function seenKey() { return SEEN_PREFIX + (activeUid || 'anon'); }
function seenMap() {
try {
var m = JSON.parse(localStorage.getItem(seenKey()) || '{}');
return m && typeof m === 'object' ? m : {};
} catch (e) {
return {};
}
}
function markSeen(req) {
if (!req || !req.id || !req.at) return;
try {
var m = seenMap();
if (m[req.id] && ts(m[req.id]) >= ts(req.at)) return;
m[req.id] = req.at;
var ks = Object.keys(m);
if (ks.length > 300) {
ks.sort(function (a, b) { return ts(m[a]) - ts(m[b]); }).slice(0, ks.length - 300).forEach(function (k) { delete m[k]; });
}
localStorage.setItem(seenKey(), JSON.stringify(m));
} catch (e) {}
}
function isNewWith(req, seen) {
if (!req || req.side === 'watch' || req.status === 'closed' || req.lastSide === req.side) return false;
if (!/^(msg|yes|signed|deposit|balance|payout|cancel)$/.test(req.lastKind)) return false;
return !(seen[req.id] && ts(seen[req.id]) >= ts(req.at));
}
function isNew(req) { return isNewWith(req, seenMap()); }
function wantsWith(req, seen) {
return req.side !== 'watch' && ((waitsOn(req) === req.side && !passed(req)) || isNewWith(req, seen));
}
function wants(req) { return wantsWith(req, seenMap()); }
var shown = {};
var whole = B.requests.whole;
B.inbox = {
waitsOn: waitsOn,
passed: passed,
isNew: isNew,
markSeen: markSeen,
wants: wants,
whole: whole,
list: function () {
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
return whoIs(u).then(function (me) {
return sb.from('booking_requests').select(COLS).order('updated_at', { ascending: false }).limit(200).then(function (r) {
var b = _.bad(r);
if (b) return b;
var list = (r.data || []).map(function (row) { return shape(row, me); });
shown = {};
list.forEach(function (q) { shown[q.id] = { side: q.side, fee: q.fee, budget: q.budget }; });
var seen = seenMap();
return {
ok: true,
me: { id: me.id, name: me.name, email: me.email, role: me.role },
requests: list,
waiting: list.filter(function (q) { return wantsWith(q, seen); }).length
};
});
});
}));
},
thread: function (id) {
if (!UUID.test(String(id || ''))) return Promise.resolve({ ok: false, code: 'invalid' });
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
return sb.from('request_messages').select('id, side, kind, body, amount, created_at').eq('request_id', id).order('created_at', { ascending: false }).limit(500).then(function (r) {
return _.bad(r) || { ok: true, lines: (r.data || []).reverse().map(line) };
});
}));
},
say: function (id, text) {
var body = _.clip(text, 2000);
if (!UUID.test(String(id || '')) || !body) return Promise.resolve({ ok: false, code: 'invalid' });
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
return sb.from('request_messages').insert({ request_id: id, sender_id: u.id, body: body }).select('id, side, kind, body, amount, created_at').single().then(function (r) {
return _.bad(r) || { ok: true, line: line(r.data) };
});
}));
},
answer: function (id, action, fee) {
if (!UUID.test(String(id || '')) || !/^(accept|offer|decline)$/.test(action)) return Promise.resolve({ ok: false, code: 'invalid' });
var args = { p_id: id, p_action: action };
if (action === 'offer') {
var n = whole(fee);
if (!n) return Promise.resolve({ ok: false, code: 'invalid' });
args.p_fee = n;
}
if (action === 'accept') {
var hasFee = fee != null && fee !== '';
var saw = hasFee ? whole(fee) : null;
if (hasFee && !saw) return Promise.resolve({ ok: false, code: 'invalid' });
var was = shown[id];
if (!saw && was) saw = was.side === 'host' ? was.fee : (was.side === 'dj' ? was.budget : null);
if (saw >= 1) args.p_expect = saw;
}
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
return sb.rpc('answer_request', args).then(function (r) {
if (r && r.error && 'p_expect' in args && (r.error.code === 'PGRST202' || r.error.code === '42883')) {
delete args.p_expect;
return sb.rpc('answer_request', args);
}
return r;
}).then(function (r) {
if (r && r.error && (r.error.code === 'BK410' || /night has passed/i.test(String(r.error.message || '')))) {
return { ok: false, code: 'passed' };
}
return _.bad(r) || { ok: true, status: String(r.data || '') };
});
}));
}
};
})();
(function () {
var W = typeof window !== 'undefined' ? window : {};
var B = W.BOOKD;
if (!B || !B.ready) return;
var A = B.artists, M = A.manage, L = A.limits, tidy = A._.tidy, str = A._.str, dollars = B.requests.whole, today = B._.today;
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var SHEET = '(max-width:999px)';
var SHEET_MIN = 230;
var SLOW = 6000;
var PARTS = {
basics: { title: 'Name and details.', side: 'right', at: '.k6copy', pill: '.k6copy .pe-pill', fields: ['name', 'first', 'tag', 'genres', 'home'] },
photo: { title: 'Your photo.', side: 'left', at: '.pe-at-photo', pill: '.pe-onp1', fields: ['img', 'alt', 'pos'] },
about: { title: 'About you.', side: 'right', at: '.k6aboutbody', pill: '.k6aboutbody .pe-pill', fields: ['bio'] },
sets: { title: 'Your sets and links.', side: 'right', at: '.k6songs', pill: '.k6songs .pe-pill', fields: ['sets', 'find', 'links'] },
dates: { title: 'Your tour dates.', side: 'right', at: '.k6tour > .wrap', pill: '.k6tour .pe-pill', fields: [] },
rider: { title: 'What you need.', side: 'right', at: '[id$="-needs"]', pill: '.k6costs .pe-pill', fields: ['rider', 'riderNote', 'riderLink'] },
look: { title: 'Your second picture.', side: 'left', at: '.pe-at-look', pill: '.pe-onp2', fields: ['look'] },
fee: { title: 'Your fee and agent.', side: 'right', at: '.pe-pv', pill: '.pe-pv .pe-pill', fields: [] }
};
var KEYS = {
basics: ['name', 'first', 'tag', 'genres', 'home'],
photo: ['img', 'alt', 'px', 'py'],
about: ['bio'],
sets: ['sets', 'findLabel', 'findUrl', 'links'],
rider: ['rider', 'riderNote', 'riderLink'],
look: ['image']
};
var SHOWN = ['name', 'first', 'tag', 'genres', 'home', 'img', 'image', 'alt', 'bio', 'rider', 'riderNote', 'riderLink', 'find.label', 'find.url', 'sets', 'links'];
var HINT = { name: 'pe-h-name', first: 'pe-h-first', genres: 'pe-h-genres', img: 'pe-h-img', image: 'pe-h-image', alt: 'pe-h-alt', bio: 'pe-h-bio', riderNote: 'pe-h-ridernote' };
var NEEDS = { tag: 'your\u00a0sound', home: 'a home\u00a0city', img: 'a\u00a0photo', bio: 'a few words about\u00a0you' };
var OFFLINE = "You're offline. Your changes are still here. Save again when you're\u00a0back.";
function copy(o) { return Object.assign({}, o); }
function cssEsc(v) {
v = str(v);
if (W.CSS && typeof W.CSS.escape === 'function') return W.CSS.escape(v);
return v.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}
function day(iso) {
var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(iso));
if (!p) return str(iso);
var t = new Date(+p[1], +p[2] - 1, +p[3]);
return DOW[t.getDay()] + ', ' + MON[t.getMonth()] + '\u00a0' + t.getDate();
}
function when(from, to) { return !to || to === from ? day(from) : day(from) + ' to ' + day(to); }
function and(list) { return list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
function money(v) { var n = +v; return '$' + (isFinite(n) ? n.toLocaleString('en-US') : str(v)); }
function feeLine(p) {
var lo = p.low ? money(p.low) : '', hi = p.high ? money(p.high) : '';
if (lo && hi) return lo === hi ? lo : lo + ' to ' + hi;
return lo ? 'From ' + lo : hi ? 'Up to ' + hi : 'Not set\u00a0yet';
}
function offline() { try { return W.navigator && W.navigator.onLine === false; } catch (e) { return false; } }
function formOf(a) {
var p = /^(\d{1,3})% (\d{1,3})%$/.exec(a.pos || '') || [0, 50, 50];
return {
name: a.name, first: a.first, tag: a.tag,
genres: a.genres.filter(function (g) { return A.genres.indexOf(g) >= 0; }),
home: a.home, img: a.img, alt: a.alt === a.name ? '' : a.alt, px: +p[1], py: +p[2],
bio: a.bio.join('\n\n'), links: a.links.map(copy), sets: a.sets.map(copy),
findLabel: a.find ? a.find.label : '', findUrl: a.find ? a.find.url : '',
rider: a.rider.join('\n'), riderNote: a.riderNote, riderLink: a.riderLink,
bg: a.look.bg, image: a.look.image, record: a.look.record, sign: a.look.sign
};
}
function inputOf(f, saved) {
return {
slug: saved.slug, status: saved.status, name: f.name, first: f.first, tag: f.tag, genres: f.genres, home: f.home,
img: f.img, alt: f.alt, pos: f.px + '% ' + f.py + '%', bio: f.bio, sets: f.sets,
find: f.findLabel || f.findUrl ? { label: f.findLabel, url: f.findUrl } : null, links: f.links,
rider: f.rider, riderNote: f.riderNote, riderLink: f.riderLink,
look: { bg: f.bg, image: f.image, record: f.record, sign: f.sign }
};
}
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function say(field, why) {
var row = /^(sets|links)\.\d+\.(title|label|url)$/.exec(field);
var k = row ? row[1] + '.' + row[2] : field;
if (why === 'long') return 'Too long. Make it a little\u00a0shorter.';
if (why === 'many') return k === 'bio' ? 'Too many paragraphs. Keep it to ' + L.bioParas + '.' : 'That is more than fits. Take one\u00a0out.';
if (why === 'soundcloud') return 'Sets play from SoundCloud, so this has to be a SoundCloud link. Mixcloud or YouTube can go under your\u00a0links.';
if (why === 'https') return "That link doesn't look right. Mind checking\u00a0it?";
if (why === 'required') {
if (NEEDS[k]) return 'Your page is live, so it needs ' + NEEDS[k] + '.';
if (k === 'name') return 'Add your DJ\u00a0name.';
if (k === 'sets.title') return 'Give this set a\u00a0title.';
if (k === 'sets.url') return 'Add the SoundCloud link for this\u00a0set.';
if (k === 'links.label') return 'Name this\u00a0link.';
if (k === 'links.url' || k === 'find.url') return 'Add the\u00a0link.';
if (k === 'find.label') return 'Say what the link\u00a0is.';
return 'Fill this in to\u00a0save.';
}
return 'Pick one of the\u00a0choices.';
}
function photoFail(code) {
if (code === 'tooBig') return 'That file is too big. Pick one under ' + L.photoMB + '\u00a0MB.';
if (code === 'offline') return "We couldn't reach BOOKD. Check your connection and try\u00a0again.";
return "We couldn't read that picture. Try a JPG or a\u00a0PNG.";
}
function failText(code) {
if (code === 'offline') return "We couldn't reach BOOKD. Check your connection and try\u00a0again.";
if (code === 'rate') return 'Too many tries. Give it a minute and try\u00a0again.';
if (code === 'signedOut') return 'You were logged out. Log in again, then\u00a0save.';
if (code === 'forbidden' || code === 'missing') return "This account can't change that\u00a0page.";
if (code === 'changed') return 'Your page changed somewhere else just now. Press Save\u00a0again.';
if (code === 'photo' || code === 'tooBig') return photoFail(code);
return 'Something went wrong on our side. Try\u00a0again.';
}
function media(q) { try { return !!(W.matchMedia && W.matchMedia(q).matches); } catch (e) { return false; } }
function attach(page, links) {
var s = {
phase: 'loading', code: '', user: null, id: '', saved: null, form: null, part: '', busy: false, msg: '', bad: false,
errs: {}, picking: '', toast: '', ask: null,
dates: [], nd: { city: '', from: '', to: '' }, dateErr: '', dateAt: '', dateBusy: false, dateMsg: '', dateAsk: '',
pv: { low: '', high: '', agent: '' }, pvWas: null, pvBusy: false, pvErr: { low: '', high: '' },
pay: { ready: false, connected: false, payoutsEnabled: false, detailsSubmitted: false, paidCents: 0, busy: false, err: '' },
reqN: 0
};
var gone = false, tick = 0, opener = null, askFrom = null, toastT = null, slowT = null, topT = 0;
var headEl = null, panelEl = null, wantHead = false, marked = null;
function draw() { if (!gone) page.setState({ edTick: ++tick }); }
function isBusy() { return !!(s.busy || s.pvBusy || s.dateBusy || s.picking); }
function upcoming() { var now = today(); return s.dates.filter(function (d) { return (d.to || d.from) >= now; }); }
function shown() {
if (!s.saved) return null;
var a;
if (KEYS[s.part] && s.form) {
a = tidy(inputOf(s.form, s.saved), { strict: true }).artist;
a.slug = s.saved.slug;
a.status = s.saved.status;
} else {
a = copy(s.saved);
}
a.dates = upcoming().map(function (d) { return { city: d.city, from: d.from, to: d.to }; });
return a;
}
function put(first) {
var a = shown();
page.djs = a ? [a] : [];
page.ready = true;
if (first) page.show({ dj: a, part: '' }, true);
else draw();
}
function dirty() {
if (s.part === 'dates') return !!(s.nd.city || s.nd.from || s.nd.to);
if (s.part === 'fee') return !!(s.pvWas && !same(s.pv, s.pvWas));
return !!(s.part && s.form && s.saved && !same(s.form, formOf(s.saved)));
}
function go(to) { try { W.location.replace(to); } catch (e) {} }
function load() {
s.phase = 'loading';
s.code = '';
draw();
var count = B.inbox && B.inbox.list ? B.inbox.list() : null;
Promise.all([B.dj.load(), M.mine()]).then(function (x) {
var r = x[0], m = x[1];
if (gone) return;
if (!r || !r.ok) { s.phase = 'failed'; s.code = (r && r.code) || 'unknown'; return draw(); }
if (!r.user) { try { B.next.set(); } catch (e) {} return go(links.login); }
if (r.user.role !== 'dj') return go(links.account);
s.user = r.user;
if (!r.dj) { s.phase = 'none'; return draw(); }
s.id = r.dj.id;
s.dates = (r.dates || []).slice();
s.pv = {
low: r.dj.fee_low == null ? '' : str(r.dj.fee_low),
high: r.dj.fee_high == null ? '' : str(r.dj.fee_high),
agent: r.dj.agent_name || ''
};
s.pvWas = copy(s.pv);
if (!m || !m.ok) { s.phase = 'failed'; s.code = (m && m.code) || 'unknown'; return draw(); }
if (!m.artist) { s.phase = 'none'; return draw(); }
s.saved = m.artist;
s.form = formOf(m.artist);
s.phase = 'ready';
if (W.location && W.location.hash === '#payouts') {
var tries = 0;
(function go() {
var el = W.document.getElementById('payouts');
if (el) { try { el.scrollIntoView({ block: 'start' }); } catch (e) { el.scrollIntoView(); } return; }
if (++tries < 40 && !gone) setTimeout(go, 100);
})();
}
if (count) count.then(function (q) { if (!gone && q && q.ok && q.waiting !== s.reqN) { s.reqN = q.waiting; draw(); } });
if (B.payments) {
B.payments.connectStatus().then(function (st) {
if (gone || !st || !st.ok) return;
s.pay.ready = true;
s.pay.connected = !!st.connected;
s.pay.detailsSubmitted = !!st.detailsSubmitted;
s.pay.payoutsEnabled = !!st.payoutsEnabled;
if (W.location && /[?&]stripe=return\b/.test(W.location.search || '')) {
toast(st.payoutsEnabled ? 'Stripe payouts are ready.' : 'Stripe setup saved. Finish any remaining steps when ready.');
try {
var q = new URLSearchParams(W.location.search); q.delete('stripe');
var left = q.toString();
W.history.replaceState(W.history.state, '', W.location.pathname + (left ? '?' + left : '') + W.location.hash);
} catch (e) {}
}
draw();
});
if (W.addEventListener) W.addEventListener('pageshow', function (e) { if (e && e.persisted && !gone && s.pay.busy) { s.pay.busy = false; draw(); } });
B.payments.myPayouts().then(function (py) {
if (gone || !py || !py.ok) return;
s.pay.paidCents = py.paidCents || 0;
draw();
});
}
put(true);
});
}
function toast(text) {
s.toast = text;
if (toastT) clearTimeout(toastT);
toastT = setTimeout(function () { toastT = null; s.toast = ''; draw(); }, 3500);
draw();
}
function slowOn() {
slowOff();
slowT = setTimeout(function () {
slowT = null;
if (!gone && (s.busy || s.pvBusy)) { s.msg = 'Still saving. Your changes are safe\u00a0here.'; s.bad = false; draw(); }
}, SLOW);
}
function slowOff() { if (slowT) { clearTimeout(slowT); slowT = null; } }
function focusSoon(sel) {
if (!W.document || !W.setTimeout) return;
W.setTimeout(function () {
var el = gone ? null : W.document.querySelector(sel);
if (!el || !el.focus) return;
try { el.focus({ preventScroll: true }); } catch (x) {}
var body = el.closest && el.closest('.pe-body');
if (!body) return;
var box = el.closest('.pe-f') || el.closest('.pe-row') || el.closest('li') || el;
var br = body.getBoundingClientRect(), xr = box.getBoundingClientRect();
if (xr.top < br.top || xr.bottom > br.bottom) body.scrollTop += xr.top - br.top - Math.max(0, (br.height - xr.height) / 2);
}, 30);
}
function sheetCap(px) {
var root = W.document.documentElement.style;
if (px) root.setProperty('--pe-sheet', px + 'px'); else root.removeProperty('--pe-sheet');
}
function unmark() {
if (!marked) return;
marked.classList.remove('pe-editing');
marked = null;
sheetCap(0);
}
function mark(part) {
unmark();
var doc = W.document, el = doc && doc.querySelector(PARTS[part].at);
if (!el) return;
var calm = media('(prefers-reduced-motion: reduce)');
var sheet = media(SHEET) && panelEl;
var zoom = parseFloat(W.getComputedStyle(doc.documentElement).zoom) || 1;
el.classList.add('pe-editing');
marked = el;
var cs = W.getComputedStyle(el);
var ring = ((parseFloat(cs.outlineOffset) || 0) + (parseFloat(cs.outlineWidth) || 0)) * zoom;
var bar = doc.querySelector('.nav6'), gap = 12 * zoom;
var top = (bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0) + gap;
var box = el.getBoundingClientRect(), need = box.height + 2 * ring;
var bottom = (sheet ? panelEl.getBoundingClientRect().top : W.innerHeight) - gap;
if (sheet && need > bottom - top) {
var cap = Math.floor(W.innerHeight - 8 - gap - need - top);
if (cap >= SHEET_MIN) { sheetCap(cap); bottom = panelEl.getBoundingClientRect().top - gap; }
}
var fits = need <= bottom - top;
if (!fits) el.classList.remove('pe-editing');
var to = fits ? top + (bottom - top - need) / 2 + ring : top;
W.scrollBy({ top: box.top - to, behavior: calm ? 'auto' : 'smooth' });
}
function beside(side) {
if (!W.document) return;
var root = W.document.documentElement;
if (side) root.setAttribute('data-panel', side); else root.removeAttribute('data-panel');
if (W.addEventListener) {
if (side) {
W.addEventListener('scroll', roomSoon, { passive: true });
W.addEventListener('resize', roomSoon, { passive: true });
} else {
W.removeEventListener('scroll', roomSoon);
W.removeEventListener('resize', roomSoon);
}
}
if (side) room();
else {
root.style.removeProperty('--pe-top');
if (topT && W.cancelAnimationFrame) W.cancelAnimationFrame(topT);
topT = 0;
}
}
function room() {
topT = 0;
var doc = W.document, bar = doc.querySelector('.nav6'), strip = doc.querySelector('.pe-strip');
var zoom = parseFloat(W.getComputedStyle(doc.documentElement).zoom) || 1;
var px = Math.max(bar ? bar.getBoundingClientRect().bottom : 0, strip ? strip.getBoundingClientRect().bottom : 0) / zoom;
doc.documentElement.style.setProperty('--pe-top', Math.round(px) + 'px');
}
function roomSoon() { if (!topT && W.requestAnimationFrame) topT = W.requestAnimationFrame(room); }
function keyboard() {
var vv = W.visualViewport, root = W.document && W.document.documentElement.style;
if (!vv || !root) return;
var over = Math.round(W.innerHeight - vv.height - vv.offsetTop);
if (over > 80) root.setProperty('--pe-kb', over + 'px'); else root.removeProperty('--pe-kb');
}
function open(part, e) {
if (!PARTS[part] || s.phase !== 'ready' || isBusy() || s.part === part) return;
var from = e && e.currentTarget ? e.currentTarget : null;
if (s.part && dirty()) return askDrop(function () { openNow(part, from); });
openNow(part, from);
}
function openNow(part, from) {
opener = from;
s.part = part;
s.form = formOf(s.saved);
s.errs = {};
s.msg = '';
s.bad = false;
s.ask = null;
wantHead = true;
s.pv = copy(s.pvWas);
s.pvErr = { low: '', high: '' };
s.nd = { city: '', from: '', to: '' };
s.dateErr = '';
s.dateAt = '';
s.dateMsg = '';
s.dateAsk = '';
beside(PARTS[part].side);
put();
if (panelEl && W.document && W.document.contains(panelEl)) {
W.setTimeout(function () { if (!gone && s.part === part && wantHead && W.document.contains(panelEl)) focusIn(panelEl); }, 30);
}
if (W.requestAnimationFrame) {
W.requestAnimationFrame(function () { W.requestAnimationFrame(function () { if (!gone && s.part === part) mark(part); }); });
} else {
mark(part);
}
}
function close(back) {
var P = PARTS[s.part], doc = W.document;
s.part = '';
s.form = s.saved ? formOf(s.saved) : null;
s.errs = {};
s.msg = '';
s.bad = false;
s.picking = '';
s.ask = null;
if (s.pvWas) s.pv = copy(s.pvWas);
s.pvErr = { low: '', high: '' };
s.nd = { city: '', from: '', to: '' };
s.dateErr = '';
s.dateAt = '';
s.dateMsg = '';
s.dateAsk = '';
slowOff();
beside('');
unmark();
put();
var to = opener && doc && doc.contains(opener) ? opener : P && doc ? doc.querySelector(P.pill) : null;
if (back && to && to.focus) { try { to.focus(); } catch (e) {} }
opener = null;
}
function focusIn(el) {
wantHead = false;
var box = null;
if (media('(hover: hover) and (pointer: fine)')) {
box = (s.part === 'look' || (s.part === 'photo' && s.form && !s.form.img))
? el.querySelector('.pe-body input[type="file"]')
: el.querySelector('.pe-body input:not([type="file"]):not([type="range"]), .pe-body textarea');
}
try {
if (box) {
box.focus({ preventScroll: true });
if (box.setSelectionRange && box.type === 'text') { var n = box.value.length; box.setSelectionRange(n, n); }
} else if (headEl) {
headEl.focus({ preventScroll: true });
}
} catch (x) {}
}
function askDrop(then, out) {
askFrom = W.document ? W.document.activeElement : null;
s.ask = { then: then || null, out: !!out };
s.msg = '';
s.bad = false;
draw();
focusSoon('.pe-panel .pe-foot .pe-keep');
}
function keep() {
var back = askFrom && panelEl && panelEl.contains(askFrom) ? askFrom : null;
var foot = !!(back && back.closest && back.closest('.pe-foot'));
s.ask = null;
askFrom = null;
draw();
if (foot) return focusSoon('.pe-panel .pe-foot .btn-quiet');
if (!back || !W.setTimeout) return focusSoon('.pe-panel .pe-body input:not([type="file"]):not([type="range"]), .pe-panel .pe-body textarea, .pe-panel .pe-body button');
W.setTimeout(function () { if (!gone && W.document.contains(back)) { try { back.focus({ preventScroll: true }); } catch (x) {} } }, 30);
}
function drop() {
var then = s.ask && s.ask.then;
s.ask = null;
askFrom = null;
close(!then);
if (then) then();
}
function touched() {
if (s.bad) { s.msg = ''; s.bad = false; }
s.ask = null;
}
function edit(key, value) {
if (!s.form || s.form[key] === value) return;
s.form[key] = value;
if (s.errs[key]) delete s.errs[key];
touched();
put();
}
function rowSet(list, i, key, value) {
var rows = s.form[list];
if (!rows[i] || rows[i][key] === value) return;
rows[i][key] = value;
delete s.errs[list + '.' + i];
touched();
put();
}
function rowAdd(list) {
var max = list === 'sets' ? L.sets : L.links;
if (s.form[list].length >= max) return;
s.form[list].push(list === 'sets' ? { title: '', url: '' } : { label: '', url: '' });
touched();
put();
focusSoon('.pe-panel [data-list="' + list + '"] .pe-row:last-child input');
}
function rowRemove(list, i) {
s.form[list].splice(i, 1);
s.errs = {};
touched();
put();
focusSoon(i < s.form[list].length ? '.pe-panel [data-list="' + list + '"] .pe-row:nth-child(' + (i + 1) + ') input' : '.pe-panel [data-add="' + list + '"]');
}
function pickFile(k, e) {
var input = e && e.target;
var file = input && input.files ? input.files[0] : null;
function clearBox() { if (input) { try { input.value = ''; } catch (x) {} } }
if (!file || isBusy() || !s.form) return clearBox();
var activePart = s.part;
touched();
s.picking = k;
delete s.errs[k];
draw();
M.photo(file, { max: 1600 }).then(function (p) {
clearBox();
if (gone || !s.form || s.part !== activePart) { s.picking = ''; return; }
s.picking = '';
if (!p || !p.ok) { s.errs[k] = photoFail(p && p.code); return draw(); }
s.form[k] = p.url;
if (k === 'img') { s.form.px = 50; s.form.py = 30; }
touched();
put();
});
}
function save(e) {
if (e && e.preventDefault) e.preventDefault();
if (!s.part || isBusy()) return;
if (s.part === 'dates') return addDate();
if (s.part === 'fee') return savePv();
if (!s.form) return;
if (!dirty()) return close(true);
s.ask = null;
if (offline()) { s.bad = true; s.msg = OFFLINE; return draw(); }
s.busy = true;
s.msg = '';
s.bad = false;
s.errs = {};
slowOn();
draw();
M.mine().then(function (m) {
if (gone) return null;
if (!m || !m.ok) return m || { ok: false, code: 'unknown' };
var newest = m.artist || null;
if (newest && s.form && !same(formOf(newest), formOf(s.saved))) {
var merged = formOf(newest);
KEYS[s.part].forEach(function (k) { merged[k] = s.form[k]; });
s.saved = newest;
s.form = merged;
}
return M.saveMine(inputOf(s.form, s.saved));
}).then(function (r) {
if (gone) return;
s.busy = false;
s.msg = '';
slowOff();
if (r && r.ok && r.artist) {
s.saved = r.artist;
toast(r.artist.status === 'live' ? 'Saved. Hosts see it\u00a0now.' : 'Saved.');
return close(true);
}
if (r && r.code === 'invalid') {
var here = PARTS[s.part].fields, needs = [], others = [];
(r.problems || []).forEach(function (p) {
var bits = p.field.split('.'), top = bits[0], row = /^(sets|links)\.(\d+)\./.exec(p.field), key, k, name;
if (here.indexOf(top) < 0) {
if (p.why === 'required' && NEEDS[top]) { if (needs.indexOf(NEEDS[top]) < 0) needs.push(NEEDS[top]); return; }
for (k in PARTS) if (PARTS[k].fields.indexOf(top) >= 0) {
name = PARTS[k].title.replace(/\.$/, '');
if (others.indexOf(name) < 0) others.push(name);
}
return;
}
key = row ? row[1] + '.' + row[2] : top === 'find' ? p.field : top === 'look' ? bits[1] : top;
if (!row && SHOWN.indexOf(key) < 0) return;
if (!s.errs[key]) s.errs[key] = say(p.field, p.why);
});
var marks = Object.keys(s.errs).length;
s.bad = true;
s.msg = marks
? (marks > 1 ? 'Fix the ' + marks + ' boxes marked in red, then\u00a0save.' : 'Fix the box marked in red, then\u00a0save.')
: needs.length
? 'Your page is live, so it needs ' + and(needs) + ' first. Add that, then save\u00a0this.'
: others.length
? 'Another part needs a look first: ' + and(others) + '.'
: 'Something went wrong on our side. Try\u00a0again.';
draw();
if (marks) focusSoon('.pe-panel [aria-invalid="true"]');
return;
}
s.bad = true;
s.msg = failText(r && r.code);
draw();
});
}
function dateFail(at, text) {
s.dateErr = text;
s.dateAt = at;
draw();
if (at) focusSoon('.pe-panel input[name="' + (at === 'city' ? 'city' : at === 'from' ? 'starts_on' : 'ends_on') + '"]');
}
function addDate(e) {
if (e && e.preventDefault) e.preventDefault();
if (s.dateBusy) return;
var city = str(s.nd.city).replace(/\s+/g, ' ').trim();
var from = s.nd.from;
var to = s.nd.to || s.nd.from;
var now = today();
s.dateMsg = '';
s.dateErr = '';
s.dateAt = '';
s.dateAsk = '';
s.ask = null;
if (!city) return dateFail('city', 'Add the\u00a0city.');
if (!from) return dateFail('from', 'Pick the first\u00a0night.');
if (from < now) return dateFail('from', 'That night has passed. Pick one coming\u00a0up.');
if (to < from) return dateFail('to', 'The last night is before the first\u00a0one.');
if (offline()) return dateFail('', OFFLINE);
s.dateBusy = true;
draw();
B.dj.addDate(s.id, { city: city, from: from, to: to }).then(function (r) {
if (gone) return;
s.dateBusy = false;
if (!r || !r.ok) {
return r && r.code === 'invalid'
? dateFail('city', "We couldn't save that date. Check the city and the\u00a0nights.")
: dateFail('', failText(r && r.code));
}
s.dates.push(r.date);
s.dates.sort(function (a, b) { return a.from < b.from ? -1 : a.from > b.from ? 1 : 0; });
s.nd = { city: '', from: '', to: '' };
s.dateMsg = 'Added ' + r.date.city + '.';
put();
if (s.part === 'dates') focusSoon('.pe-panel input[name="city"]');
});
}
function removeDate(id) {
if (s.dateBusy) return;
var was = s.dates.filter(function (d) { return d.id === id; })[0];
if (!was) return;
var list = upcoming(), at = list.indexOf(was);
s.dateBusy = true;
s.dateErr = '';
s.dateAt = '';
s.dateMsg = '';
draw();
B.dj.removeDate(id).then(function (r) {
if (gone) return;
s.dateBusy = false;
s.dateAsk = '';
if (!r || !r.ok) {
return dateFail('', r && r.code === 'forbidden' ? 'BOOKD added this date. Write to us to change\u00a0it.' : failText(r && r.code));
}
s.dates = s.dates.filter(function (d) { return d.id !== id; });
s.dateMsg = 'Removed ' + was.city + '.';
put();
if (s.part === 'dates') {
var next = upcoming().slice(at).filter(function (d) { return !d.source || d.source === 'dj'; })[0];
focusSoon(next ? '.pe-dates li[data-id="' + cssEsc(next.id) + '"] .pe-rm' : '.pe-panel input[name="city"]');
}
});
}
function savePv(e) {
if (e && e.preventDefault) e.preventDefault();
if (s.pvBusy) return;
var num = function (v) { v = str(v).trim(); if (!v) return null; var n = dollars(v); return n == null ? NaN : n; };
var lo = num(s.pv.low), hi = num(s.pv.high);
s.pvErr = { low: '', high: '' };
s.msg = '';
s.bad = false;
s.ask = null;
if (Number.isNaN(lo)) s.pvErr.low = 'Type the fee as a number, like\u00a01500.';
if (Number.isNaN(hi)) s.pvErr.high = 'Type the fee as a number, like\u00a03000.';
if (!s.pvErr.low && !s.pvErr.high && lo != null && hi != null && lo > hi) s.pvErr.high = 'This is lower than your fee\u00a0from.';
if (s.pvErr.low || s.pvErr.high) {
s.bad = true;
s.msg = s.pvErr.low && s.pvErr.high ? 'Fix the 2 boxes marked in red, then\u00a0save.' : 'Fix the box marked in red, then\u00a0save.';
draw();
return focusSoon('.pe-panel [aria-invalid="true"]');
}
if (s.part === 'fee' && s.pvWas && same(s.pv, s.pvWas)) return close(true);
if (offline()) { s.bad = true; s.msg = OFFLINE; return draw(); }
s.pvBusy = true;
slowOn();
draw();
B.dj.save(s.id, { fee_low: lo, fee_high: hi, agent_name: s.pv.agent }).then(function (r) {
if (gone) return;
s.pvBusy = false;
s.msg = '';
slowOff();
if (!r || !r.ok) { s.bad = true; s.msg = failText(r && r.code); return draw(); }
s.pv = {
low: r.dj.fee_low == null ? '' : str(r.dj.fee_low),
high: r.dj.fee_high == null ? '' : str(r.dj.fee_high),
agent: r.dj.agent_name || ''
};
s.pvWas = copy(s.pv);
if (s.part === 'fee') { toast('Saved.'); return close(true); }
draw();
});
}
function signOut() {
B.auth.signOut().then(function (r) {
if (r && r.ok) return go(links.home);
toast(failText(r && r.code));
});
}
var set = {}, pick = {}, clear = {}, openers = {}, ndSet = {}, pvSet = {};
['name', 'first', 'tag', 'home', 'alt', 'bio', 'findLabel', 'findUrl', 'rider', 'riderNote', 'riderLink'].forEach(function (k) {
set[k] = function (e) { edit(k, e && e.target ? e.target.value : ''); };
});
set.px = function (e) { edit('px', Math.max(0, Math.min(100, Math.round(+e.target.value || 0)))); };
set.py = function (e) { edit('py', Math.max(0, Math.min(100, Math.round(+e.target.value || 0)))); };
['img', 'image'].forEach(function (k) {
pick[k] = function (e) { pickFile(k, e); };
clear[k] = function () { if (!s.form) return; delete s.errs[k]; edit(k, ''); focusSoon('.pe-panel input[type="file"]'); };
});
Object.keys(PARTS).forEach(function (k) { openers[k] = function (e) { open(k, e); }; });
['city', 'from', 'to'].forEach(function (k) {
ndSet[k] = function (e) {
s.nd[k] = e && e.target ? e.target.value : '';
if (s.dateErr && (s.dateAt === k || !s.dateAt)) { s.dateErr = ''; s.dateAt = ''; }
s.dateMsg = '';
s.ask = null;
draw();
};
});
['low', 'high', 'agent'].forEach(function (k) {
pvSet[k] = function (e) {
s.pv[k] = e && e.target ? e.target.value : '';
if (k !== 'agent') s.pvErr[k] = '';
touched();
draw();
};
});
var h = {
cancel: function () { if (isBusy()) return; if (dirty()) return askDrop(); close(true); },
save: save,
keep: keep,
drop: drop,
key: function (e) {
if (!e || e.key !== 'Escape' || isBusy()) return;
e.stopPropagation();
if (s.ask) { s.ask = null; return close(true); }
if (dirty()) return askDrop();
close(true);
},
headRef: function (el) { headEl = el; },
panelRef: function (el) { panelEl = el; if (el && wantHead) focusIn(el); },
spotAt: function (e) {
var r = e.currentTarget.getBoundingClientRect();
if (!r.width || !r.height || !s.form) return;
s.form.px = Math.max(0, Math.min(100, Math.round((e.clientX - r.left) / r.width * 100)));
s.form.py = Math.max(0, Math.min(100, Math.round((e.clientY - r.top) / r.height * 100)));
touched();
put();
},
addLink: function () { rowAdd('links'); },
addSet: function () { rowAdd('sets'); },
retry: load,
logOut: function () { if (isBusy()) return; if (dirty()) return askDrop(signOut, true); signOut(); },
addDate: addDate,
savePv: savePv,
leave: function (e) {
if (!dirty()) return undefined;
e.preventDefault();
e.returnValue = '';
return '';
}
};
var OFF_PART = {};
Object.keys(PARTS).forEach(function (k) { OFF_PART[k] = false; });
function vals() {
var ready = s.phase === 'ready' && !!s.saved;
var f = s.form || {};
var live = ready && s.saved.status === 'live';
var part = s.part;
var P = PARTS[part] || null;
var is = copy(OFF_PART);
if (P) is[part] = true;
var errs = s.errs, err = {}, inv = {}, errText = {}, desc = {}, k;
SHOWN.forEach(function (key) {
var n = key.replace('.', '_');
err[n] = !!errs[key];
inv[n] = errs[key] ? 'true' : 'false';
desc[n] = [HINT[key] || '', errs[key] ? 'pe-e-' + n : ''].join(' ').trim();
});
for (k in errs) errText[k.replace('.', '_')] = errs[k];
var rows = function (list, a, b) {
return (f[list] || []).map(function (r, i) {
var bad = !!errs[list + '.' + i], id = 'pe-e-' + list + '-' + i;
var o = {
n: String(i + 1), bad: bad, err: errs[list + '.' + i] || '', inv: bad ? 'true' : 'false',
errId: id, desc: bad ? id : '',
remove: function () { rowRemove(list, i); },
removeAria: 'Remove ' + (r[a] || (list === 'sets' ? 'set ' : 'link ') + (i + 1))
};
o[a] = r[a];
o[b] = r[b];
o.setA = function (e) { rowSet(list, i, a, e.target.value); };
o.setB = function (e) { rowSet(list, i, b, e.target.value); };
return o;
});
};
var missing = ready ? tidy(s.saved).missing : [];
var has = function (m) { return missing.indexOf(m) >= 0; };
var needs = [];
if (has('img')) needs.push({ label: 'Add a photo', open: openers.photo });
if (has('tag') || has('home')) {
needs.push({ label: has('tag') && has('home') ? 'Add your sound and city' : has('tag') ? 'Add your sound' : 'Add a home city', open: openers.basics });
}
if (has('bio')) needs.push({ label: 'Add about you', open: openers.about });
var line = !ready
? ''
: missing.length
? (live ? 'It still needs ' : 'Before BOOKD puts it live, it needs ') + and(missing.map(function (m) { return NEEDS[m]; })) + '.'
: live
? 'This is what hosts see. Change any part with its Edit\u00a0button.'
: "Hosts can't see it yet. BOOKD puts it live when it's\u00a0ready.";
var canSee = live && typeof links.artistUrl === 'function';
var drawn = page.djs[0];
var up = upcoming();
var dAt = function (n) { return s.dateErr && s.dateAt === n ? s.dateErr : ''; };
var saving = s.busy || (part === 'fee' && s.pvBusy);
var img = part === 'photo' ? f.img : ready && s.saved.img;
var image = part === 'look' ? f.image : ready && s.saved.look && s.saved.look.image;
return {
on: true, strip: true,
dotCls: 'pe-dot0' + (live ? ' pe-live' : ''),
head: !ready ? 'Your dashboard.' : live ? 'Your page is\u00a0live.' : 'Your page is a\u00a0draft.',
line: line, needs: needs,
canSee: canSee, seeHref: canSee ? links.artistUrl(s.saved.slug) : '',
logOut: h.logOut,
reqWaiting: s.reqN > 0, reqCount: String(s.reqN), reqAria: ' (' + s.reqN + ' waiting on you)',
waiting: s.phase === 'loading', failed: s.phase === 'failed', failText: failText(s.code), retry: h.retry, noPage: s.phase === 'none',
ready: ready,
open: openers,
photoPill: img ? 'Change photo' : 'Add a photo',
lookPill: image ? 'Change second picture' : 'Add a second picture',
panel: !!P, side: P ? P.side : 'right', title: P ? P.title : '', is: is, key: h.key, headRef: h.headRef, panelRef: h.panelRef,
toast: !!s.toast, toastText: s.toast,
cancel: h.cancel, save: h.save, busy: saving ? 'true' : 'false', saveLabel: saving ? 'One sec' : 'Save',
hasSave: !!P && part !== 'dates', isDates: part === 'dates',
asking: !!s.ask, notAsking: !s.ask, keep: h.keep, drop: h.drop,
askText: !s.ask ? '' : s.ask.out ? 'Drop the changes you made here and log\u00a0out?' : part === 'dates' ? 'Drop the date you\u00a0typed?' : 'Drop the changes you made\u00a0here?',
dropLabel: part === 'dates' && !(s.ask && s.ask.out) ? 'Drop it' : 'Drop them',
hasMsg: !!s.msg, msg: s.msg, msgCls: 'pe-msg' + (s.bad ? ' pe-msgbad' : ''),
f: {
name: f.name || '', first: f.first || '', tag: f.tag || '', home: f.home || '', alt: f.alt || '', bio: f.bio || '', img: f.img || '',
px: f.px == null ? 50 : f.px, py: f.py == null ? 50 : f.py, findLabel: f.findLabel || '', findUrl: f.findUrl || '',
rider: f.rider || '', riderNote: f.riderNote || '', riderLink: f.riderLink || ''
},
set: set, err: err, inv: inv, errText: errText, desc: desc,
genres: A.genres.map(function (g) {
var on = (f.genres || []).indexOf(g) >= 0;
return {
label: g,
on: on ? 'true' : 'false',
flip: function () {
var list = (s.form.genres || []).slice(), idx = list.indexOf(g);
if (idx >= 0) list.splice(idx, 1); else list.push(g);
edit('genres', list);
}
};
}),
hasPhoto: !!f.img, hasImage: !!f.image, spotAt: h.spotAt,
pxText: (f.px == null ? 50 : f.px) + '% from the left',
pyText: (f.py == null ? 50 : f.py) + '% from the top',
pick: pick, clear: clear,
pickBusy: { img: s.picking === 'img' ? 'true' : 'false', image: s.picking === 'image' ? 'true' : 'false' },
pickLabel: {
img: s.picking === 'img' ? 'One sec' : (f.img ? 'Choose another photo' : 'Choose a photo'),
image: s.picking === 'image' ? 'One sec' : (f.image ? 'Choose another picture' : 'Choose a picture')
},
links: rows('links', 'label', 'url'), addLink: h.addLink, canAddLink: (f.links || []).length < L.links,
sets: rows('sets', 'title', 'url'), addSet: h.addSet, canAddSet: (f.sets || []).length < L.sets, noSetRows: !(f.sets || []).length,
noBio: ready && !(drawn && drawn.bio && drawn.bio.length),
dates: up.map(function (d) {
var own = !d.source || d.source === 'dj', asking = own && s.dateAsk === d.id, at = when(d.from, d.to);
return {
id: d.id, when: at, city: d.city, byBookd: !own, canAsk: own && !asking, asking: asking,
ask: function () {
if (!own || s.dateBusy) return;
s.dateAsk = d.id; s.dateMsg = ''; s.dateErr = ''; s.dateAt = '';
draw();
focusSoon('.pe-dates li[data-id="' + cssEsc(d.id) + '"] .pe-keep');
},
keep: function () {
s.dateAsk = '';
draw();
focusSoon('.pe-dates li[data-id="' + cssEsc(d.id) + '"] .pe-rm');
},
remove: function () { if (own) removeDate(d.id); },
removeAria: 'Remove ' + d.city + ', ' + at,
askAria: 'Remove ' + d.city + '?'
};
}),
noDates: ready && !up.length, nd: s.nd, ndSet: ndSet, ndMin: today(),
ndErr: { city: dAt('city'), from: dAt('from'), to: dAt('to') },
ndInv: { city: dAt('city') ? 'true' : 'false', from: dAt('from') ? 'true' : 'false', to: dAt('to') ? 'true' : 'false' },
ndDesc: { city: dAt('city') ? 'pe-e-city' : '', from: dAt('from') ? 'pe-e-from' : '', to: dAt('to') ? 'pe-h-to pe-e-to' : 'pe-h-to' },
ndCls: { from: s.nd.from ? '' : 'pe-empty', to: s.nd.to ? '' : 'pe-empty' },
addDate: h.addDate, addBusy: s.dateBusy ? 'true' : 'false', addLabel: s.dateBusy ? 'One sec' : 'Add the date',
dateErr: s.dateErr && !s.dateAt ? s.dateErr : '', hasDateMsg: !s.dateErr && !!s.dateMsg, dateMsg: s.dateMsg,
feeText: feeLine(s.pvWas || s.pv), agentText: (s.pvWas || s.pv).agent || 'None',
payText: s.pay.payoutsEnabled ? 'Ready via Stripe Express' : (s.pay.connected ? 'Setup incomplete' : 'Not set up yet'),
payBtnLabel: s.pay.busy ? 'One sec' : (s.pay.payoutsEnabled ? 'Open Stripe Express' : (s.pay.connected ? 'Finish Stripe setup' : 'Set up payouts with Stripe')),
payBusy: s.pay.busy ? 'true' : 'false',
hasPayErr: !!s.pay.err, payErr: s.pay.err,
paidOutText: B.payments ? B.payments.fmtCents(s.pay.paidCents) : '$0',
payAction: function () {
if (!B.payments || s.pay.busy) return;
s.pay.busy = true; s.pay.err = ''; draw();
var call = s.pay.payoutsEnabled ? B.payments.expressDashboard() : B.payments.startOnboarding();
call.then(function (res) {
if (gone) return;
s.pay.busy = false;
if (!res || !res.ok || !res.url) { s.pay.err = (res && res.error) || 'Could not reach Stripe. Try again.'; draw(); return; }
W.location.href = res.url;
});
},
pv: s.pv, pvSet: pvSet, savePv: h.savePv, pvBusy: s.pvBusy ? 'true' : 'false',
pvErr: s.pvErr, pvInv: { low: s.pvErr.low ? 'true' : 'false', high: s.pvErr.high ? 'true' : 'false' },
pvDesc: { low: 'pe-h-fee' + (s.pvErr.low ? ' pe-e-low' : ''), high: 'pe-h-fee' + (s.pvErr.high ? ' pe-e-high' : '') }
};
}
return {
start: function () {
if (W.addEventListener) W.addEventListener('beforeunload', h.leave);
if (W.visualViewport) {
W.visualViewport.addEventListener('resize', keyboard);
W.visualViewport.addEventListener('scroll', keyboard);
}
load();
},
stop: function () {
gone = true;
beside('');
unmark();
slowOff();
if (W.document) W.document.documentElement.style.removeProperty('--pe-kb');
if (toastT) clearTimeout(toastT);
if (W.removeEventListener) W.removeEventListener('beforeunload', h.leave);
if (W.visualViewport) {
W.visualViewport.removeEventListener('resize', keyboard);
W.visualViewport.removeEventListener('scroll', keyboard);
}
},
vals: vals
};
}
B.pageEditor = { attach: attach };
})();
(function () {
var B = window.BOOKD;
if (!B || !B.ready) return;
var _ = B._, sb = _.sb, session = _.session;
var cfg = window.BOOKD_CONFIG || {};
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fnUrl(name) {
return String(cfg.supabaseUrl || '').replace(/\/+$/, '') + '/functions/v1/' + name;
}
function invoke(name, body) {
return _.guard(sb.auth.getSession().then(function (r) {
var tok = r && r.data && r.data.session && r.data.session.access_token;
if (!tok) return { ok: false, code: 'signedOut', error: 'Sign in first.' };
return fetch(fnUrl(name), {
method: 'POST',
headers: {
'Content-Type': 'application/json',
'apikey': cfg.supabaseAnonKey || '',
'Authorization': 'Bearer ' + tok
},
body: JSON.stringify(body || {})
}).then(function (res) {
return res.json().catch(function () { return {}; }).then(function (data) {
if (!res.ok || !data || data.ok === false) {
return {
ok: false,
code: (data && data.code) || (res.status === 401 ? 'signedOut' : 'unknown'),
error: (data && data.error) || 'Something went wrong. Try again.'
};
}
return data;
});
});
}));
}
function calcMoney(feeDollars, method) {
var m = method === 'card' ? 'card' : 'ach';
var feeRate = m === 'card' ? 0.10 : 0.07;
var djFeeCents = Math.round(Number(feeDollars) || 0) * 100;
var platformFeeCents = Math.round(djFeeCents * feeRate);
var totalCents = djFeeCents + platformFeeCents;
var depositCents = Math.floor(totalCents / 2);
var balanceCents = totalCents - depositCents;
return {
method: m,
feeRate: feeRate,
djFeeCents: djFeeCents,
platformFeeCents: platformFeeCents,
totalCents: totalCents,
depositCents: depositCents,
balanceCents: balanceCents
};
}
function fmtCents(cents) {
if (cents == null || !isFinite(cents)) return '';
var v = (Number(cents) / 100).toFixed(2);
var parts = v.split('.');
return '$' + parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts[1] === '00' ? '' : '.' + parts[1]);
}
function daysUntil(iso) {
var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
if (!m) return 0;
var target = Date.UTC(+m[1], +m[2] - 1, +m[3]);
var now = new Date(), y = now.getUTCFullYear(), mo = now.getUTCMonth() + 1, d = now.getUTCDate();
try {
var parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
parts.forEach(function (x) { if (x.type === 'year') y = +x.value; if (x.type === 'month') mo = +x.value; if (x.type === 'day') d = +x.value; });
} catch (e) {}
var today = Date.UTC(y, mo - 1, d);
return Math.floor((target - today) / 86400000);
}
function cancelPreview(req) {
if (!req) return { refundRatio: 1, label: '' };
if (req.side === 'dj') {
return { refundRatio: 1, label: 'If you cancel, the host receives a 100% refund, booking fee included.' };
}
var days = daysUntil(req.date);
if (days >= 14) {
return { refundRatio: 1, label: '14+ days before the party: 100% of your deposit is refunded.' };
}
if (days >= 7) {
return { refundRatio: 0.5, label: '7 to 13 days before the party: 50% of your deposit is refunded and 50% goes to the DJ.' + (req.status === 'paid' ? ' The balance you paid comes back.' : '') };
}
return { refundRatio: 0, label: 'Less than 7 days before the party: your deposit is non-refundable and goes to the DJ.' + (req.status === 'paid' ? ' The other half you paid comes back.' : '') };
}
B.payments = {
calcMoney: calcMoney,
daysUntil: daysUntil,
PAY_IN_FULL_DAYS: 5,
BANK_MIN_DAYS: 7,
BALANCE_DUE_DAYS: 7,
fmtCents: fmtCents,
cancelPreview: cancelPreview,
connectStatus: function () { return invoke('stripe-connect-onboard', { action: 'status' }); },
startOnboarding: function () { return invoke('stripe-connect-onboard', { action: 'onboard' }); },
expressDashboard: function () { return invoke('stripe-connect-onboard', { action: 'dashboard' }); },
myPayouts: function () {
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
return sb.from('booking_payouts')
.select('id, request_id, amount_cents, reason, status, created_at')
.order('created_at', { ascending: false })
.limit(100)
.then(function (r) {
var b = _.bad(r);
if (b) return b;
var rows = r.data || [];
var paidCents = rows.reduce(function (sum, x) { return sum + (x.status === 'paid' ? Number(x.amount_cents || 0) : 0); }, 0);
return { ok: true, payouts: rows, paidCents: paidCents };
});
}));
},
details: function (requestId) {
if (!UUID.test(String(requestId || ''))) return Promise.resolve({ ok: false, code: 'invalid' });
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
return Promise.all([
sb.from('booking_contracts').select('id, terms_version, terms_text, terms_sha256, dj_fee_cents, platform_fee_cents, deposit_cents, balance_cents, dj_signed_name, dj_signed_at, host_signed_name, host_signed_at').eq('request_id', requestId).maybeSingle(),
sb.from('booking_payments').select('id, kind, payment_method, amount_cents, status, refunded_cents, paid_at, created_at').eq('request_id', requestId).order('created_at', { ascending: true }),
sb.from('booking_requests').select('problem_flagged_at').eq('id', requestId).maybeSingle()
]).then(function (res) {
var b0 = _.bad(res[0]), b1 = _.bad(res[1]);
if (b0) return b0;
if (b1) return b1;
return {
ok: true,
contract: res[0].data || null,
payments: res[1].data || [],
problemFlagged: !!(res[2] && !res[2].error && res[2].data && res[2].data.problem_flagged_at)
};
});
}));
},
previewContract: function (requestId) {
if (!UUID.test(String(requestId || ''))) return Promise.resolve({ ok: false, code: 'invalid', error: 'Invalid booking.' });
return invoke('booking-sign', { request_id: requestId, preview: true });
},
signContract: function (requestId, legalName, shownSha) {
if (!UUID.test(String(requestId || ''))) return Promise.resolve({ ok: false, code: 'invalid', error: 'Invalid booking.' });
var body = { request_id: requestId, legal_name: String(legalName || '').trim(), agree: true };
if (shownSha) body.terms_sha256 = String(shownSha);
return invoke('booking-sign', body);
},
startCheckout: function (requestId, kind, paymentMethod) {
if (!UUID.test(String(requestId || '')) || (kind !== 'deposit' && kind !== 'balance')) {
return Promise.resolve({ ok: false, code: 'invalid', error: 'Invalid payment request.' });
}
return invoke('stripe-checkout', {
request_id: requestId,
kind: kind,
payment_method: paymentMethod === 'card' ? 'card' : 'ach'
});
},
flagProblem: function (requestId, note) {
var text = String(note || '').trim();
if (!UUID.test(String(requestId || '')) || text.length < 3) return Promise.resolve({ ok: false, code: 'invalid', error: 'Say what went wrong.' });
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut', error: 'Sign in first.' };
return sb.rpc('flag_booking_problem', { p_request: requestId, p_note: text.slice(0, 1000) }).then(function (r) {
if (r && r.error) {
return { ok: false, code: r.error.code === 'BK410' ? 'closed' : 'unknown',
error: r.error.code === 'BK410' ? 'A problem can be reported from the night of the party until the DJ is paid.' : "That didn't send. Try again." };
}
return { ok: true };
});
}));
},
cancelBooking: function (requestId, reason, forceMajeure) {
if (!UUID.test(String(requestId || ''))) return Promise.resolve({ ok: false, code: 'invalid', error: 'Invalid booking.' });
return invoke('booking-cancel', {
request_id: requestId,
reason: String(reason || '').trim(),
force_majeure: !!forceMajeure
});
},
adminList: function () {
return _.guard(session().then(function (u) {
if (!u) return { ok: false, code: 'signedOut' };
return Promise.all([
sb.from('booking_requests')
.select('*')
.order('updated_at', { ascending: false })
.limit(200),
sb.from('dj_private').select('dj_id, stripe_account_id, stripe_payouts_enabled, stripe_details_submitted'),
sb.from('booking_contracts').select('request_id, terms_text, dj_signed_name, dj_signed_at, host_signed_name, host_signed_at'),
sb.from('booking_payments').select('request_id, kind, amount_cents, status')
]).then(function (res) {
var b0 = _.bad(res[0]), b1 = _.bad(res[1]), b2 = _.bad(res[2]), b3 = _.bad(res[3]);
if (b0) return b0;
if (b1) return b1;
if (b2) return b2;
if (b3) return b3;
var paidMap = {};
(res[3].data || []).forEach(function (p) {
if (!/^(succeeded|partially_refunded|disputed)$/.test(p.status)) return;
(paidMap[p.request_id] = paidMap[p.request_id] || {})[p.kind] = p.amount_cents;
});
var privMap = {};
(res[1].data || []).forEach(function (p) { privMap[p.dj_id] = p; });
var conMap = {};
(res[2].data || []).forEach(function (c) { conMap[c.request_id] = c; });
var rows = (res[0].data || []).map(function (r) {
var pv = privMap[r.dj_id] || {};
var cn = conMap[r.id] || null;
return Object.assign({}, r, {
djStripeConnected: !!pv.stripe_account_id,
djPayoutsReady: !!pv.stripe_payouts_enabled,
depositPaidCents: (paidMap[r.id] || {}).deposit || null,
fullPaidCents: (paidMap[r.id] || {}).full || null,
problemFlagged: !!r.problem_flagged_at,
balancePaidCents: (paidMap[r.id] || {}).balance || null,
contract: cn
});
});
return { ok: true, bookings: rows };
});
}));
},
releasePayout: function (requestId) {
if (!UUID.test(String(requestId || ''))) return Promise.resolve({ ok: false, code: 'invalid', error: 'Invalid booking.' });
return invoke('booking-payout', { request_id: requestId });
}
};
})();
(function () {
var B = window.BOOKD;
if (!B || !B.ready) return;
var _ = B._, sb = _.sb;
var MEDIA = 'site-media', MAX = 52428800;
var EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm' };
B.site = {
maxBytes: MAX,
rows: function () {
return _.guard(sb.from('site_content').select('page, kind, k, v, updated_at').order('page').then(function (r) {
return _.bad(r) || { ok: true, rows: r.data || [] };
}));
},
save: function (page, changes) {
var put = [], drop = [];
(changes || []).forEach(function (c) {
if (!c || !c.kind || !c.k) return;
if (c.v == null || String(c.v).trim() === '') drop.push(c); else put.push({ page: page, kind: c.kind, k: c.k, v: String(c.v).trim() });
});
var steps = [];
if (put.length) steps.push(function () { return sb.from('site_content').upsert(put, { onConflict: 'page,kind,k' }); });
drop.forEach(function (c) { steps.push(function () { return sb.from('site_content').delete().eq('page', page).eq('kind', c.kind).eq('k', c.k); }); });
var run = steps.reduce(function (p, step) {
return p.then(function (bad) { return bad || step().then(function (r) { return _.bad(r); }); });
}, Promise.resolve(null));
return _.guard(run.then(function (bad) { return bad || { ok: true }; }));
},
upload: function (page, file) {
var ext = file && EXT[file.type];
if (!ext) return Promise.resolve({ ok: false, code: 'type' });
if (file.size > MAX) return Promise.resolve({ ok: false, code: 'tooBig' });
var name = String(page).replace(/[^a-z0-9-]/g, '').slice(0, 40) + '/' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
return _.guard(sb.storage.from(MEDIA).upload(name, file, { contentType: file.type, cacheControl: '31536000', upsert: false }).then(function (r) {
if (r.error) {
var m = String(r.error.message || '') + ' ' + String(r.error.statusCode || r.error.status || '');
return { ok: false, code: /413|too large|exceeded/i.test(m) ? 'tooBig' : /mime|type/i.test(m) ? 'type' : /401|403|row-level|Unauthorized/i.test(m) ? 'forbidden' : 'unknown' };
}
return { ok: true, url: sb.storage.from(MEDIA).getPublicUrl(name).data.publicUrl };
}));
},
history: function () {
return _.guard(sb.from('site_content_log').select('id, at, by_name, page, kind, k, was, became').order('at', { ascending: false }).order('id', { ascending: false }).limit(300).then(function (r) {
return _.bad(r) || { ok: true, rows: r.data || [] };
}));
},
messages: function () {
return _.guard(sb.from('contact_messages').select('id, name, email, who, message, created_at, handled_at').order('created_at', { ascending: false }).limit(300).then(function (r) {
return _.bad(r) || { ok: true, rows: r.data || [] };
}));
},
handled: function (id, yes) {
return _.guard(sb.rpc('set_message_handled', { p_id: id, p_handled: yes !== false }).then(function (r) { return _.bad(r) || { ok: true }; }));
},
applications: function () {
return _.guard(sb.from('dj_applications').select('id, name, home_city, status, created_at').order('created_at', { ascending: false }).limit(300).then(function (r) {
return _.bad(r) || { ok: true, rows: r.data || [] };
}));
},
bookings: function () {
return _.guard(sb.from('booking_requests').select('id, dj_name, host_name, party_date, place, guests, budget, fee, status, closed_by, deposit_paid_at, balance_paid_at, created_at, updated_at').order('updated_at', { ascending: false }).limit(300).then(function (r) {
return _.bad(r) || { ok: true, rows: r.data || [] };
}));
},
waitlist: function () {
return _.guard(sb.from('waitlist').select('id, email, who, created_at').order('created_at', { ascending: false }).limit(5000).then(function (r) {
return _.bad(r) || { ok: true, rows: r.data || [] };
}));
},
stats: function (days) {
return _.guard(sb.rpc('site_stats', { p_days: days || 30 }).then(function (r) {
return _.bad(r) || { ok: true, stats: r.data || {} };
}));
}
};
})();