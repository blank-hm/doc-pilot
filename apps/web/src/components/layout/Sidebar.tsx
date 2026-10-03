"use client";

import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { useChatStore } from "@/stores/chatStore";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { MessageSquare, SquarePen, Trash2, Search } from "lucide-react";
import { stripMarkdown, type Conversation } from "@doc-pilot/shared";

interface ConversationListProps {
  knowledgeBaseId: string;
}

/** Secondary sidebar panel: conversation history of the active knowledge base. */
export function ConversationList({ knowledgeBaseId }: ConversationListProps) {
  const queryClient = useQueryClient();
  const { currentConversation, setCurrentConversation } = useChatStore();
  const [search, setSearch] = useState("");

  const { data: conversations, isLoading } = useQuery({
    queryKey: ["conversations", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getConversations(knowledgeBaseId);
      return res.data as Conversation[];
    },
  });

  const filtered = useMemo(() => {
    if (!conversations) return [];
    if (!search.trim()) return conversations;
    const q = search.toLowerCase();
    return conversations.filter((c) =>
      stripMarkdown(c.title).toLowerCase().includes(q)
    );
  }, [conversations, search]);

  const handleCreate = async () => {
    const res = await apiClient.createConversation(knowledgeBaseId);
    if (res.success) {
      queryClient.invalidateQueries({
        queryKey: ["conversations", knowledgeBaseId],
      });
      setCurrentConversation(res.data as Conversation);
    }
  };

  const handleDelete = async (id: string) => {
    await apiClient.deleteConversation(id);
    queryClient.invalidateQueries({
      queryKey: ["conversations", knowledgeBaseId],
    });
    if (currentConversation?.id === id) {
      setCurrentConversation(null);
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="space-y-2 p-3 pb-2">
        <Button variant="outline" className="w-full gap-2" onClick={handleCreate}>
          <SquarePen />
          新建对话
          <kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-[10px] font-normal text-muted-foreground sm:inline-block">
            ⌘N
          </kbd>
        </Button>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索对话..."
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      <ScrollArea className="flex-1 px-3 pb-3">
        {isLoading ? (
          <div className="space-y-2 pt-1">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-2/3" />
          </div>
        ) : filtered && filtered.length > 0 ? (
          <div className="space-y-0.5">
            {filtered.map((conv) => {
              const active = currentConversation?.id === conv.id;
              const plainTitle = stripMarkdown(conv.title);
              return (
                <div key={conv.id} className="group relative">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        className={cn(
                          "h-9 w-full justify-start gap-2 px-2.5 pr-9 font-normal",
                          active
                            ? "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
                            : "text-foreground/80 hover:text-foreground"
                        )}
                        onClick={() => setCurrentConversation(conv)}
                      >
                        <MessageSquare
                          className={cn(
                            "h-4 w-4 shrink-0",
                            active ? "text-primary" : "text-muted-foreground"
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate text-left">
                          {plainTitle}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="max-w-xs break-words">
                      {plainTitle}
                    </TooltipContent>
                  </Tooltip>
                  <div className="absolute right-1.5 top-1/2 -translate-y-1/2 opacity-0 transition-opacity group-hover:opacity-100">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => handleDelete(conv.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>删除对话</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            暂无对话，点击「新建对话」开始
          </p>
        )}
      </ScrollArea>
    </div>
  );
}
