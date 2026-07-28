import {
  useEffect,
  useState,
} from "react";

import type { ToastMessage } from "../types";

export interface ToastRegionProps {
  toasts: readonly ToastMessage[];
  announcement: string;
  onRemove: (id: number) => void;
}

export function ToastRegion({
  toasts,
  announcement,
  onRemove,
}: ToastRegionProps) {
  return (
    <>
      <div
        className="toast-region"
        id="toast-region"
        aria-live="polite"
        aria-atomic="true"
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onRemove={onRemove} />
        ))}
      </div>
      <div
        className="sr-only"
        id="stream-announcer"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </div>
    </>
  );
}

interface ToastItemProps {
  toast: ToastMessage;
  onRemove: (id: number) => void;
}

function ToastItem({ toast, onRemove }: ToastItemProps) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setExiting(true), 4_200);
    const removeTimer = window.setTimeout(() => onRemove(toast.id), 4_380);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(removeTimer);
    };
  }, [onRemove, toast.id]);

  return (
    <div
      className="toast"
      data-state={toast.state}
      style={{ opacity: exiting ? 0 : 1 }}
    >
      <div>
        <strong>{toast.title}</strong>
        <span>{toast.copy}</span>
      </div>
    </div>
  );
}
