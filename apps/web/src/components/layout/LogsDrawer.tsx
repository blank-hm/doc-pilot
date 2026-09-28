"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  apiClient,
  type LogEntry,
  type LlmCall,
  type LlmStats,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  ScrollText,
  X,
  Loader2,
  RefreshCw,
  AlertTriangle,
  Activity,
  Coins,
  Clock,
  Hash,
  Cpu,
} from "lucide-react";

const LEVEL_STYLES: Record<string, string> = {
  trace: "text-muted-foreground bg-muted",
  debug: "text-sky-600 bg-sky-500/10",
  info: "text-emerald-600 bg-emerald-500/10",
  warn: "text-amber-600 bg-amber-500/10",
  error: "text-red-600 bg-red-500/10",
  fatal: "text-red-600 bg-red-500/20",
};

const LEVEL_FILTERS = ["all", "debug", "info", "warn", "error"] as const;

const OPERATION_LABELS: Record<string, string> = {
  chat: "对话",
  "query-rewrite": "查询改写",
  title: "标题生成",
  embedding: "向量化",
  rerank: "重排",
};

const OPERATION_STYLES: Record<string, string> = {
  chat: "text-violet-600 bg-violet-500/10 dark:text-violet-400",
  "query-rewrite": "text-sky-600 bg-sky-500/10 dark:text-sky-400",
  title: "text-muted-foreground bg-muted",
  embedding: "text-emerald-600 bg-emerald-500/10 dark:text-emerald-400",
  rerank: "text-amber-600 bg-amber-500/10 dark:text-amber-400",
};

function formatTime(iso: string) {
  const d = new Date(iso);
  return (
    d.toLocaleTimeString("zh-CN", { hour12: false }) +
    "." +
    String(d.getMilliseconds()).padStart(3, "0")
  );
}

function formatCost(usd: number) {
  if (!usd) return "$0";
  if (usd < 0.0001) return "<$0.0001";
  return "$" + usd.toFixed(4);
}

function formatLatency(ms: number) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`;
}

type Tab = "logs" | "llm";

export function LogsDrawer() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("logs");
  const [levelFilter, setLevelFilter] = useState<(typeof LEVEL_FILTERS)[number]>("all");

  const logsQuery = useQuery({
    queryKey: ["server-logs"],
    queryFn: async () => {
      const res = await apiClient.getLogs(300);
      return res.data as LogEntry[];
    },
    enabled: open,
    refetchInterval: open ? 5000 : false,
  });

  const llmQuery = useQuery({
    queryKey: ["llm-calls"],
    queryFn: async () => {
      const res = await apiClient.getLlmCalls(100);
      return res.data as { calls: LlmCall[]; stats: LlmStats };
    },
    enabled: open && tab === "llm",
    refetchInterval: open && tab === "llm" ? 5000 : false,
  });

  const allLogs = logsQuery.data ?? [];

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

  const llmCalls = useMemo(() => {
    const calls = llmQuery.data?.calls ?? [];
    // Newest first (ids are monotonically increasing)
    return [...calls].sort((a, b) => b.id - a.id);
  }, [llmQuery.data]);

  const isFetching =
    tab === "logs" ? logsQuery.isFetching : llmQuery.isFetching;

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

  const activeRefetch = tab === "logs" ? logsQuery.refetch : llmQuery.refetch;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-accent transition-colors"
        title="查看服务日志与模型调用监控"
      >
        <ScrollText className="w-3.5 h-3.5 flex-shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium">日志与监控</span>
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
                {tab === "logs" ? (
                  <ScrollText className="w-4 h-4 text-primary" />
                ) : (
                  <Activity className="w-4 h-4 text-primary" />
                )}
                <h2 className="text-sm font-semibold">
                  {tab === "logs" ? "服务运行日志" : "模型调用监控"}
                </h2>
                {isFetching && (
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

            {/* Toolbar: tab switcher + (logs only) level filters */}
            <div className="flex items-center px-4 py-2 border-b gap-2">
              <div className="flex items-center gap-1 rounded-md bg-muted p-0.5">
                {(
                  [
                    { key: "logs", label: "运行日志" },
                    { key: "llm", label: "模型调用" },
                  ] as { key: Tab; label: string }[]
                ).map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setTab(t.key)}
                    className={cn(
                      "px-2.5 py-1 rounded text-xs font-medium transition-colors",
                      tab === t.key
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {tab === "logs" && (
                <div className="flex items-center gap-1 ml-auto">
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
              )}
            </div>

            {/* Body */}
            {tab === "logs" ? (
              <LogsPanel
                logs={logs}
                totalCount={allLogs.length}
                isLoading={logsQuery.isLoading}
                isError={logsQuery.isError}
                error={logsQuery.error}
                onRetry={() => logsQuery.refetch()}
              />
            ) : (
              <LlmPanel
                calls={llmCalls}
                stats={llmQuery.data?.stats}
                isLoading={llmQuery.isLoading}
                isError={llmQuery.isError}
                error={llmQuery.error}
                onRetry={() => llmQuery.refetch()}
              />
            )}

            {/* Footer */}
            <div className="px-4 py-2 border-t text-[10px] text-muted-foreground flex items-center justify-between">
              <span>
                {tab === "logs"
                  ? `共 ${logs.length} 条（最近 300 条内）`
                  : `共 ${llmCalls.length} 次调用（最近 100 次内）`}
              </span>
              <button
                onClick={() => activeRefetch()}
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

/* ------------------------------------------------------------------ */
/* Logs panel                                                          */
/* ------------------------------------------------------------------ */

function LogsPanel({
  logs,
  totalCount,
  isLoading,
  isError,
  error,
  onRetry,
}: {
  logs: LogEntry[];
  totalCount: number;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-muted/30">
      {isLoading ? (
        <Loading />
      ) : isError ? (
        <ErrorState error={error} onRetry={onRetry} label="日志加载失败" />
      ) : logs.length === 0 ? (
        <Empty text={totalCount === 0 ? "暂无日志" : "无匹配日志"} />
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
  );
}

/* ------------------------------------------------------------------ */
/* LLM observability panel                                             */
/* ------------------------------------------------------------------ */

function LlmPanel({
  calls,
  stats,
  isLoading,
  isError,
  error,
  onRetry,
}: {
  calls: LlmCall[];
  stats?: LlmStats;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto bg-muted/30">
      {/* Aggregate stats */}
      {stats && (
        <div className="grid grid-cols-2 gap-2 p-3 border-b bg-card/50 sm:grid-cols-3">
          <StatCard
            icon={<Activity className="w-3.5 h-3.5" />}
            label="调用次数"
            value={String(stats.totalCalls)}
            hint={stats.errorCalls > 0 ? `${stats.errorCalls} 次失败` : "全部成功"}
          />
          <StatCard
            icon={<Hash className="w-3.5 h-3.5" />}
            label="总 Tokens"
            value={stats.totalTokens.toLocaleString()}
          />
          <StatCard
            icon={<Coins className="w-3.5 h-3.5" />}
            label="预估成本"
            value={formatCost(stats.totalCostUsd)}
          />
          <StatCard
            icon={<Clock className="w-3.5 h-3.5" />}
            label="平均耗时"
            value={formatLatency(stats.avgLatencyMs)}
          />
        </div>
      )}

      <div className="p-3 space-y-2">
        {isLoading ? (
          <Loading />
        ) : isError ? (
          <ErrorState error={error} onRetry={onRetry} label="调用记录加载失败" />
        ) : calls.length === 0 ? (
          <Empty text="暂无模型调用记录，发起一次对话后即可查看" />
        ) : (
          calls.map((call) => (
            <div
              key={call.id}
              className="rounded-md border bg-card px-3 py-2 hover:border-primary/40 transition-colors"
            >
              {/* Meta row: operation + provider/model ... time */}
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none",
                    OPERATION_STYLES[call.operation] ?? "text-muted-foreground bg-muted"
                  )}
                >
                  {OPERATION_LABELS[call.operation] ?? call.operation}
                </span>
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground truncate">
                  <Cpu className="w-3 h-3 flex-shrink-0" />
                  {call.provider} · {call.model}
                </span>
                {call.status === "error" && (
                  <span className="flex-shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none text-red-600 bg-red-500/10">
                    失败
                  </span>
                )}
                <span className="ml-auto flex-shrink-0 text-[11px] text-muted-foreground tabular-nums font-mono">
                  {formatTime(call.ts)}
                </span>
              </div>

              {/* Metrics row */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {formatLatency(call.latencyMs)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Hash className="w-3 h-3" />
                  {call.totalTokens.toLocaleString()} tok
                  <span className="text-muted-foreground/60">
                    ({call.promptTokens}↑ / {call.completionTokens}↓)
                  </span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Coins className="w-3 h-3" />
                  {formatCost(call.estimatedCostUsd)}
                </span>
              </div>

              {/* Error detail */}
              {call.status === "error" && call.error && (
                <p className="mt-1.5 text-[11px] text-destructive break-words">
                  {call.error}
                </p>
              )}

              {/* Meta (e.g. retrieval diagnostics) */}
              {call.meta && Object.keys(call.meta).length > 0 && (
                <pre className="mt-1.5 rounded bg-muted/60 px-2 py-1 text-[10px] leading-relaxed font-mono text-muted-foreground overflow-x-auto whitespace-pre-wrap break-all">
                  {JSON.stringify(call.meta, null, 2)}
                </pre>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-md border bg-card px-2.5 py-2">
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-8">
      <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="text-center py-8 text-muted-foreground font-sans text-sm px-6">
      {text}
    </p>
  );
}

function ErrorState({
  error,
  onRetry,
  label,
}: {
  error: unknown;
  onRetry: () => void;
  label: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <AlertTriangle className="w-5 h-5 text-destructive" />
      <p className="text-sm text-destructive font-medium">{label}</p>
      <p className="text-xs text-muted-foreground max-w-[80%] break-words">
        {error instanceof Error ? error.message : String(error)}
      </p>
      <button
        onClick={onRetry}
        className="mt-1 flex items-center gap-1 px-3 py-1 rounded-md text-xs border hover:bg-accent transition-colors"
      >
        <RefreshCw className="w-3 h-3" />
        重试
      </button>
    </div>
  );
}
