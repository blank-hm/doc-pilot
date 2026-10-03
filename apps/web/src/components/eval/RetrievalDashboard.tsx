"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  apiClient,
  type EvalChunkResult,
  type EvalRetrievalResponse,
  type EvalStrategyResult,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Search,
  Loader2,
  FileText,
  BarChart3,
  Zap,
  Layers,
  ArrowUpDown,
  Info,
  Clock,
  Hash,
} from "lucide-react";

interface RetrievalDashboardProps {
  knowledgeBaseId: string;
}

type StrategyTab = "compare" | "hybrid" | "vector" | "keyword";

const STRATEGY_TABS: { key: StrategyTab; label: string; icon: React.ReactNode }[] = [
  { key: "compare", label: "对比模式", icon: <ArrowUpDown className="h-3.5 w-3.5" /> },
  { key: "hybrid", label: "Hybrid", icon: <Zap className="h-3.5 w-3.5" /> },
  { key: "vector", label: "向量", icon: <Layers className="h-3.5 w-3.5" /> },
  { key: "keyword", label: "关键词", icon: <Hash className="h-3.5 w-3.5" /> },
];

export function RetrievalDashboard({ knowledgeBaseId }: RetrievalDashboardProps) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [topK, setTopK] = useState(5);
  const [strategy, setStrategy] = useState<StrategyTab>("compare");

  const evalQuery = useQuery({
    queryKey: ["eval-retrieval", submittedQuery, knowledgeBaseId, topK, strategy],
    queryFn: async () => {
      const res = await apiClient.evalRetrieval({
        query: submittedQuery,
        knowledgeBaseId,
        topK,
        strategy,
      });
      return res.data as EvalRetrievalResponse;
    },
    enabled: !!submittedQuery && !!knowledgeBaseId,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setSubmittedQuery(query.trim());
    }
  };

  const data = evalQuery.data;

  return (
    <div className="flex h-full flex-col">
      {/* Search bar */}
      <div className="border-b bg-card px-6 py-4">
        <form onSubmit={handleSubmit} className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入检索查询，评估 RAG 检索质量..."
              className="pl-9"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground">Top-K:</label>
            <Input
              type="number"
              min={1}
              max={20}
              value={topK}
              onChange={(e) => setTopK(Math.max(1, Math.min(20, Number(e.target.value))))}
              className="h-9 w-16 text-center"
            />
          </div>
          <Button type="submit" disabled={!query.trim() || evalQuery.isFetching}>
            {evalQuery.isFetching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            评估
          </Button>
        </form>

        {/* Strategy tabs */}
        <div className="mt-3 flex items-center gap-1">
          {STRATEGY_TABS.map((tab) => (
            <Button
              key={tab.key}
              variant="ghost"
              size="sm"
              className={cn(
                "h-7 gap-1.5 rounded-full px-3 text-xs",
                strategy === tab.key
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => {
                setStrategy(tab.key);
                if (submittedQuery) {
                  // Re-trigger query with new strategy
                  evalQuery.refetch();
                }
              }}
            >
              {tab.icon}
              {tab.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Results area */}
      <div className="flex-1 overflow-y-auto bg-muted/20 p-6">
        {!submittedQuery ? (
          <EmptyEval />
        ) : evalQuery.isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="ml-2 text-sm text-muted-foreground">正在执行检索评估...</span>
          </div>
        ) : evalQuery.isError ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <p className="text-sm text-destructive">检索评估失败</p>
            <p className="text-xs text-muted-foreground">
              {evalQuery.error instanceof Error ? evalQuery.error.message : String(evalQuery.error)}
            </p>
          </div>
        ) : data ? (
          <div className="space-y-6">
            {/* Stats overview */}
            <EvalStats data={data} />

            {/* Tokenized terms */}
            <div className="rounded-xl border bg-card p-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                分词结果 ({data.termsCount} terms)
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {data.terms.map((term) => (
                  <Badge key={term} variant="secondary" className="font-mono text-[11px]">
                    {term}
                  </Badge>
                ))}
              </div>
            </div>

            {/* Strategy comparison or single strategy results */}
            {data.strategies ? (
              <CompareView strategies={data.strategies} />
            ) : data.chunks ? (
              <ChunkList chunks={data.chunks} title={`${strategy} 检索结果`} />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Stats overview                                                      */
/* ------------------------------------------------------------------ */

function EvalStats({ data }: { data: EvalRetrievalResponse }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <MiniStat icon={<Clock className="h-3.5 w-3.5" />} label="检索耗时" value={`${data.latencyMs}ms`} />
      <MiniStat icon={<Layers className="h-3.5 w-3.5" />} label="向量候选" value={String(data.stats.vectorCandidates)} />
      <MiniStat icon={<Hash className="h-3.5 w-3.5" />} label="关键词候选" value={String(data.stats.keywordCandidates)} />
      <MiniStat icon={<BarChart3 className="h-3.5 w-3.5" />} label="合并候选" value={String(data.stats.totalCandidates)} />
      <MiniStat icon={<ArrowUpDown className="h-3.5 w-3.5" />} label="重叠命中" value={String(data.stats.overlapCount)} />
      <MiniStat icon={<Info className="h-3.5 w-3.5" />} label="RRF K" value={String(data.config.rrfK)} />
    </div>
  );
}

function MiniStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums">{value}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Compare view: side-by-side strategy results                         */
/* ------------------------------------------------------------------ */

function CompareView({ strategies }: { strategies: EvalStrategyResult[] }) {
  const strategyLabels: Record<string, string> = {
    vector: "向量检索",
    keyword: "关键词检索",
    hybrid: "Hybrid (RRF + 重排)",
  };

  return (
    <div className="space-y-6">
      {strategies.map((s) => (
        <ChunkList
          key={s.strategy}
          chunks={s.chunks}
          title={strategyLabels[s.strategy] || s.strategy}
          subtitle={`${s.totalCandidates} 个候选中取 Top ${s.chunks.length}`}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Chunk result list                                                    */
/* ------------------------------------------------------------------ */

function ChunkList({
  chunks,
  title,
  subtitle,
}: {
  chunks: EvalChunkResult[];
  title: string;
  subtitle?: string;
}) {
  if (chunks.length === 0) {
    return (
      <div className="rounded-xl border bg-card p-6 text-center">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-1 text-xs text-muted-foreground">无检索结果</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center justify-between px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      <Separator />
      <div className="divide-y">
        {chunks.map((chunk) => (
          <ChunkCard key={chunk.chunkId} chunk={chunk} />
        ))}
      </div>
    </div>
  );
}

function ChunkCard({ chunk }: { chunk: EvalChunkResult }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="px-4 py-3 transition-colors hover:bg-muted/30">
      {/* Header row */}
      <div className="flex items-start gap-3">
        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-bold text-primary">
          #{chunk.finalRank + 1}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="shrink-0 gap-1 text-[11px]">
              <FileText className="h-3 w-3" />
              {chunk.documentName}
            </Badge>
            <span className="text-[11px] text-muted-foreground">
              分片 #{chunk.chunkIndex}
            </span>
          </div>

          {/* Content preview */}
          <p
            className={cn(
              "mt-1.5 cursor-pointer text-xs leading-relaxed text-foreground/80",
              !expanded && "line-clamp-2"
            )}
            onClick={() => setExpanded(!expanded)}
          >
            {chunk.content}
          </p>
          {!expanded && chunk.content.length > 100 && (
            <button
              className="mt-0.5 text-[11px] text-primary hover:underline"
              onClick={() => setExpanded(true)}
            >
              展开全部
            </button>
          )}
        </div>
      </div>

      {/* Score bars */}
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
        <ScoreBar
          label="向量得分"
          value={chunk.vectorScore}
          max={1}
          color="bg-violet-500"
          rank={chunk.vectorRank}
        />
        <ScoreBar
          label="关键词匹配"
          value={chunk.keywordMatches}
          max={10}
          color="bg-sky-500"
          rank={chunk.keywordRank}
          displayValue={`${chunk.keywordMatches} 词`}
        />
        <ScoreBar
          label="覆盖率"
          value={chunk.coverage}
          max={1}
          color="bg-emerald-500"
          displayValue={`${(chunk.coverage * 100).toFixed(0)}%`}
        />
        <ScoreBar
          label="最终得分"
          value={chunk.finalScore}
          max={0.05}
          color="bg-amber-500"
          displayValue={chunk.finalScore.toFixed(4)}
        />
      </div>
    </div>
  );
}

function ScoreBar({
  label,
  value,
  max,
  color,
  rank,
  displayValue,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  rank?: number | null;
  displayValue?: string;
}) {
  const pct = Math.min((value / max) * 100, 100);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="min-w-0">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground">{label}</span>
            <span className="font-mono tabular-nums text-foreground/70">
              {displayValue ?? value.toFixed(3)}
              {rank != null && (
                <span className="ml-1 text-muted-foreground">R{rank + 1}</span>
              )}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-all", color)}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-[11px]">
        {label}: {value.toFixed(4)} / {max}
        {rank != null && ` (排名 #${rank + 1})`}
      </TooltipContent>
    </Tooltip>
  );
}

/* ------------------------------------------------------------------ */
/* Empty state                                                          */
/* ------------------------------------------------------------------ */

function EmptyEval() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
        <BarChart3 className="h-6 w-6" />
      </div>
      <h3 className="mt-4 text-base font-semibold">检索质量评审</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        输入查询语句，系统将展示向量检索、关键词检索和 Hybrid 融合三种策略的完整诊断数据，
        包括各维度得分、排名变化和 RRF 融合效果。
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {["这份文档的核心观点是什么？", "技术架构设计方案", "如何优化检索质量？"].map((s) => (
          <Badge key={s} variant="outline" className="cursor-default text-xs font-normal text-muted-foreground">
            {s}
          </Badge>
        ))}
      </div>
    </div>
  );
}
