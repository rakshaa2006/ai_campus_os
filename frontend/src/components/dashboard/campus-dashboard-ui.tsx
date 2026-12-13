"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Calendar, RefreshCw, Sparkles } from "lucide-react";
import { cn } from "cn";

export interface DashboardMetricCounter {
  label: string;
  value: number | string;
  dotColor: string;
  href?: string;
}

export interface DashboardStatusCardItem {
  id: string;
  title: string;
  detail?: string;
  count: number;
  variant: "blue" | "emerald" | "amber" | "rose";
  href: string;
}

export interface ActivityChartPoint {
  label: string;
  value: number;
  unitLabel?: string;
}

export function DashboardTopBar({
  title,
  subtitle,
  roleLabel,
  todayLabel,
  isRefreshing,
  onRefresh,
  primaryAction,
}: {
  title: string;
  subtitle: string;
  roleLabel: string;
  todayLabel?: string;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  primaryAction?: { label: string; href: string };
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-border pb-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/12 dark:text-sky-300">
              <span className="size-1.5 rounded-full bg-sky-500 dark:bg-sky-400" />
              {roleLabel}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {subtitle}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {todayLabel && (
            <div className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs text-muted-foreground shadow-2xs">
              <Calendar className="size-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span className="font-medium text-foreground">{todayLabel}</span>
            </div>
          )}

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              title="Refresh dashboard data"
              aria-label="Refresh dashboard data"
            >
              <RefreshCw
                className={cn("size-3.5", isRefreshing && "animate-spin text-sky-500")}
                aria-hidden="true"
              />
            </button>
          )}

          <Link
            href="/assistant"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-sky-500/40 hover:bg-secondary"
          >
            <Sparkles className="size-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Ask AI</span>
          </Link>

          {primaryAction && (
            <Link
              href={primaryAction.href}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90"
            >
              <span>{primaryAction.label}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export function DashboardMetricStrip({
  metrics,
}: {
  metrics: DashboardMetricCounter[];
}) {
  return (
    <div
      className={cn(
        "grid gap-3 border-b border-border pb-4 pt-3",
        metrics.length === 5
          ? "grid-cols-2 sm:grid-cols-5"
          : "grid-cols-2 sm:grid-cols-4"
      )}
    >
      {metrics.map((metric) => {
        const inner = (
          <>
            <div className="mb-1 flex items-center gap-1.5">
              <span className={cn("size-1.5 shrink-0 rounded-full", metric.dotColor)} />
              <span className="truncate text-[11px] font-medium text-muted-foreground">
                {metric.label}
              </span>
            </div>
            <span className="font-mono text-lg font-bold tracking-tight text-foreground sm:text-xl">
              {metric.value}
            </span>
          </>
        );

        if (metric.href) {
          return (
            <Link
              key={metric.label}
              href={metric.href}
              className="group flex flex-col rounded-lg px-2 py-1 transition-colors hover:bg-secondary/70"
            >
              {inner}
            </Link>
          );
        }

        return (
          <div key={metric.label} className="flex flex-col px-2 py-1">
            {inner}
          </div>
        );
      })}
    </div>
  );
}

export function CampusActivitySplineChart({
  data,
  caption,
}: {
  data: ActivityChartPoint[];
  caption?: string;
}) {
  const safeData = React.useMemo(
    () =>
      data.length >= 2
        ? data
        : [
            { label: "Earlier", value: 0, unitLabel: "items" },
            { label: "Today", value: 0, unitLabel: "items" },
          ],
    [data]
  );

  const [activeIndex, setActiveIndex] = React.useState<number>(() =>
    Math.min(Math.floor(safeData.length / 2), safeData.length - 1)
  );
  const clampedActiveIndex = Math.max(0, Math.min(activeIndex, safeData.length - 1));

  const chartHeight = 148;
  const chartWidth = 560;
  const paddingX = 24;
  const paddingY = 20;

  const maxVal = Math.max(4, ...safeData.map((d) => d.value));

  const points = React.useMemo(() => {
    const usableWidth = chartWidth - paddingX * 2;
    const usableHeight = chartHeight - paddingY * 2;
    const step = usableWidth / Math.max(1, safeData.length - 1);

    return safeData.map((d, index) => {
      const x = paddingX + index * step;
      const normalizedY = d.value / maxVal;
      const y = chartHeight - paddingY - normalizedY * usableHeight;
      return { ...d, x, y };
    });
  }, [safeData, maxVal]);

  const { linePath, areaPath } = React.useMemo(() => {
    if (points.length < 2) return { linePath: "", areaPath: "" };

    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const curr = points[i];
      const next = points[i + 1];
      const cp1x = curr.x + (next.x - curr.x) / 2;
      const cp1y = curr.y;
      const cp2x = curr.x + (next.x - curr.x) / 2;
      const cp2y = next.y;
      d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${next.x} ${next.y}`;
    }

    const last = points[points.length - 1];
    const first = points[0];
    const area = `${d} L ${last.x} ${chartHeight - paddingY} L ${first.x} ${
      chartHeight - paddingY
    } Z`;

    return { linePath: d, areaPath: area };
  }, [points]);

  const activePoint = points[clampedActiveIndex] ?? points[0];
  const gradientId = React.useId().replace(/:/g, "");
  const glowId = React.useId().replace(/:/g, "");

  return (
    <div className="relative pt-3">
      {caption && (
        <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{caption}</span>
          <span className="font-mono text-[10px] text-sky-600 dark:text-sky-400">
            Interactive timeline
          </span>
        </div>
      )}

      <div className="flex items-stretch">
        {/* Y-axis markers */}
        <div className="flex h-32 select-none flex-col justify-between pr-2.5 font-mono text-[10px] text-muted-foreground">
          <span>{maxVal}</span>
          <span>{Math.round(maxVal * 0.66)}</span>
          <span>{Math.round(maxVal * 0.33)}</span>
          <span>0</span>
        </div>

        {/* Chart SVG */}
        <div className="relative h-32 flex-1">
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
            aria-label={caption ?? "Campus activity timeline"}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.32" />
                <stop offset="65%" stopColor="#38bdf8" stopOpacity="0.09" />
                <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
              </linearGradient>
              <filter id={glowId} x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow
                  dx="0"
                  dy="2"
                  stdDeviation="3"
                  floodColor="#0ea5e9"
                  floodOpacity="0.45"
                />
              </filter>
            </defs>

            {[20, 56, 92, 128].map((y, idx) => (
              <line
                key={idx}
                x1={paddingX}
                y1={y}
                x2={chartWidth - paddingX}
                y2={y}
                className="stroke-slate-900/[0.06] dark:stroke-white/[0.06]"
                strokeDasharray="3 3"
              />
            ))}

            <path d={areaPath} fill={`url(#${gradientId})`} />

            <path
              d={linePath}
              fill="none"
              stroke="#0ea5e9"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter={`url(#${glowId})`}
            />

            <line
              x1={activePoint.x}
              y1={paddingY}
              x2={activePoint.x}
              y2={chartHeight - paddingY}
              stroke="#38bdf8"
              strokeOpacity="0.45"
              strokeWidth="1.25"
              strokeDasharray="2 2"
            />

            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r="4.5"
              className="fill-sky-400 stroke-background stroke-2"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r="8.5"
              fill="none"
              stroke="#38bdf8"
              strokeOpacity="0.35"
              strokeWidth="1.5"
            />
          </svg>

          {/* Hover points */}
          <div className="absolute inset-0 flex justify-between">
            {points.map((point, idx) => (
              <button
                key={`${point.label}-${idx}`}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onFocus={() => setActiveIndex(idx)}
                onClick={() => setActiveIndex(idx)}
                className="h-full flex-1 cursor-pointer opacity-0"
                aria-label={`${point.label}: ${point.value} ${point.unitLabel ?? "items"}`}
              />
            ))}
          </div>

          {/* Floating tooltip */}
          <div
            className="pointer-events-none absolute -top-1 flex -translate-x-1/2 items-center gap-1 rounded-md border border-border bg-popover px-2 py-0.5 font-mono text-[10px] text-sky-600 shadow-sm transition-all duration-150 dark:border-neutral-700/80 dark:bg-neutral-800 dark:text-sky-300"
            style={{ left: `${(activePoint.x / chartWidth) * 100}%` }}
          >
            <span className="font-semibold">{activePoint.value}</span>
            <span className="text-muted-foreground">
              {activePoint.unitLabel ?? "items"}
            </span>
          </div>
        </div>
      </div>

      {/* X-axis labels */}
      <div className="flex justify-between pl-7 pr-4 pt-1.5 font-mono text-[10px] text-muted-foreground select-none">
        {points.map((point, idx) => (
          <span
            key={`${point.label}-x-${idx}`}
            className={cn(
              "transition-colors",
              idx === clampedActiveIndex && "font-semibold text-sky-600 dark:text-sky-400"
            )}
          >
            {point.label}
          </span>
        ))}
      </div>
    </div>
  );
}

const STATUS_VARIANT_STYLES: Record<
  DashboardStatusCardItem["variant"],
  { card: string; dot: string; detail: string; count: string }
> = {
  blue: {
    card: "border-blue-500/25 bg-gradient-to-r from-blue-500/10 via-sky-500/5 to-transparent hover:border-blue-500/45 dark:from-slate-900/90 dark:via-blue-950/45 dark:to-slate-900/80 dark:border-blue-500/30",
    dot: "bg-blue-500 dark:bg-sky-400",
    detail: "text-blue-700/80 dark:text-sky-300/80",
    count: "text-blue-700 dark:text-sky-200",
  },
  emerald: {
    card: "border-emerald-500/25 bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent hover:border-emerald-500/45 dark:from-emerald-950/60 dark:via-emerald-900/35 dark:to-emerald-950/25 dark:border-emerald-500/35",
    dot: "bg-emerald-500 dark:bg-emerald-400",
    detail: "text-emerald-700/80 dark:text-emerald-300/80",
    count: "text-emerald-700 dark:text-emerald-300",
  },
  amber: {
    card: "border-amber-500/25 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent hover:border-amber-500/45 dark:from-amber-950/50 dark:via-amber-900/25 dark:to-neutral-900/60 dark:border-amber-500/30",
    dot: "bg-amber-500 dark:bg-amber-400",
    detail: "text-amber-700/80 dark:text-amber-300/80",
    count: "text-amber-700 dark:text-amber-200",
  },
  rose: {
    card: "border-rose-500/25 bg-gradient-to-r from-rose-500/10 via-rose-500/5 to-transparent hover:border-rose-500/45 dark:from-rose-950/45 dark:via-neutral-900/60 dark:to-neutral-900/40 dark:border-rose-500/25",
    dot: "bg-rose-500 dark:bg-rose-400",
    detail: "text-rose-700/80 dark:text-rose-300/80",
    count: "text-rose-700 dark:text-rose-200",
  },
};

export function DashboardStatusCardsPanel({
  title = "Workspace status",
  items,
  footerLabel,
  footerAction,
}: {
  title?: string;
  items: DashboardStatusCardItem[];
  footerLabel: string;
  footerAction: { label: string; href: string };
}) {
  return (
    <article
      aria-label={title}
      className="flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 dark:bg-neutral-900/55"
    >
      <div>
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            {title}
          </h2>
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Live
          </span>
        </div>

        <div className="mt-3.5 space-y-2.5">
          {items.map((item) => {
            const styles = STATUS_VARIANT_STYLES[item.variant];
            return (
              <Link
                key={item.id}
                href={item.href}
                className={cn(
                  "group flex items-center justify-between gap-3 rounded-lg border p-3 transition-all",
                  styles.card
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={cn("size-2 shrink-0 rounded-full", styles.dot)} />
                  <div className="min-w-0">
                    <span className="text-xs font-medium text-foreground">
                      {item.title}
                    </span>
                    {item.detail && (
                      <span className={cn("ml-2 font-mono text-[10px]", styles.detail)}>
                        {item.detail}
                      </span>
                    )}
                  </div>
                </div>
                <span
                  className={cn(
                    "shrink-0 font-mono text-base font-bold tracking-tight sm:text-lg",
                    styles.count
                  )}
                >
                  {item.count}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-[11px] text-muted-foreground">
        <span>{footerLabel}</span>
        <Link
          href={footerAction.href}
          className="inline-flex items-center gap-0.5 font-medium text-foreground transition-colors hover:text-sky-600 dark:hover:text-sky-400"
        >
          <span>{footerAction.label}</span>
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
