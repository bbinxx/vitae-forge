import React, { useEffect, useState } from 'react';

export type ToastKind = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

let nextId = 1;
let toasts: ToastItem[] = [];
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(listener => listener());
}

export function showToast(message: string, kind: ToastKind = 'info', durationMs = 4000) {
  const id = nextId++;
  toasts = [...toasts, { id, message, kind }];
  emit();
  if (durationMs > 0) {
    window.setTimeout(() => dismissToast(id), durationMs);
  }
  return id;
}

export function dismissToast(id: number) {
  const remaining = toasts.filter(toast => toast.id !== id);
  if (remaining.length !== toasts.length) {
    toasts = remaining;
    emit();
  }
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>(toasts);

  useEffect(() => {
    const listener = () => setItems(toasts);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="toast-host" aria-label="Notifications">
      {items.map(toast => (
        <div key={toast.id} className={`toast toast-${toast.kind}`} role="status">
          <span className="toast-message">{toast.message}</span>
          <button
            type="button"
            className="toast-dismiss"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
          >
            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>close</span>
          </button>
        </div>
      ))}
    </div>
  );
}
