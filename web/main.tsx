import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { initPwa } from './lib/pwa.ts';
import './styles.css';

initPwa();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
