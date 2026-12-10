"use client";

import { useEffect } from "react";
import { useChatStore } from "@/stores/chatStore";
import { useUiStore } from "@/stores/uiStore";
import { useAuthStore } from "@/stores/authStore";
import { apiClient } from "@/lib/api-client";
import { useQueryClient } from "@tanstack/react-query";
import type { Conversation } from "@doc-pilot/shared";

/**
 * 应用的全局键盘快捷键。
 *
 * - Cmd/Ctrl + N：新建对话
 * - Cmd/Ctrl + Shift + L：切换日志抽屉
 * - Cmd/Ctrl + K：聚焦对话搜索
 */
export function useHotkeys() {
  const { currentKnowledgeBase, setCurrentConversation } = useChatStore();
  const { setLogsOpen, logsOpen } = useUiStore();
  const role = useAuthStore((s) => s.user?.role);
  const queryClient = useQueryClient();

  useEffect(() => {
    const handler = async (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      // Cmd+N：新建对话
      if (mod && e.key === "n" && !e.shiftKey) {
        e.preventDefault();
        if (!currentKnowledgeBase) return;
        try {
          const res = await apiClient.createConversation(currentKnowledgeBase.id);
          if (res.success) {
            queryClient.invalidateQueries({
              queryKey: ["conversations", currentKnowledgeBase.id],
            });
            setCurrentConversation(res.data as Conversation);
          }
        } catch {
          // 忽略
        }
      }

      // Cmd+Shift+L：切换日志抽屉（日志包含全局数据，仅管理员可用）
      if (mod && e.shiftKey && e.key === "l") {
        e.preventDefault();
        if (role === "admin") setLogsOpen(!logsOpen);
      }

      // Cmd+K：聚焦侧边栏搜索输入框
      if (mod && e.key === "k" && !e.shiftKey) {
        e.preventDefault();
        const searchInput = document.querySelector<HTMLInputElement>(
          'input[placeholder="搜索对话..."]'
        );
        searchInput?.focus();
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [currentKnowledgeBase, setCurrentConversation, setLogsOpen, logsOpen, role, queryClient]);
}
