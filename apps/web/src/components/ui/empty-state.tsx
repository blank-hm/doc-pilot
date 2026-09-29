import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  badge?: string;
  action?: React.ReactNode;
  className?: string;
}

/** Unified empty / placeholder state used across views. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  badge,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-16 text-center",
        className
      )}
    >
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
        <Icon className="h-6 w-6" />
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-center gap-2">
          <h3 className="text-base font-semibold">{title}</h3>
          {badge && (
            <Badge variant="secondary" className="text-muted-foreground">
              {badge}
            </Badge>
          )}
        </div>
        {description && (
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}
