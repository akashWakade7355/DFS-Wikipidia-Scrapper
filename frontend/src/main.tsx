import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

function App() {
  return (
    <main className="shell">
      <header>
        <strong>WikiPath</strong>
        <span>Fixture-first foundation</span>
      </header>
      <section className="panel">
        <h1>Find a path through Wikipedia</h1>
        <p>Follow article links in order with depth-first search.</p>
        <p className="notice">
          Search controls will be added in a later approved task. No live
          requests are enabled.
        </p>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
