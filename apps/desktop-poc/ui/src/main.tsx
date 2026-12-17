import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Probe from './App.tsx';
import DeskApp from './DeskApp.tsx';
const App=location.search==='?probe' ? Probe : DeskApp;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
