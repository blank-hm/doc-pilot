"use client";

import { useEffect } from "react";
import { useChatStore } from "@/stores/chatStore";
import { useUiStore } from "@/stores/uiStore";
import { apiClient } from "@/lib/api-client";
import { useQueryClient } from "@tanstack/react-query";
import type { Conversation } from "@doc-pilot/shared";

/**
 * Global keyboard shortcuts for the app.
 *
 * - Cmd/Ctrl + N: New conversation
 * - Cmd/Ctrl + Shift + L: Toggle logs drawer
 * - Cmd/Ctrl + K: Focus conversation search
 */
export function useHotkeys() {
  const { currentKnowledgeBase, setCurrentConversation } = useChatStore();
  const { setLogsOpen, logsOpen } = useUiStore();
  const queryClient = useQueryClient();

  useEffect(() => {
    const handler = async (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      // Cmd+N: New conversation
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
          // ignore
        }
      }

      // Cmd+Shift+L: Toggle logs drawer
      if (mod && e.shiftKey && e.key === "l") {
        e.preventDefault();
        setLogsOpen(!logsOpen);
      }

      // Cmd+K: Focus search input in sidebar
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
  }, [currentKnowledgeBase, setCurrentConversation, setLogsOpen, logsOpen, queryClient]);
}
