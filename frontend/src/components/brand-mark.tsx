import * as React from "react";
import { cn } from "cn";

export function BrandRotorIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-5 w-5", className)}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="2.75" className="fill-current" />
      <path
        d="M12 2.2C13.4 5.1 15.3 7.5 17.8 8C19.3 8.3 20.8 8 21.8 7C20.8 9.9 18.4 11.8 15.8 11.8C13.4 11.8 12 9.9 12 7V2.2Z"
        className="fill-current opacity-85"
      />
      <path
        d="M21.8 12C18.9 13.4 16.5 15.3 16 17.8C15.7 19.3 16 20.8 17 21.8C14.1 20.8 12.2 18.4 12.2 15.8C12.2 13.4 14.1 12 17 12H21.8Z"
        className="fill-current opacity-95"
      />
      <path
        d="M12 21.8C10.6 18.9 8.7 16.5 6.2 16C4.7 15.7 3.2 16 2.2 17C3.2 14.1 5.6 12.2 8.2 12.2C10.6 12.2 12 14.1 12 17V21.8Z"
        className="fill-current opacity-85"
      />
      <path
        d="M2.2 12C5.1 10.6 7.5 8.7 8 6.2C8.3 4.7 8 3.2 7 2.2C9.9 3.2 11.8 5.6 11.8 8.2C11.8 10.6 9.9 12 7 12H2.2Z"
        className="fill-current opacity-95"
      />
    </svg>
  );
}

export function BrandBadge({
  size = "md",
  className,
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizeClasses =
    size === "sm"
      ? "size-7 rounded-lg"
      : size === "lg"
        ? "size-12 rounded-2xl"
        : "size-8 rounded-xl";

  const iconClasses =
    size === "sm"
      ? "size-4"
      : size === "lg"
        ? "size-6"
        : "size-[18px]";

  return (
    <span
      className={cn(
        "group/brand inline-flex shrink-0 items-center justify-center border border-slate-800/80 bg-[#0b1220] text-cyan-300 shadow-sm dark:border-sky-500/30 dark:bg-sky-500/12 dark:text-sky-300",
        sizeClasses,
        className
      )}
    >
      <BrandRotorIcon
        className={cn(
          "transition-transform duration-500 group-hover/brand:rotate-45",
          iconClasses
        )}
      />
    </span>
  );
}
