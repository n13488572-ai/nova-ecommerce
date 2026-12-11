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
          className={`pointer-events-auto flex items-center justify-between gap-4 px-4 py-3.5 rounded-2xl border text-sm shadow-lg transition-all ${
            toast.type === 'error'
              ? 'bg-[#141311] text-[#FAF9F7] border-[#141311]'
              : 'bg-white text-[#141311] border-[#E5E0D8]'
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
            className="shrink-0 opacity-70 hover:opacity-100 p-1.5 rounded-full hover:bg-black/5 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
