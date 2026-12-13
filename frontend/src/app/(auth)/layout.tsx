import * as React from "react";
import { OrbitalAuthShell } from "@/components/layout/orbital-auth-shell";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <OrbitalAuthShell>{children}</OrbitalAuthShell>;
}
