"use client";

import { useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { useChatStore } from "@/stores/chatStore";
import { formatFileSize, formatDateTime } from "@/lib/utils";
import { Upload, File, Trash2, Loader2, CheckCircle, XCircle } from "lucide-react";
import type { Document } from "@doc-pilot/shared";

interface DocumentListProps {
  knowledgeBaseId: string;
}

export function DocumentList({ knowledgeBaseId }: DocumentListProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: documents, isLoading } = useQuery({
    queryKey: ["documents", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getDocuments(knowledgeBaseId);
      return res.data as Document[];
    },
    // Poll while any document is still processing so the status auto-updates
    refetchInterval: (query) =>
      query.state.data?.some((doc) => doc.status === "processing") ? 2000 : false,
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

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);
    formData.append("knowledgeBaseId", knowledgeBaseId);

    uploadMutation.mutate(formData);
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "ready":
        return <CheckCircle className="w-4 h-4 text-green-500" />;
      case "processing":
        return <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />;
      case "failed":
        return <XCircle className="w-4 h-4 text-red-500" />;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4">
      {/* Upload */}
      <div className="flex flex-col items-start gap-1.5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.md,.txt"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadMutation.isPending}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors text-sm disabled:opacity-50"
        >
          {uploadMutation.isPending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Upload className="w-4 h-4" />
          )}
          上传文档
        </button>
        <span className="text-xs text-muted-foreground">
          支持 PDF / Markdown / TXT
        </span>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
        </div>
      ) : documents && documents.length > 0 ? (
        <div className="space-y-2">
          {documents.map((doc) => (
            <div
              key={doc.id}
              className="flex items-center justify-between p-3 rounded-lg border bg-card"
            >
              <div className="flex items-center gap-3">
                <File className="w-5 h-5 text-muted-foreground" />
                <div>
                  <p className="text-sm font-medium">{doc.filename}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatFileSize(doc.fileSize)} · {doc.chunkCount} 个文档块 ·{" "}
                    {formatDateTime(doc.createdAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {getStatusIcon(doc.status)}
                <span className="text-xs text-muted-foreground capitalize">
                  {doc.status === "ready"
                    ? "就绪"
                    : doc.status === "processing"
                    ? "处理中"
                    : "失败"}
                </span>
                <button
                  onClick={() => deleteMutation.mutate(doc.id)}
                  className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-8 text-muted-foreground">
          <File className="w-12 h-12 mx-auto mb-2 opacity-50" />
          <p className="text-sm">暂无文档，请上传文件</p>
        </div>
      )}
    </div>
  );
}
