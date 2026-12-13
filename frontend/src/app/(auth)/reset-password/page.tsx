"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Lock } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { BrandBadge } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { toFriendlyAuthError } from "@/lib/friendly-error";

export default function ResetPasswordPage() {
  const router = useRouter();
  const { session, loading, isPasswordRecovery, updatePassword } = useAuth();
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [errors, setErrors] = React.useState<{
    password?: string;
    confirmPassword?: string;
    form?: string;
  }>({});
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const canReset = Boolean(session) || isPasswordRecovery;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: { password?: string; confirmPassword?: string } = {};

    if (!password) {
      newErrors.password = "Please enter a new password";
    } else if (password.length < 8) {
      newErrors.password = "At least 8 characters required";
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = "Please confirm your new password";
    } else if (confirmPassword !== password) {
      newErrors.confirmPassword = "Passwords do not match";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const { error } = await updatePassword(password);
      if (error) {
        setErrors({
          form: toFriendlyAuthError(
            error,
            "Unable to update password. Request a new reset link and try again."
          ),
        });
        return;
      }

      toast.success("Password updated", {
        description: "Your campus account password has been updated.",
      });
      router.push("/dashboard");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full space-y-6 animate-entrance">
      <div className="flex flex-col items-center text-center">
        <BrandBadge size="lg" className="mb-5 shadow-lg shadow-slate-950/15 dark:shadow-sky-500/10" />
        <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
          Set a new password.
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Choose a password of at least 8 characters for your campus account.
        </p>
      </div>

      {loading ? (
        <div
          className="space-y-3 py-2"
          role="status"
          aria-label="Verifying recovery session"
        >
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      ) : !canReset ? (
        <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-6 text-center shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-[#11151d]/95 space-y-5">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <KeyRound className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">
              Recovery link required
            </h2>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              This link has expired or was opened directly without a valid recovery session. Request a new password reset email to continue.
            </p>
          </div>
          <div>
            <Button asChild className="rounded-xl">
              <Link href="/forgot-password">Request new reset link</Link>
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {errors.form && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errors.form}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="reset-password" className="sr-only">
              New Password
            </Label>
            <div
              className={`relative flex items-center rounded-xl border bg-white/95 shadow-xs backdrop-blur-sm transition-all dark:bg-[#11151d]/95 ${
                errors.password
                  ? "border-destructive ring-2 ring-destructive/20"
                  : "border-slate-200/90 focus-within:border-cyan-400 focus-within:ring-4 focus-within:ring-cyan-400/20 dark:border-neutral-800 dark:focus-within:border-sky-400 dark:focus-within:ring-sky-400/20"
              }`}
            >
              <Lock
                className="pointer-events-none ml-3.5 size-4 shrink-0 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <Input
                id="reset-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="New password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!errors.password}
                aria-describedby={
                  errors.password ? "reset-password-error" : "reset-password-helper"
                }
                className="h-12 border-0 bg-transparent px-3 pr-11 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.password ? (
              <p id="reset-password-error" className="flex items-center gap-1.5 px-1 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errors.password}</span>
              </p>
            ) : (
              <p id="reset-password-helper" className="px-1 text-xs text-slate-500 dark:text-slate-400">
                At least 8 characters.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reset-confirm-password" className="sr-only">
              Confirm New Password
            </Label>
            <div
              className={`relative flex items-center rounded-xl border bg-white/95 shadow-xs backdrop-blur-sm transition-all dark:bg-[#11151d]/95 ${
                errors.confirmPassword
                  ? "border-destructive ring-2 ring-destructive/20"
                  : "border-slate-200/90 focus-within:border-cyan-400 focus-within:ring-4 focus-within:ring-cyan-400/20 dark:border-neutral-800 dark:focus-within:border-sky-400 dark:focus-within:ring-sky-400/20"
              }`}
            >
              <Lock
                className="pointer-events-none ml-3.5 size-4 shrink-0 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <Input
                id="reset-confirm-password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                aria-invalid={!!errors.confirmPassword}
                aria-describedby={
                  errors.confirmPassword ? "reset-confirm-password-error" : undefined
                }
                className="h-12 border-0 bg-transparent px-3 pr-11 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                aria-pressed={showConfirmPassword}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
              >
                {showConfirmPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            {errors.confirmPassword && (
              <p id="reset-confirm-password-error" className="flex items-center gap-1.5 px-1 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errors.confirmPassword}</span>
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-cyan-sweep relative inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#02EEFF] via-[#22d3ee] to-[#38bdf8] px-5 text-sm font-semibold text-[#051320] shadow-[0_10px_28px_-6px_rgba(2,238,255,0.55)] transition-all hover:brightness-105 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60"
          >
            <span>{isSubmitting ? "Updating password..." : "Update password"}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </form>
      )}

      <div className="pt-1 text-center">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 transition-colors hover:text-slate-950 dark:text-slate-400 dark:hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to sign in</span>
        </Link>
      </div>
    </div>
  );
}
