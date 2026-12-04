import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import { User, Category, Pdf } from './models.js';
import { sign, protect } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROD = process.env.NODE_ENV === 'production';
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('change-this')) {
  if (PROD) { console.error('FATAL: set a strong JWT_SECRET in backend/.env'); process.exit(1); }
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('WARNING: JWT_SECRET missing/default - using a temporary one (logins reset on restart). Set it in backend/.env');
}
const UP = path.join(__dirname, 'uploads');
['pdfs', 'thumbs'].forEach((d) => fs.mkdirSync(path.join(UP, d), { recursive: true }));

const storage = multer.diskStorage({
  destination: (req, f, cb) => cb(null, path.join(UP, f.fieldname === 'file' ? 'pdfs' : 'thumbs')),
  filename: (req, f, cb) => cb(null, Date.now() + '-' + Math.round(Math.random() * 1e6) + path.extname(f.originalname).toLowerCase()),
});
const upload = multer({
  storage, limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, f, cb) => {
    const ok = f.fieldname === 'file' ? f.mimetype === 'application/pdf' : f.mimetype.startsWith('image/');
    cb(ok ? null : new Error(f.fieldname === 'file' ? 'Only PDF files are allowed' : 'Thumbnail must be an image'), ok);
  },
}).fields([{ name: 'file', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]);
const up = (req, res, next) => upload(req, res, (e) => (e ? res.status(400).json({ message: e.message }) : next()));
const rm = (sub, name) => name && fs.unlink(path.join(UP, sub, name), () => {});
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => { console.error(e); res.status(e.name === 'CastError' ? 404 : 500).json({ message: e.code === 11000 ? 'Already exists' : e.message }); });

const files = (req) => Object.values(req.files || {}).flat();
const cleanup = (req) => files(req).forEach((f) => fs.unlink(f.path, () => {}));
const isPdf = (f) => { try { const fd = fs.openSync(f.path, 'r'), b = Buffer.alloc(5); fs.readSync(fd, b, 0, 5, 0); fs.closeSync(fd); return b.toString() === '%PDF-'; } catch { return false; } };
const checkPdf = (req, res, next) => { const f = req.files?.file?.[0]; if (f && !isPdf(f)) { cleanup(req); return res.status(400).json({ message: 'That file is not a valid PDF' }); } next(); };

// simple in-memory limiter: 10 failed logins / 15 min / IP
const fails = new Map();
const WINDOW = 15 * 60 * 1000;
const recent = (ip) => { const n = Date.now(); const h = (fails.get(ip) || []).filter((t) => n - t < WINDOW); h.length ? fails.set(ip, h) : fails.delete(ip); return h; };
setInterval(() => fails.forEach((_, ip) => recent(ip)), WINDOW).unref();

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); next(); });
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || process.env.CLIENT_ORIGIN || true }));
app.use(express.json());
app.use('/uploads/thumbs', express.static(path.join(UP, 'thumbs')));

const shape = (p) => ({ ...p.toObject(), thumbnail: p.thumbnail ? `/uploads/thumbs/${p.thumbnail}` : '' });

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
app.get('/api/pdfs/:id/file', wrap(async (req, res) => { const p = await findVisible(req.params.id); res.type('pdf').sendFile(path.join(UP, 'pdfs', p.file)); }));
app.post('/api/pdfs/:id/view', wrap(async (req, res) => { await findVisible(req.params.id); const p = await Pdf.findByIdAndUpdate(req.params.id, { $inc: { views: 1 } }, { new: true }); res.json({ views: p.views }); }));
app.get('/api/pdfs/:id/download', wrap(async (req, res) => {
  const p = await findVisible(req.params.id);
  await Pdf.updateOne({ _id: p._id }, { $inc: { downloads: 1 } });
  res.download(path.join(UP, 'pdfs', p.file), p.title.replace(/[^\w\- ]+/g, '').trim() + '.pdf');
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
app.post('/api/admin/pdfs', protect, up, checkPdf, wrap(async (req, res) => {
  const f = req.files?.file?.[0];
  if (!f) { cleanup(req); return res.status(400).json({ message: 'A PDF file is required' }); }
  if (!req.body.title?.trim()) { cleanup(req); return res.status(400).json({ message: 'Title is required' }); }
  const t = req.files.thumbnail?.[0];
  try { res.status(201).json(shape(await Pdf.create({ ...fields(req.body), file: f.filename, size: f.size, thumbnail: t?.filename || '' }))); }
  catch (e) { cleanup(req); throw e; }
}));
app.put('/api/admin/pdfs/:id', protect, up, checkPdf, wrap(async (req, res) => {
  const p = await Pdf.findById(req.params.id);
  if (!p) { cleanup(req); return res.status(404).json({ message: 'Not found' }); }
  if (!req.body.title?.trim()) { cleanup(req); return res.status(400).json({ message: 'Title is required' }); }
  Object.assign(p, fields(req.body));
  const f = req.files?.file?.[0], t = req.files?.thumbnail?.[0];
  if (f) { rm('pdfs', p.file); p.file = f.filename; p.size = f.size; }
  if (t) { rm('thumbs', p.thumbnail); p.thumbnail = t.filename; }
  await p.save();
  res.json(shape(p));
}));
app.patch('/api/admin/pdfs/:id/visibility', protect, wrap(async (req, res) => {
  const p = await Pdf.findById(req.params.id);
  if (!p) return res.status(404).json({ message: 'Not found' });
  p.visible = !p.visible; await p.save(); res.json(shape(p));
}));
app.delete('/api/admin/pdfs/:id', protect, wrap(async (req, res) => {
  const p = await Pdf.findByIdAndDelete(req.params.id);
  if (p) { rm('pdfs', p.file); rm('thumbs', p.thumbnail); }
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

// ---- Serve built frontend (npm run build in /frontend) so one server hosts everything
const DIST = path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get('*', (req, res, next) => (req.path.startsWith('/api') || req.path.startsWith('/uploads') ? next() : res.sendFile(path.join(DIST, 'index.html'))));
}

app.use('/api', (req, res) => res.status(404).json({ message: 'Route not found' }));
app.use((e, req, res, next) => res.status(500).json({ message: e.message }));

try { await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/pdf_library', { serverSelectionTimeoutMS: 8000 }); }
catch (e) { console.error('MongoDB connection failed:', e.message, '\nIs MongoDB running / is MONGO_URI correct?'); process.exit(1); }
const email = (process.env.ADMIN_EMAIL || 'admin@library.com').toLowerCase();
if (!(await User.findOne({ email }))) {
  await User.create({ email, password: await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin@12345', 10) });
  console.log('Admin account created:', email);
}
app.listen(process.env.PORT || 5000, () => console.log('API on :' + (process.env.PORT || 5000)));
