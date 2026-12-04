import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { appendDiagnosticLog } from './storage/diagnostics';
import { App } from './ui/App';
import './ui/styles/global.css';

window.addEventListener('error', (event) => {
  const detail =
    event.error instanceof Error ? event.error.message : event.message || 'Unknown error';
  appendDiagnosticLog('window.error', detail);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason =
    event.reason instanceof Error
      ? event.reason.message
      : typeof event.reason === 'string'
        ? event.reason
        : 'Unhandled promise rejection';
  appendDiagnosticLog('window.unhandledrejection', reason);
});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root container #root not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
