"use client";

import type { MessageSource } from "@knowledge-chat/shared";
import { Bot } from "lucide-react";
import ReactMarkdown from "react-markdown";

interface StreamingTextProps {
  content: string;
  sources: MessageSource[];
}

export function StreamingText({ content, sources }: StreamingTextProps) {
  return (
    <div className="flex gap-3">
      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary flex items-center justify-center">
        <Bot className="w-4 h-4 text-primary-foreground" />
      </div>

      <div className="max-w-[80%] rounded-lg px-4 py-2.5 bg-secondary text-secondary-foreground">
        <div className="text-sm prose prose-sm dark:prose-invert max-w-none">
          <ReactMarkdown>{content}</ReactMarkdown>
        </div>

        {/* Streaming cursor */}
        <span className="inline-block w-2 h-4 bg-current animate-pulse ml-0.5" />

        {/* Sources */}
        {sources.length > 0 && (
          <details className="mt-2 text-xs opacity-70">
            <summary className="cursor-pointer">引用来源 ({sources.length})</summary>
            <div className="mt-1 space-y-1">
              {sources.map((source, i) => (
                <div key={i} className="border-l-2 border-current pl-2">
                  <p className="font-medium">{source.documentName}</p>
                  <p className="truncate opacity-70">{source.content}</p>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
