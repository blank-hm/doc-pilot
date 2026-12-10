"use client";

import { useState, useRef, useEffect } from "react";
import { useAuthStore } from "@/stores/authStore";
import { useChatStore } from "@/stores/chatStore";
import { apiClient, SERVER_URL, handleUnauthorized } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import ReactMarkdown from "react-markdown";
import {
  Bot,
  Send,
  Wrench,
  Clock,
  Calculator,
  Search,
  List,
  Loader2,
  Plus,
  Trash2,
  User,
} from "lucide-react";
import type { AgentMessage, ToolCallResult } from "@doc-pilot/shared";

// 工具图标映射
const TOOL_ICONS: Record<string, typeof Wrench> = {
  search_knowledge_base: Search,
  list_knowledge_bases: List,
  calculator: Calculator,
  get_current_time: Clock,
};

// 工具名称映射
const TOOL_NAMES: Record<string, string> = {
  search_knowledge_base: "知识库搜索",
  list_knowledge_bases: "列出知识库",
  calculator: "计算器",
  get_current_time: "获取时间",
};

interface AgentChatMessage extends AgentMessage {
  toolCallResults?: ToolCallResult[];
  isStreaming?: boolean;
}

export function AgentChatPanel() {
  const { user } = useAuthStore();
  const { currentKnowledgeBase } = useChatStore();
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 自动滚动到底部
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // 创建新对话
  const createNewConversation = async () => {
    try {
      const res = await apiClient.createAgentConversation();
      setConversationId(res.data.id);
      setMessages([]);
    } catch (err) {
      console.error("Failed to create agent conversation:", err);
    }
  };

  // 发送消息
  const handleSend = async () => {
    if (!input.trim() || isLoading) return;
    if (!user) {
      alert("请先登录");
      return;
    }

    let convId = conversationId;
    if (!convId) {
      const res = await apiClient.createAgentConversation();
      convId = res.data.id;
      setConversationId(convId);
    }

    const userMessage = input.trim();
    setInput("");
    setIsLoading(true);

    // 添加用户消息
    setMessages((prev) => [
      ...prev,
      {
        id: `temp-${Date.now()}`,
        role: "user",
        content: userMessage,
        createdAt: new Date().toISOString(),
      },
    ]);

    // 添加一个占位的助手消息
    const assistantMsgId = `temp-assistant-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        toolCallResults: [],
        isStreaming: true,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const token = localStorage.getItem("auth_token");
      const response = await fetch(
        `${SERVER_URL}/api/agent/conversations/${convId}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ message: userMessage }),
        }
      );

      if (response.status === 401) {
        handleUnauthorized();
        throw new Error("登录已过期，请重新登录");
      }
      if (!response.ok) {
        throw new Error(`Agent 请求失败（HTTP ${response.status}）`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let assistantContent = "";
      const toolResults: ToolCallResult[] = [];

      if (!reader) throw new Error("No reader");

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const text = decoder.decode(value);
        const lines = text.split("\n");

        for (const line of lines) {
          if (line.startsWith("event:")) {
            const eventType = line.slice(6).trim();
            continue;
          }
          if (line.startsWith("data:")) {
            const data = line.slice(5).trim();
            if (!data) continue;

            try {
              const parsed = JSON.parse(data);

              // 处理不同类型的 SSE 事件
              if (data.includes("toolName")) {
                // 工具调用结果
                toolResults.push(parsed as ToolCallResult);
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, toolCallResults: [...toolResults] }
                      : m
                  )
                );
              } else if (typeof parsed === "string") {
                // 文本 token
                assistantContent += parsed;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId
                      ? { ...m, content: assistantContent }
                      : m
                  )
                );
              }
            } catch {
              // 非 JSON 数据，可能是纯文本 token
              assistantContent += data;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId
                    ? { ...m, content: assistantContent }
                    : m
                )
              );
            }
          }
        }
      }

      // 完成流式响应
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId ? { ...m, isStreaming: false } : m
        )
      );
    } catch (err) {
      console.error("Agent stream error:", err);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: `⚠️ ${err instanceof Error ? err.message : "Agent 执行失败，请重试"}`,
                isStreaming: false,
              }
            : m
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  // 渲染工具调用卡片
  const renderToolCall = (toolCall: ToolCallResult, index: number) => {
    const Icon = TOOL_ICONS[toolCall.toolName] || Wrench;
    const name = TOOL_NAMES[toolCall.toolName] || toolCall.toolName;

    return (
      <Card key={index} className="my-2 border-dashed">
        <CardContent className="p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Icon className="h-4 w-4" />
            <span>{name}</span>
            <Badge variant="secondary" className="ml-auto text-xs">
              {(toolCall.duration / 1000).toFixed(1)}s
            </Badge>
          </div>
          <div className="mt-2 text-xs text-muted-foreground">
            <strong>参数:</strong>{" "}
            <code className="rounded bg-muted px-1">
              {JSON.stringify(toolCall.args)}
            </code>
          </div>
          <div className="mt-1 max-h-32 overflow-y-auto rounded bg-muted/50 p-2 text-xs">
            {toolCall.result.slice(0, 500)}
            {toolCall.result.length > 500 && "..."}
          </div>
        </CardContent>
      </Card>
    );
  };

  // 渲染消息
  const renderMessage = (msg: AgentChatMessage) => {
    const isUser = msg.role === "user";

    return (
      <div
        key={msg.id}
        className={`flex gap-3 ${isUser ? "flex-row-reverse" : "flex-row"}`}
      >
        <div
          className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${
            isUser
              ? "bg-primary text-primary-foreground"
              : "bg-muted text-muted-foreground"
          }`}
        >
          {isUser ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
        </div>
        <div className={`flex max-w-[80%] flex-col ${isUser ? "items-end" : "items-start"}`}>
          {/* 工具调用结果 */}
          {msg.toolCallResults && msg.toolCallResults.length > 0 && (
            <div className="mb-2 w-full">
              {msg.toolCallResults.map((tc, i) => renderToolCall(tc, i))}
            </div>
          )}
          {/* 消息内容 */}
          {msg.content && (
            <div
              className={`rounded-lg px-4 py-2 ${
                isUser
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground"
              }`}
            >
              {isUser ? (
                <p className="whitespace-pre-wrap">{msg.content}</p>
              ) : (
                <div className="prose prose-sm dark:prose-invert max-w-none">
                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                </div>
              )}
            </div>
          )}
          {/* 流式加载指示器 */}
          {msg.isStreaming && !msg.content && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Agent 思考中...</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      {/* 头部工具栏 */}
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <Bot className="h-5 w-5 text-primary" />
        <span className="font-medium">Agent 模式</span>
        <Badge variant="secondary" className="text-xs">
          工具调用
        </Badge>
        <div className="flex-1" />
        <Button
          variant="ghost"
          size="sm"
          onClick={createNewConversation}
          disabled={isLoading}
        >
          <Plus className="mr-1 h-4 w-4" />
          新对话
        </Button>
      </div>

      {/* 消息区域 */}
      <ScrollArea className="flex-1" ref={scrollRef}>
        <div className="mx-auto max-w-3xl space-y-4 p-4">
          {messages.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground">
              <Bot className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <h3 className="mb-2 text-lg font-medium">Agent 模式</h3>
              <p className="text-sm">
                我可以帮你搜索知识库、执行计算、查询时间等。
                <br />
                试试问我：&ldquo;帮我查一下知识库里关于 RAG 的内容&rdquo;
              </p>
            </div>
          ) : (
            messages.map(renderMessage)
          )}
        </div>
      </ScrollArea>

      {/* 输入区域 */}
      <div className="border-t p-4">
        <div className="mx-auto flex max-w-3xl gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="输入消息... (Agent 会自动判断是否需要使用工具)"
            disabled={isLoading || !user}
            className="flex-1"
          />
          <Button onClick={handleSend} disabled={isLoading || !user || !input.trim()}>
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
