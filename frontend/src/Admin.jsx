import React, { useEffect, useState, useCallback } from 'react';
import { api, uploadBlob, fmtDate, fmtSize } from './api';
import { Btn, Modal, Cover, useToast } from './ui.jsx';
import { Icon, NAME } from './icons.jsx';

function Login({ onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ email: '', password: '' }), [busy, setBusy] = useState(false), [shake, setShake] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const d = await api.login(f); localStorage.setItem('token', d.token); toast('Welcome back!'); onDone(); }
    catch (er) { toast(er.message, 'err'); setShake(true); setTimeout(() => setShake(false), 500); }
    setBusy(false);
  };
  return (
    <div className="center"><form className={'card login ' + (shake ? 'shake' : '')} onSubmit={submit}>
      <div className="logo big"><i><Icon n="logo" size={32} /></i></div><h2>{NAME}</h2><p className="muted" style={{ marginTop: -8 }}>Admin sign in</p>
      <input type="email" placeholder="Email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
      <input type="password" placeholder="Password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
      <Btn kind="primary" busy={busy}>Sign in</Btn><a href="#/" className="link"><Icon n="back" size={15} /> Back to library</a>
    </form></div>
  );
}

function PdfForm({ pdf, cats, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ title: pdf?.title || '', description: pdf?.description || '', author: pdf?.author || '', category: pdf?.category?._id || '', visible: pdf?.visible ?? true });
  const [file, setFile] = useState(null), [thumb, setThumb] = useState(null), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!pdf && !file) return toast('Please choose a PDF file', 'err');
    setBusy(true);
    try {
      const body = { ...f };
      if (file) { body.file = await uploadBlob(file, 'pdfs'); body.size = file.size; }
      let cover = thumb;
      // no cover chosen -> build one from page 1 of the PDF (new upload, or replaced PDF that has no cover yet)
      if (file && !cover && (!pdf || !pdf.thumbnail)) {
        try { const { makeThumb } = await import('./thumb.js'); cover = await makeThumb(file); } catch { /* cover is optional */ }
      }
      if (cover) body.thumbnail = await uploadBlob(cover instanceof File ? cover : new File([cover], 'cover.jpg', { type: 'image/jpeg' }), 'thumbs');
      await api.savePdf(body, pdf?._id); toast(pdf ? 'PDF updated' : 'PDF uploaded!'); onSaved(); onClose();
    } catch (er) { toast(er.message, 'err'); setBusy(false); }
  };
  return (
    <Modal title={pdf ? 'Edit PDF' : 'Upload PDF'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <label>Title *<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required /></label>
        <label>Author<input value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} /></label>
        <label className="full">Description<textarea rows="3" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <label>Category<select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Uncategorized</option>{cats.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select></label>
        <label>Visibility<select value={String(f.visible)} onChange={(e) => setF({ ...f, visible: e.target.value === 'true' })}><option value="true">Visible to public</option><option value="false">Hidden</option></select></label>
        <label className="file">{pdf ? 'Replace PDF (optional)' : 'PDF file *'}<input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files[0])} /><span>{file ? file.name : 'Choose file…'}</span></label>
        <label className="file">Thumbnail (optional, auto-made from page 1)<input type="file" accept="image/*" onChange={(e) => setThumb(e.target.files[0])} /><span>{thumb ? thumb.name : 'Choose image…'}</span></label>
        <div className="full row end"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn kind="primary" busy={busy}>{pdf ? 'Save changes' : <><Icon n="upload" size={16} /> Upload</>}</Btn></div>
      </form>
    </Modal>
  );
}

function Confirm({ text, onYes, onClose }) {
  return <Modal title="Are you sure?" onClose={onClose}><p style={{ margin: '0 0 18px' }}>{text}</p><div className="row end"><Btn onClick={onClose}>Cancel</Btn><Btn kind="danger" onClick={() => { onYes(); onClose(); }}>Delete</Btn></div></Modal>;
}

function Password({ onClose }) {
  const toast = useToast();
  const [f, setF] = useState({ current: '', password: '', again: '' }), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (f.password !== f.again) return toast('New passwords do not match', 'err');
    setBusy(true);
    try { await api.changePassword({ current: f.current, password: f.password }); toast('Password changed'); onClose(); }
    catch (er) { toast(er.message, 'err'); setBusy(false); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Change password" onClose={onClose}>
      <form className="form one" onSubmit={submit}>
        <label>Current password<input type="password" value={f.current} onChange={set('current')} required autoComplete="current-password" /></label>
        <label>New password (min 8 characters)<input type="password" value={f.password} onChange={set('password')} required minLength={8} autoComplete="new-password" /></label>
        <label>Repeat new password<input type="password" value={f.again} onChange={set('again')} required minLength={8} autoComplete="new-password" /></label>
        <div className="row end"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn kind="primary" busy={busy}>Update</Btn></div>
      </form>
    </Modal>
  );
}

function Overview() {
  const [s, setS] = useState(null);
  useEffect(() => { api.stats().then(setS).catch(() => {}); }, []);
  if (!s) return <div className="empty"><div className="spin big" /></div>;
  const max = Math.max(1, ...s.top.map((t) => t.views));
  return <>
    <div className="stats">{[['PDFs', s.pdfs, 'file'], ['Categories', s.categories, 'folder'], ['Views', s.views, 'eye'], ['Downloads', s.downloads, 'download']].map(([l, v, i], k) => <div className="card stat" style={{ '--i': k }} key={l}><i><Icon n={i} size={26} /></i><b>{v}</b><span>{l}</span></div>)}</div>
    <div className="card pad"><h3>Most viewed</h3>{!s.top.length && <p className="muted">No data yet.</p>}{s.top.map((t) => <div className="bar" key={t._id}><span>{t.title}</span><div><u style={{ width: (t.views / max) * 100 + '%' }} /></div><small>{t.views} views · {t.downloads} dl</small></div>)}</div>
  </>;
}

function Pdfs({ cats }) {
  const toast = useToast();
  const [list, setList] = useState(null), [edit, setEdit] = useState(null), [del, setDel] = useState(null), [q, setQ] = useState('');
  const load = useCallback(() => api.aPdfs().then(setList).catch((e) => toast(e.message, 'err')), []);
  useEffect(() => { load(); }, [load]);
  const needle = q.trim().toLowerCase();
  const shown = !list ? [] : !needle ? list : list.filter((p) => [p.title, p.author, p.category?.name].some((v) => (v || '').toLowerCase().includes(needle)));
  const toggle = async (p) => { try { await api.toggle(p._id); toast(p.visible ? 'Hidden from public' : 'Now visible'); load(); } catch (e) { toast(e.message, 'err'); } };
  const remove = async (p) => { try { await api.delPdf(p._id); toast('PDF deleted'); load(); } catch (e) { toast(e.message, 'err'); } };
  return <>
    <div className="row between"><h3>All PDFs {list && <small className="muted">({list.length})</small>}</h3><Btn kind="primary" onClick={() => setEdit({})}><Icon n="plus" size={17} /> Upload PDF</Btn></div>
    {list && list.length > 4 && <div className="search sm"><span><Icon n="search" size={19} /></span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by title, author or category…" />{q && <button onClick={() => setQ('')} aria-label="Clear filter"><Icon n="x" size={16} /></button>}</div>}
    {!list ? <div className="empty"><div className="spin big" /></div> : !list.length ? <div className="empty card"><b>No PDFs yet</b><span>Tap “Upload PDF” to add your first one.</span></div> : !shown.length ? <div className="empty card">No PDFs match “{q}”.</div> :
      <div className="list">{shown.map((p, i) => (
        <div className={'card item ' + (p.visible ? '' : 'off')} style={{ '--i': i }} key={p._id}>
          <div className="mini"><Cover pdf={p} /></div>
          <div className="info"><b className="tt"><span>{p.title}</span><em className={'state ' + (p.visible ? 'on' : '')}>{p.visible ? 'Public' : 'Hidden'}</em></b><small>{p.author} · {p.category?.name || 'Uncategorized'}</small><small>{fmtSize(p.size)} · {fmtDate(p.createdAt)}</small><small className="stats-line"><span><Icon n="eye" size={13} /> {p.views}</span><span><Icon n="download" size={13} /> {p.downloads}</span></small></div>
          <div className="acts">
            <span className="sw"><button className={'switch ' + (p.visible ? 'on' : '')} onClick={() => toggle(p)} title={p.visible ? 'Hide from public' : 'Show to public'} aria-label="Toggle visibility"><i /></button><small>{p.visible ? 'Visible to public' : 'Hidden'}</small></span>
            <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <button className="btn icon" onClick={() => setEdit(p)} title="Edit"><Icon n="edit" size={17} /></button>
              <button className="btn icon danger" onClick={() => setDel(p)} title="Delete"><Icon n="trash" size={17} /></button>
            </span>
          </div>
        </div>))}</div>}
    {edit && <PdfForm pdf={edit._id ? edit : null} cats={cats} onClose={() => setEdit(null)} onSaved={load} />}
    {del && <Confirm text={`Delete “${del.title}” permanently?`} onYes={() => remove(del)} onClose={() => setDel(null)} />}
  </>;
}

function Cats({ cats, reload }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', description: '' }), [id, setId] = useState(null), [del, setDel] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try { await api.saveCat(f, id); toast(id ? 'Category updated' : 'Category created'); setF({ name: '', description: '' }); setId(null); reload(); } catch (er) { toast(er.message, 'err'); }
  };
  return <>
    <form className="card pad form" onSubmit={submit}>
      <label>Name *<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
      <label>Description<input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
      <div className="full row end">{id && <Btn type="button" onClick={() => { setId(null); setF({ name: '', description: '' }); }}>Cancel</Btn>}<Btn kind="primary">{id ? 'Save' : <><Icon n="plus" size={17} /> Add category</>}</Btn></div>
    </form>
    <div className="list">{cats.map((c, i) => <div className="card item cat" style={{ '--i': i }} key={c._id}>
      <div className="info"><b>{c.name}</b><small>{c.description || 'No description'}</small><small>{c.count} public PDFs</small></div>
      <div className="acts">
      <button className="btn icon" onClick={() => { setId(c._id); setF({ name: c.name, description: c.description }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} title="Edit"><Icon n="edit" size={17} /></button>
      <button className="btn icon danger" onClick={() => setDel(c)} title="Delete"><Icon n="trash" size={17} /></button></div></div>)}
      {!cats.length && <div className="empty card"><b>No categories yet</b><span>Add one above to group your PDFs.</span></div>}</div>
    {del && <Confirm text={`Delete “${del.name}”? Its PDFs become uncategorized.`} onYes={async () => { try { await api.delCat(del._id); toast('Category deleted'); reload(); } catch (e) { toast(e.message, 'err'); } }} onClose={() => setDel(null)} />}
  </>;
}

export default function Admin() {
  const [authed, setAuthed] = useState(!!localStorage.getItem('token')), [tab, setTab] = useState('overview'), [cats, setCats] = useState([]), [pw, setPw] = useState(false);
  const reload = useCallback(() => api.cats().then(setCats).catch(() => {}), []);
  useEffect(() => { if (authed) reload(); }, [authed, reload]);
  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  const logout = () => { localStorage.removeItem('token'); setAuthed(false); };
  const TABS = [['overview', 'dashboard', 'Overview'], ['pdfs', 'file', 'PDFs'], ['cats', 'folder', 'Categories']];
  return <div className="admin">
    <aside className="side card">
      <div className="logo"><i><Icon n="logo" size={21} /></i><span className="lt"><b>{NAME}</b><small>Admin panel</small></span></div>
      {TABS.map(([k, ic, l]) => <button key={k} className={'nav-i ' + (tab === k ? 'on' : '')} onClick={() => setTab(k)}><Icon n={ic} size={18} />{l}</button>)}
      <div className="grow" /><a className="btn sm" href="#/"><Icon n="home" size={15} /> View site</a><button className="btn sm" onClick={() => setPw(true)}><Icon n="key" size={15} /> Password</button><button className="btn sm" onClick={logout}><Icon n="logout" size={15} /> Log out</button>
    </aside>
    <header className="mbar">
      <div className="logo"><i><Icon n="logo" size={19} /></i>Admin</div>
      <div className="acts"><a className="btn icon" href="#/" title="View site" aria-label="View site"><Icon n="home" size={18} /></a><button className="btn icon" onClick={() => setPw(true)} title="Password" aria-label="Change password"><Icon n="key" size={18} /></button><button className="btn icon" onClick={logout} title="Log out" aria-label="Log out"><Icon n="logout" size={18} /></button></div>
    </header>
    <section className="content" key={tab}>
      <h2>{{ overview: 'Dashboard', pdfs: 'Manage PDFs', cats: 'Manage categories' }[tab]}</h2>
      {tab === 'overview' && <Overview />}{tab === 'pdfs' && <Pdfs cats={cats} />}{tab === 'cats' && <Cats cats={cats} reload={reload} />}
    </section>
    <nav className="tabs" aria-label="Admin sections">{TABS.map(([k, ic, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); window.scrollTo(0, 0); }}><Icon n={ic} size={21} />{l}</button>)}</nav>
    {pw && <Password onClose={() => setPw(false)} />}
  </div>;
}
