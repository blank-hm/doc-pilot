"use client";

import { useProvider } from "@/hooks/useProvider";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
import { Bot, Check, ChevronDown, Loader2 } from "lucide-react";

/** Header dropdown for hot-switching the active LLM provider. */
export function ModelSelector() {
  const { providerConfig, isLoading, switchProvider, isSwitching } =
    useProvider();

  if (isLoading || !providerConfig) {
    return (
      <Button variant="ghost" size="sm" disabled className="gap-2">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        加载模型...
      </Button>
    );
  }

  const { activeProvider, availableProviders } = providerConfig;

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              disabled={isSwitching}
              className="gap-2 font-normal text-muted-foreground hover:text-foreground"
            >
              {isSwitching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Bot className="h-4 w-4 text-primary" />
              )}
              <span className="max-w-[140px] truncate">
                {activeProvider.displayName}
              </span>
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">切换模型提供商</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>切换模型</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {availableProviders.map((provider) => (
          <DropdownMenuItem
            key={provider.name}
            onSelect={() => {
              if (provider.name !== activeProvider.name) {
                switchProvider(provider.name);
              }
            }}
            className={cn(
              provider.name === activeProvider.name && "bg-accent/60"
            )}
          >
            <Bot />
            <span className="flex-1 truncate">{provider.displayName}</span>
            {provider.name === activeProvider.name && (
              <Check className="text-primary" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
