import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

type Toast = { message: string; action?: { label: string; run: () => void } };
type ShowToast = (message: string, action?: Toast["action"]) => void;

const ToastContext = createContext<ShowToast>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback<ShowToast>((message, action) => {
    window.clearTimeout(timer.current);
    setToast({ message, action });
    timer.current = window.setTimeout(() => setToast(null), action ? 8000 : 5000);
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-50 flex justify-center lg:bottom-8 lg:left-64"
      >
        {toast && (
          <div className="pointer-events-auto flex max-w-md items-center gap-4 rounded bg-ink px-4 py-3 text-ground">
            <span>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className="shrink-0 font-bold underline underline-offset-4"
                onClick={() => {
                  toast.action?.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
