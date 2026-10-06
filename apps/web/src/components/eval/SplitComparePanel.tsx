"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  apiClient,
  type ChunkCompareResult,
  type StrategyAnalysis,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Loader2,
  FileText,
  GitCompare,
  BarChart3,
  TrendingDown,
  Layers,
  Hash,
  ArrowRight,
  AlertCircle,
} from "lucide-react";
import type { Document } from "@doc-pilot/shared";

interface SplitComparePanelProps {
  knowledgeBaseId: string;
}

/**
 * 切分策略 A/B 对比面板
 *
 * 选择一篇文档，对比递归字符切分 vs 语义切分的效果：
 * - chunk 数量、大小分布
 * - 语义相似度热力图
 * - 详细指标对比表
 */
export function SplitComparePanel({ knowledgeBaseId }: SplitComparePanelProps) {
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  // 获取当前知识库的文档
  const docsQuery = useQuery({
    queryKey: ["documents", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getDocuments(knowledgeBaseId);
      return res.data as Document[];
    },
  });

  const documents = docsQuery.data ?? [];
  const readyDocs = documents.filter((d) => d.status === "ready");

  // 执行 A/B 对比
  const compareQuery = useQuery({
    queryKey: ["chunk-compare", selectedDocId],
    queryFn: async () => {
      const res = await apiClient.compareChunkStrategies(selectedDocId!);
      return res.data as ChunkCompareResult;
    },
    enabled: !!selectedDocId,
  });

  return (
    <div className="flex h-full flex-col">
      {/* 文档选择器 */}
      <div className="border-b bg-card px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">选择文档:</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {docsQuery.isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : readyDocs.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                当前知识库暂无已处理完成的文档
              </span>
            ) : (
              readyDocs.map((doc) => (
                <Button
                  key={doc.id}
                  variant={selectedDocId === doc.id ? "default" : "outline"}
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => setSelectedDocId(doc.id)}
                >
                  <FileText className="h-3 w-3" />
                  {doc.filename}
                </Button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-y-auto bg-muted/20 p-6">
        {!selectedDocId ? (
          <EmptyCompare />
        ) : compareQuery.isLoading ? (
          <div className="flex flex-col items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <p className="mt-3 text-sm text-muted-foreground">
              正在执行语义分析，计算句子 embedding 相似度...
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              语义切分需要调用 embedding API，可能需要 10-30 秒
            </p>
          </div>
        ) : compareQuery.isError ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <AlertCircle className="h-5 w-5 text-destructive" />
            <p className="text-sm text-destructive">对比分析失败</p>
            <p className="text-xs text-muted-foreground">
              {compareQuery.error instanceof Error
                ? compareQuery.error.message
                : ""}
            </p>
          </div>
        ) : compareQuery.data ? (
          <CompareResult data={compareQuery.data} />
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 对比结果展示                                                       */
/* ------------------------------------------------------------------ */

function CompareResult({ data }: { data: ChunkCompareResult }) {
  const [recursive, semantic] = data.strategies;

  return (
    <div className="space-y-6">
      {/* 文档概览 */}
      <div className="rounded-xl border bg-card p-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <FileText className="h-4 w-4" />
          {data.filename}
        </div>
        <div className="mt-2 flex gap-4 text-xs text-muted-foreground">
          <span>总字符: {data.totalChars.toLocaleString()}</span>
          <span>句子数: {data.totalSentences}</span>
        </div>
      </div>

      {/* 核心指标对比 */}
      <div className="grid grid-cols-2 gap-4">
        <StrategyCard analysis={recursive} color="blue" />
        <StrategyCard analysis={semantic} color="purple" />
      </div>

      {/* 长度分布对比 */}
      <div className="rounded-xl border bg-card p-4">
        <h3 className="mb-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          长度分布对比
        </h3>
        <div className="grid grid-cols-2 gap-6">
          <DistributionChart
            analysis={recursive}
            label="递归字符切分"
            color="blue"
          />
          <DistributionChart
            analysis={semantic}
            label="语义切分"
            color="purple"
          />
        </div>
      </div>

      {/* 语义相似度图 */}
      {data.semanticDetail && data.semanticDetail.similarities.length > 0 && (
        <SimilarityChart detail={data.semanticDetail} />
      )}

      {/* 详细对比表 */}
      <DetailedComparison strategies={data.strategies} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 策略卡片                                                           */
/* ------------------------------------------------------------------ */

function StrategyCard({
  analysis,
  color,
}: {
  analysis: StrategyAnalysis;
  color: "blue" | "purple";
}) {
  const isSemantic = analysis.strategy === "semantic";
  const colorClasses = {
    blue: "from-blue-500/10 to-blue-500/5 border-blue-200 dark:border-blue-900",
    purple:
      "from-purple-500/10 to-purple-500/5 border-purple-200 dark:border-purple-900",
  };

  return (
    <div
      className={cn(
        "rounded-xl border bg-gradient-to-br p-4",
        colorClasses[color]
      )}
    >
      <div className="flex items-center gap-2">
        <Layers className="h-4 w-4" />
        <h3 className="text-sm font-bold">
          {isSemantic ? "语义切分" : "递归字符切分"}
        </h3>
        <Badge variant="outline" className="ml-auto text-[10px]">
          {analysis.strategy}
        </Badge>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <Metric
          label="Chunk 数"
          value={String(analysis.chunkCount)}
          icon={<Hash className="h-3 w-3" />}
        />
        <Metric
          label="平均大小"
          value={`${analysis.avgChunkSize} 字`}
          icon={<BarChart3 className="h-3 w-3" />}
        />
        <Metric
          label="最小"
          value={`${analysis.minChunkSize} 字`}
        />
        <Metric
          label="最大"
          value={`${analysis.maxChunkSize} 字`}
        />
        {isSemantic && analysis.avgSimilarity != null && (
          <>
            <Metric
              label="平均相似度"
              value={(analysis.avgSimilarity * 100).toFixed(1) + "%"}
              icon={<TrendingDown className="h-3 w-3" />}
              highlight
            />
            <Metric
              label="最低相似度"
              value={(analysis.minSimilarity! * 100).toFixed(1) + "%"}
            />
          </>
        )}
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  icon,
  highlight,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <div className="rounded-lg bg-background/50 px-2.5 py-2">
      <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div
        className={cn(
          "mt-0.5 text-sm font-semibold tabular-nums",
          highlight && "text-purple-600 dark:text-purple-400"
        )}
      >
        {value}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 分布图                                                             */
/* ------------------------------------------------------------------ */

function DistributionChart({
  analysis,
  label,
  color,
}: {
  analysis: StrategyAnalysis;
  label: string;
  color: "blue" | "purple";
}) {
  const maxCount = Math.max(...analysis.distribution.map((d) => d.count), 1);
  const barColor =
    color === "blue" ? "bg-blue-500/60" : "bg-purple-500/60";

  return (
    <div>
      <p className="mb-2 text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex items-end gap-1" style={{ height: "60px" }}>
        {analysis.distribution.map((bucket) => (
          <div
            key={bucket.range}
            className="flex flex-1 flex-col items-center gap-0.5"
          >
            <span className="text-[8px] tabular-nums text-muted-foreground">
              {bucket.count > 0 ? bucket.count : ""}
            </span>
            <div
              className={cn(
                "w-full rounded-t transition-all",
                bucket.count > 0 ? barColor : "bg-muted"
              )}
              style={{
                height: `${Math.max(
                  (bucket.count / maxCount) * 40,
                  2
                )}px`,
              }}
            />
            <span className="rotate-45 origin-left text-[7px] text-muted-foreground whitespace-nowrap">
              {bucket.range}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 语义相似度图                                                       */
/* ------------------------------------------------------------------ */

function SimilarityChart({
  detail,
}: {
  detail: { sentences: string[]; similarities: number[]; splitPoints: number[] };
}) {
  const { similarities, splitPoints } = detail;
  const maxSim = 1;
  const threshold = 0.5;

  return (
    <div className="rounded-xl border bg-card p-4">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        句子间语义相似度
      </h3>
      <p className="mb-3 text-[10px] text-muted-foreground">
        红色虚线为切分阈值（0.5），低于此值处会被切分为不同 chunk
      </p>

      <div className="relative" style={{ height: "100px" }}>
        {/* 阈值线 */}
        <div
          className="absolute left-0 right-0 border-t border-dashed border-red-400"
          style={{ bottom: `${threshold * 100}%` }}
        >
          <span className="absolute -top-3 right-0 text-[9px] text-red-400">
            阈值 0.5
          </span>
        </div>

        {/* 相似度柱状图 */}
        <div className="flex h-full items-end gap-px">
          {similarities.map((sim, i) => {
            const isSplitPoint = splitPoints.includes(i + 1);
            return (
              <div
                key={i}
                className={cn(
                  "flex-1 rounded-t transition-all",
                  sim < threshold
                    ? "bg-red-400/70"
                    : "bg-emerald-400/50"
                )}
                style={{ height: `${(sim / maxSim) * 100}%` }}
                title={`句 ${i + 1} → ${i + 2}: 相似度 ${(sim * 100).toFixed(1)}%${
                  isSplitPoint ? " [切分点]" : ""
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-4 text-[10px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded bg-emerald-400/50" />
          高相似度（同主题）
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded bg-red-400/70" />
          低相似度（切分点）
        </span>
        <span className="ml-auto">
          {similarities.length} 对相邻句
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 详细对比表                                                         */
/* ------------------------------------------------------------------ */

function DetailedComparison({
  strategies,
}: {
  strategies: [StrategyAnalysis, StrategyAnalysis];
}) {
  const [recursive, semantic] = strategies;

  const rows = [
    {
      label: "Chunk 数量",
      recursive: recursive.chunkCount,
      semantic: semantic.chunkCount,
      format: (v: number) => String(v),
      better: "fewer" as const,
    },
    {
      label: "平均 Chunk 大小",
      recursive: recursive.avgChunkSize,
      semantic: semantic.avgChunkSize,
      format: (v: number) => `${v} 字`,
      better: "closer-to-500" as const,
    },
    {
      label: "大小标准差",
      recursive: Math.round(calcStdDev(recursive.chunkSizes)),
      semantic: Math.round(calcStdDev(semantic.chunkSizes)),
      format: (v: number) => `${v} 字`,
      better: "smaller" as const,
    },
    {
      label: "最小 Chunk",
      recursive: recursive.minChunkSize,
      semantic: semantic.minChunkSize,
      format: (v: number) => `${v} 字`,
      better: "larger" as const,
    },
    {
      label: "最大 Chunk",
      recursive: recursive.maxChunkSize,
      semantic: semantic.maxChunkSize,
      format: (v: number) => `${v} 字`,
      better: "smaller" as const,
    },
  ];

  function getWinner(
    rVal: number,
    sVal: number,
    better: string
  ): "recursive" | "semantic" | "tie" {
    if (rVal === sVal) return "tie";
    switch (better) {
      case "fewer":
        return rVal < sVal ? "recursive" : "semantic";
      case "smaller":
        return rVal < sVal ? "recursive" : "semantic";
      case "larger":
        return rVal > sVal ? "recursive" : "semantic";
      case "closer-to-500":
        return Math.abs(rVal - 500) < Math.abs(sVal - 500)
          ? "recursive"
          : "semantic";
      default:
        return "tie";
    }
  }

  return (
    <div className="rounded-xl border bg-card">
      <div className="px-4 py-3">
        <h3 className="text-sm font-semibold">详细指标对比</h3>
      </div>
      <Separator />
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b bg-muted/30">
              <th className="px-4 py-2 text-left font-medium text-muted-foreground">
                指标
              </th>
              <th className="px-4 py-2 text-right font-medium text-blue-600 dark:text-blue-400">
                递归字符切分
              </th>
              <th className="px-4 py-2 text-right font-medium text-purple-600 dark:text-purple-400">
                语义切分
              </th>
              <th className="px-4 py-2 text-center font-medium text-muted-foreground">
                优势方
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const winner = getWinner(
                row.recursive,
                row.semantic,
                row.better
              );
              return (
                <tr key={row.label} className="border-b last:border-0">
                  <td className="px-4 py-2 font-medium">{row.label}</td>
                  <td
                    className={cn(
                      "px-4 py-2 text-right tabular-nums",
                      winner === "recursive" &&
                        "font-semibold text-blue-600 dark:text-blue-400"
                    )}
                  >
                    {row.format(row.recursive)}
                  </td>
                  <td
                    className={cn(
                      "px-4 py-2 text-right tabular-nums",
                      winner === "semantic" &&
                        "font-semibold text-purple-600 dark:text-purple-400"
                    )}
                  >
                    {row.format(row.semantic)}
                  </td>
                  <td className="px-4 py-2 text-center">
                    {winner === "tie" ? (
                      <span className="text-muted-foreground">持平</span>
                    ) : winner === "recursive" ? (
                      <Badge
                        variant="outline"
                        className="text-[10px] text-blue-600 border-blue-300"
                      >
                        递归
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[10px] text-purple-600 border-purple-300"
                      >
                        语义
                      </Badge>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="border-t bg-muted/20 px-4 py-3">
        <p className="text-[10px] text-muted-foreground">
          💡 <strong>递归字符切分</strong>速度快、支持表格保护；
          <strong>语义切分</strong>
          确保每个 chunk 内主题一致，但需要额外调用 embedding API，耗时较长。
          建议对多主题长文档使用语义切分，对含表格的结构化文档使用递归切分。
        </p>
      </div>
    </div>
  );
}

function calcStdDev(arr: number[]): number {
  if (arr.length === 0) return 0;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance =
    arr.reduce((sum, val) => sum + (val - mean) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

/* ------------------------------------------------------------------ */
/* 空状态                                                             */
/* ------------------------------------------------------------------ */

function EmptyCompare() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
        <GitCompare className="h-6 w-6" />
      </div>
      <h3 className="mt-4 text-base font-semibold">切分策略 A/B 对比</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        选择一个文档，对比「递归字符切分」与「语义切分」两种策略的效果差异。
        语义切分会分析句子间的 embedding 相似度，在主题突变处切分。
      </p>
      <div className="mt-6 flex items-center gap-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2">
          <Layers className="h-3.5 w-3.5 text-blue-500" />
          递归切分
        </div>
        <ArrowRight className="h-3.5 w-3.5" />
        <div className="flex items-center gap-1.5 rounded-lg border bg-card px-3 py-2">
          <Layers className="h-3.5 w-3.5 text-purple-500" />
          语义切分
        </div>
      </div>
    </div>
  );
}
