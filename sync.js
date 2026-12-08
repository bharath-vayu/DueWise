// Sign in with Google and keep one copy of the data in the person's own Google Drive.
// The file lives in Drive's hidden app folder: only this app can see it, and it does not show up among their files.
const DRIVE = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files', NAME = 'duewise.json';
const auth = token => ({ Authorization: 'Bearer ' + token });
async function ok(r, what) { if (r.ok) return r; if (r.status === 401) throw new Error('Google sign-in expired. Try again.'); if (r.status === 403) throw new Error('Google Drive refused the request. Check that the Google Drive API is enabled for your Google project.'); throw new Error(what + ' failed (' + r.status + ').'); }

export async function whoAmI(token) {
  const j = await (await ok(await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: auth(token) }), 'Google sign-in')).json();
  return { email: j.email || '', name: j.given_name || j.name || '' };
}
// Returns { id, data } for the saved copy, or { id: '', data: null } when there is none yet.
export async function pull(token) {
  const q = new URLSearchParams({ spaces: 'appDataFolder', q: "name = '" + NAME + "'", fields: 'files(id,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '1' });
  const list = await (await ok(await fetch(DRIVE + '?' + q, { headers: auth(token) }), 'Reading your saved data')).json();
  const f = (list.files || [])[0]; if (!f) return { id: '', data: null };
  const r = await ok(await fetch(DRIVE + '/' + encodeURIComponent(f.id) + '?alt=media', { headers: auth(token) }), 'Reading your saved data');
  let data = null; try { data = await r.json(); } catch (e) {}
  return { id: f.id, data: data && Array.isArray(data.subs) ? data : null };
}
export async function push(token, data, id) {
  const body = JSON.stringify(data);
  if (id) { await ok(await fetch(UPLOAD + '/' + encodeURIComponent(id) + '?uploadType=media', { method: 'PATCH', headers: { ...auth(token), 'Content-Type': 'application/json' }, body }), 'Saving your data'); return id; }
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ name: NAME, parents: ['appDataFolder'] })], { type: 'application/json' }));
  form.append('file', new Blob([body], { type: 'application/json' }));
  return (await (await ok(await fetch(UPLOAD + '?uploadType=multipart&fields=id', { method: 'POST', headers: auth(token), body: form }), 'Saving your data')).json()).id;
}
