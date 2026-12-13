"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertCircle, ArrowLeft, ArrowRight, Mail } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { BrandBadge } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ForgotPasswordPage() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitted, setIsSubmitted] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError("Please enter your college email");
      return;
    }
    if (!email.includes("@")) {
      setError("Please enter a valid college email address");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const { error: resetError } = await requestPasswordReset(email);
      if (resetError) {
        setError("Unable to send reset link right now. Please try again.");
        return;
      }

      setIsSubmitted(true);
      toast.success("Recovery link dispatched", {
        description: "Check your college inbox for instructions.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full space-y-6 animate-entrance">
      <div className="flex flex-col items-center text-center">
        <BrandBadge size="lg" className="mb-5 shadow-lg shadow-slate-950/15 dark:shadow-sky-500/10" />
        <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
          Recover your account.
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Enter your verified college email to receive a password reset link.
        </p>
      </div>

      {isSubmitted ? (
        <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-6 text-center shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-[#11151d]/95 space-y-5">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Mail className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">
              Check your email
            </h2>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              If an account matches <strong className="text-foreground">{email}</strong>, a reset link with instructions has been sent.
            </p>
          </div>
          <div>
            <Button
              variant="outline"
              onClick={() => setIsSubmitted(false)}
              className="rounded-xl"
            >
              Try another email
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="forgot-email" className="sr-only">
              College Email
            </Label>
            <div
              className={`relative flex items-center rounded-xl border bg-white/95 shadow-xs backdrop-blur-sm transition-all dark:bg-[#11151d]/95 ${
                error
                  ? "border-destructive ring-2 ring-destructive/20"
                  : "border-slate-200/90 focus-within:border-cyan-400 focus-within:ring-4 focus-within:ring-cyan-400/20 dark:border-neutral-800 dark:focus-within:border-sky-400 dark:focus-within:ring-sky-400/20"
              }`}
            >
              <Mail
                className="pointer-events-none ml-3.5 size-4 shrink-0 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                placeholder="College email (name@campus.edu)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? "forgot-email-error" : undefined}
                className="h-12 border-0 bg-transparent px-3 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-none dark:text-white"
              />
            </div>
            {error && (
              <p id="forgot-email-error" className="flex items-center gap-1.5 px-1 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-cyan-sweep relative inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#02EEFF] via-[#22d3ee] to-[#38bdf8] px-5 text-sm font-semibold text-[#051320] shadow-[0_10px_28px_-6px_rgba(2,238,255,0.55)] transition-all hover:brightness-105 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60"
          >
            <span>{isSubmitting ? "Sending link..." : "Send reset link"}</span>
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
