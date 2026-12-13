"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BrandBadge } from "@/components/brand-mark";

export default function LandingNavbar() {
  return (
    <header className="landing-navbar" aria-label="Primary landing navigation">
      <div className="landing-navbar-inner">
        <Link href="/" className="landing-brand">
          <BrandBadge size="sm" />
          <span className="landing-brand-text">AI Campus OS</span>
        </Link>

        <nav className="landing-nav-links" aria-label="Page sections">
          <a href="#roles">Roles</a>
          <a href="#how-it-works">How it works</a>
          <a href="#modules">Modules</a>
          <a href="#intelligence">Assistant</a>
        </nav>

        <div className="landing-nav-actions">
          <Link href="/sign-up" className="landing-nav-secondary">
            Create account
          </Link>
          <Link href="/login" className="landing-nav-primary">
            <span>Sign in</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}
