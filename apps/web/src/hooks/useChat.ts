"use client";

import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useChatStore } from "@/stores/chatStore";
import { apiClient, SERVER_URL, handleUnauthorized } from "@/lib/api-client";
import { toast } from "@/stores/toastStore";

/** 澄清请求数据结构 */
export interface ClarificationRequest {
  needsClarification: true;
  originalQuery: string;
  clarificationQuestions: string[];
  missingInfo: string[];
}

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
  const queryClient = useQueryClient();
  const [clarificationRequest, setClarificationRequest] = 
    useState<ClarificationRequest | null>(null);

  const sendMessage = useCallback(
    async (content: string, skipClarification = false) => {
      if (!currentConversation || isStreaming) return;

      // 将用户消息添加到本地状态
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

      // 开始流式接收
      setIsStreaming(true);
      setStreamingContent("");
      setStreamingSources([]);

      try {
        const token = typeof window !== "undefined" ? localStorage.getItem("auth_token") : null;
        const res = await fetch(
          `${SERVER_URL}/api/chat/conversations/${currentConversation.id}/messages`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ 
              message: content,
              skipClarification,
            }),
          }
        );

        if (res.status === 401) {
          handleUnauthorized();
          throw new Error("登录已过期，请重新登录");
        }

        if (!res.ok) throw new Error("Failed to send message");

        // 检查是否是澄清请求（JSON 响应）
        const contentType = res.headers.get("content-type");
        if (contentType?.includes("application/json")) {
          const json = await res.json();
          if (json.data?.needsClarification) {
            // 移除刚添加的用户消息，等待澄清
            setMessages(messages.filter((m) => m.id !== userMessage.id));
            setClarificationRequest(json.data);
            setIsStreaming(false);
            return;
          }
        }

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
                // token 在服务端以 JSON 编码，使空白与换行在传输过程中得以保留；
                // 解析失败时回退到原始值。
                try {
                  appendStreamingContent(JSON.parse(data));
                } catch {
                  appendStreamingContent(data);
                }
              } else if (currentEvent === "sources") {
                try {
                  const sources = JSON.parse(data);
                  setStreamingSources(sources);
                } catch {}
              } else if (currentEvent === "done") {
                // 解析最终消息
                try {
                  const { messageId } = JSON.parse(data);
                  // 添加完整的助手消息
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
              } else if (currentEvent === "title") {
                // 服务端为该对话生成了标题：更新当前对话，
                // 并就地刷新侧边栏列表。
                try {
                  const { title } = JSON.parse(data);
                  const conv = useChatStore.getState().currentConversation;
                  if (title && conv) {
                    useChatStore.getState().setCurrentConversation({ ...conv, title });
                    queryClient.invalidateQueries({
                      queryKey: ["conversations", conv.knowledgeBaseId],
                    });
                  }
                } catch {}
              } else if (currentEvent === "error") {
                console.error("Stream error:", data);
                let title = "模型调用失败，请稍后重试";
                let detail: string | undefined;
                let content: string | undefined;
                let messageId: string | undefined;
                try {
                  const parsed = JSON.parse(data);
                  if (parsed.error) title = parsed.error;
                  content = parsed.content;
                  messageId = parsed.messageId;
                  detail = parsed.status
                    ? `${parsed.detail || ""} (HTTP ${parsed.status})`.trim()
                    : parsed.detail;
                } catch {
                  detail = data;
                }
                toast.error(title, detail);
                // 将失败作为一条消息写入对话
                addMessage({
                  id: messageId || `error-${Date.now()}`,
                  conversationId: currentConversation.id,
                  role: "error",
                  content:
                    content ||
                    `⚠️ 回复生成失败：${title}${detail ? `\n\n错误详情：${detail}` : ""}`,
                  sources: null,
                  tokenUsage: null,
                  createdAt: new Date().toISOString(),
                });
              }

              currentEvent = "";
            }
          }
        }
      } catch (error) {
        console.error("Send message error:", error);
        const detail = error instanceof Error ? error.message : String(error);
        toast.error("消息发送失败", detail);
        addMessage({
          id: `error-${Date.now()}`,
          conversationId: currentConversation.id,
          role: "error",
          content: `⚠️ 消息发送失败\n\n错误详情：${detail}`,
          sources: null,
          tokenUsage: null,
          createdAt: new Date().toISOString(),
        });
      } finally {
        setIsStreaming(false);
      }
    },
    [
      currentConversation,
      isStreaming,
      messages,
      addMessage,
      setMessages,
      setIsStreaming,
      setStreamingContent,
      setStreamingSources,
      appendStreamingContent,
      queryClient,
    ]
  );

  const confirmClarification = useCallback(
    (clarifiedQuery: string) => {
      setClarificationRequest(null);
      sendMessage(clarifiedQuery, true); // 跳过澄清，直接处理
    },
    [sendMessage]
  );

  const cancelClarification = useCallback(() => {
    setClarificationRequest(null);
  }, []);

  const loadMessages = useCallback(
    async (conversationId: string) => {
      try {
        const res = await apiClient.getMessages(conversationId);
        if (res.success) {
          setMessages(res.data);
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
    clarificationRequest,
    confirmClarification,
    cancelClarification,
  };
}
