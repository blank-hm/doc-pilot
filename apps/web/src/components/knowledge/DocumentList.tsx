"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { formatFileSize, formatDateTime } from "@/lib/utils";
import { detectScannedPdf } from "@/lib/pdfScannerDetector";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Upload,
  FileText,
  Trash2,
  Loader2,
  CheckCircle2,
  XCircle,
  Inbox,
  AlertCircle,
} from "lucide-react";
import type { Document } from "@doc-pilot/shared";

interface DocumentListProps {
  knowledgeBaseId: string;
}

const STATUS_META: Record<
  string,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  ready: {
    label: "就绪",
    className: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
    icon: CheckCircle2,
  },
  processing: {
    label: "处理中",
    className: "bg-sky-500/10 text-sky-600 border-sky-500/20",
    icon: Loader2,
  },
  failed: {
    label: "失败",
    className: "bg-destructive/10 text-destructive border-destructive/20",
    icon: XCircle,
  },
};

/** 文档视图：当前知识库的上传区 + 文档清单。 */
export function DocumentList({ knowledgeBaseId }: DocumentListProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);

  const { data: documents, isLoading } = useQuery({
    queryKey: ["documents", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getDocuments(knowledgeBaseId);
      return res.data as Document[];
    },
    // 只要有文档仍在处理中就轮询，使状态自动更新
    refetchInterval: (query) =>
      query.state.data?.some((doc) => doc.status === "processing")
        ? 2000
        : false,
  });

  const uploadMutation = useMutation({
    mutationFn: async (formData: FormData) => {
      return apiClient.uploadDocument(formData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["documents", knowledgeBaseId],
      });
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    },
  });

  /** 根据文件扩展名推断 MIME type，解决浏览器打印导出 PDF 时 file.type 为空的问题 */
  function inferFileType(file: File): File {
    if (file.type) return file;
    const ext = file.name.split(".").pop()?.toLowerCase();
    const mimeMap: Record<string, string> = {
      pdf: "application/pdf",
      md: "text/markdown",
      txt: "text/plain",
    };
    const mime = ext ? mimeMap[ext] : undefined;
    if (!mime) return file;
    return new File([file], file.name, { type: mime });
  }

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.deleteDocument(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["documents", knowledgeBaseId],
      });
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;

    // 清除之前的错误
    setScanError(null);

    const file = inferFileType(raw);

    // PDF 文件需要先检测是否为扫描件
    if (file.type === "application/pdf") {
      setIsDetecting(true);
      try {
        const scanResult = await detectScannedPdf(file);
        if (scanResult.isScanned) {
          setScanError(`暂不支持扫描件：${scanResult.reason}`);
          setIsDetecting(false);
          // 清空 file input，允许重新选择
          if (fileInputRef.current) {
            fileInputRef.current.value = "";
          }
          return;
        }
      } catch (error) {
        console.error("PDF scan detection failed:", error);
        // 检测失败时继续上传，让后端兜底
      }
      setIsDetecting(false);
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("knowledgeBaseId", knowledgeBaseId);

    uploadMutation.mutate(formData);
  };

  return (
    <div className="w-full space-y-6 px-6 py-6">
      {/* 上传区 */}
      <div className="space-y-1.5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.md,.txt"
          onChange={handleFileChange}
          className="hidden"
        />
        <Button
          variant="outline"
          disabled={uploadMutation.isPending || isDetecting}
          onClick={() => fileInputRef.current?.click()}
          className="h-28 w-full flex-col gap-2 border-dashed bg-muted/30 font-normal hover:bg-muted/60"
        >
          {uploadMutation.isPending || isDetecting ? (
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
          ) : (
            <Upload className="h-5 w-5 text-primary" />
          )}
          <span className="text-sm">
            {isDetecting
              ? "检测中..."
              : uploadMutation.isPending
              ? "上传中..."
              : "点击上传文档"}
          </span>
          <span className="text-xs text-muted-foreground">
            支持 PDF / Markdown / TXT
          </span>
        </Button>
        {scanError && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p className="font-medium">暂不支持该 PDF</p>
              <p className="mt-1 text-amber-700">{scanError}</p>
              <p className="mt-1 text-amber-600">提示：请使用包含可提取文本的 PDF 文件，而非扫描件或图片型 PDF。</p>
            </div>
          </div>
        )}
        {uploadMutation.isError && !scanError && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p className="font-medium">上传失败</p>
              <p className="mt-1">
                {uploadMutation.error instanceof Error
                  ? uploadMutation.error.message
                  : "上传失败，请重试"}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 列表 */}
      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : documents && documents.length > 0 ? (
        <div className="space-y-2">
          {documents.map((doc) => {
            const meta = STATUS_META[doc.status] ?? STATUS_META.failed;
            const StatusIcon = meta.icon;
            return (
              <div
                key={doc.id}
                className="group flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 shadow-sm transition-colors hover:border-primary/30"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <FileText className="h-[18px] w-[18px]" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{doc.filename}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {formatFileSize(doc.fileSize)} · {doc.chunkCount} 个文档块
                    · {formatDateTime(doc.createdAt)}
                  </p>
                  {doc.status === "failed" && doc.errorMessage && (
                    <p className="mt-1 text-xs text-destructive">
                      {doc.errorMessage}
                    </p>
                  )}
                </div>
                <Badge variant="outline" className={meta.className}>
                  <StatusIcon
                    className={
                      doc.status === "processing" ? "animate-spin" : undefined
                    }
                  />
                  {meta.label}
                </Badge>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                      onClick={() => deleteMutation.mutate(doc.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>删除文档</TooltipContent>
                </Tooltip>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={Inbox}
          title="暂无文档"
          description="上传 PDF / Markdown / TXT 文档后，即可开始知识库问答"
        />
      )}
    </div>
  );
}
