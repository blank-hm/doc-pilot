"use client";

import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useChatStore } from "@/stores/chatStore";
import { useUiStore } from "@/stores/uiStore";
import { useAuthStore } from "@/stores/authStore";
import { useHotkeys } from "@/hooks/useHotkeys";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { ConversationList } from "@/components/layout/Sidebar";
import { DocumentList } from "@/components/knowledge/DocumentList";
import { Header } from "@/components/layout/Header";
import { NavRail, type AppView } from "@/components/layout/NavRail";
import { LogsDrawer } from "@/components/layout/LogsDrawer";
import { RetrievalDashboard } from "@/components/eval/RetrievalDashboard";
import { EvalMetricsPanel } from "@/components/eval/EvalMetricsPanel";
import { SplitComparePanel } from "@/components/eval/SplitComparePanel";
import { ChunkInspector } from "@/components/chunks/ChunkInspector";
import { AgentChatPanel } from "@/components/agent/AgentChatPanel";
import { AuthPage } from "@/components/auth/AuthPage";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { Button } from "@/components/ui/button";
import { Loader2, Database } from "lucide-react";

const VIEW_META: Record<AppView, { title: string; description: string }> = {
  chat: { title: "智能对话", description: "基于知识库内容的 RAG 问答" },
  agent: { title: "Agent 模式", description: "AI 智能体，可自主调用工具完成任务" },
  documents: { title: "文档管理", description: "上传与维护知识库文档" },
  chunks: { title: "文档分块列表", description: "查看文档切分与向量索引详情" },
  "split-compare": { title: "切分策略对比", description: "递归字符切分 vs 语义切分 A/B 对比分析" },
  review: { title: "检索评审看板", description: "检索质量与命中数据评审" },
  metrics: { title: "检索质量评估", description: "基于 golden set 的 Recall / MRR / nDCG 量化评估" },
};

export default function Home() {
  const [activeView, setActiveView] = useState<AppView>("chat");
  // 避免因持久化的 chat store 导致 SSR/客户端 hydration 不一致
  const [mounted, setMounted] = useState(false);
  // 登录态恢复完成前先展示加载中，避免已登录用户闪现登录页
  const [authReady, setAuthReady] = useState(false);
  useEffect(() => setMounted(true), []);

  const queryClient = useQueryClient();
  const { currentKnowledgeBase } = useChatStore();
  const { setKbCreateOpen } = useUiStore();
  const { user, checkAuth } = useAuthStore();

  // 启动时恢复登录态：有 token 时向后端校验，校验完成后才能渲染页面
  useEffect(() => {
    if (!mounted) return;
    let cancelled = false;
    const initAuth = async () => {
      if (localStorage.getItem("auth_token")) {
        await checkAuth();
      }
      if (!cancelled) setAuthReady(true);
    };
    void initAuth();
    return () => {
      cancelled = true;
    };
  }, [mounted, checkAuth]);

  // 登出或登录态失效后清空查询缓存、会话消息与选中知识库，避免泄露上一个账号的数据
  useEffect(() => {
    if (!authReady || user) return;
    queryClient.clear();
    useChatStore.getState().resetChat();
    useChatStore.getState().setCurrentKnowledgeBase(null);
    useChatStore.getState().setCurrentConversation(null);
  }, [authReady, user, queryClient]);

  // 全局键盘快捷键
  useHotkeys();

  if (!mounted || !authReady) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // 必须登录才能使用：未登录时整站展示登录页
  if (!user) {
    return <AuthPage />;
  }

  const meta = VIEW_META[activeView];

  return (
    <div className="flex h-screen overflow-hidden">
      {/* 图标导航栏：主导航 */}
      <NavRail activeView={activeView} onViewChange={setActiveView} />

      {/* 次级侧边栏：对话列表（仅对话视图） */}
      {activeView === "chat" && currentKnowledgeBase && (
        <aside className="w-72 flex-shrink-0 border-r bg-card">
          <ConversationList knowledgeBaseId={currentKnowledgeBase.id} />
        </aside>
      )}

      {/* 主内容列 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Header title={meta.title} description={meta.description} />

        <main className="min-h-0 flex-1 overflow-y-auto bg-muted/20">
          <ErrorBoundary key={activeView}>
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
          ) : activeView === "agent" ? (
            <AgentChatPanel />
          ) : activeView === "documents" ? (
            <DocumentList knowledgeBaseId={currentKnowledgeBase.id} />
          ) : activeView === "chunks" ? (
            <ChunkInspector knowledgeBaseId={currentKnowledgeBase.id} />
          ) : activeView === "split-compare" ? (
            <SplitComparePanel knowledgeBaseId={currentKnowledgeBase.id} />
          ) : activeView === "review" ? (
            <RetrievalDashboard knowledgeBaseId={currentKnowledgeBase.id} />
          ) : (
            <EvalMetricsPanel knowledgeBaseId={currentKnowledgeBase.id} />
          )}
          </ErrorBoundary>
        </main>
      </div>

      {/* 日志与可观测性抽屉（全局数据，仅管理员渲染） */}
      {user.role === "admin" && <LogsDrawer />}
    </div>
  );
}
