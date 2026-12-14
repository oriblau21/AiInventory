import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { log } from './logger';
import { queryClient } from './queryClient';
import './styles.css';

// Errors outside React's tree (event handlers, timers, stray promises).
window.addEventListener('error', (event) => {
  log.error({ err: event.error ?? event.message }, 'uncaught error');
});
window.addEventListener('unhandledrejection', (event) => {
  log.error({ err: event.reason }, 'unhandled promise rejection');
});

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root not found');

log.info({ mode: import.meta.env.MODE }, 'app starting');

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
