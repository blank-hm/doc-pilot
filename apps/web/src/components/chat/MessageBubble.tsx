"use client";

import type { Message } from "@doc-pilot/shared";
import { cn } from "@/lib/utils";
import { Bot, User, AlertTriangle } from "lucide-react";
import ReactMarkdown from "react-markdown";

interface MessageBubbleProps {
  message: Message;
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isError = message.role === "error";

  if (isError) {
    return (
      <div className="flex gap-3 justify-start">
        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-destructive/15 flex items-center justify-center">
          <AlertTriangle className="w-4 h-4 text-destructive" />
        </div>
        <div className="max-w-[80%] rounded-lg px-4 py-2.5 border border-destructive/40 bg-destructive/10">
          <p className="text-sm text-destructive whitespace-pre-wrap break-words">
            {message.content}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn("flex gap-3", isUser ? "justify-end" : "justify-start")}
    >
      {!isUser && (
        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary flex items-center justify-center">
          <Bot className="w-4 h-4 text-primary-foreground" />
        </div>
      )}

      <div
        className={cn(
          "rounded-lg px-4 py-2.5",
          isUser
            ? "max-w-[80%] bg-primary text-primary-foreground"
            : "max-w-[50%] min-w-0 overflow-hidden bg-secondary text-secondary-foreground"
        )}
      >
        {isUser ? (
          <p className="text-sm whitespace-pre-wrap break-words">{message.content}</p>
        ) : (
          <div className="text-sm prose prose-sm dark:prose-invert max-w-none break-words">
            <ReactMarkdown>{message.content}</ReactMarkdown>
          </div>
        )}

        {/* Sources */}
        {message.sources && message.sources.length > 0 && (
          <details className="mt-2 text-xs opacity-70 min-w-0">
            <summary className="cursor-pointer">引用来源 ({message.sources.length})</summary>
            <div className="mt-1 space-y-1 min-w-0">
              {message.sources.map((source, i) => (
                <div key={i} className="border-l-2 border-current pl-2 min-w-0">
                  <p className="font-medium break-words">{source.documentName}</p>
                  <div className="break-words [&_p]:my-0.5 [&_pre]:overflow-x-auto">
                    <ReactMarkdown>{source.content}</ReactMarkdown>
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      {isUser && (
        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-secondary flex items-center justify-center">
          <User className="w-4 h-4 text-secondary-foreground" />
        </div>
      )}
    </div>
  );
}
