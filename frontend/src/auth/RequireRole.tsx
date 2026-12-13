"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { UserRole } from "@/types/profile";

export function RequireRole({
  roles,
  children,
}: {
  roles: UserRole[];
  children: React.ReactNode;
}) {
  const { profile, loading } = useAuth();

  if (loading || !profile) {
    return (
      <div
        className="space-y-6"
        role="status"
        aria-label="Checking role permissions"
      >
        <div className="space-y-3 border-b border-border pb-5">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      </div>
    );
  }

  if (!roles.includes(profile.role)) {
    return (
      <section
        className="max-w-2xl space-y-6 border-y border-border py-10"
        role="status"
      >
        <div className="space-y-2">
          <p className="eyebrow">Access control</p>
          <div className="flex items-center gap-2 pt-2 text-destructive">
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
            <span className="mono-label text-[10px] text-destructive">
              Signed in as {profile.role}
            </span>
          </div>
          <h1 className="page-title mt-3 text-[30px] sm:text-[36px]">
            You do not have access.
          </h1>
          <p className="lede mt-3">
            This area is restricted to {roles.join(" or ")} accounts. Your
            current role does not permit viewing this screen.
          </p>
        </div>

        <div>
          <Button asChild className="h-10 gap-2">
            <Link href="/dashboard">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Return to dashboard</span>
            </Link>
          </Button>
        </div>
      </section>
    );
  }

  return <>{children}</>;
}
