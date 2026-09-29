"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { useChatStore } from "@/stores/chatStore";
import { useUiStore } from "@/stores/uiStore";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Check,
  ChevronsUpDown,
  FolderOpen,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import type { KnowledgeBase } from "@doc-pilot/shared";

/** Header dropdown to switch / create / delete knowledge bases. */
export function KnowledgeBaseSwitcher() {
  const queryClient = useQueryClient();
  const { currentKnowledgeBase, setCurrentKnowledgeBase } = useChatStore();
  const { kbCreateOpen, setKbCreateOpen } = useUiStore();
  const [newKBName, setNewKBName] = useState("");
  const [newKBDesc, setNewKBDesc] = useState("");

  const { data: knowledgeBases, isLoading } = useQuery({
    queryKey: ["knowledge-bases"],
    queryFn: async () => {
      const res = await apiClient.getKnowledgeBases();
      return res.data as KnowledgeBase[];
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: { name: string; description?: string }) => {
      return apiClient.createKnowledgeBase(data);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-bases"] });
      setKbCreateOpen(false);
      setNewKBName("");
      setNewKBDesc("");
      if (res.success) {
        setCurrentKnowledgeBase(res.data as KnowledgeBase);
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.deleteKnowledgeBase(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["knowledge-bases"] });
      if (currentKnowledgeBase) {
        setCurrentKnowledgeBase(null);
      }
    },
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="w-52 justify-between gap-2 font-normal"
          >
            <span className="flex min-w-0 items-center gap-2">
              <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">
                {currentKnowledgeBase?.name ?? "选择知识库"}
              </span>
            </span>
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            ) : (
              <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel>知识库</DropdownMenuLabel>
          {knowledgeBases?.map((kb) => (
            <DropdownMenuItem
              key={kb.id}
              className="group pr-1"
              onSelect={() => setCurrentKnowledgeBase(kb)}
            >
              <FolderOpen />
              <span className="min-w-0 flex-1 truncate">{kb.name}</span>
              {currentKnowledgeBase?.id === kb.id ? (
                <Check className="text-primary" />
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        deleteMutation.mutate(kb.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.stopPropagation();
                          e.preventDefault();
                          deleteMutation.mutate(kb.id);
                        }
                      }}
                      className="rounded-md p-1 opacity-0 transition-opacity hover:bg-destructive/10 group-hover:opacity-100 [&_svg]:hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>删除知识库</TooltipContent>
                </Tooltip>
              )}
            </DropdownMenuItem>
          ))}
          {knowledgeBases && knowledgeBases.length > 0 && (
            <DropdownMenuSeparator />
          )}
          <DropdownMenuItem onSelect={() => setKbCreateOpen(true)}>
            <Plus />
            新建知识库
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Create knowledge base dialog */}
      <Dialog open={kbCreateOpen} onOpenChange={setKbCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>新建知识库</DialogTitle>
            <DialogDescription>
              知识库用于承载文档与对话，创建后即可上传文档并开始问答。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              autoFocus
              placeholder="知识库名称"
              value={newKBName}
              onChange={(e) => setNewKBName(e.target.value)}
            />
            <Input
              placeholder="描述（可选）"
              value={newKBDesc}
              onChange={(e) => setNewKBDesc(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setKbCreateOpen(false)}
            >
              取消
            </Button>
            <Button
              disabled={!newKBName.trim() || createMutation.isPending}
              onClick={() =>
                createMutation.mutate({
                  name: newKBName,
                  description: newKBDesc || undefined,
                })
              }
            >
              {createMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              创建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
