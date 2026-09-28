"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient, type LogEntry } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { ScrollText, X, Loader2, RefreshCw, AlertTriangle } from "lucide-react";

const LEVEL_STYLES: Record<string, string> = {
  trace: "text-muted-foreground bg-muted",
  debug: "text-sky-600 bg-sky-500/10",
  info: "text-emerald-600 bg-emerald-500/10",
  warn: "text-amber-600 bg-amber-500/10",
  error: "text-red-600 bg-red-500/10",
  fatal: "text-red-600 bg-red-500/20",
};

const LEVEL_FILTERS = ["all", "debug", "info", "warn", "error"] as const;

function formatTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString("zh-CN", { hour12: false }) +
    "." + String(d.getMilliseconds()).padStart(3, "0");
}

export function LogsDrawer() {
  const [open, setOpen] = useState(false);
  const [levelFilter, setLevelFilter] = useState<(typeof LEVEL_FILTERS)[number]>("all");

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["server-logs"],
    queryFn: async () => {
      const res = await apiClient.getLogs(300);
      return res.data as LogEntry[];
    },
    enabled: open,
    refetchInterval: open ? 5000 : false,
  });

  const allLogs = data ?? [];

  const logs = useMemo(() => {
    const filtered =
      levelFilter === "all"
        ? allLogs
        : levelFilter === "error"
        ? allLogs.filter((e) => e.level === "error" || e.level === "fatal")
        : allLogs.filter((e) => e.level === levelFilter);
    // Newest first (time descending)
    return [...filtered].sort((a, b) => b.time.localeCompare(a.time));
  }, [allLogs, levelFilter]);

  // Lock background scroll and support ESC to close while the drawer is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-accent transition-colors"
        title="查看服务日志"
      >
        <ScrollText className="w-3.5 h-3.5 flex-shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium">运行日志</span>
      </button>

      {open && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/30 z-40"
            onClick={() => setOpen(false)}
          />
          {/* Drawer - slides in from left */}
          <div className="fixed left-0 top-0 bottom-0 w-[560px] max-w-[90vw] bg-card border-r shadow-2xl z-50 flex flex-col animate-slide-in-from-left">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b">
              <div className="flex items-center gap-2">
                <ScrollText className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-semibold">服务运行日志</h2>
                {isFetching && !isLoading && (
                  <RefreshCw className="w-3 h-3 animate-spin text-muted-foreground" />
                )}
              </div>
              <button
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-md hover:bg-accent transition-colors"
                title="关闭"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Toolbar */}
            <div className="flex items-center px-4 py-2 border-b gap-2">
              <div className="flex items-center gap-1">
                {LEVEL_FILTERS.map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setLevelFilter(lvl)}
                    className={cn(
                      "px-2 py-0.5 rounded text-xs transition-colors",
                      levelFilter === lvl
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-accent"
                    )}
                  >
                    {lvl === "all" ? "全部" : lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* Log list */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-muted/30">
              {isLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                </div>
              ) : isError ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center">
                  <AlertTriangle className="w-5 h-5 text-destructive" />
                  <p className="text-sm text-destructive font-medium">日志加载失败</p>
                  <p className="text-xs text-muted-foreground max-w-[80%] break-words">
                    {error instanceof Error ? error.message : String(error)}
                  </p>
                  <button
                    onClick={() => refetch()}
                    className="mt-1 flex items-center gap-1 px-3 py-1 rounded-md text-xs border hover:bg-accent transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    重试
                  </button>
                </div>
              ) : logs.length === 0 ? (
                <p className="text-center py-8 text-muted-foreground font-sans">
                  {allLogs.length === 0 ? "暂无日志" : "无匹配日志"}
                </p>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-md border bg-card px-3 py-2 hover:border-primary/40 transition-colors"
                  >
                    {/* Meta row: level + module ... time */}
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] uppercase font-semibold leading-none",
                          LEVEL_STYLES[entry.level] ?? "text-muted-foreground bg-muted"
                        )}
                      >
                        {entry.level}
                      </span>
                      {entry.module && (
                        <span className="text-[11px] font-medium text-purple-600 dark:text-purple-400 truncate">
                          {entry.module}
                        </span>
                      )}
                      <span className="ml-auto flex-shrink-0 text-[11px] text-muted-foreground tabular-nums font-mono">
                        {formatTime(entry.time)}
                      </span>
                    </div>

                    {/* Message */}
                    {entry.msg && (
                      <p className="mt-1.5 text-xs text-foreground break-words">
                        {entry.msg}
                      </p>
                    )}

                    {/* Structured data - pretty printed */}
                    {entry.data && Object.keys(entry.data).length > 0 && (
                      <pre className="mt-1.5 rounded bg-muted/60 px-2 py-1.5 text-[11px] leading-relaxed font-mono text-muted-foreground overflow-x-auto whitespace-pre-wrap break-all">
                        {JSON.stringify(entry.data, null, 2)}
                      </pre>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-2 border-t text-[10px] text-muted-foreground flex items-center justify-between">
              <span>共 {logs.length} 条（最近 300 条内）</span>
              <button
                onClick={() => refetch()}
                className="flex items-center gap-1 hover:text-foreground transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                刷新
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
