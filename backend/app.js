import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { handleUpload } from '@vercel/blob/client';
import { del } from '@vercel/blob';
import { User, Category, Pdf } from './models.js';
import { sign, protect } from './auth.js';
import { connectDB } from './db.js';

const PROD = process.env.NODE_ENV === 'production';
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('change-this')) {
  if (PROD) throw new Error('FATAL: set a strong JWT_SECRET in the environment variables');
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('WARNING: JWT_SECRET missing/default - using a temporary one (logins reset on restart).');
}

// Files live in Vercel Blob (public URLs). Only URLs from our own blob store are accepted.
const isBlobUrl = (u) => { try { const h = new URL(u); return h.protocol === 'https:' && h.hostname.endsWith('.blob.vercel-storage.com'); } catch { return false; } };
const rm = (url) => { if (url && isBlobUrl(url)) del(url).catch(() => {}); };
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
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || process.env.CLIENT_ORIGIN || true }));
app.use(express.json());
app.use('/api', wrap2(async (req, res, next) => { await connectDB(); next(); }));

const shape = (p) => { const o = p.toObject(); delete o.file; return o; }; // blob URL of the PDF is only exposed via /file and /download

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
app.get('/api/pdfs/:id/file', wrap(async (req, res) => { const p = await findVisible(req.params.id); res.redirect(302, p.file); }));
app.post('/api/pdfs/:id/view', wrap(async (req, res) => { await findVisible(req.params.id); const p = await Pdf.findByIdAndUpdate(req.params.id, { $inc: { views: 1 } }, { new: true }); res.json({ views: p.views }); }));
app.get('/api/pdfs/:id/download', wrap(async (req, res) => {
  const p = await findVisible(req.params.id);
  await Pdf.updateOne({ _id: p._id }, { $inc: { downloads: 1 } });
  res.redirect(302, p.file + (p.file.includes('?') ? '&' : '?') + 'download=1');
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
// Browser uploads files straight to Vercel Blob (bypasses the 4.5 MB serverless body limit).
// This route only hands out short-lived upload tokens, and only to a logged-in admin.
app.post('/api/admin/blob-token', wrap(async (req, res) => {
  const json = await handleUpload({
    body: req.body, request: req,
    onBeforeGenerateToken: async (pathname) => {
      try { const u = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET); if (u.role !== 'admin') throw 0; }
      catch { throw new Error('Unauthorized — please log in'); }
      const isPdf = pathname.startsWith('pdfs/');
      return {
        allowedContentTypes: isPdf ? ['application/pdf'] : ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
        maximumSizeInBytes: (isPdf ? 100 : 5) * 1024 * 1024,
        addRandomSuffix: true,
      };
    },
    onUploadCompleted: async () => {},
  });
  res.json(json);
}));
const urls = (b) => {
  if (b.file && !isBlobUrl(b.file)) throw new Error('Invalid file URL');
  if (b.thumbnail && !isBlobUrl(b.thumbnail)) throw new Error('Invalid thumbnail URL');
};
app.post('/api/admin/pdfs', protect, wrap(async (req, res) => {
  const b = req.body;
  if (!b.file) return res.status(400).json({ message: 'A PDF file is required' });
  if (!b.title?.trim()) return res.status(400).json({ message: 'Title is required' });
  urls(b);
  res.status(201).json(shape(await Pdf.create({ ...fields(b), file: b.file, size: Number(b.size) || 0, thumbnail: b.thumbnail || '' })));
}));
app.put('/api/admin/pdfs/:id', protect, wrap(async (req, res) => {
  const b = req.body;
  const p = await Pdf.findById(req.params.id);
  if (!p) return res.status(404).json({ message: 'Not found' });
  if (!b.title?.trim()) return res.status(400).json({ message: 'Title is required' });
  urls(b);
  Object.assign(p, fields(b));
  const oldFile = p.file, oldThumb = p.thumbnail;
  if (b.file) { p.file = b.file; p.size = Number(b.size) || 0; }
  if (b.thumbnail) p.thumbnail = b.thumbnail;
  await p.save();
  if (b.file && oldFile !== b.file) rm(oldFile);
  if (b.thumbnail && oldThumb !== b.thumbnail) rm(oldThumb);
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
