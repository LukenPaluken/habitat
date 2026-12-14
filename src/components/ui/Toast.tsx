"use client";

import { CheckCircle2, AlertTriangle, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

// Short notices that don't interrupt (never `alert()`): the result of an
// action, or why the server refused it. They stack at the bottom, close by
// themselves and can be dismissed. A screen reader announces them.

type Tone = "success" | "error";

interface ToastItem {
  id: number;
  tone: Tone;
  title?: string;
  message: string;
}

interface ToastApi {
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const DURATION_MS = { success: 4000, error: 7000 } as const;

export function useToast(): ToastApi {
  const value = useContext(ToastContext);
  if (!value) throw new Error("useToast must be used inside <ToastProvider>");
  return value;
}

function Toast({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    const timer = setTimeout(
      () => onDismiss(toast.id),
      DURATION_MS[toast.tone]
    );
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  const Icon = toast.tone === "success" ? CheckCircle2 : AlertTriangle;
  return (
    <li
      role={toast.tone === "error" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-white p-3 text-sm shadow-md sm:w-96",
        toast.tone === "success" ? "border-brand-200" : "border-red-200"
      )}
    >
      <Icon
        aria-hidden
        className={cn(
          "mt-0.5 size-5 shrink-0",
          toast.tone === "success" ? "text-brand-600" : "text-red-600"
        )}
      />
      <div className="min-w-0 flex-1">
        {toast.title && (
          <p className="font-semibold text-slate-900">{toast.title}</p>
        )}
        <p className="break-words text-slate-700">{toast.message}</p>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Cerrar aviso"
        className="-m-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        <X aria-hidden className="size-4" />
      </button>
    </li>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback(
    (id: number) => setToasts((list) => list.filter((t) => t.id !== id)),
    []
  );

  const push = useCallback((tone: Tone, message: string, title?: string) => {
    const id = nextId.current++;
    // At most four on screen: the oldest one goes.
    setToasts((list) => [...list.slice(-3), { id, tone, title, message }]);
  }, []);

  const [api] = useState<ToastApi>(() => ({
    success: (message, title) => push("success", message, title),
    error: (message, title) => push("error", message, title),
  }));

  // A modal <dialog> lives in the browser's "top layer", above any z-index.
  // The list is a manual popover so it goes to the top layer too, and showing
  // it again brings it above a dialog opened after it.
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof list.showPopover !== "function") return;
    if (list.matches(":popover-open")) list.hidePopover();
    if (toasts.length > 0) list.showPopover();
  }, [toasts]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ol
        ref={listRef}
        popover="manual"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 top-auto m-0 hidden w-full max-w-none flex-col items-center gap-2 overflow-visible border-0 bg-transparent p-4 sm:items-end [&:popover-open]:flex"
      >
        {toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </ol>
    </ToastContext.Provider>
  );
}
