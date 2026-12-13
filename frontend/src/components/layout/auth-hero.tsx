"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";

const LOGIN_POINTS = [
  "Verified documents only, with exact citations",
  "Role-based announcements and event feeds",
  "Community lost and found, and service requests",
];

const SIGNUP_STEPS = [
  "Create your account",
  "Verify your college email",
  "Set up your profile",
];

const RECOVERY_POINTS = [
  "Single-use encrypted recovery link",
  "Restricted to active institutional credentials",
];

export function AuthHero() {
  const pathname = usePathname();
  const isSignUp = pathname?.includes("sign-up");
  const isForgot = pathname?.includes("forgot-password");

  const eyebrow = isSignUp
    ? "Onboarding"
    : isForgot
      ? "Account security"
      : "Unified platform";

  const headline = isSignUp
    ? "Join the campus register."
    : isForgot
      ? "Recover your access."
      : "Your campus, in one place.";

  const points = isSignUp ? SIGNUP_STEPS : isForgot ? RECOVERY_POINTS : LOGIN_POINTS;

  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden border border-[#F8F4EA]/15 bg-[#12100d] p-8 text-[#F8F4EA] lg:p-10">
      <div className="absolute inset-0 z-0">
        {isSignUp || isForgot ? (
          <Image
            src="/media/campus-architecture.jpg"
            alt="University building surrounded by campus grounds"
            fill
            priority
            sizes="52vw"
            className="object-cover opacity-70 saturate-[0.8]"
          />
        ) : (
          <>
            <video
              autoPlay
              loop
              muted
              playsInline
              poster="/media/campus-poster.jpg"
              className="h-full w-full object-cover opacity-65 saturate-[0.85] motion-reduce:hidden"
            >
              <source src="/media/campus-720.mp4" type="video/mp4" />
            </video>
            <Image
              src="/media/campus-poster.jpg"
              alt="Campus grounds"
              fill
              sizes="52vw"
              className="hidden object-cover opacity-65 saturate-[0.85] motion-reduce:block"
            />
          </>
        )}
        <div className="absolute inset-0 bg-[#12100d]/40" />
      </div>

      {/* Masthead */}
      <div className="relative z-10 flex items-center justify-between gap-4 border-b border-[#F8F4EA]/20 pb-4">
        <div className="flex items-center gap-2.5">
          <span className="grid size-6 place-items-center bg-[#8f2f2b] font-serif text-[12px] leading-none text-[#F8F4EA]">
            A
          </span>
          <span className="font-serif text-[15px] leading-none tracking-[-0.015em]">
            AI Campus OS
          </span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#F8F4EA]/55">
          Official portal
        </span>
      </div>

      {/* Cover copy */}
      <div className="relative z-10 mt-auto pt-16">
        <span className="block h-[2px] w-9 bg-[#8f2f2b]" aria-hidden="true" />
        <p className="mt-5 font-serif text-[15px] italic text-[#F8F4EA]/70">{eyebrow}</p>
        <h2 className="mt-3 max-w-md font-serif text-[34px] leading-[1.04] tracking-[-0.03em] xl:text-[42px]">
          {headline}
        </h2>
        <p className="mt-4 max-w-sm text-[13px] leading-relaxed text-[#F8F4EA]/65">
          {isSignUp
            ? "Three steps, verified against college records."
            : isForgot
              ? "Verified college security protocols protect your account."
              : "Announcements, events, requests and cited answers — one identity, one record."}
        </p>

        <ul className="mt-7 border-t border-[#F8F4EA]/20">
          {points.map((point, index) => (
            <li
              key={point}
              className="flex items-baseline gap-3 border-b border-[#F8F4EA]/15 py-2.5"
            >
              <span className="font-mono text-[10px] tabular-nums text-[#F8F4EA]/45">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="text-[12.5px] leading-snug text-[#F8F4EA]/85">{point}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
