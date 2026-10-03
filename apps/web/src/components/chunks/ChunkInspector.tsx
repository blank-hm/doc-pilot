"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  apiClient,
  type ChunkDetail,
  type ChunkStats,
  type DocumentChunksResponse,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Loader2,
  FileText,
  Layers,
  Hash,
  BarChart3,
  CheckCircle2,
  XCircle,
  ChevronDown,
  ChevronRight,
  Database,
} from "lucide-react";
import type { Document } from "@doc-pilot/shared";

interface ChunkInspectorProps {
  knowledgeBaseId: string;
}

export function ChunkInspector({ knowledgeBaseId }: ChunkInspectorProps) {
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  // Fetch documents for the current knowledge base
  const docsQuery = useQuery({
    queryKey: ["documents", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getDocuments(knowledgeBaseId);
      return res.data as Document[];
    },
  });

  const documents = docsQuery.data ?? [];
  const readyDocs = documents.filter((d) => d.status === "ready");

  // Fetch chunks for the selected document
  const chunksQuery = useQuery({
    queryKey: ["document-chunks", selectedDocId],
    queryFn: async () => {
      const res = await apiClient.getDocumentChunks(selectedDocId!);
      return res.data as DocumentChunksResponse;
    },
    enabled: !!selectedDocId,
  });

  const chunkData = chunksQuery.data;

  return (
    <div className="flex h-full flex-col">
      {/* Document selector */}
      <div className="border-b bg-card px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-muted-foreground" />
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
                  <Badge variant="secondary" className="ml-1 px-1 py-0 text-[10px]">
                    {doc.chunkCount}
                  </Badge>
                </Button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto bg-muted/20 p-6">
        {!selectedDocId ? (
          <EmptyChunks />
        ) : chunksQuery.isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="ml-2 text-sm text-muted-foreground">加载分块数据...</span>
          </div>
        ) : chunksQuery.isError ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <p className="text-sm text-destructive">加载失败</p>
            <p className="text-xs text-muted-foreground">
              {chunksQuery.error instanceof Error ? chunksQuery.error.message : ""}
            </p>
          </div>
        ) : chunkData ? (
          <div className="space-y-6">
            {/* Stats overview */}
            <StatsGrid stats={chunkData.stats} />

            {/* Length distribution */}
            <DistributionChart distribution={chunkData.stats.distribution} />

            {/* Chunk list */}
            <ChunkList chunks={chunkData.chunks} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Stats grid                                                           */
/* ------------------------------------------------------------------ */

function StatsGrid({ stats }: { stats: ChunkStats }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <StatCard
        icon={<Layers className="h-3.5 w-3.5" />}
        label="总分片数"
        value={String(stats.totalChunks)}
      />
      <StatCard
        icon={<Hash className="h-3.5 w-3.5" />}
        label="平均 Token"
        value={String(stats.avgTokens)}
        hint={`总计 ${stats.totalTokens.toLocaleString()}`}
      />
      <StatCard
        icon={<BarChart3 className="h-3.5 w-3.5" />}
        label="平均字符数"
        value={String(stats.avgChars)}
        hint={`${stats.minChars} ~ ${stats.maxChars}`}
      />
      <StatCard
        icon={<CheckCircle2 className="h-3.5 w-3.5" />}
        label="向量化覆盖"
        value={`${(stats.embeddingCoverage * 100).toFixed(0)}%`}
        hint={`${stats.embeddedCount}/${stats.totalChunks}`}
        positive={stats.embeddingCoverage === 1}
      />
      <StatCard
        icon={<FileText className="h-3.5 w-3.5" />}
        label="总字符数"
        value={stats.totalChars.toLocaleString()}
      />
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  hint,
  positive,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  positive?: boolean;
}) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div
        className={cn(
          "mt-1 text-lg font-semibold tabular-nums",
          positive && "text-emerald-600"
        )}
      >
        {value}
      </div>
      {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Distribution chart (pure CSS bars)                                   */
/* ------------------------------------------------------------------ */

function DistributionChart({
  distribution,
}: {
  distribution: { range: string; count: number }[];
}) {
  const maxCount = Math.max(...distribution.map((d) => d.count), 1);

  return (
    <div className="rounded-xl border bg-card p-4">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        分片长度分布
      </h3>
      <div className="flex items-end gap-1.5" style={{ height: "80px" }}>
        {distribution.map((bucket) => (
          <div key={bucket.range} className="flex flex-1 flex-col items-center gap-1">
            <span className="text-[9px] tabular-nums text-muted-foreground">
              {bucket.count > 0 ? bucket.count : ""}
            </span>
            <div
              className={cn(
                "w-full rounded-t transition-all",
                bucket.count > 0 ? "bg-primary/70" : "bg-muted"
              )}
              style={{
                height: `${Math.max((bucket.count / maxCount) * 56, 2)}px`,
              }}
            />
            <span className="text-[9px] text-muted-foreground">{bucket.range}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] text-muted-foreground">
        横轴: 字符数范围 | 纵轴: 分片数量 | 理想分布应集中在 300-600 字符区间
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Chunk list                                                           */
/* ------------------------------------------------------------------ */

function ChunkList({ chunks }: { chunks: ChunkDetail[] }) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center justify-between px-4 py-3">
        <h3 className="text-sm font-semibold">分片列表</h3>
        <span className="text-xs text-muted-foreground">{chunks.length} 个分片</span>
      </div>
      <Separator />
      <div className="divide-y">
        {chunks.map((chunk) => {
          const isExpanded = expandedIds.has(chunk.id);
          return (
            <div
              key={chunk.id}
              className="px-4 py-3 transition-colors hover:bg-muted/30"
            >
              <div
                className="flex cursor-pointer items-start gap-3"
                onClick={() => toggle(chunk.id)}
              >
                {/* Index badge */}
                <div className="grid h-6 w-6 shrink-0 place-items-center rounded bg-muted text-[10px] font-bold tabular-nums text-muted-foreground">
                  {chunk.chunkIndex}
                </div>

                {/* Content */}
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "text-xs leading-relaxed text-foreground/80",
                      !isExpanded && "line-clamp-2"
                    )}
                  >
                    {chunk.content}
                  </p>
                </div>

                {/* Meta */}
                <div className="flex shrink-0 items-center gap-2">
                  <Badge
                    variant="outline"
                    className="gap-0.5 px-1.5 text-[10px] tabular-nums"
                  >
                    {chunk.charCount} 字
                  </Badge>
                  <Badge
                    variant="outline"
                    className="gap-0.5 px-1.5 text-[10px] tabular-nums"
                  >
                    ~{chunk.tokenEstimate} tok
                  </Badge>
                  {chunk.hasEmbedding ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-destructive" />
                  )}
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Empty state                                                          */
/* ------------------------------------------------------------------ */

function EmptyChunks() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
        <Layers className="h-6 w-6" />
      </div>
      <h3 className="mt-4 text-base font-semibold">文档分块检测器</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        选择一个文档查看其分片策略效果：每个 chunk 的内容、字符数、token 估算、
        向量化状态，以及整体长度分布图。
      </p>
    </div>
  );
}
