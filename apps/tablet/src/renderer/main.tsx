import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../../packages/ui-kit/src/tokens.css';
import './tablet.css';
import { App } from './App.js';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
