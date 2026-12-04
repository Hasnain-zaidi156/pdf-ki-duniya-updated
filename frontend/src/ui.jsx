import React, { createContext, useContext, useState, useCallback } from 'react';
import { Icon } from './icons.jsx';
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [list, setList] = useState([]);
  const push = useCallback((msg, type = 'ok') => {
    const id = Math.random();
    setList((l) => [...l, { id, msg, type }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">{list.map((t) => <div key={t.id} className={'toast ' + t.type}><Icon n={t.type === 'ok' ? 'check' : 'alert'} size={18} /> <span>{t.msg}</span></div>)}</div>
    </ToastCtx.Provider>
  );
}
export const Btn = ({ kind = '', busy, children, ...p }) => (
  <button {...p} disabled={busy || p.disabled} className={`btn ${kind} ${p.className || ''}`}>{busy ? <span className="spin" /> : children}</button>
);
export function Modal({ title, onClose, children, wide }) {
  const [out, setOut] = useState(false);
  const close = () => { setOut(true); setTimeout(onClose, 230); };
  return (
    <div className={'overlay ' + (out ? 'out' : '')} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={'modal ' + (wide ? 'wide' : '')}>
        <div className="modal-head"><h3>{title}</h3><button className="btn icon" onClick={close} aria-label="Close"><Icon n="x" size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}
export const Cover = ({ pdf }) => pdf.thumbnail
  ? <img src={pdf.thumbnail} alt="" loading="lazy" />
  : <div className="cover-fallback"><span>PDF</span><i>{pdf.title.slice(0, 1).toUpperCase()}</i></div>;
