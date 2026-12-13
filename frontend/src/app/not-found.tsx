import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandBadge } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/layout/theme-toggle";

export default function NotFound() {
  return (
    <div className="flex min-h-screen w-full flex-col justify-between bg-background p-6 text-foreground sm:p-12">
      <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 border-b border-border pb-4">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandBadge size="sm" />
          <span className="text-[15px] font-semibold leading-none tracking-tight">
            AI Campus OS
          </span>
        </Link>
        <ThemeToggle />
      </div>

      <main className="mx-auto w-full max-w-2xl py-12">
        <p className="eyebrow">Errata</p>
        <div className="mt-6 flex items-end gap-6 border-b border-border pb-6">
          <span className="font-serif text-[104px] leading-[0.8] tracking-[-0.05em] text-foreground sm:text-[132px]">
            404
          </span>
          <p className="mono-label pb-3 text-[10px]">Page not on record</p>
        </div>

        <h1 className="page-title mt-8 text-[34px] sm:text-[40px]">
          This page is not in the register.
        </h1>
        <p className="lede mt-3 max-w-lg">
          The resource you requested does not exist, has expired, or was relocated
          during a records update.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button asChild className="h-10 gap-2">
            <Link href="/dashboard">
              <Home className="size-3.5" aria-hidden="true" />
              <span>Go to dashboard</span>
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-10 gap-2">
            <Link href="/">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Back to overview</span>
            </Link>
          </Button>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-2xl border-t border-border pt-4">
        <p className="mono-label text-[10px]">
          AI Campus OS · Institutional information system
        </p>
      </footer>
    </div>
  );
}
