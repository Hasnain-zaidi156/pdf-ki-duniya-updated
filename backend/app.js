import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import multer from 'multer';
import { User, Category, Pdf } from './models.js';
import { sign, protect } from './auth.js';
import { connectDB } from './db.js';

const PROD = process.env.NODE_ENV === 'production';
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('change-this')) {
  if (PROD) throw new Error('FATAL: set a strong JWT_SECRET in the environment variables');
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('WARNING: JWT_SECRET missing/default - using a temporary one (logins reset on restart).');
}

// Files (PDFs + thumbnails) are stored inside MongoDB (GridFS) - works on Render/any host, no extra service needed.
// Old records that still hold a http(s) URL keep working (we just redirect to it).
const isUrl = (u) => /^https?:\/\//i.test(String(u || ''));
const isId = (u) => /^[a-f\d]{24}$/i.test(String(u || ''));
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'files' });
const saveFile = (buf, filename, contentType) => new Promise((resolve, reject) => {
  const s = bucket().openUploadStream(filename, { contentType });
  s.on('error', reject); s.on('finish', () => resolve(String(s.id))); s.end(buf);
});
const rm = (ref) => { if (isId(ref)) bucket().delete(new mongoose.Types.ObjectId(ref)).catch(() => {}); };
const MAX_MB = Number(process.env.MAX_PDF_MB) || 50;
const uploader = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024, files: 2 } })
  .fields([{ name: 'file', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]);
const receive = (req, res, next) => uploader(req, res, (e) => {
  if (!e) return next();
  res.status(e.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ message: e.code === 'LIMIT_FILE_SIZE' ? `File too large (max ${MAX_MB} MB)` : e.message });
});
// Stream a stored file (supports Range requests so the PDF viewer can load pages quickly)
async function sendFile(req, res, ref, { download, name } = {}) {
  if (isUrl(ref)) return res.redirect(302, ref + (download ? (ref.includes('?') ? '&' : '?') + 'download=1' : ''));
  if (!isId(ref)) return res.status(404).json({ message: 'File not found' });
  const id = new mongoose.Types.ObjectId(ref);
  const [f] = await bucket().find({ _id: id }).toArray();
  if (!f) return res.status(404).json({ message: 'File not found' });
  let start = 0, end = f.length - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && f.length) {
    if (m[1] !== '') { start = Number(m[1]); if (m[2] !== '') end = Math.min(Number(m[2]), f.length - 1); }
    else if (m[2] !== '') start = Math.max(0, f.length - Number(m[2]));
    if (start > end || start >= f.length) { res.set('Content-Range', `bytes */${f.length}`); return res.status(416).end(); }
    status = 206; res.set('Content-Range', `bytes ${start}-${end}/${f.length}`);
  }
  res.status(status).set({
    'Content-Type': f.contentType || 'application/octet-stream',
    'Content-Length': f.length ? end - start + 1 : 0,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
  });
  if (download) res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent((name || 'file').replace(/[\\/:*?"<>|]+/g, '_'))}.pdf`);
  if (!f.length) return res.end();
  bucket().openDownloadStream(id, { start, end: end + 1 }).on('error', () => res.destroy()).pipe(res);
}
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(e.name === 'CastError' ? 404 : 500).json({ message: e.code === 11000 ? 'Already exists' : e.message }); });


// simple in-memory limiter: 10 failed logins / 15 min / IP
const fails = new Map();
const WINDOW = 15 * 60 * 1000;
const recent = (ip) => { const n = Date.now(); const h = (fails.get(ip) || []).filter((t) => n - t < WINDOW); h.length ? fails.set(ip, h) : fails.delete(ip); return h; };
setInterval(() => fails.forEach((_, ip) => recent(ip)), WINDOW).unref();

const wrap2 = (fn) => (req, res, next) => fn(req, res, next).catch((e) => { console.error(e); res.status(500).json({ message: e.message }); });
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || process.env.CLIENT_ORIGIN || true, exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length', 'Content-Disposition'] }));
app.use(express.json());
app.use('/api', wrap2(async (req, res, next) => { await connectDB(); next(); }));

const shape = (p) => { // the stored file reference is never exposed; PDF via /file + /download, cover via /thumb
  const o = p.toObject(); delete o.file;
  if (o.thumbnail && !isUrl(o.thumbnail)) o.thumbnail = `/api/pdfs/${o._id}/thumb?v=${new Date(o.updatedAt).getTime()}`;
  return o;
};

// ---- Auth
app.post('/api/auth/login', wrap(async (req, res) => {
  if (recent(req.ip).length >= 10) return res.status(429).json({ message: 'Too many failed attempts. Try again in 15 minutes.' });
  const { email = '', password = '' } = req.body;
  const u = await User.findOne({ email: String(email).toLowerCase() });
  if (!u || !(await bcrypt.compare(String(password), u.password))) { fails.set(req.ip, [...recent(req.ip), Date.now()]); return res.status(401).json({ message: 'Invalid email or password' }); }
  fails.delete(req.ip);
  res.json({ token: sign(u), user: { name: u.name, email: u.email } });
}));
app.get('/api/auth/me', protect, wrap(async (req, res) => res.json(await User.findById(req.user.id).select('-password'))));

// ---- Public
app.get('/api/categories', wrap(async (req, res) => {
  const cats = await Category.find().sort('name').lean();
  const counts = await Pdf.aggregate([{ $match: { visible: true } }, { $group: { _id: '$category', n: { $sum: 1 } } }]);
  res.json(cats.map((c) => ({ ...c, count: counts.find((x) => String(x._id) === String(c._id))?.n || 0 })));
}));
app.get('/api/pdfs', wrap(async (req, res) => {
  const { search, category } = req.query;
  const q = { visible: true };
  if (category) q.category = category;
  if (search) { const r = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); q.$or = [{ title: r }, { description: r }, { author: r }]; }
  res.json((await Pdf.find(q).populate('category', 'name').sort('-createdAt')).map(shape));
}));
const findVisible = async (id) => { const p = await Pdf.findOne({ _id: id, visible: true }); if (!p) throw Object.assign(new Error('Not found'), { name: 'CastError' }); return p; };
app.get('/api/pdfs/:id/file', wrap(async (req, res) => { const p = await findVisible(req.params.id); await sendFile(req, res, p.file); }));
app.get('/api/pdfs/:id/thumb', wrap(async (req, res) => { const p = await findVisible(req.params.id); await sendFile(req, res, p.thumbnail); }));
app.post('/api/pdfs/:id/view', wrap(async (req, res) => { await findVisible(req.params.id); const p = await Pdf.findByIdAndUpdate(req.params.id, { $inc: { views: 1 } }, { new: true }); res.json({ views: p.views }); }));
app.get('/api/pdfs/:id/download', wrap(async (req, res) => {
  const p = await findVisible(req.params.id);
  await Pdf.updateOne({ _id: p._id }, { $inc: { downloads: 1 } });
  await sendFile(req, res, p.file, { download: true, name: p.title });
}));

// ---- Admin
app.get('/api/admin/stats', protect, wrap(async (req, res) => {
  const [pdfs, categories, agg, top] = await Promise.all([
    Pdf.countDocuments(), Category.countDocuments(),
    Pdf.aggregate([{ $group: { _id: null, views: { $sum: '$views' }, downloads: { $sum: '$downloads' } } }]),
    Pdf.find().sort('-views').limit(5).select('title views downloads'),
  ]);
  res.json({ pdfs, categories, views: agg[0]?.views || 0, downloads: agg[0]?.downloads || 0, top });
}));
app.get('/api/admin/pdfs', protect, wrap(async (req, res) => res.json((await Pdf.find().populate('category', 'name').sort('-createdAt')).map(shape))));
const fields = (b) => ({ title: b.title, description: b.description, author: b.author, category: b.category || null, visible: b.visible !== 'false' && b.visible !== false });
const isPdfBuf = (f) => f && f.buffer.length > 4 && f.buffer.subarray(0, 5).toString() === '%PDF-';
const okThumb = (f) => !f || /^image\/(jpeg|png|webp|gif)$/.test(f.mimetype);
app.post('/api/admin/pdfs', protect, receive, wrap(async (req, res) => {
  const b = req.body, file = req.files?.file?.[0], thumb = req.files?.thumbnail?.[0];
  if (!file) return res.status(400).json({ message: 'A PDF file is required' });
  if (!isPdfBuf(file)) return res.status(400).json({ message: 'File is not a valid PDF' });
  if (!okThumb(thumb)) return res.status(400).json({ message: 'Thumbnail must be an image' });
  if (!b.title?.trim()) return res.status(400).json({ message: 'Title is required' });
  const fileId = await saveFile(file.buffer, file.originalname, 'application/pdf');
  const thumbId = thumb ? await saveFile(thumb.buffer, thumb.originalname, thumb.mimetype) : '';
  res.status(201).json(shape(await Pdf.create({ ...fields(b), file: fileId, size: file.size, thumbnail: thumbId })));
}));
app.put('/api/admin/pdfs/:id', protect, receive, wrap(async (req, res) => {
  const b = req.body, file = req.files?.file?.[0], thumb = req.files?.thumbnail?.[0];
  const p = await Pdf.findById(req.params.id);
  if (!p) return res.status(404).json({ message: 'Not found' });
  if (!b.title?.trim()) return res.status(400).json({ message: 'Title is required' });
  if (file && !isPdfBuf(file)) return res.status(400).json({ message: 'File is not a valid PDF' });
  if (!okThumb(thumb)) return res.status(400).json({ message: 'Thumbnail must be an image' });
  Object.assign(p, fields(b));
  const oldFile = p.file, oldThumb = p.thumbnail;
  if (file) { p.file = await saveFile(file.buffer, file.originalname, 'application/pdf'); p.size = file.size; }
  if (thumb) p.thumbnail = await saveFile(thumb.buffer, thumb.originalname, thumb.mimetype);
  await p.save();
  if (file) rm(oldFile);
  if (thumb) rm(oldThumb);
  res.json(shape(p));
}));
app.patch('/api/admin/pdfs/:id/visibility', protect, wrap(async (req, res) => {
  const p = await Pdf.findById(req.params.id);
  if (!p) return res.status(404).json({ message: 'Not found' });
  p.visible = !p.visible; await p.save(); res.json(shape(p));
}));
app.delete('/api/admin/pdfs/:id', protect, wrap(async (req, res) => {
  const p = await Pdf.findByIdAndDelete(req.params.id);
  if (p) { rm(p.file); rm(p.thumbnail); }
  res.json({ ok: true });
}));
app.post('/api/admin/categories', protect, wrap(async (req, res) => {
  if (!req.body.name?.trim()) return res.status(400).json({ message: 'Name is required' });
  res.status(201).json(await Category.create({ name: req.body.name, description: req.body.description }));
}));
app.put('/api/admin/categories/:id', protect, wrap(async (req, res) => {
  if (!req.body.name?.trim()) return res.status(400).json({ message: 'Name is required' });
  const c = await Category.findByIdAndUpdate(req.params.id, { name: req.body.name, description: req.body.description || '' }, { new: true, runValidators: true });
  if (!c) return res.status(404).json({ message: 'Not found' });
  res.json(c);
}));
app.delete('/api/admin/categories/:id', protect, wrap(async (req, res) => {
  await Pdf.updateMany({ category: req.params.id }, { category: null });
  await Category.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/admin/password', protect, wrap(async (req, res) => {
  const { current = '', password = '' } = req.body;
  if (String(password).length < 8) return res.status(400).json({ message: 'New password must be at least 8 characters' });
  const u = await User.findById(req.user.id);
  if (!u || !(await bcrypt.compare(String(current), u.password))) return res.status(400).json({ message: 'Current password is incorrect' });
  u.password = await bcrypt.hash(String(password), 10); await u.save();
  res.json({ ok: true });
}));

app.use('/api', (req, res) => res.status(404).json({ message: 'Route not found' }));
app.use((e, req, res, next) => res.status(500).json({ message: e.message }));


export default app;
