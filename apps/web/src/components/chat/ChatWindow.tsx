"use client";

import { useRef, useEffect, useState } from "react";
import { useChat } from "@/hooks/useChat";
import { useChatStore } from "@/stores/chatStore";
import { MessageBubble } from "./MessageBubble";
import { StreamingText } from "./StreamingText";
import { MessageInput } from "./MessageInput";
import { ExportButton } from "./ExportButton";
import { ClarificationDialog } from "./ClarificationDialog";
import { Button } from "@/components/ui/button";
import { Loader2, MessagesSquare } from "lucide-react";

const SUGGESTIONS = [
  "这份文档的核心观点是什么？",
  "帮我总结文档的关键要点",
  "文档中提到了哪些技术方案？",
];

export function ChatWindow() {
  const {
    messages,
    streamingContent,
    isStreaming,
    streamingSources,
    sendMessage,
    loadMessages,
    clarificationRequest,
    confirmClarification,
    cancelClarification,
  } = useChat();
  const { currentConversation } = useChatStore();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const conversationId = currentConversation?.id;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // 当当前对话变化时加载历史（硬刷新后也会恢复）
  useEffect(() => {
    if (conversationId) {
      loadMessages(conversationId);
    }
  }, [conversationId, loadMessages]);

  useEffect(() => {
    scrollToBottom();
  }, [messages, streamingContent]);

  if (!currentConversation) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-muted">
            <MessagesSquare className="h-6 w-6" />
          </div>
          <div>
            <p className="text-base font-semibold text-foreground">
              选择一个对话开始聊天
            </p>
            <p className="mt-1 text-sm">或在左侧创建新的对话</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      {/* 工具栏 */}
      {messages.length > 0 && (
        <div className="flex items-center justify-end border-b px-4 py-1.5">
          <ExportButton
            messages={messages}
            conversationTitle={currentConversation.title}
          />
        </div>
      )}

      {/* 消息列表 */}
      <div className="flex-1 overflow-y-auto">
        <div className="w-full space-y-6 px-6 py-6">
          {messages.length === 0 && !isStreaming && (
            <div className="flex flex-col items-center gap-4 py-16 text-center">
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
                <MessagesSquare className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-base font-semibold">开始对话</p>
                <p className="text-sm text-muted-foreground">
                  输入你的问题，我会基于知识库内容为你解答
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <Button
                    key={s}
                    variant="outline"
                    size="sm"
                    className="rounded-full font-normal text-muted-foreground"
                    onClick={() => sendMessage(s)}
                  >
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message) => (
            <MessageBubble key={message.id} message={message} />
          ))}

          {/* 流式响应 */}
          {isStreaming && streamingContent && (
            <StreamingText
              content={streamingContent}
              sources={streamingSources}
            />
          )}

          {isStreaming && !streamingContent && (
            <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <StreamingStage />
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* 输入框 */}
      <MessageInput onSend={sendMessage} disabled={isStreaming} />

      {/* 问题澄清弹窗 */}
      {clarificationRequest && (
        <ClarificationDialog
          open={true}
          onOpenChange={(open) => !open && cancelClarification()}
          originalQuery={clarificationRequest.originalQuery}
          clarificationQuestions={clarificationRequest.clarificationQuestions}
          missingInfo={clarificationRequest.missingInfo}
          onConfirm={confirmClarification}
          onCancel={cancelClarification}
        />
      )}
    </div>
  );
}

/** 等待首个 token 时显示的动画阶段指示器。 */
function StreamingStage() {
  const [stage, setStage] = useState(0);

  const stages = [
    "正在检索知识库...",
    "正在分析相关片段...",
    "正在生成回答...",
  ];

  useEffect(() => {
    const timer = setInterval(() => {
      setStage((s) => Math.min(s + 1, stages.length - 1));
    }, 1500);
    return () => clearInterval(timer);
  }, []);

  return <span>{stages[stage]}</span>;
}
