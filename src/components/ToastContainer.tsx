import { X } from 'lucide-react';
import { useStore } from '../context/StoreContext';

export function ToastContainer() {
  const { toasts, dismissToast } = useStore();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-auto flex items-center justify-between gap-4 px-4 py-3 border text-sm shadow-sm transition-all ${
            toast.type === 'error'
              ? 'bg-[#111111] text-white border-[#111111]'
              : 'bg-white text-[#111111] border-zinc-200'
          }`}
        >
          <span className="leading-snug">
            {toast.type === 'error' ? 'Notice: ' : ''}
            {toast.text}
          </span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="shrink-0 opacity-70 hover:opacity-100 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
