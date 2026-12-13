import * as React from "react";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppHeader } from "@/components/layout/app-header";
import { RequireAuth } from "@/auth/RequireAuth";
import "@/styles/app-ui.css";

// Client-side auth gate renders a shell skeleton until Supabase session resolves,
// so child segments intentionally wait on RequireAuth rather than static-shell prerendering.
export const instant = false;

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="app-experience">
      <RequireAuth>
        <SidebarProvider defaultOpen={true}>
          <AppSidebar />
          <SidebarInset className="min-w-0 flex flex-col flex-1 bg-background">
            <AppHeader />
            <div className="mx-auto w-full max-w-[1400px] flex-1 p-4 sm:p-6 lg:px-8 lg:py-6">
              {children}
            </div>
          </SidebarInset>
        </SidebarProvider>
      </RequireAuth>
    </div>
  );
}
