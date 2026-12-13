"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { BrandBadge } from "@/components/brand-mark";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  const router = useRouter();
  const { signIn, session, loading, isPasswordRecovery } = useAuth();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [errors, setErrors] = React.useState<{
    email?: string;
    password?: string;
    form?: string;
  }>({});
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!loading && session && !isPasswordRecovery) {
      router.replace("/dashboard");
    }
  }, [loading, session, isPasswordRecovery, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: { email?: string; password?: string } = {};

    if (!email.trim()) {
      newErrors.email = "Please enter your college email";
    } else if (!email.includes("@")) {
      newErrors.email = "Enter a valid college email address";
    }

    if (!password) {
      newErrors.password = "Please enter your password";
    } else if (password.length < 6) {
      newErrors.password = "Password must be at least 6 characters";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const { error } = await signIn({ email, password });

      if (error) {
        setErrors({ form: "Invalid email or password" });
        return;
      }

      toast.success("Signed in", {
        description: "Opening your campus workspace...",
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
        <h1 className="text-3xl sm:text-[34px] font-bold tracking-tight text-slate-950 dark:text-white">
          Welcome back.
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Your campus workspace awaits. Sign in with verified credentials.
        </p>
      </div>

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

        {/* Email Field */}
        <div className="space-y-1.5">
          <Label htmlFor="login-email" className="sr-only">
            College Email
          </Label>
          <div
            className={`relative flex items-center rounded-xl border bg-white/95 shadow-xs backdrop-blur-sm transition-all dark:bg-[#11151d]/95 ${
              errors.email
                ? "border-destructive ring-2 ring-destructive/20"
                : "border-slate-200/90 focus-within:border-cyan-400 focus-within:ring-4 focus-within:ring-cyan-400/20 dark:border-neutral-800 dark:focus-within:border-sky-400 dark:focus-within:ring-sky-400/20"
            }`}
          >
            <Mail
              className="pointer-events-none ml-3.5 size-4 shrink-0 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            />
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="Email address (name@campus.edu)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "login-email-error" : undefined}
              className="h-12 border-0 bg-transparent px-3 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-none dark:text-white"
            />
          </div>
          {errors.email && (
            <p
              id="login-email-error"
              className="flex items-center gap-1.5 px-1 text-xs text-destructive"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errors.email}</span>
            </p>
          )}
        </div>

        {/* Password Field */}
        <div className="space-y-1.5">
          <Label htmlFor="login-password" className="sr-only">
            Password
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
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? "login-password-error" : undefined}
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
          {errors.password && (
            <p
              id="login-password-error"
              className="flex items-center gap-1.5 px-1 text-xs text-destructive"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errors.password}</span>
            </p>
          )}
        </div>

        <div className="flex justify-end">
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-slate-500 underline decoration-slate-300 underline-offset-4 transition-colors hover:text-slate-900 dark:text-slate-400 dark:decoration-neutral-700 dark:hover:text-white"
          >
            Forgot password?
          </Link>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={isSubmitting}
          className="btn-cyan-sweep relative inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#02EEFF] via-[#22d3ee] to-[#38bdf8] px-5 text-sm font-semibold text-[#051320] shadow-[0_10px_28px_-6px_rgba(2,238,255,0.55)] transition-all hover:brightness-105 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60"
        >
          <span>{isSubmitting ? "Signing in..." : "Sign in"}</span>
          <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </form>

      <div className="pt-2 text-center">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Need access to AI Campus OS?{" "}
          <Link
            href="/sign-up"
            className="font-semibold text-sky-700 hover:underline underline-offset-4 dark:text-sky-400"
          >
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
