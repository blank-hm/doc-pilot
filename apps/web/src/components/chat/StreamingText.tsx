"use client";

import type { MessageSource } from "@doc-pilot/shared";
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

      <div className="max-w-[50%] min-w-0 overflow-hidden rounded-lg px-4 py-2.5 bg-secondary text-secondary-foreground">
        <div className="text-sm prose prose-sm dark:prose-invert max-w-none break-words">
          <ReactMarkdown>{content}</ReactMarkdown>
        </div>

        {/* Streaming cursor */}
        <span className="inline-block w-2 h-4 bg-current animate-pulse ml-0.5" />

        {/* Sources */}
        {sources.length > 0 && (
          <details className="mt-2 text-xs opacity-70 min-w-0">
            <summary className="cursor-pointer">引用来源 ({sources.length})</summary>
            <div className="mt-1 space-y-1 min-w-0">
              {sources.map((source, i) => (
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
    </div>
  );
}
