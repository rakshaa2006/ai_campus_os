"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Sun, Moon, Monitor } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useMounted } from "@/hooks/use-mounted";
import { cn } from "cn";

interface ThemeToggleProps {
  className?: string;
}

const OPTIONS = {
  light: { Icon: Sun, label: "Light theme", next: "dark" },
  dark: { Icon: Moon, label: "Dark theme", next: "system" },
  system: { Icon: Monitor, label: "System theme", next: "light" },
} as const;

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();

  const current = mounted && theme && theme in OPTIONS ? (theme as keyof typeof OPTIONS) : "system";
  const { Icon, label, next } = OPTIONS[current];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => setTheme(next)}
          aria-label={`${label}. Switch to ${next} theme.`}
          className={cn(
            "inline-flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card/60 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
            className
          )}
        >
          <Icon className="size-4" strokeWidth={1.7} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        <p className="font-mono text-[10px] uppercase tracking-[0.12em]">
          {label} · next: {next}
        </p>
      </TooltipContent>
    </Tooltip>
  );
}

