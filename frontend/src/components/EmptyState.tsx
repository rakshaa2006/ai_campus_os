import * as React from "react";
import { FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EmptyStateProps {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  icon: Icon = FolderOpen,
  title,
  description,
  actionLabel,
  onAction,
  className = "",
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={`section-head grid gap-4 py-8 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center ${className}`}
    >
      <div className="flex size-11 items-center justify-center border border-border text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-1">
        <h3 className="font-serif text-[19px] leading-snug tracking-[-0.01em] text-foreground">
          {title}
        </h3>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {actionLabel && onAction && (
        <Button size="sm" onClick={onAction} className="h-10 justify-self-start sm:justify-self-end">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
