import { ServerStatus } from './components/ServerStatus';

export function App() {
  return (
    <div className="layout">
      <header className="topbar">
        <h1>Shadow AI Inventory</h1>
        <ServerStatus />
      </header>
      <main className="content">
        <p className="muted">Inventory coming in M3.</p>
      </main>
    </div>
  );
}
