# PDF ki Duniya — MERN

Public library to browse, read (built-in viewer) and download PDFs, plus an admin panel.

    pdf-ki-duniya/
    ├── frontend/   React + Vite   (UI)
    └── backend/    Node + Express (API, MongoDB, uploads)

## Run (development)
Needs Node 18+ and MongoDB (local, or an Atlas URI in `MONGO_URI`).

    npm run install:all                 # installs both folders

**Backend** (API → http://localhost:5000)

    cd backend
    cp .env.example .env                # then edit it
    node server.js

**Frontend** (site → http://localhost:5173)

    cd frontend
    npm run dev

- Public site: http://localhost:5173/
- Admin: http://localhost:5173/#/admin (login from `backend/.env`, default admin@library.com / Admin@12345)
- `npm run dev` also exposes the site on your local network (Vite `--host`), so you can test on a phone.
- Optional auto-restart while editing the backend: `npm run dev` inside `backend/`.

## Run (production, one server)
    npm run install:all
    npm run build          # builds frontend/dist
    npm start              # backend also serves frontend/dist on :5000

In production set a strong `JWT_SECRET` in `backend/.env` and change `ADMIN_PASSWORD`.
`FRONTEND_ORIGIN` in `backend/.env` is the allowed site origin for CORS.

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
- Files persist in `backend/uploads/` (back this folder up). Database name stays `pdf_library`.
