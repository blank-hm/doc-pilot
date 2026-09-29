"use client";

import { useToastStore, type ToastType } from "@/stores/toastStore";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { X, AlertCircle, CheckCircle2, Info } from "lucide-react";

const ICONS: Record<ToastType, typeof AlertCircle> = {
  error: AlertCircle,
  success: CheckCircle2,
  info: Info,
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
    <div className="fixed right-4 top-4 z-[100] flex w-96 max-w-[90vw] flex-col gap-2 pointer-events-none">
      {toasts.map((t) => {
        const Icon = ICONS[t.type];
        return (
          <div
            key={t.id}
            role="alert"
            className={cn(
              "pointer-events-auto flex items-start gap-3 rounded-xl border bg-card p-4 shadow-lg",
              "animate-in fade-in-0 slide-in-from-right-4 zoom-in-95",
              t.type === "error" && "border-destructive/30"
            )}
          >
            <Icon
              className={cn("mt-0.5 h-4 w-4 shrink-0", ICON_STYLES[t.type])}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug">{t.title}</p>
              {t.message && (
                <p className="mt-1 break-words font-mono text-xs leading-relaxed text-muted-foreground">
                  {t.message}
                </p>
              )}
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="h-6 w-6 shrink-0 text-muted-foreground"
                  onClick={() => dismiss(t.id)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>关闭</TooltipContent>
            </Tooltip>
          </div>
        );
      })}
    </div>
  );
}
