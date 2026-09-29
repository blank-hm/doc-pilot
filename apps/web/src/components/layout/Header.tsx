"use client";

import { Separator } from "@/components/ui/separator";
import { KnowledgeBaseSwitcher } from "@/components/knowledge/KnowledgeBaseSwitcher";
import { ModelSelector } from "@/components/layout/ModelSelector";

interface HeaderProps {
  title: string;
  description?: string;
}

/** Global top bar: knowledge base switcher, current view title, model selector. */
export function Header({ title, description }: HeaderProps) {
  return (
    <header className="flex h-14 flex-shrink-0 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur">
      <KnowledgeBaseSwitcher />
      <Separator orientation="vertical" className="!h-5" />
      <div className="flex min-w-0 items-baseline gap-2">
        <h1 className="text-sm font-semibold">{title}</h1>
        {description && (
          <span className="hidden truncate text-xs text-muted-foreground md:inline">
            {description}
          </span>
        )}
      </div>
      <div className="ml-auto flex items-center gap-2">
        <ModelSelector />
      </div>
    </header>
  );
}
