import React, { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { api } from './api';
import { Btn } from './ui.jsx';
import { Icon } from './icons.jsx';
pdfjs.GlobalWorkerOptions.workerSrc = worker;

export default function Viewer({ pdf, onClose, onDownload }) {
  const [doc, setDoc] = useState(null), [page, setPage] = useState(1), [zoom, setZoom] = useState(1.1);
  const [err, setErr] = useState(''), [flip, setFlip] = useState('');
  const cv = useRef(), box = useRef(), job = useRef(), stage = useRef(), touch = useRef();

  useEffect(() => {
    api.view(pdf._id).catch(() => {});
    const t = pdfjs.getDocument(api.fileUrl(pdf._id));
    t.promise.then(async (d) => {
      // start fitted to the screen width (matters on phones)
      try {
        const w = (stage.current?.clientWidth || 0) - 48, base = (await d.getPage(1)).getViewport({ scale: 1 });
        if (w > 0) setZoom(Math.min(1.1, Math.max(0.4, +(w / base.width).toFixed(2))));
      } catch { /* keep default zoom */ }
      setDoc(d);
    }, () => setErr('Could not load this PDF.'));
    return () => t.destroy();
  }, [pdf._id]);

  useEffect(() => {
    if (!doc) return;
    let dead = false;
    doc.getPage(page).then((p) => {
      if (dead) return;
      const dpr = window.devicePixelRatio || 1, vp = p.getViewport({ scale: zoom * dpr }), c = cv.current;
      if (!c) return;
      c.width = vp.width; c.height = vp.height; c.style.width = vp.width / dpr + 'px';
      job.current?.cancel();
      job.current = p.render({ canvasContext: c.getContext('2d'), viewport: vp });
      job.current.promise.catch(() => {});
    });
    return () => { dead = true; job.current?.cancel(); };
  }, [doc, page, zoom]);

  const go = (n) => { if (!doc) return; const v = Math.min(doc.numPages, Math.max(1, n)); if (v !== page) { setFlip(v > page ? 'next' : 'prev'); setPage(v); setTimeout(() => setFlip(''), 360); } };
  useEffect(() => {
    const k = (e) => { if (e.target.tagName === 'INPUT') return; if (e.key === 'Home') go(1); if (e.key === 'End') go(doc?.numPages || 1); if (e.key === 'ArrowRight') go(page + 1); if (e.key === 'ArrowLeft') go(page - 1); if (e.key === 'Escape' && !document.fullscreenElement) onClose(); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  const fs = () => (document.fullscreenElement ? document.exitFullscreen() : box.current.requestFullscreen?.());
  const z = (d) => setZoom((v) => Math.min(4, Math.max(0.4, +(v + d).toFixed(2))));

  return (
    <div className="overlay viewer-overlay">
      <div className="viewer" ref={box}>
        <div className="viewer-bar">
          <div className="vt"><b>{pdf.title}</b><small>{pdf.author}</small></div>
          <button className="btn icon ghost vclose" onClick={onClose} aria-label="Close"><Icon n="x" size={19} /></button>
          <div className="tools">
            <button className="btn icon" onClick={() => go(page - 1)} disabled={page <= 1} title="Previous"><Icon n="left" size={20} /></button>
            <span className="pill"><input key={page} className="jump" defaultValue={page} inputMode="numeric" aria-label="Go to page" onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') { go(parseInt(e.target.value, 10) || page); e.target.blur(); } }} onBlur={(e) => { e.target.value = page; }} /> / {doc?.numPages || '–'}</span>
            <button className="btn icon" onClick={() => go(page + 1)} disabled={!doc || page >= doc.numPages} title="Next"><Icon n="right" size={20} /></button>
            <button className="btn icon" onClick={() => z(-0.2)} title="Zoom out"><Icon n="zoomOut" size={19} /></button>
            <span className="pill vx">{Math.round(zoom * 100)}%</span>
            <button className="btn icon" onClick={() => z(0.2)} title="Zoom in"><Icon n="zoomIn" size={19} /></button>
            <button className="btn icon hide-s" onClick={fs} title="Fullscreen"><Icon n="maximize" size={18} /></button>
            <Btn kind="primary sm dlb" onClick={() => onDownload(pdf)} aria-label="Download"><Icon n="download" size={16} /><span className="dl-t">Download</span></Btn>
            <button className="btn icon vx" onClick={onClose} title="Close"><Icon n="x" size={19} /></button>
          </div>
        </div>
        <div className="viewer-stage" ref={stage}
          onTouchStart={(e) => { touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }}
          onTouchEnd={(e) => { const s = touch.current; touch.current = null; if (!s) return; const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y; if (Math.abs(dx) > 70 && Math.abs(dy) < 40) go(page + (dx < 0 ? 1 : -1)); }}>
          {err ? <p className="err">{err}</p> : !doc ? <div className="spin big" /> : <canvas ref={cv} className={'page ' + flip} />}
        </div>
      </div>
    </div>
  );
}
