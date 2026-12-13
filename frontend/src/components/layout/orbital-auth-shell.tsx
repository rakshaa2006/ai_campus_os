"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { BrandBadge } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const RING_RADII = [300, 372, 452, 542, 644, 758, 884, 1000] as const;

export function OrbitalAuthShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const portalRef = React.useRef<HTMLDivElement | null>(null);

  const isSignUp = pathname?.includes("sign-up");
  const isLogin = pathname?.includes("login") || (!isSignUp && !pathname?.includes("forgot") && !pathname?.includes("reset"));

  React.useEffect(() => {
    const portal = portalRef.current;
    if (!portal) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (reducedMotion) return;

    let frame = 0;
    let px = 0;
    let py = 0;
    let targetX = 0;
    let targetY = 0;

    const handlePointerMove = (event: PointerEvent) => {
      targetX = (event.clientX / window.innerWidth) * 2 - 1;
      targetY = (event.clientY / window.innerHeight) * 2 - 1;
    };

    const animate = () => {
      px += (targetX - px) * 0.05;
      py += (targetY - py) * 0.05;

      portal.style.setProperty("--tx", `${(px * -14).toFixed(2)}px`);
      portal.style.setProperty("--ty", `${(py * -10).toFixed(2)}px`);

      frame = window.requestAnimationFrame(animate);
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    frame = window.requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div
      ref={portalRef}
      className="relative min-h-screen w-full overflow-hidden bg-white text-slate-950 antialiased dark:bg-[#0c0e12] dark:text-slate-100 flex flex-col justify-between"
    >
      {/* Ambient Cyan-Blue Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="absolute -right-32 -top-32 h-[540px] w-[540px] rounded-full opacity-60 blur-3xl transition-transform duration-300 dark:opacity-25"
          style={{
            background:
              "radial-gradient(circle, rgba(2,238,255,0.28) 0%, rgba(56,189,248,0.16) 45%, transparent 72%)",
            transform: "translate3d(var(--tx, 0px), var(--ty, 0px), 0)",
          }}
        />
        <div
          className="absolute -bottom-40 -left-40 h-[480px] w-[480px] rounded-full opacity-40 blur-3xl dark:opacity-20"
          style={{
            background:
              "radial-gradient(circle, rgba(14,165,233,0.22) 0%, rgba(37,99,235,0.1) 50%, transparent 72%)",
            transform: "translate3d(calc(var(--tx, 0px) * -0.6), calc(var(--ty, 0px) * -0.6), 0)",
          }}
        />

        {/* Concentric Orbital Rings */}
        <svg
          viewBox="0 0 2000 2000"
          className="absolute left-1/2 top-1/2 h-[135vmax] w-[135vmax] -translate-x-1/2 -translate-y-1/2 opacity-80 dark:opacity-75"
          style={{
            transform:
              "translate3d(calc(-50% + var(--tx, 0px)), calc(-50% + var(--ty, 0px)), 0)",
          }}
        >
          <defs>
            <linearGradient
              id="campus-arc-gradient"
              gradientUnits="userSpaceOnUse"
              x1="300"
              y1="300"
              x2="1700"
              y2="1700"
            >
              <stop stopColor="#02EEFF" />
              <stop offset="0.52" stopColor="#38BDF8" />
              <stop offset="1" stopColor="#2563EB" />
            </linearGradient>
          </defs>

          <circle
            cx="1000"
            cy="1000"
            r="300"
            fill="none"
            className="orbital-wave stroke-cyan-400/20 dark:stroke-cyan-400/15"
            strokeWidth="1.5"
          />
          <circle
            cx="1000"
            cy="1000"
            r="300"
            fill="none"
            className="orbital-wave orbital-wave-b stroke-sky-400/20 dark:stroke-sky-400/15"
            strokeWidth="1.5"
          />

          {RING_RADII.map((radius, index) => {
            const length = 9 + (index % 3) * 5;
            return (
              <React.Fragment key={radius}>
                <circle
                  cx="1000"
                  cy="1000"
                  r={radius}
                  fill="none"
                  className="stroke-slate-900/[0.055] dark:stroke-slate-100/[0.055]"
                  strokeWidth="1"
                />
                <circle
                  cx="1000"
                  cy="1000"
                  r={radius}
                  fill="none"
                  stroke="url(#campus-arc-gradient)"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  pathLength="100"
                  strokeDasharray={`${length} ${100 - length}`}
                  className={`orbital-arc ${index % 2 ? "orbital-arc-reverse" : ""} opacity-65 dark:opacity-75`}
                  style={
                    {
                      "--orbit-duration": `${38 + index * 12}s`,
                      animationDelay: `${-index * 7.3}s`,
                    } as React.CSSProperties
                  }
                />
              </React.Fragment>
            );
          })}
        </svg>
      </div>

      {/* Top Navigation */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 text-sm font-semibold tracking-tight text-slate-950 transition-opacity hover:opacity-80 dark:text-white"
        >
          <BrandBadge size="sm" />
          <span className="font-bold tracking-tight">AI Campus OS</span>
        </Link>

        <div className="flex items-center gap-2.5 sm:gap-3">
          {isLogin ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
                New to AI Campus OS?
              </span>
              <Link
                href="/sign-up"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-3.5 text-xs font-medium text-slate-900 shadow-xs backdrop-blur-sm transition-colors hover:border-sky-300 hover:bg-sky-50/70 dark:border-neutral-800 dark:bg-neutral-900/90 dark:text-slate-100 dark:hover:border-sky-500/40 dark:hover:bg-neutral-800"
              >
                <span>Create account</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-3.5 text-xs font-medium text-slate-900 shadow-xs backdrop-blur-sm transition-colors hover:border-sky-300 hover:bg-sky-50/70 dark:border-neutral-800 dark:bg-neutral-900/90 dark:text-slate-100 dark:hover:border-sky-500/40 dark:hover:bg-neutral-800"
            >
              <span>Sign in</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
          <ThemeToggle />
        </div>
      </header>

      {/* Main Centered Form Content */}
      <main className="relative z-10 mx-auto my-auto flex w-full max-w-[440px] flex-col items-center px-5 py-6">
        <div className="w-full">{children}</div>
      </main>

      {/* Minimal Footer */}
      <footer className="relative z-10 mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-5 text-xs text-slate-500 sm:px-8 dark:text-slate-400">
        <span>Your unified campus workspace starts here.</span>
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="transition-colors hover:text-slate-900 dark:hover:text-white"
          >
            Overview
          </Link>
          <span className="font-mono text-[10px] uppercase tracking-widest opacity-80">
            Verified access
          </span>
        </div>
      </footer>
    </div>
  );
}
