// Local / traditional-hosting runner. On Vercel, api/index.js is used instead.
import './env.js';
import path from 'path';
import fs from 'fs';
import express from 'express';
import { fileURLToPath } from 'url';
import { connectDB } from './db.js';

const { default: app } = await import('./app.js');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// npm run build + npm start -> this one server also serves the built frontend
const DIST = path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(DIST)) {
  const site = express.Router();
  site.use(express.static(DIST));
  site.get('*', (req, res) => res.sendFile(path.join(DIST, 'index.html')));
  app.use((req, res, next) => (req.path.startsWith('/api') ? next() : site(req, res, next)));
}

try { await connectDB(); }
catch (e) { console.error('MongoDB connection failed:', e.message, '\nIs MongoDB running / is MONGO_URI correct?'); process.exit(1); }
app.listen(process.env.PORT || 5000, () => console.log('API on :' + (process.env.PORT || 5000)));
