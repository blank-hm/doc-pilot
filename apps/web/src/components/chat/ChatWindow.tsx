"use client";

import { useState, useRef, useEffect } from "react";
import { useChat } from "@/hooks/useChat";
import { useChatStore } from "@/stores/chatStore";
import { MessageBubble } from "./MessageBubble";
import { StreamingText } from "./StreamingText";
import { MessageInput } from "./MessageInput";
import { Loader2 } from "lucide-react";

export function ChatWindow() {
  const { messages, streamingContent, isStreaming, streamingSources, sendMessage, loadMessages } = useChat();
  const { currentConversation } = useChatStore();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const conversationId = currentConversation?.id;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  // Load history when the active conversation changes (also restores after a hard refresh)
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
      <div className="flex items-center justify-center h-full text-muted-foreground">
        <div className="text-center">
          <p className="text-lg font-medium">选择一个对话开始聊天</p>
          <p className="text-sm mt-2">或创建新的对话</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && !isStreaming && (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            <div className="text-center">
              <p className="text-lg font-medium">开始对话</p>
              <p className="text-sm mt-2">输入你的问题，我会基于知识库内容为你解答</p>
            </div>
          </div>
        )}

        {messages.map((message) => (
          <MessageBubble key={message.id} message={message} />
        ))}

        {/* Streaming response */}
        {isStreaming && streamingContent && (
          <StreamingText content={streamingContent} sources={streamingSources} />
        )}

        {isStreaming && !streamingContent && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground p-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>思考中...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <MessageInput onSend={sendMessage} disabled={isStreaming} />
    </div>
  );
}
