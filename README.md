# PDF ki Duniya — MERN

Public library to browse, read (built-in viewer) and download PDFs, plus an admin panel.

    pdf-ki-duniya/
    ├── frontend/   React + Vite   (UI)
    ├── backend/    Node + Express (API, MongoDB)
    ├── api/        Vercel serverless entry (api/index.js)
    └── vercel.json Vercel config

## Run (development)
Needs Node 22+, a MongoDB (local or Atlas) and a Vercel Blob token (`BLOB_READ_WRITE_TOKEN`) for uploads.

    npm run install:all                 # installs root (backend) + frontend
    cp backend/.env.example backend/.env   # then edit it

    npm run dev:backend                 # API  -> http://localhost:5000
    npm run dev:frontend                # site -> http://localhost:5173

- Admin: http://localhost:5173/#/admin (login from `backend/.env`).
- Production on one server (non-Vercel): `npm run build && npm start`.

## Deploy on Vercel
1. **MongoDB Atlas**: create a free cluster -> Database Access (user + password) -> Network Access -> allow `0.0.0.0/0` -> copy the connection string (add `/pdf_library` before the `?`).
2. Push this folder to GitHub (the repo root = the folder containing `vercel.json`).
3. Vercel -> **Add New Project** -> import the repo. Leave Framework = Other; `vercel.json` already sets the install/build/output. Do not set a Root Directory.
4. Project -> **Storage -> Create -> Blob** -> connect it to the project (this adds `BLOB_READ_WRITE_TOKEN` automatically). PDFs and thumbnails are stored here.
5. Project -> **Settings -> Environment Variables**, add:
   - `MONGO_URI` (Atlas string)
   - `JWT_SECRET` (long random string, e.g. `openssl rand -hex 32`)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`
6. **Deploy** (or Redeploy after adding variables). Admin: `https://your-site.vercel.app/#/admin`.

Notes: files are uploaded from the browser straight to Blob (no 4.5 MB serverless limit; up to 100 MB per PDF). Login rate-limit is per serverless instance. Change `ADMIN_PASSWORD` after first login (Admin -> password).

## UI notes
- Minimal design: white surfaces, hairline borders, one blue accent, one font.
- Responsive: phone (cards become rows, modals become bottom sheets, viewer toolbar scrolls), tablet, desktop, wide screens. Touch targets are 44px on touch devices; safe-area insets are respected.
- Motion follows animation principles: squash & stretch (button press, chips), anticipation (download icon winds up), staging (hover dims other cards, focused search), pose to pose (keyframed toast/modal/page turn), follow through (overshoot and settle), slow in/slow out (easing on everything), arcs (modal, toast, page turn travel on curves), secondary action (icons react while buttons squash), snappy timing (120–350 ms), exaggerated feedback (download ring, error shake).
- `prefers-reduced-motion` is respected.

## Features
- Search + category filter, grouped sections, built-in PDF viewer (zoom, fullscreen, page jump, arrow/Home/End keys, swipe on phones)
- Download + view counters, hide/show PDFs, categories, dashboard stats
- Thumbnail optional: auto-generated from page 1
- Security: bcrypt passwords, JWT (7 days), login rate-limit, PDF content check
- Files are stored in Vercel Blob. Database name stays `pdf_library`.
