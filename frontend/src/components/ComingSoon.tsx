import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ComingSoonProps {
  moduleName: string;
  badge?: string;
  description: string;
  upcomingFeatures?: string[];
  icon?: React.ComponentType<{ className?: string }>;
}

export function ComingSoon({
  moduleName,
  badge = "Batch 2 preview",
  description,
  upcomingFeatures = [],
  icon: Icon = Clock,
}: ComingSoonProps) {
  return (
    <div className="animate-entrance space-y-8">
      <header className="border-b border-border pb-6">
        <p className="eyebrow">Module status</p>
        <h1 className="page-title mt-4">{moduleName}</h1>
        <p className="lede mt-3 max-w-xl">{description}</p>
        <p className="mono-label mt-4 text-[10px] text-accent-foreground">{badge}</p>
      </header>

      <div className="grid gap-8 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
        <div className="flex size-14 items-center justify-center border border-border text-muted-foreground">
          <Icon className="size-5" aria-hidden="true" />
        </div>

        {upcomingFeatures.length > 0 ? (
          <div className="space-y-3">
            <p className="mono-label text-[10px]">Planned functionality</p>
            <ol className="border-t border-border">
              {upcomingFeatures.map((feature, index) => (
                <li
                  key={feature}
                  className="flex items-baseline gap-3 border-b border-border py-3"
                >
                  <span className="mono-data text-[10px] text-muted-foreground">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="text-[13px] leading-relaxed">{feature}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            This module has no planned functionality listed yet.
          </p>
        )}
      </div>

      <Button asChild variant="outline" className="h-10 gap-2">
        <Link href="/dashboard">
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>Return to dashboard</span>
        </Link>
      </Button>
    </div>
  );
}
