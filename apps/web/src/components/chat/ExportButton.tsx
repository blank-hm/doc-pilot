"use client";

import { useState } from "react";
import type { Message } from "@doc-pilot/shared";
import { Button } from "@/components/ui/button";
import { Download, Loader2 } from "lucide-react";
import { toast } from "@/stores/toastStore";

interface ExportButtonProps {
  messages: Message[];
  conversationTitle: string;
}

/**
 * Export a conversation as a well-formatted Markdown file.
 * Includes citations/sources for each assistant message.
 */
export function ExportButton({ messages, conversationTitle }: ExportButtonProps) {
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const md = buildMarkdown(messages, conversationTitle);
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${sanitizeFilename(conversationTitle)}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("对话已导出为 Markdown 文件");
    } catch (err) {
      toast.error("导出失败", err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  if (messages.length === 0) return null;

  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      onClick={handleExport}
      disabled={exporting}
    >
      {exporting ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : (
        <Download className="h-3 w-3" />
      )}
      导出
    </Button>
  );
}

function buildMarkdown(messages: Message[], title: string): string {
  const lines: string[] = [];
  const now = new Date().toLocaleString("zh-CN");

  lines.push(`# ${title}`);
  lines.push("");
  lines.push(`> 导出时间: ${now} | 由 Doc Pilot 生成`);
  lines.push("");
  lines.push("---");
  lines.push("");

  for (const msg of messages) {
    if (msg.role === "user") {
      lines.push(`## 🙋 用户`);
      lines.push("");
      lines.push(msg.content);
      lines.push("");
    } else if (msg.role === "assistant") {
      lines.push(`## 🤖 助手`);
      lines.push("");
      lines.push(msg.content);
      lines.push("");

      if (msg.sources && msg.sources.length > 0) {
        lines.push("### 引用来源");
        lines.push("");
        msg.sources.forEach((source, i) => {
          lines.push(`${i + 1}. **${source.documentName}** (相关度: ${(source.score * 100).toFixed(1)}%)`);
          lines.push(`   > ${source.content.slice(0, 150)}${source.content.length > 150 ? "..." : ""}`);
          lines.push("");
        });
      }
    } else if (msg.role === "error") {
      lines.push(`## ⚠️ 错误`);
      lines.push("");
      lines.push(msg.content);
      lines.push("");
    }

    lines.push("---");
    lines.push("");
  }

  lines.push(`*共 ${messages.filter((m) => m.role === "user").length} 轮对话*`);

  return lines.join("\n");
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*]/g, "")
    .replace(/\s+/g, "_")
    .slice(0, 50) || "conversation";
}
