import * as React from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ErrorStateProps {
  title?: string;
  description?: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = "Something went wrong",
  description = "An error occurred while loading this campus module. Please try again or contact IT support.",
  retryLabel = "Try again",
  onRetry,
  className = "",
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={`grid gap-4 border-t-2 border-destructive/70 border-b border-b-border py-8 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center ${className}`}
    >
      <div className="flex size-11 items-center justify-center border border-destructive/40 text-destructive">
        <AlertTriangle className="size-4" aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-1">
        <h3 className="font-serif text-[19px] leading-snug tracking-[-0.01em] text-foreground">
          {title}
        </h3>
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {onRetry && (
        <Button
          size="sm"
          variant="outline"
          onClick={onRetry}
          className="h-10 justify-self-start sm:justify-self-end"
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
