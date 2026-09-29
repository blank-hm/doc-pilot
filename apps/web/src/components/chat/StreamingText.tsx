"use client";

import type { MessageSource } from "@doc-pilot/shared";
import { Sparkles } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Sources } from "./Sources";

interface StreamingTextProps {
  content: string;
  sources: MessageSource[];
}

export function StreamingText({ content, sources }: StreamingTextProps) {
  return (
    <div className="flex min-w-0 gap-3">
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Sparkles className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="break-words text-sm leading-relaxed prose prose-sm max-w-none dark:prose-invert">
          <ReactMarkdown>{content}</ReactMarkdown>
        </div>
        {/* Streaming cursor */}
        <span className="-mt-2 inline-block h-4 w-[2px] animate-pulse rounded bg-primary" />
        <Sources sources={sources} />
      </div>
    </div>
  );
}
