"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/stores/toastStore";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Plus,
  Trash2,
  Play,
  Loader2,
  FileText,
  Target,
  Gauge,
  Sparkles,
  Info,
} from "lucide-react";
import type {
  Document,
  EvalCase,
  CreateEvalCaseInput,
  EvalMetricsResponse,
  RankingMetrics,
} from "@doc-pilot/shared";

interface EvalMetricsPanelProps {
  knowledgeBaseId: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 检索质量评估：golden set 管理 + 一键跑指标（Precision/Recall/MRR/nDCG/Hit）。 */
export function EvalMetricsPanel({ knowledgeBaseId }: EvalMetricsPanelProps) {
  const queryClient = useQueryClient();
  const [topK, setTopK] = useState(5);
  const [judge, setJudge] = useState(false);

  const casesQuery = useQuery({
    queryKey: ["eval-cases", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getEvalCases(knowledgeBaseId);
      return res.data as EvalCase[];
    },
  });

  const runMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.runEvalMetrics({ knowledgeBaseId, topK, judge });
      return res.data as EvalMetricsResponse;
    },
    onError: (e) => toast.error("评估失败", errText(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.deleteEvalCase(id);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["eval-cases", knowledgeBaseId] }),
    onError: (e) => toast.error("删除失败", errText(e)),
  });

  const cases = casesQuery.data ?? [];
  const result = runMutation.data;

  return (
    <div className="w-full space-y-6 px-6 py-6">
      {/* 运行控制条 */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">量化评估</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground">Top-K:</label>
          <Input
            type="number"
            min={1}
            max={20}
            value={topK}
            onChange={(e) => setTopK(Math.max(1, Math.min(20, Number(e.target.value))))}
            className="h-8 w-16 text-center"
          />
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => setJudge((v) => !v)}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
                judge
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              LLM 评审上下文充分性
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-xs text-[11px]">
            开启后对每个用例调用当前模型，判断检索到的上下文是否足以回答问题（会产生 LLM 调用成本）。
          </TooltipContent>
        </Tooltip>
        <Button
          size="sm"
          className="ml-auto"
          disabled={cases.length === 0 || runMutation.isPending}
          onClick={() => runMutation.mutate()}
        >
          {runMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Play className="h-4 w-4" />
          )}
          运行评估
        </Button>
      </div>

      {/* 聚合指标 */}
      {result && <AggregateCards data={result} />}

      {/* 新增用例表单 */}
      <AddCaseForm
        knowledgeBaseId={knowledgeBaseId}
        onCreated={() => {
          queryClient.invalidateQueries({ queryKey: ["eval-cases", knowledgeBaseId] });
          runMutation.reset();
        }}
      />

      {/* golden set 列表 */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">
            Golden Set（{cases.length} 条用例）
          </h3>
        </div>
        {casesQuery.isLoading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> 加载中...
          </div>
        ) : cases.length === 0 ? (
          <EmptyState
            icon={Target}
            title="暂无评估用例"
            description="添加「问题 + 期望命中的文档/分片」作为 ground truth，即可量化检索质量（Recall / MRR / nDCG）。"
          />
        ) : (
          <div className="space-y-2">
            {cases.map((ec) => (
              <CaseRow
                key={ec.id}
                evalCase={ec}
                onDelete={() => deleteMutation.mutate(ec.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* 逐用例结果 */}
      {result && result.results.length > 0 && <CaseResults data={result} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 聚合指标卡片                                                        */
/* ------------------------------------------------------------------ */

function AggregateCards({ data }: { data: EvalMetricsResponse }) {
  const agg = data.aggregate;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <MetricCard label="Precision@K" value={pct(agg.precisionAtK)} hint="Top-K 中相关项占比" />
        <MetricCard
          label="Recall@K"
          value={agg.recallAtK == null ? "—" : pct(agg.recallAtK)}
          hint={
            agg.recallAtK == null
              ? "需 chunk 级或 doc 级标注才能计算"
              : "命中的相关项 / 标注的相关项总数"
          }
        />
        <MetricCard label="MRR" value={agg.mrr.toFixed(3)} hint="首个相关项排名的倒数（均值）" />
        <MetricCard label="nDCG@K" value={agg.ndcgAtK.toFixed(3)} hint="排序质量（二元相关性）" />
        <MetricCard label="Hit@K" value={pct(agg.hitAtK)} hint="至少命中一个相关项的用例占比" />
      </div>
      <p className="text-[11px] text-muted-foreground">
        共 {agg.caseCount} 条用例 · Top-K = {data.topK}
        {data.judged ? " · 已启用 LLM 评审" : ""}
      </p>
    </div>
  );
}

function MetricCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="rounded-lg border bg-card px-3 py-2">
          <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
            {label}
            <Info className="h-2.5 w-2.5" />
          </div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
        </div>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs text-[11px]">
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

/* ------------------------------------------------------------------ */
/* 新增用例表单                                                        */
/* ------------------------------------------------------------------ */

function AddCaseForm({
  knowledgeBaseId,
  onCreated,
}: {
  knowledgeBaseId: string;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [chunkIds, setChunkIds] = useState("");
  const [note, setNote] = useState("");

  const docsQuery = useQuery({
    queryKey: ["documents", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getDocuments(knowledgeBaseId);
      return res.data as Document[];
    },
    enabled: open,
  });

  const createMutation = useMutation({
    mutationFn: async (input: CreateEvalCaseInput) => {
      const res = await apiClient.createEvalCase(input);
      return res.data as EvalCase;
    },
    onSuccess: () => {
      setQuestion("");
      setSelectedDocs([]);
      setChunkIds("");
      setNote("");
      setOpen(false);
      onCreated();
      toast.success("已新增评估用例");
    },
    onError: (e) => toast.error("新增用例失败", errText(e)),
  });

  const documents = docsQuery.data ?? [];

  const toggleDoc = (id: string) =>
    setSelectedDocs((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  const submit = () => {
    if (!question.trim()) {
      toast.error("请填写问题");
      return;
    }
    const expectedChunkIds = chunkIds
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (expectedChunkIds.length === 0 && selectedDocs.length === 0) {
      toast.error("请至少标注一个相关文档或分片", "否则无法计算 Recall");
      return;
    }
    createMutation.mutate({
      knowledgeBaseId,
      question: question.trim(),
      expectedDocumentIds: selectedDocs,
      expectedChunkIds,
      note: note.trim() || undefined,
    });
  };

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" />
        新增评估用例
      </Button>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">新增评估用例</h3>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          取消
        </Button>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">问题 *</label>
        <Textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="输入一个用于评估检索质量的问题..."
          className="min-h-[70px]"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">
          期望命中的文档（doc 级标注）
        </label>
        {docsQuery.isLoading ? (
          <p className="text-xs text-muted-foreground">加载文档中...</p>
        ) : documents.length === 0 ? (
          <p className="text-xs text-muted-foreground">当前知识库暂无文档</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {documents.map((doc) => {
              const active = selectedDocs.includes(doc.id);
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => toggleDoc(doc.id)}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                    active
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <FileText className="h-3 w-3" />
                  {doc.filename}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">
          期望命中的分片 ID（chunk 级标注，可选，逗号/空格分隔）
        </label>
        <Input
          value={chunkIds}
          onChange={(e) => setChunkIds(e.target.value)}
          placeholder="填写后可计算 chunk 级 Recall，留空则按 doc 级评估"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">备注（可选）</label>
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="该用例的说明或考察点"
        />
      </div>

      <Separator />
      <div className="flex justify-end">
        <Button size="sm" disabled={createMutation.isPending} onClick={submit}>
          {createMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          保存用例
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 单条用例                                                            */
/* ------------------------------------------------------------------ */

function CaseRow({ evalCase, onDelete }: { evalCase: EvalCase; onDelete: () => void }) {
  const chunkCount = evalCase.expectedChunkIds.length;
  const docCount = evalCase.expectedDocumentIds.length;
  return (
    <div className="group flex items-start gap-3 rounded-xl border bg-card p-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{evalCase.question}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {chunkCount > 0 && (
            <Badge variant="secondary" className="text-[10px]">
              {chunkCount} 个相关分片
            </Badge>
          )}
          {docCount > 0 && (
            <Badge variant="outline" className="text-[10px]">
              {docCount} 个相关文档
            </Badge>
          )}
          {evalCase.note && (
            <span className="truncate text-[11px] text-muted-foreground">
              {evalCase.note}
            </span>
          )}
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        className="opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
        onClick={onDelete}
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 逐用例结果表                                                        */
/* ------------------------------------------------------------------ */

function CaseResults({ data }: { data: EvalMetricsResponse }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="px-4 py-3">
        <h3 className="text-sm font-semibold">逐用例指标</h3>
      </div>
      <Separator />
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">问题</th>
              <th className="px-3 py-2 text-right font-medium">命中</th>
              <th className="px-3 py-2 text-right font-medium">P@K</th>
              <th className="px-3 py-2 text-right font-medium">R@K</th>
              <th className="px-3 py-2 text-right font-medium">MRR</th>
              <th className="px-3 py-2 text-right font-medium">nDCG</th>
              {data.judged && (
                <th className="px-3 py-2 text-right font-medium">LLM 评审</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.results.map((r) => (
              <tr key={r.caseId} className="hover:bg-muted/20">
                <td className="max-w-[280px] px-3 py-2">
                  <span className="block truncate" title={r.question}>
                    {r.question}
                  </span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {r.metrics.relevantRetrieved}/{r.retrievedCount}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {pct(r.metrics.precisionAtK)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  <RecallCell metrics={r.metrics} />
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {r.metrics.mrr.toFixed(3)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {r.metrics.ndcgAtK.toFixed(3)}
                </td>
                {data.judged && (
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.judgeScore == null ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span title={r.judgeReason}>{pct(r.judgeScore)}</span>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RecallCell({ metrics }: { metrics: RankingMetrics }) {
  if (metrics.recallAtK == null) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span title={metrics.recallBasis === "chunk" ? "chunk 级" : "doc 级"}>
      {pct(metrics.recallAtK)}
    </span>
  );
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}
