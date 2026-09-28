"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { useChatStore } from "@/stores/chatStore";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { ConversationList } from "@/components/layout/Sidebar";
import { DocumentList } from "@/components/knowledge/DocumentList";
import { ModelSelector } from "@/components/layout/ModelSelector";
import { LogsDrawer } from "@/components/layout/LogsDrawer";
import { cn } from "@/lib/utils";
import {
  BookOpen,
  MessageSquare,
  FolderOpen,
  Plus,
  Trash2,
  Loader2,
  Database,
} from "lucide-react";
import type { KnowledgeBase } from "@doc-pilot/shared";

export default function Home() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"chat" | "documents">("chat");
  const [showCreateKB, setShowCreateKB] = useState(false);
  const [newKBName, setNewKBName] = useState("");
  const [newKBDesc, setNewKBDesc] = useState("");
  // Avoid SSR/client hydration mismatch from the persisted chat store
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const {
    currentKnowledgeBase,
    setCurrentKnowledgeBase,
  } = useChatStore();

  // Fetch knowledge bases
  const { data: knowledgeBases, isLoading } = useQuery({
    queryKey: ["knowledge-bases"],
    queryFn: async () => {
      const res = await apiClient.getKnowledgeBases();
      return res.data as KnowledgeBase[];
    },
  });

  // Create knowledge base
  const createMutation = useMutation({
    mutationFn: async (data: { name: string; description?: string }) => {
      return apiClient.createKnowledgeBase(data);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-bases"] });
      setShowCreateKB(false);
      setNewKBName("");
      setNewKBDesc("");
      if (res.success) {
        setCurrentKnowledgeBase(res.data as KnowledgeBase);
      }
    },
  });

  // Delete knowledge base
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.deleteKnowledgeBase(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-bases"] });
      if (currentKnowledgeBase) {
        setCurrentKnowledgeBase(null);
      }
    },
  });

  if (!mounted) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex h-screen">
      {/* Left Sidebar - Knowledge Bases */}
      <div className="w-64 border-r flex flex-col bg-card">
        <div className="p-4 border-b">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-bold flex items-center gap-2">
              <Database className="w-5 h-5" />
              Doc Pilot
            </h1>
            <button
              onClick={() => setShowCreateKB(!showCreateKB)}
              className="p-1.5 rounded-md hover:bg-accent transition-colors"
              title="创建知识库"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Create KB Form */}
        {showCreateKB && (
          <div className="p-3 border-b space-y-2">
            <input
              type="text"
              placeholder="知识库名称"
              value={newKBName}
              onChange={(e) => setNewKBName(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <input
              type="text"
              placeholder="描述（可选）"
              value={newKBDesc}
              onChange={(e) => setNewKBDesc(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              onClick={() =>
                newKBName.trim() &&
                createMutation.mutate({ name: newKBName, description: newKBDesc || undefined })
              }
              disabled={!newKBName.trim() || createMutation.isPending}
              className="w-full px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
            >
              {createMutation.isPending ? "创建中..." : "创建"}
            </button>
          </div>
        )}

        {/* KB List */}
        <div className="flex-1 overflow-y-auto p-2">
          {isLoading ? (
            <div className="flex justify-center py-4">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : knowledgeBases && knowledgeBases.length > 0 ? (
            <div className="space-y-1">
              {knowledgeBases.map((kb) => (
                <div
                  key={kb.id}
                  onClick={() => setCurrentKnowledgeBase(kb)}
                  className={cn(
                    "flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors group",
                    currentKnowledgeBase?.id === kb.id
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-accent/50"
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderOpen className="w-4 h-4 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{kb.name}</p>
                      {kb.description && (
                        <p className="text-xs text-muted-foreground truncate">
                          {kb.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteMutation.mutate(kb.id);
                    }}
                    className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-all"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground text-center py-4">
              创建知识库开始使用
            </p>
          )}
        </div>

        {/* Model Selector & Logs - Bottom */}
        <div className="p-2 border-t space-y-1">
          <ModelSelector />
          <LogsDrawer />
        </div>
      </div>

      {/* Middle Sidebar - Conversations / Documents */}
      {currentKnowledgeBase && (
        <div className="w-72 border-r flex flex-col bg-card">
          {/* Tabs */}
          <div className="flex border-b">
            <button
              onClick={() => setActiveTab("chat")}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 px-3 py-3 text-sm transition-colors",
                activeTab === "chat"
                  ? "border-b-2 border-primary text-primary font-medium"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <MessageSquare className="w-4 h-4" />
              对话
            </button>
            <button
              onClick={() => setActiveTab("documents")}
              className={cn(
                "flex-1 flex items-center justify-center gap-1.5 px-3 py-3 text-sm transition-colors",
                activeTab === "documents"
                  ? "border-b-2 border-primary text-primary font-medium"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <BookOpen className="w-4 h-4" />
              文档
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-3">
            {activeTab === "chat" ? (
              <ConversationList
                knowledgeBaseId={currentKnowledgeBase.id}
              />
            ) : (
              <DocumentList knowledgeBaseId={currentKnowledgeBase.id} />
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col">
        {currentKnowledgeBase ? (
          <ChatWindow />
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            <div className="text-center max-w-md">
              <Database className="w-16 h-16 mx-auto mb-4 opacity-20" />
              <h2 className="text-xl font-semibold mb-2">
                欢迎使用 Doc Pilot
              </h2>
              <p className="text-sm">
                基于 RAG 的知识库问答助手。选择或创建一个知识库开始使用。
                上传文档后，AI 将基于文档内容为你智能问答。
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
