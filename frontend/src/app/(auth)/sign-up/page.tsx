"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, ArrowRight, Eye, EyeOff, Info, Lock, Mail, User } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { BrandBadge } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toFriendlyAuthError } from "@/lib/friendly-error";

export default function SignUpPage() {
  const router = useRouter();
  const { signUp } = useAuth();
  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [errors, setErrors] = React.useState<{
    firstName?: string;
    lastName?: string;
    email?: string;
    password?: string;
    form?: string;
  }>({});
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [confirmationEmail, setConfirmationEmail] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors: {
      firstName?: string;
      lastName?: string;
      email?: string;
      password?: string;
    } = {};

    if (!firstName.trim()) {
      newErrors.firstName = "Please enter your first name";
    }
    if (!lastName.trim()) {
      newErrors.lastName = "Please enter your last name";
    }
    if (!email.trim()) {
      newErrors.email = "Please enter your college email";
    } else if (!email.includes("@")) {
      newErrors.email = "Enter a valid college email address";
    }
    if (!password.trim()) {
      newErrors.password = "Please enter a password";
    } else if (password.length < 8) {
      newErrors.password = "At least 8 characters required";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const fullName = `${firstName.trim()} ${lastName.trim()}`;
      const { error, needsEmailConfirmation } = await signUp({
        email,
        password,
        fullName,
      });

      if (error) {
        setErrors({
          form: toFriendlyAuthError(
            error,
            "Unable to create account. Please try again."
          ),
        });
        return;
      }

      if (needsEmailConfirmation) {
        setConfirmationEmail(email.trim());
        toast.success("Check your email", {
          description: "Open the confirmation link in your inbox to activate your account.",
        });
        return;
      }

      toast.success("Account created", {
        description: "Redirecting to your student dashboard...",
      });
      router.push("/dashboard");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (confirmationEmail) {
    return (
      <div className="w-full space-y-6 animate-entrance">
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex size-12 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Mail className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            Check your email
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Confirm your college email address to complete sign-up.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-6 text-center shadow-sm backdrop-blur-sm dark:border-neutral-800 dark:bg-[#11151d]/95 space-y-5">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-foreground">
              Verification link sent
            </h2>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              If an account is ready for <strong className="text-foreground">{confirmationEmail}</strong>, click the confirmation link in your inbox, then sign in.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button asChild className="rounded-xl">
              <Link href="/login">Go to sign in</Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmationEmail(null)}
              className="rounded-xl"
            >
              Use a different email
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6 animate-entrance">
      <div className="flex flex-col items-center text-center">
        <BrandBadge size="lg" className="mb-5 shadow-lg shadow-slate-950/15 dark:shadow-sky-500/10" />
        <h1 className="text-3xl sm:text-[34px] font-bold tracking-tight text-slate-950 dark:text-white">
          Create your account.
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Use your verified college email to join AI Campus OS.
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

        {/* Name Fields Grid */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="signup-firstname" className="sr-only">
              First Name
            </Label>
            <div
              className={`relative flex items-center rounded-xl border bg-white/95 shadow-xs backdrop-blur-sm transition-all dark:bg-[#11151d]/95 ${
                errors.firstName
                  ? "border-destructive ring-2 ring-destructive/20"
                  : "border-slate-200/90 focus-within:border-cyan-400 focus-within:ring-4 focus-within:ring-cyan-400/20 dark:border-neutral-800 dark:focus-within:border-sky-400 dark:focus-within:ring-sky-400/20"
              }`}
            >
              <User
                className="pointer-events-none ml-3.5 size-4 shrink-0 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <Input
                id="signup-firstname"
                type="text"
                autoComplete="given-name"
                placeholder="First name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                aria-invalid={!!errors.firstName}
                aria-describedby={errors.firstName ? "signup-firstname-error" : undefined}
                className="h-11 border-0 bg-transparent px-3 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-none dark:text-white"
              />
            </div>
            {errors.firstName && (
              <p id="signup-firstname-error" className="flex items-center gap-1.5 px-1 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errors.firstName}</span>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="signup-lastname" className="sr-only">
              Last Name
            </Label>
            <div
              className={`relative flex items-center rounded-xl border bg-white/95 shadow-xs backdrop-blur-sm transition-all dark:bg-[#11151d]/95 ${
                errors.lastName
                  ? "border-destructive ring-2 ring-destructive/20"
                  : "border-slate-200/90 focus-within:border-cyan-400 focus-within:ring-4 focus-within:ring-cyan-400/20 dark:border-neutral-800 dark:focus-within:border-sky-400 dark:focus-within:ring-sky-400/20"
              }`}
            >
              <User
                className="pointer-events-none ml-3.5 size-4 shrink-0 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <Input
                id="signup-lastname"
                type="text"
                autoComplete="family-name"
                placeholder="Last name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                aria-invalid={!!errors.lastName}
                aria-describedby={errors.lastName ? "signup-lastname-error" : undefined}
                className="h-11 border-0 bg-transparent px-3 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-none dark:text-white"
              />
            </div>
            {errors.lastName && (
              <p id="signup-lastname-error" className="flex items-center gap-1.5 px-1 text-xs text-destructive">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{errors.lastName}</span>
              </p>
            )}
          </div>
        </div>

        {/* Email Field */}
        <div className="space-y-1.5">
          <Label htmlFor="signup-email" className="sr-only">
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
              id="signup-email"
              type="email"
              autoComplete="email"
              placeholder="College email (student@campus.edu)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!errors.email}
              aria-describedby={errors.email ? "signup-email-error" : undefined}
              className="h-12 border-0 bg-transparent px-3 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-none dark:text-white"
            />
          </div>
          {errors.email && (
            <p id="signup-email-error" className="flex items-center gap-1.5 px-1 text-xs text-destructive">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errors.email}</span>
            </p>
          )}
        </div>

        {/* Password Field */}
        <div className="space-y-1.5">
          <Label htmlFor="signup-password" className="sr-only">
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
              id="signup-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Password (at least 8 characters)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!errors.password}
              aria-describedby={
                errors.password
                  ? "signup-password-error"
                  : "signup-password-helper"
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
            <p id="signup-password-error" className="flex items-center gap-1.5 px-1 text-xs text-destructive">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{errors.password}</span>
            </p>
          ) : (
            <p id="signup-password-helper" className="px-1 text-xs text-slate-500 dark:text-slate-400">
              At least 8 characters.
            </p>
          )}
        </div>

        {/* Informational Note */}
        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-white/80 p-3.5 backdrop-blur-sm dark:border-neutral-800 dark:bg-neutral-900/60">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            New accounts start as Student. Faculty and admin access is granted by your college administrator.
          </p>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={isSubmitting}
          className="btn-cyan-sweep relative inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#02EEFF] via-[#22d3ee] to-[#38bdf8] px-5 text-sm font-semibold text-[#051320] shadow-[0_10px_28px_-6px_rgba(2,238,255,0.55)] transition-all hover:brightness-105 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60"
        >
          <span>{isSubmitting ? "Creating account..." : "Create account"}</span>
          <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </form>

      <div className="pt-1 text-center">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-semibold text-sky-700 hover:underline underline-offset-4 dark:text-sky-400"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
