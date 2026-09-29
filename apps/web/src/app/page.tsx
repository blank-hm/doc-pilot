"use client";

import { useState, useEffect } from "react";
import { useChatStore } from "@/stores/chatStore";
import { useUiStore } from "@/stores/uiStore";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { ConversationList } from "@/components/layout/Sidebar";
import { DocumentList } from "@/components/knowledge/DocumentList";
import { Header } from "@/components/layout/Header";
import { NavRail, type AppView } from "@/components/layout/NavRail";
import { LogsDrawer } from "@/components/layout/LogsDrawer";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Loader2, Database, Layers, BarChart3 } from "lucide-react";

const VIEW_META: Record<AppView, { title: string; description: string }> = {
  chat: { title: "智能对话", description: "基于知识库内容的 RAG 问答" },
  documents: { title: "文档管理", description: "上传与维护知识库文档" },
  chunks: { title: "文档分块列表", description: "查看文档切分与向量索引详情" },
  review: { title: "检索评审看板", description: "检索质量与命中数据评审" },
};

export default function Home() {
  const [activeView, setActiveView] = useState<AppView>("chat");
  // Avoid SSR/client hydration mismatch from the persisted chat store
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const { currentKnowledgeBase } = useChatStore();
  const { setKbCreateOpen } = useUiStore();

  if (!mounted) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const meta = VIEW_META[activeView];

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Icon rail: primary navigation */}
      <NavRail activeView={activeView} onViewChange={setActiveView} />

      {/* Secondary sidebar: conversations (chat view only) */}
      {activeView === "chat" && currentKnowledgeBase && (
        <aside className="w-72 flex-shrink-0 border-r bg-card">
          <ConversationList knowledgeBaseId={currentKnowledgeBase.id} />
        </aside>
      )}

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Header title={meta.title} description={meta.description} />

        <main className="min-h-0 flex-1 overflow-y-auto bg-muted/20">
          {!currentKnowledgeBase ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={Database}
                title="欢迎使用 Doc Pilot"
                description="基于 RAG 的知识库问答助手。创建知识库并上传文档后，AI 将基于文档内容为你智能问答。"
                action={
                  <Button onClick={() => setKbCreateOpen(true)}>
                    创建知识库
                  </Button>
                }
              />
            </div>
          ) : activeView === "chat" ? (
            <ChatWindow />
          ) : activeView === "documents" ? (
            <DocumentList knowledgeBaseId={currentKnowledgeBase.id} />
          ) : activeView === "chunks" ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={Layers}
                badge="即将上线"
                title="文档分块列表"
                description="查看知识库中每个文档的切分结果、token 分布与向量索引状态，功能开发中。"
              />
            </div>
          ) : (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={BarChart3}
                badge="即将上线"
                title="检索评审看板"
                description="评审检索命中质量、重排得分与问答反馈数据，功能开发中。"
              />
            </div>
          )}
        </main>
      </div>

      {/* Logs & observability drawer */}
      <LogsDrawer />
    </div>
  );
}
