"use client";

import { useState } from "react";
import type { MessageSource } from "@doc-pilot/shared";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ChevronDown, BookMarked, FileText } from "lucide-react";
import ReactMarkdown from "react-markdown";

interface SourcesProps {
  sources: MessageSource[];
}

/** Collapsible retrieval citations attached to an assistant answer. */
export function Sources({ sources }: SourcesProps) {
  const [open, setOpen] = useState(false);
  if (sources.length === 0) return null;

  return (
    <div className="mt-3 min-w-0">
      <Button
        variant="secondary"
        size="sm"
        className={cn(
          "gap-1.5 rounded-full px-3 text-xs font-normal text-muted-foreground",
          open && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
        )}
        onClick={() => setOpen(!open)}
      >
        <BookMarked className="h-3.5 w-3.5" />
        引用来源 {sources.length}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 transition-transform",
            open && "rotate-180"
          )}
        />
      </Button>

      {open && (
        <div className="mt-2 max-h-72 min-w-0 space-y-2 overflow-y-auto rounded-xl border bg-muted/40 p-2">
          {sources.map((source, i) => (
            <div
              key={i}
              className="min-w-0 rounded-lg border bg-card p-3 shadow-sm"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant="secondary" className="max-w-full shrink-0">
                  <FileText />
                  <span className="truncate">{source.documentName}</span>
                </Badge>
                <span className="text-[11px] text-muted-foreground">
                  片段 {i + 1}
                </span>
              </div>
              <div className="mt-2 min-w-0 break-words text-xs leading-relaxed text-muted-foreground prose prose-sm max-w-none dark:prose-invert [&_p]:my-0.5 [&_pre]:overflow-x-auto">
                <ReactMarkdown>{source.content}</ReactMarkdown>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
