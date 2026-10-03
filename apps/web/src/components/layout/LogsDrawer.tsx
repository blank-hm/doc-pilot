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
import { useUiStore } from "@/stores/uiStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ScrollText,
  X,
  Loader2,
  RefreshCw,
  AlertCircle,
  Activity,
  Coins,
  Clock,
  Hash,
  Cpu,
  ChevronDown,
  ChevronRight,
  FileText,
  MessageSquare,
} from "lucide-react";

const LEVEL_STYLES: Record<string, string> = {
  trace: "text-muted-foreground bg-muted border-transparent",
  debug: "text-sky-600 bg-sky-500/10 border-sky-500/20",
  info: "text-emerald-600 bg-emerald-500/10 border-emerald-500/20",
  warn: "text-amber-600 bg-amber-500/10 border-amber-500/20",
  error: "text-red-600 bg-red-500/10 border-red-500/20",
  fatal: "text-red-600 bg-red-500/20 border-red-500/30",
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
  chat: "text-violet-600 bg-violet-500/10 border-violet-500/20",
  "query-rewrite": "text-sky-600 bg-sky-500/10 border-sky-500/20",
  title: "text-muted-foreground bg-muted border-transparent",
  embedding:
    "text-emerald-600 bg-emerald-500/10 border-emerald-500/20",
  rerank: "text-amber-600 bg-amber-500/10 border-amber-500/20",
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

/** Left-side drawer with server logs & LLM observability (opened from the nav rail). */
export function LogsDrawer() {
  const { logsOpen: open, setLogsOpen: setOpen } = useUiStore();
  const [tab, setTab] = useState<Tab>("logs");
  const [levelFilter, setLevelFilter] =
    useState<(typeof LEVEL_FILTERS)[number]>("all");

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

  const isFetching = tab === "logs" ? logsQuery.isFetching : llmQuery.isFetching;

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
  }, [open, setOpen]);

  const activeRefetch = tab === "logs" ? logsQuery.refetch : llmQuery.refetch;

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] animate-in fade-in-0"
        onClick={() => setOpen(false)}
      />
      {/* Drawer - slides in from left */}
      <div className="fixed bottom-0 left-0 top-0 z-50 flex w-[600px] max-w-[92vw] flex-col border-r bg-card shadow-2xl animate-slide-in-from-left">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary">
              {tab === "logs" ? (
                <ScrollText className="h-4 w-4" />
              ) : (
                <Activity className="h-4 w-4" />
              )}
            </div>
            <h2 className="text-sm font-semibold">
              {tab === "logs" ? "服务运行日志" : "模型调用监控"}
            </h2>
            {isFetching && (
              <RefreshCw className="h-3 w-3 animate-spin text-muted-foreground" />
            )}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>关闭</TooltipContent>
          </Tooltip>
        </div>
        <Separator />

        {/* Toolbar: tab switcher + (logs only) level filters */}
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
          <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
            {(
              [
                { key: "logs", label: "运行日志" },
                { key: "llm", label: "模型调用" },
              ] as { key: Tab; label: string }[]
            ).map((t) => (
              <Button
                key={t.key}
                variant="ghost"
                size="sm"
                className={cn(
                  "h-7 rounded-md px-3",
                  tab === t.key
                    ? "bg-card text-foreground shadow-sm hover:bg-card"
                    : "text-muted-foreground hover:text-foreground"
                )}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </Button>
            ))}
          </div>

          {tab === "logs" && (
            <div className="ml-auto flex items-center gap-1">
              {LEVEL_FILTERS.map((lvl) => (
                <Button
                  key={lvl}
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "h-6 rounded-full px-2.5 text-[11px]",
                    levelFilter === lvl
                      ? "bg-primary text-primary-foreground hover:bg-primary/90"
                      : "text-muted-foreground"
                  )}
                  onClick={() => setLevelFilter(lvl)}
                >
                  {lvl === "all" ? "全部" : lvl}
                </Button>
              ))}
            </div>
          )}
        </div>
        <Separator />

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
        <Separator />
        <div className="flex items-center justify-between px-4 py-2 text-[11px] text-muted-foreground">
          <span>
            {tab === "logs"
              ? `共 ${logs.length} 条（最近 300 条内）`
              : `共 ${llmCalls.length} 次调用（最近 100 次内）`}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-[11px] text-muted-foreground"
            onClick={() => activeRefetch()}
          >
            <RefreshCw className="h-3 w-3" />
            刷新
          </Button>
        </div>
      </div>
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
    <div className="flex-1 space-y-2 overflow-y-auto bg-muted/30 p-3">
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
            className="min-w-0 rounded-lg border bg-card px-3 py-2 shadow-sm transition-colors hover:border-primary/30"
          >
            {/* Meta row: level + module ... time */}
            <div className="flex min-w-0 items-center gap-2">
              <Badge
                variant="outline"
                className={cn(
                  "shrink-0 px-1.5 text-[10px] uppercase leading-none",
                  LEVEL_STYLES[entry.level] ??
                    "text-muted-foreground bg-muted border-transparent"
                )}
              >
                {entry.level}
              </Badge>
              {entry.module && (
                <span className="min-w-0 truncate text-[11px] font-medium text-purple-600">
                  {entry.module}
                </span>
              )}
              <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                {formatTime(entry.time)}
              </span>
            </div>

            {/* Message */}
            {entry.msg && (
              <p className="mt-1.5 min-w-0 break-words text-xs text-foreground">
                {entry.msg}
              </p>
            )}

            {/* Structured data - pretty printed */}
            {entry.data && Object.keys(entry.data).length > 0 && (
              <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-muted/60 px-2 py-1.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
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
        <div className="grid grid-cols-2 gap-2 border-b bg-card/60 p-3 sm:grid-cols-4">
          <StatCard
            icon={<Activity className="h-3.5 w-3.5" />}
            label="调用次数"
            value={String(stats.totalCalls)}
            hint={stats.errorCalls > 0 ? `${stats.errorCalls} 次失败` : "全部成功"}
          />
          <StatCard
            icon={<Hash className="h-3.5 w-3.5" />}
            label="总 Tokens"
            value={stats.totalTokens.toLocaleString()}
          />
          <StatCard
            icon={<Coins className="h-3.5 w-3.5" />}
            label="预估成本"
            value={formatCost(stats.totalCostUsd)}
          />
          <StatCard
            icon={<Clock className="h-3.5 w-3.5" />}
            label="平均耗时"
            value={formatLatency(stats.avgLatencyMs)}
          />
        </div>
      )}

      <div className="space-y-2 p-3">
        {isLoading ? (
          <Loading />
        ) : isError ? (
          <ErrorState error={error} onRetry={onRetry} label="调用记录加载失败" />
        ) : calls.length === 0 ? (
          <Empty text="暂无模型调用记录，发起一次对话后即可查看" />
        ) : (
          calls.map((call) => (
            <LlmCallCard key={call.id} call={call} />
          ))
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* LLM Call Card with expandable prompt detail                          */
/* ------------------------------------------------------------------ */

function LlmCallCard({ call }: { call: LlmCall }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetail = call.promptText || call.completionText;

  // Estimate token distribution for the prompt
  const promptTokenBreakdown = useMemo(() => {
    if (!call.promptText) return null;
    const lines = call.promptText.split("\n");
    let systemChars = 0;
    let contextChars = 0;
    let historyChars = 0;
    let userChars = 0;
    let section: "system" | "context" | "history" | "user" = "system";

    for (const line of lines) {
      if (line.includes("你是一个知识库问答助手") || line.includes("你是检索查询改写助手")) {
        section = "system";
      } else if (line.startsWith("上下文：") || line.match(/^\[\d+\] 来源:/)) {
        section = "context";
      } else if (line.match(/^(用户|助手):/)) {
        section = "history";
      } else if (line.match(/^(用户最新问题|改写后的独立问题)/)) {
        section = "user";
      }
      const len = line.length;
      if (section === "system") systemChars += len;
      else if (section === "context") contextChars += len;
      else if (section === "history") historyChars += len;
      else userChars += len;
    }

    const total = systemChars + contextChars + historyChars + userChars || 1;
    return {
      system: { chars: systemChars, pct: Math.round((systemChars / total) * 100) },
      context: { chars: contextChars, pct: Math.round((contextChars / total) * 100) },
      history: { chars: historyChars, pct: Math.round((historyChars / total) * 100) },
      user: { chars: userChars, pct: Math.round((userChars / total) * 100) },
    };
  }, [call.promptText]);

  return (
    <div className="min-w-0 rounded-lg border bg-card px-3 py-2 shadow-sm transition-colors hover:border-primary/30">
      {/* Meta row: operation + provider/model ... time */}
      <div
        className={cn("flex min-w-0 items-center gap-2", hasDetail && "cursor-pointer")}
        onClick={() => hasDetail && setExpanded(!expanded)}
      >
        {hasDetail && (
          expanded
            ? <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
            : <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
        )}
        <Badge
          variant="outline"
          className={cn(
            "shrink-0 px-1.5 text-[10px] leading-none",
            OPERATION_STYLES[call.operation] ??
              "text-muted-foreground bg-muted border-transparent"
          )}
        >
          {OPERATION_LABELS[call.operation] ?? call.operation}
        </Badge>
        <span className="flex min-w-0 items-center gap-1 truncate text-[11px] text-muted-foreground">
          <Cpu className="h-3 w-3 shrink-0" />
          {call.provider} · {call.model}
        </span>
        {call.status === "error" && (
          <Badge
            variant="outline"
            className="shrink-0 border-red-500/20 bg-red-500/10 px-1.5 text-[10px] leading-none text-red-600"
          >
            失败
          </Badge>
        )}
        <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
          {formatTime(call.ts)}
        </span>
      </div>

      {/* Metrics row */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          {formatLatency(call.latencyMs)}
        </span>
        <span className="inline-flex items-center gap-1">
          <Hash className="h-3 w-3" />
          {call.totalTokens.toLocaleString()} tok
          <span className="text-muted-foreground/60">
            ({call.promptTokens}↑ / {call.completionTokens}↓)
          </span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Coins className="h-3 w-3" />
          {formatCost(call.estimatedCostUsd)}
        </span>
      </div>

      {/* Error detail */}
      {call.status === "error" && call.error && (
        <p className="mt-1.5 min-w-0 break-words text-[11px] text-destructive">
          {call.error}
        </p>
      )}

      {/* Meta (e.g. retrieval diagnostics) */}
      {call.meta && Object.keys(call.meta).length > 0 && !expanded && (
        <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-muted/60 px-2 py-1 font-mono text-[10px] leading-relaxed text-muted-foreground">
          {JSON.stringify(call.meta, null, 2)}
        </pre>
      )}

      {/* Expanded prompt detail */}
      {expanded && (
        <div className="mt-3 space-y-3 border-t pt-3">
          {/* Token distribution bar */}
          {promptTokenBreakdown && (
            <div>
              <div className="mb-1.5 flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                <FileText className="h-3 w-3" />
                Token 预算分布
              </div>
              <div className="flex h-3 overflow-hidden rounded-full">
                {promptTokenBreakdown.system.pct > 0 && (
                  <div
                    className="bg-violet-400 transition-all"
                    style={{ width: `${promptTokenBreakdown.system.pct}%` }}
                    title={`System: ${promptTokenBreakdown.system.pct}%`}
                  />
                )}
                {promptTokenBreakdown.context.pct > 0 && (
                  <div
                    className="bg-emerald-400 transition-all"
                    style={{ width: `${promptTokenBreakdown.context.pct}%` }}
                    title={`Context: ${promptTokenBreakdown.context.pct}%`}
                  />
                )}
                {promptTokenBreakdown.history.pct > 0 && (
                  <div
                    className="bg-sky-400 transition-all"
                    style={{ width: `${promptTokenBreakdown.history.pct}%` }}
                    title={`History: ${promptTokenBreakdown.history.pct}%`}
                  />
                )}
                {promptTokenBreakdown.user.pct > 0 && (
                  <div
                    className="bg-amber-400 transition-all"
                    style={{ width: `${promptTokenBreakdown.user.pct}%` }}
                    title={`User: ${promptTokenBreakdown.user.pct}%`}
                  />
                )}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px]">
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-violet-400" />
                  System {promptTokenBreakdown.system.pct}%
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  Context {promptTokenBreakdown.context.pct}%
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-sky-400" />
                  History {promptTokenBreakdown.history.pct}%
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  User {promptTokenBreakdown.user.pct}%
                </span>
              </div>
            </div>
          )}

          {/* Prompt text */}
          {call.promptText && (
            <div>
              <div className="mb-1 text-[10px] font-medium text-muted-foreground">
                Prompt ({call.promptText.length} chars)
              </div>
              <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all rounded-md bg-muted/60 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-foreground/80">
                {call.promptText}
              </pre>
            </div>
          )}

          {/* Completion text */}
          {call.completionText && (
            <div>
              <div className="mb-1 flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                <MessageSquare className="h-3 w-3" />
                Completion ({call.completionText.length} chars)
              </div>
              <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap break-all rounded-md bg-emerald-500/5 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-foreground/80">
                {call.completionText}
              </pre>
            </div>
          )}

          {/* Meta expanded */}
          {call.meta && Object.keys(call.meta).length > 0 && (
            <div>
              <div className="mb-1 text-[10px] font-medium text-muted-foreground">Meta</div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-muted/60 px-2 py-1 font-mono text-[10px] leading-relaxed text-muted-foreground">
                {JSON.stringify(call.meta, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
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
    <div className="min-w-0 rounded-lg border bg-card px-2.5 py-2 shadow-sm">
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 truncate text-sm font-semibold tabular-nums">
        {value}
      </div>
      {hint && <div className="truncate text-[10px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-8">
      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="px-6 py-8 text-center text-sm text-muted-foreground">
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
      <AlertCircle className="h-5 w-5 text-destructive" />
      <p className="text-sm font-medium text-destructive">{label}</p>
      <p className="max-w-[80%] break-words text-xs text-muted-foreground">
        {error instanceof Error ? error.message : String(error)}
      </p>
      <Button variant="outline" size="sm" className="mt-1 gap-1" onClick={onRetry}>
        <RefreshCw className="h-3 w-3" />
        重试
      </Button>
    </div>
  );
}
