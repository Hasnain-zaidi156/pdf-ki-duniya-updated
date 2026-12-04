import React, { lazy, Suspense, useEffect, useState } from 'react';
import { api, fmtDate } from './api';
import { Cover, useToast } from './ui.jsx';
import { Icon, NAME } from './icons.jsx';
const Viewer = lazy(() => import('./Viewer.jsx')); // pdf.js loads only when a PDF is opened

export function download(pdf, toast) {
  const a = document.createElement('a');
  a.href = api.downloadUrl(pdf._id); a.download = ''; document.body.appendChild(a); a.click(); a.remove();
  toast(`Downloading “${pdf.title}”`);
}

export default function Home() {
  const toast = useToast();
  const [pdfs, setPdfs] = useState(null), [cats, setCats] = useState([]), [q, setQ] = useState(''), [cat, setCat] = useState(''), [open, setOpen] = useState(null), [err, setErr] = useState('');
  useEffect(() => { api.cats().then(setCats).catch((e) => setErr(e.message)); }, []);
  useEffect(() => {
    const t = setTimeout(() => api.pdfs({ search: q, category: cat }).then((d) => { setPdfs(d); setErr(''); }).catch((e) => setErr(e.message)), 250);
    return () => clearTimeout(t);
  }, [q, cat]);
  const total = cats.reduce((n, c) => n + c.count, 0) + ((!cat && !q && pdfs) ? pdfs.filter((p) => !p.category).length : 0);
  const grouped = !cat && !q ? cats.map((c) => ({ c, items: (pdfs || []).filter((p) => p.category?._id === c._id) })).filter((g) => g.items.length) : null;
  const loose = grouped ? (pdfs || []).filter((p) => !p.category) : [];
  const card = (p, i) => (
    <article className="card pdf" style={{ '--i': i }} key={p._id}>
      <div className="thumb" onClick={() => setOpen(p)}><Cover pdf={p} /><span className="view-hint"><Icon n="eye" size={15} /> Open</span></div>
      <div className="meta">
        {p.category && <span className="tag">{p.category.name}</span>}
        <h3 title={p.title}>{p.title}</h3>
        <p className="desc">{p.description || 'No description.'}</p>
        <div className="by"><span>{p.author}</span><span>{fmtDate(p.createdAt)}</span></div>
        <div className="row">
          <button className="btn sm" onClick={() => setOpen(p)}><Icon n="eye" size={16} /> View</button>
          <button className="btn primary sm" onClick={(e) => { const b = e.currentTarget; b.classList.remove('dl'); void b.offsetWidth; b.classList.add('dl'); setTimeout(() => b.classList.remove('dl'), 700); download(p, toast); }}><Icon n="download" size={16} /> Download</button>
        </div>
      </div>
    </article>
  );
  return (
    <>
      <header className="hero"><div className="hero-in">
        <nav className="nav"><div className="logo"><i><Icon n="logo" size={21} /></i> {NAME}</div><a className="btn sm ghost" href="#/admin"><Icon n="shield" size={15} /> Admin</a></nav>
        <div className="hero-grid">
          <div>
            <h1>Every document, within reach.</h1>
            <p className="sub">Browse, read online and download from a curated PDF library.</p>
            <div className="search"><span><Icon n="search" size={22} /></span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, author or description" />{q && <button onClick={() => setQ('')} aria-label="Clear search"><Icon n="x" size={17} /></button>}</div>
            {total > 0 && <div className="hero-stats"><div><b>{total}</b><span>PDFs</span></div><div><b>{cats.length}</b><span>Categories</span></div><div><b>Free</b><span>Read &amp; download</span></div></div>}
          </div>
          <div className="stack" aria-hidden="true">
            <div className="sheet s1"><b>PDF</b><i /><i /><i /></div>
            <div className="sheet s2"><b>PDF</b><i /><i /><i /></div>
            <div className="sheet s3"><b>PDF</b><i /><i /><i /><i /></div>
          </div>
        </div>
      </div></header>
      <main className="wrap">
        <div className="chips-bar"><div className="chips">
          <button className={'chip ' + (!cat ? 'on' : '')} onClick={() => setCat('')}>All</button>
          {cats.map((c) => <button key={c._id} className={'chip ' + (cat === c._id ? 'on' : '')} onClick={() => setCat(c._id)}>{c.name}<b>{c.count}</b></button>)}
        </div></div>
        {err && <div className="empty">{err}</div>}
        {!err && pdfs === null && <div className="empty"><div className="spin big" /></div>}
        {!err && pdfs && !pdfs.length && <div className="empty card"><b>No documents found</b><span>Try a different word or pick another category.</span></div>}
        {grouped ? <>
          {grouped.map(({ c, items }) => <section key={c._id}><h2 className="sec">{c.name}<small>{items.length}</small></h2><div className="grid">{items.map(card)}</div></section>)}
          {loose.length > 0 && <section><h2 className="sec">Uncategorized<small>{loose.length}</small></h2><div className="grid">{loose.map(card)}</div></section>}
        </> : <div className="grid">{(pdfs || []).map(card)}</div>}
      </main>
      <footer className="foot">© {new Date().getFullYear()} {NAME}</footer>
      {open && <Suspense fallback={<div className="overlay viewer-overlay"><div className="spin big" /></div>}><Viewer pdf={open} onClose={() => setOpen(null)} onDownload={(p) => download(p, toast)} /></Suspense>}
    </>
  );
}
