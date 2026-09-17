"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { useChatStore } from "@/stores/chatStore";
import { useChat } from "@/hooks/useChat";
import { cn } from "@/lib/utils";
import { MessageSquare, Plus, Trash2, Loader2 } from "lucide-react";
import type { Conversation } from "@knowledge-chat/shared";

interface ConversationListProps {
  knowledgeBaseId: string;
}

export function ConversationList({ knowledgeBaseId }: ConversationListProps) {
  const queryClient = useQueryClient();
  const { currentConversation, setCurrentConversation } = useChatStore();
  const { loadMessages } = useChat();

  const { data: conversations, isLoading } = useQuery({
    queryKey: ["conversations", knowledgeBaseId],
    queryFn: async () => {
      const res = await apiClient.getConversations(knowledgeBaseId);
      return res.data as Conversation[];
    },
  });

  const handleCreate = async () => {
    const res = await apiClient.createConversation(knowledgeBaseId);
    if (res.success) {
      queryClient.invalidateQueries({
        queryKey: ["conversations", knowledgeBaseId],
      });
      const newConv = res.data as Conversation;
      setCurrentConversation(newConv);
    }
  };

  const handleSelect = (conv: Conversation) => {
    setCurrentConversation(conv);
    loadMessages(conv.id);
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await apiClient.deleteConversation(id);
    queryClient.invalidateQueries({
      queryKey: ["conversations", knowledgeBaseId],
    });
    if (currentConversation?.id === id) {
      setCurrentConversation(null);
    }
  };

  return (
    <div className="space-y-2">
      <button
        onClick={handleCreate}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-accent transition-colors"
      >
        <Plus className="w-4 h-4" />
        新建对话
      </button>

      {isLoading ? (
        <div className="flex justify-center py-4">
          <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
        </div>
      ) : conversations && conversations.length > 0 ? (
        <div className="space-y-1">
          {conversations.map((conv) => (
            <div
              key={conv.id}
              onClick={() => handleSelect(conv)}
              className={cn(
                "flex items-center justify-between px-3 py-2 rounded-lg cursor-pointer transition-colors group",
                currentConversation?.id === conv.id
                  ? "bg-accent text-accent-foreground"
                  : "hover:bg-accent/50"
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <MessageSquare className="w-4 h-4 flex-shrink-0" />
                <span className="text-sm truncate">{conv.title}</span>
              </div>
              <button
                onClick={(e) => handleDelete(conv.id, e)}
                className="p-1 rounded opacity-0 group-hover:opacity-100 hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-all"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground text-center py-4">
          暂无对话
        </p>
      )}
    </div>
  );
}
