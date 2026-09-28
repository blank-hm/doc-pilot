"use client";

import { useState } from "react";
import { useProvider } from "@/hooks/useProvider";
import { cn } from "@/lib/utils";
import { Bot, ChevronDown, Check, Loader2 } from "lucide-react";

export function ModelSelector() {
  const { providerConfig, isLoading, switchProvider, isSwitching } = useProvider();
  const [open, setOpen] = useState(false);

  if (isLoading || !providerConfig) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span className="text-xs">加载中...</span>
      </div>
    );
  }

  const { activeProvider, availableProviders } = providerConfig;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        disabled={isSwitching}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm hover:bg-accent transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="w-3.5 h-3.5 flex-shrink-0 text-primary" />
          <span className="text-xs font-medium truncate">
            {activeProvider.displayName}
          </span>
        </div>
        {isSwitching ? (
          <Loader2 className="w-3 h-3 animate-spin flex-shrink-0" />
        ) : (
          <ChevronDown
            className={cn(
              "w-3 h-3 flex-shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180"
            )}
          />
        )}
      </button>

      {open && (
        <div className="absolute bottom-full left-0 right-0 mb-1 bg-popover border rounded-lg shadow-md overflow-hidden z-50">
          <div className="px-3 py-1.5 border-b">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              切换模型
            </span>
          </div>
          {availableProviders.map((provider) => (
            <button
              key={provider.name}
              onClick={() => {
                if (provider.name !== activeProvider.name) {
                  switchProvider(provider.name);
                }
                setOpen(false);
              }}
              className={cn(
                "w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-accent transition-colors",
                provider.name === activeProvider.name && "bg-accent/50"
              )}
            >
              <div className="flex items-center gap-2">
                <Bot className="w-3.5 h-3.5 text-muted-foreground" />
                <span>{provider.displayName}</span>
              </div>
              {provider.name === activeProvider.name && (
                <Check className="w-3 h-3 text-primary" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
