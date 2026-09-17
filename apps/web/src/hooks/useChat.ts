"use client";

import { useCallback, useRef } from "react";
import { useChatStore } from "@/stores/chatStore";
import { apiClient } from "@/lib/api-client";

export function useChat() {
  const {
    currentConversation,
    messages,
    streamingContent,
    isStreaming,
    streamingSources,
    setMessages,
    addMessage,
    appendStreamingContent,
    setIsStreaming,
    setStreamingSources,
    setStreamingContent,
  } = useChatStore();

  const abortRef = useRef<AbortController | null>(null);

  const sendMessage = useCallback(
    async (content: string) => {
      if (!currentConversation || isStreaming) return;

      // Add user message to local state
      const userMessage = {
        id: `temp-${Date.now()}`,
        conversationId: currentConversation.id,
        role: "user" as const,
        content,
        sources: null,
        tokenUsage: null,
        createdAt: new Date().toISOString(),
      };
      addMessage(userMessage);

      // Start streaming
      setIsStreaming(true);
      setStreamingContent("");
      setStreamingSources([]);

      try {
        const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:4000";
        const res = await fetch(
          `${serverUrl}/api/chat/conversations/${currentConversation.id}/messages`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: content }),
          }
        );

        if (!res.ok) throw new Error("Failed to send message");

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No response body");

        const decoder = new TextDecoder();
        let buffer = "";
        let currentEvent = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (line.startsWith("event:")) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              const data = line.slice(5).trim();

              if (currentEvent === "token") {
                appendStreamingContent(data);
              } else if (currentEvent === "sources") {
                try {
                  const sources = JSON.parse(data);
                  setStreamingSources(sources);
                } catch {}
              } else if (currentEvent === "done") {
                // Parse the final message
                try {
                  const { messageId } = JSON.parse(data);
                  // Add the complete assistant message
                  addMessage({
                    id: messageId,
                    conversationId: currentConversation.id,
                    role: "assistant",
                    content: useChatStore.getState().streamingContent,
                    sources: useChatStore.getState().streamingSources,
                    tokenUsage: null,
                    createdAt: new Date().toISOString(),
                  });
                } catch {}
              } else if (currentEvent === "error") {
                console.error("Stream error:", data);
              }

              currentEvent = "";
            }
          }
        }
      } catch (error) {
        console.error("Send message error:", error);
      } finally {
        setIsStreaming(false);
      }
    },
    [
      currentConversation,
      isStreaming,
      addMessage,
      setIsStreaming,
      setStreamingContent,
      setStreamingSources,
      appendStreamingContent,
    ]
  );

  const loadMessages = useCallback(
    async (conversationId: string) => {
      try {
        const res = await apiClient.getMessages(conversationId);
        if (res.success) {
          setMessages(res.data as any);
        }
      } catch (error) {
        console.error("Failed to load messages:", error);
      }
    },
    [setMessages]
  );

  return {
    messages,
    streamingContent,
    isStreaming,
    streamingSources,
    sendMessage,
    loadMessages,
  };
}
