"use client";

import { useState, useRef, type KeyboardEvent } from "react";
import { SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface MessageInputProps {
  onSend: (message: string) => void;
  disabled?: boolean;
}

/** Floating composer card at the bottom of the chat view. */
export function MessageInput({ onSend, disabled }: MessageInputProps) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInput = () => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height =
        Math.min(textareaRef.current.scrollHeight, 200) + "px";
    }
  };

  return (
    <div className="px-6 pb-5 pt-2">
      <div className="w-full">
        <div className="rounded-2xl border bg-card shadow-sm transition-shadow focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-ring/25">
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onInput={handleInput}
            placeholder="输入你的问题，基于知识库为你解答..."
            disabled={disabled}
            rows={1}
            className="max-h-48 min-h-[44px] resize-none border-0 bg-transparent px-4 pt-3 shadow-none focus-visible:ring-0 focus-visible:border-transparent"
          />
          <div className="flex items-center justify-between px-3 pb-2.5">
            <span className="select-none pl-1 text-[11px] text-muted-foreground">
              Enter 发送 · Shift+Enter 换行
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon-sm"
                  className="rounded-lg"
                  onClick={handleSend}
                  disabled={disabled || !input.trim()}
                >
                  <SendHorizontal className="h-4 w-4" />
                  <span className="sr-only">发送</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">发送消息</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>
  );
}
