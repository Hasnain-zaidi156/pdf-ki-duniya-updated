import { upload } from '@vercel/blob/client';
// Backend base URL (Render). Empty in local dev so the Vite proxy handles /api.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const tok = () => localStorage.getItem('token');
async function req(url, { method = 'GET', body, auth } = {}) {
  const h = {};
  if (auth && tok()) h.Authorization = 'Bearer ' + tok();
  if (body && !(body instanceof FormData)) { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  let r;
  try { r = await fetch(BASE + url, { method, headers: h, body }); } catch { throw new Error('Cannot reach server'); }
  const d = await r.json().catch(() => null);
  if (d === null && r.ok) throw new Error('Server ne JSON nahi diya (API URL check karo)');
  if (r.status === 401 && auth) { localStorage.removeItem('token'); location.hash = '#/admin'; location.reload(); }
  if (!r.ok) throw new Error((d && d.message) || 'Request failed');
  return d;
}
const A = (url, o = {}) => req(url, { ...o, auth: true });
// Upload straight from the browser to Vercel Blob (the API only issues a token).
export async function uploadBlob(file, folder) {
  const safe = (file.name || 'file').replace(/[^\w.\-]+/g, '_');
  const b = await upload(`${folder}/${safe}`, file, {
    access: 'public', multipart: file.size > 8e6,
    handleUploadUrl: BASE + '/api/admin/blob-token',
    headers: { Authorization: 'Bearer ' + tok() },
  });
  return b.url;
}
export const api = {
  login: (b) => req('/api/auth/login', { method: 'POST', body: b }),
  pdfs: (p) => req('/api/pdfs?' + new URLSearchParams(p)),
  cats: () => req('/api/categories').then((d) => (Array.isArray(d) ? d : d.categories || [])),
  view: (id) => req(`/api/pdfs/${id}/view`, { method: 'POST' }),
  fileUrl: (id) => `${BASE}/api/pdfs/${id}/file`,
  downloadUrl: (id) => `${BASE}/api/pdfs/${id}/download`,
  stats: () => A('/api/admin/stats'),
  aPdfs: () => A('/api/admin/pdfs'),
  savePdf: (body, id) => A('/api/admin/pdfs' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body }),
  toggle: (id) => A(`/api/admin/pdfs/${id}/visibility`, { method: 'PATCH' }),
  delPdf: (id) => A('/api/admin/pdfs/' + id, { method: 'DELETE' }),
  saveCat: (b, id) => A('/api/admin/categories' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: b }),
  changePassword: (b) => A('/api/admin/password', { method: 'POST', body: b }),
  delCat: (id) => A('/api/admin/categories/' + id, { method: 'DELETE' }),
};
export const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
export const fmtSize = (b) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
