import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Onion Tools render error:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="ambient-glass-canvas min-h-screen w-full flex items-center justify-center p-6 text-slate-900 dark:text-slate-100">
          <div className="glass-panel max-w-lg w-full rounded-2xl p-6 space-y-4">
            <h1 className="font-display text-xl font-semibold">Something interrupted loading</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Onion Tools ran into an unexpected browser error before finishing setup.
            </p>
            <div className="glass-input rounded-xl p-3 font-mono text-xs text-rose-700 dark:text-rose-300 break-words">
              {this.state.error.message || String(this.state.error)}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                onClick={() => window.location.reload()}
              >
                Reload App
              </button>
              <button
                type="button"
                className="btn-glass"
                onClick={() => {
                  try {
                    localStorage.removeItem('onion_tools_prefs_v1');
                  } catch {
                    // ignore storage errors
                  }
                  window.location.reload();
                }}
              >
                Reset Preferences &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function showFatalMountFallback(container: HTMLElement | null, err: unknown) {
  if (!container) return;
  const message = err instanceof Error ? err.message : String(err);
  container.replaceChildren();

  const wrap = document.createElement('div');
  wrap.className = 'ambient-glass-canvas min-h-screen w-full flex items-center justify-center p-6 text-slate-900';

  const card = document.createElement('div');
  card.className = 'glass-panel max-w-lg w-full rounded-2xl p-6 space-y-4';

  const title = document.createElement('h1');
  title.className = 'font-display text-xl font-semibold';
  title.textContent = 'Unable to start Onion Tools';

  const detail = document.createElement('p');
  detail.className = 'font-mono text-xs text-rose-700 break-words';
  detail.textContent = message;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-primary';
  btn.textContent = 'Reload App';
  btn.addEventListener('click', () => window.location.reload());

  card.appendChild(title);
  card.appendChild(detail);
  card.appendChild(btn);
  wrap.appendChild(card);
  container.appendChild(wrap);
}

const rootEl = document.getElementById('root');
try {
  if (!rootEl) {
    throw new Error('Missing #root mount element.');
  }
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>,
  );
} catch (err) {
  console.error('Onion Tools startup error:', err);
  showFatalMountFallback(rootEl, err);
}
