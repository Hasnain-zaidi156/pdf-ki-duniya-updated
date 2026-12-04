import React, { useEffect, useState } from 'react';
import { ToastProvider } from './ui.jsx';
import Home from './Home.jsx';
import Admin from './Admin.jsx';
export default function App() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => { setH(location.hash); window.scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return <ToastProvider>{h.startsWith('#/admin') ? <Admin /> : <Home />}</ToastProvider>;
}
