"use client";

import { useState } from "react";
import type { Message } from "@doc-pilot/shared";
import { AlertCircle, Sparkles, ThumbsUp, ThumbsDown, Copy, Check } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Sources } from "./Sources";
import { apiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toastStore";

interface MessageBubbleProps {
  message: Message;
}

const NEGATIVE_REASONS = [
  "检索不相关",
  "回答不准确",
  "信息过时",
  "其他",
];

export function MessageBubble({ message }: MessageBubbleProps) {
  const isUser = message.role === "user";
  const isError = message.role === "error";
  const [feedback, setFeedback] = useState<string | null | undefined>(message.feedback);
  const [showReasons, setShowReasons] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleFeedback = async (type: "positive" | "negative") => {
    if (type === "negative") {
      setShowReasons(true);
      return;
    }
    setFeedback(type);
    setShowReasons(false);
    try {
      await apiClient.submitFeedback(message.id, type);
    } catch {
      // Silently fail
    }
  };

  const handleReason = async (reason: string) => {
    setFeedback("negative");
    setShowReasons(false);
    try {
      await apiClient.submitFeedback(message.id, "negative", reason);
    } catch {
      // Silently fail
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    toast.success("已复制到剪贴板");
    setTimeout(() => setCopied(false), 2000);
  };

  if (isError) {
    return (
      <div className="flex min-w-0 items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-destructive">
          {message.content}
        </p>
      </div>
    );
  }

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[75%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground shadow-sm">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <div className="group flex min-w-0 gap-3">
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Sparkles className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="break-words text-sm leading-relaxed prose prose-sm max-w-none dark:prose-invert">
          <ReactMarkdown>{message.content}</ReactMarkdown>
        </div>
        {message.sources && <Sources sources={message.sources} />}

        {/* Action bar: feedback + copy */}
        <div className="mt-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            onClick={handleCopy}
            className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            title="复制"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          </button>
          <button
            onClick={() => handleFeedback("positive")}
            className={cn(
              "grid h-6 w-6 place-items-center rounded hover:bg-muted",
              feedback === "positive"
                ? "text-emerald-500"
                : "text-muted-foreground hover:text-foreground"
            )}
            title="有帮助"
          >
            <ThumbsUp className="h-3 w-3" />
          </button>
          <button
            onClick={() => handleFeedback("negative")}
            className={cn(
              "grid h-6 w-6 place-items-center rounded hover:bg-muted",
              feedback === "negative"
                ? "text-destructive"
                : "text-muted-foreground hover:text-foreground"
            )}
            title="无帮助"
          >
            <ThumbsDown className="h-3 w-3" />
          </button>
        </div>

        {/* Negative feedback reasons */}
        {showReasons && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/40 p-2">
            <span className="text-[11px] text-muted-foreground">原因:</span>
            {NEGATIVE_REASONS.map((r) => (
              <button
                key={r}
                onClick={() => handleReason(r)}
                className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/10 hover:text-primary"
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
