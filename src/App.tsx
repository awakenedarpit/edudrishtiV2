import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MAIN_NAVIGATION } from './config/navigation';
import { AppProvider } from './context/AppContext';

function PlaceholderRoute({ title }: { title: string }) {
  return (
    <main className="min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-surface)] p-6 shadow-[var(--shadow-card)]">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
          EduDrishti
        </p>
        <h1 className="mt-1 text-xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          Connect. Collaborate. Learn Together.
        </p>
      </div>
    </main>
  );
}

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          {MAIN_NAVIGATION.map((item) => (
            <Route
              key={item.id}
              path={item.path}
              element={<PlaceholderRoute title={item.label} />}
            />
          ))}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}

export default App;
