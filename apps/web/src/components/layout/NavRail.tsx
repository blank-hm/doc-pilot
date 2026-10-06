"use client";

import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/uiStore";
import { useAuthStore } from "@/stores/authStore";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  MessageSquare,
  FileText,
  Layers,
  BarChart3,
  Gauge,
  ScrollText,
  Sparkles,
  GitCompare,
  Bot,
  LogOut,
  UserCircle,
} from "lucide-react";

export type AppView = "chat" | "documents" | "chunks" | "review" | "metrics" | "split-compare" | "agent";

const NAV_ITEMS: { key: AppView; label: string; icon: typeof MessageSquare }[] =
  [
    { key: "chat", label: "智能对话", icon: MessageSquare },
    { key: "agent", label: "Agent 模式", icon: Bot },
    { key: "documents", label: "文档管理", icon: FileText },
    { key: "chunks", label: "文档分块列表", icon: Layers },
    { key: "split-compare", label: "切分策略对比", icon: GitCompare },
    { key: "review", label: "检索评审看板", icon: BarChart3 },
    { key: "metrics", label: "检索质量评估", icon: Gauge },
  ];

interface NavRailProps {
  activeView: AppView;
  onViewChange: (view: AppView) => void;
}

/** 左侧图标导航栏：带悬浮提示的主导航。 */
export function NavRail({ activeView, onViewChange }: NavRailProps) {
  const { setLogsOpen } = useUiStore();
  const { user, logout } = useAuthStore();
  const { setAuthOpen } = useUiStore();

  return (
    <nav className="flex h-full w-14 flex-col items-center border-r bg-card py-3">
      {/* 品牌标识 */}
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="grid h-9 w-9 cursor-default place-items-center rounded-xl bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-sm">
            <Sparkles className="h-[18px] w-[18px]" />
          </div>
        </TooltipTrigger>
        <TooltipContent side="right">Doc Pilot · 知识库问答助手</TooltipContent>
      </Tooltip>

      <Separator className="my-3 w-6" />

      {/* 主视图 */}
      <div className="flex flex-col gap-1">
        {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
          <Tooltip key={key}>
            <TooltipTrigger asChild>
              <Button
                variant={activeView === key ? "secondary" : "ghost"}
                size="icon"
                className={cn(
                  "rounded-xl",
                  activeView === key &&
                    "text-primary bg-primary/10 hover:bg-primary/15 hover:text-primary"
                )}
                onClick={() => onViewChange(key)}
              >
                <Icon />
                <span className="sr-only">{label}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">{label}</TooltipContent>
          </Tooltip>
        ))}
      </div>

      {/* 底部工具 */}
      <div className="mt-auto flex flex-col gap-1">
        {/* 用户信息 / 登录状态 */}
        {user ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="rounded-xl"
                onClick={logout}
              >
                <LogOut />
                <span className="sr-only">退出登录</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              <div className="text-center">
                <p className="text-xs font-medium">{user.name}</p>
                <p className="text-xs text-muted-foreground">点击退出</p>
              </div>
            </TooltipContent>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="rounded-xl"
                onClick={() => setAuthOpen(true)}
              >
                <UserCircle className="h-5 w-5" />
                <span className="sr-only">登录</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">点击登录</TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="rounded-xl"
              onClick={() => setLogsOpen(true)}
            >
              <ScrollText />
              <span className="sr-only">日志与监控</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">日志与监控</TooltipContent>
        </Tooltip>
      </div>
    </nav>
  );
}
