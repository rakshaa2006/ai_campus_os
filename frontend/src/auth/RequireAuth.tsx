"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { BrandBadge } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

function AppShellSkeleton() {
  return (
    <div
      className="flex min-h-screen w-full bg-background text-foreground"
      role="status"
      aria-label="Loading campus session"
    >
      <aside className="hidden w-64 shrink-0 border-r border-border bg-sidebar p-4 md:flex md:flex-col md:justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 border-b border-border pb-4">
            <Skeleton className="size-7 rounded-lg" />
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-2.5 w-16" />
            </div>
          </div>
          <div className="space-y-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        </div>
        <div className="space-y-2 border-t border-border pt-3">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Skeleton className="size-8" />
            <Skeleton className="h-3 w-28" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="size-8" />
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-32" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 space-y-8 p-4 sm:p-6 lg:px-10 lg:py-8">
          <div className="space-y-3 border-b border-border pb-7">
            <Skeleton className="h-3 w-44" />
            <Skeleton className="h-10 w-72" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </main>
      </div>
    </div>
  );
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const {
    session,
    profile,
    loading,
    profileError,
    signOut,
    refreshProfile,
  } = useAuth();
  const [signingOut, setSigningOut] = React.useState(false);

  React.useEffect(() => {
    if (!loading && !session) {
      router.replace("/login");
    }
  }, [loading, session, router]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      router.replace("/login");
    } finally {
      setSigningOut(false);
    }
  };

  if (loading || !session) {
    return <AppShellSkeleton />;
  }

  if (profile?.status === "suspended") {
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
          <p className="eyebrow">Account access</p>
          <div className="mt-6 flex items-center gap-3 border-b border-border pb-6 text-destructive">
            <ShieldAlert className="size-7 shrink-0" aria-hidden="true" />
            <span className="mono-label text-[10px] text-destructive">
              Status: Suspended
            </span>
          </div>

          <h1 className="page-title mt-8 text-[34px] sm:text-[40px]">
            Your account is suspended.
          </h1>
          <p className="lede mt-3 max-w-lg">
            Access to AI Campus OS has been suspended for{" "}
            <span className="text-foreground">{profile.email}</span>. Contact
            your campus administrator if you believe this is a mistake.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="h-10 gap-2 cursor-pointer"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>{signingOut ? "Signing out..." : "Sign out"}</span>
            </Button>
            <Button asChild variant="outline" className="h-10">
              <Link href="/">Back to overview</Link>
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

  if (!profile) {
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
          <p className="eyebrow">Profile record</p>
          <h1 className="page-title mt-6 text-[32px] sm:text-[38px]">
            Unable to load your profile.
          </h1>
          <p className="mt-3 flex items-center gap-2 text-sm text-destructive">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            <span>
              {profileError ??
                "Your campus profile row could not be loaded from the database."}
            </span>
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={() => void refreshProfile()}
              className="h-10 gap-2 cursor-pointer"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              <span>Retry</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleSignOut}
              disabled={signingOut}
              className="h-10 gap-2 cursor-pointer"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>{signingOut ? "Signing out..." : "Sign out"}</span>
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

  return <>{children}</>;
}
