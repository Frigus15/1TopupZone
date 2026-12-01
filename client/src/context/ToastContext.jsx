import { createContext, useCallback, useContext, useState } from 'react';

const ToastContext = createContext(null);

const VARIANT_META = {
  normal: { kind: 'info', label: 'Notice', glyph: 'i' },
  info: { kind: 'info', label: 'Notice', glyph: 'i' },
  success: { kind: 'success', label: 'Success', glyph: '✓' },
  pink: { kind: 'success', label: 'Confirmed', glyph: '✓' },
  warning: { kind: 'warning', label: 'Warning', glyph: '!' },
  error: { kind: 'error', label: 'Action Failed', glyph: '✕' },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message, type = 'normal', durationMs = 4200) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const meta = VARIANT_META[type] || VARIANT_META.normal;
    setToasts((prev) => [
      ...prev.slice(-3),
      { id, message: String(message), kind: meta.kind, label: meta.label, glyph: meta.glyph, durationMs },
    ]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <div className="toast-container" aria-live="polite" aria-atomic="true">
        {toasts.map((t) => (
          <div key={t.id} className={`toast-alert toast-${t.kind}`} role="alert">
            <div className="toast-alert-icon" aria-hidden="true">
              {t.glyph}
            </div>
            <div className="toast-alert-body">
              <div className="toast-alert-title">{t.label}</div>
              <div className="toast-alert-msg">{t.message}</div>
            </div>
            <button
              type="button"
              className="toast-alert-close"
              aria-label="Dismiss alert"
              onClick={() => dismissToast(t.id)}
            >
              ✕
            </button>
            <span
              className="toast-alert-progress"
              style={{ animationDuration: `${t.durationMs}ms` }}
            />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
