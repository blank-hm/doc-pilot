"use client";

import { useToastStore, type ToastType } from "@/stores/toastStore";
import { cn } from "@/lib/utils";
import { X, AlertTriangle, CheckCircle2, Info } from "lucide-react";

const ICONS: Record<ToastType, typeof AlertTriangle> = {
  error: AlertTriangle,
  success: CheckCircle2,
  info: Info,
};

const STYLES: Record<ToastType, string> = {
  error: "border-destructive/40 bg-destructive/10",
  success: "border-emerald-500/40 bg-emerald-500/10",
  info: "border-sky-500/40 bg-sky-500/10",
};

const ICON_STYLES: Record<ToastType, string> = {
  error: "text-destructive",
  success: "text-emerald-600",
  info: "text-sky-600",
};

export function Toaster() {
  const { toasts, dismiss } = useToastStore();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 w-96 max-w-[90vw] pointer-events-none">
      {toasts.map((t) => {
        const Icon = ICONS[t.type];
        return (
          <div
            key={t.id}
            className={cn(
              "pointer-events-auto flex items-start gap-3 rounded-lg border bg-card shadow-lg p-3 animate-slide-in-from-right",
              STYLES[t.type]
            )}
            role="alert"
          >
            <Icon className={cn("w-5 h-5 flex-shrink-0 mt-0.5", ICON_STYLES[t.type])} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold">{t.title}</p>
              {t.message && (
                <p className="text-xs text-muted-foreground mt-1 break-words font-mono">
                  {t.message}
                </p>
              )}
            </div>
            <button
              onClick={() => dismiss(t.id)}
              className="flex-shrink-0 p-0.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              title="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
