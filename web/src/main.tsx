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
  log.error('uncaught error', event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  log.error('unhandled promise rejection', event.reason);
});

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root not found');

log.info('app starting', { mode: import.meta.env.MODE });

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
