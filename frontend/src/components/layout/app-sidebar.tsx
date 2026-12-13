"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Megaphone,
  Calendar,
  CalendarDays,
  Compass,
  Wrench,
  Users,
  FileText,
  Sparkles,
  Settings,
  Bell,
  ShieldAlert,
  Briefcase,
  LifeBuoy,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth } from "@/auth/AuthProvider";
import { BrandBadge } from "@/components/brand-mark";
import { useUnreadNotificationsCount } from "@/hooks/use-unread-notifications";
import { supabase } from "@/lib/supabase";

export function AppSidebar() {
  const pathname = usePathname();
  const { profile, loading: authLoading } = useAuth();
  const role = profile?.role ?? "student";
  const { state } = useSidebar();

  const [unreadAnnouncementsCount, setUnreadAnnouncementsCount] = React.useState(0);
  const unreadNotificationsCount = useUnreadNotificationsCount();

  React.useEffect(() => {
    if (authLoading || !profile) return;
    let active = true;

    const loadUnread = () => {
      void supabase.rpc("get_unread_announcement_count").then(({ data, error }) => {
        if (!active || error) return;
        setUnreadAnnouncementsCount(typeof data === "number" ? data : Number(data ?? 0));
      });
    };

    const timer = window.setTimeout(loadUnread, 0);
    window.addEventListener("focus", loadUnread);

    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("focus", loadUnread);
    };
  }, [authLoading, profile, pathname]);

  // Role-based main navigation
  // Student: Dashboard, Announcements, Events, CampusFind, Service Requests, AI Assistant
  // Faculty: Dashboard, Announcements, Events, Service Requests, AI Assistant
  // Admin: Dashboard, Announcements, Events, CampusFind, Service Requests, Users, Documents, Moderation, AI Assistant
  const navItems = [
    { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    {
      title: "Announcements",
      href: "/announcements",
      icon: Megaphone,
      badge: unreadAnnouncementsCount > 0 ? unreadAnnouncementsCount : undefined,
    },
    { title: "Events", href: "/events", icon: Calendar },
    { title: "Calendar", href: "/calendar", icon: CalendarDays },
    { title: "Placements", href: "/placements", icon: Briefcase },
    ...(role !== "faculty"
      ? [{ title: "CampusFind", href: "/campusfind", icon: Compass }]
      : []),
    { title: "Service Requests", href: "/requests", icon: Wrench },
    ...(role === "admin"
      ? [
          { title: "Users", href: "/users", icon: Users },
          { title: "Documents", href: "/documents", icon: FileText },
          { title: "Moderation", href: "/moderation", icon: ShieldAlert },
        ]
      : []),
    { title: "AI Assistant", href: "/assistant", icon: Sparkles },
  ];

  const bottomItems = [
    {
      title: "Notifications",
      href: "/notifications",
      icon: Bell,
      badge: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
    },
    { title: "Profile & Settings", href: "/settings", icon: Settings },
  ];

  const itemClass = (isActive: boolean) =>
    [
      "relative h-9 gap-2.5 rounded-lg px-2.5 text-[13px] tracking-[-0.005em] transition-colors",
      isActive
        ? "border border-sky-500/30 bg-sky-500/10 font-medium text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/12 dark:text-sky-300"
        : "border border-transparent text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
    ].join(" ");

  return (
    <Sidebar collapsible="icon" className="border-r border-border bg-sidebar">
      <SidebarHeader className="h-14 justify-center border-b border-border px-3">
        <Link
          href="/dashboard"
          className="flex min-w-0 items-center gap-2.5 overflow-hidden transition-opacity hover:opacity-85"
        >
          <BrandBadge size="sm" />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold leading-none tracking-tight text-sidebar-foreground">
              AI Campus OS
            </span>
            <span className="mono-label mt-1 block text-[9.5px] text-sky-700 dark:text-sky-400">
              Campus Portal
            </span>
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="mono-label flex h-9 items-center gap-2.5 px-2.5 text-[10px]">
            Modules
            <span className="h-px flex-1 bg-border" aria-hidden="true" />
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive = pathname === item.href;
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      tooltip={item.title}
                      className={itemClass(isActive)}
                    >
                      <Link href={item.href}>
                        <item.icon
                          className="size-4 shrink-0"
                          strokeWidth={1.7}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.title}</span>
                        {isActive && (
                          <span
                            className="ml-auto size-1.5 shrink-0 rounded-full bg-sky-500 shadow-xs shadow-sky-400/60 group-data-[collapsible=icon]:hidden"
                            aria-hidden="true"
                          />
                        )}
                      </Link>
                    </SidebarMenuButton>
                    {item.badge && state !== "collapsed" && !isActive && (
                      <SidebarMenuBadge className="rounded-full bg-secondary px-1.5 font-mono text-[10px] font-medium tabular-nums text-muted-foreground">
                        {item.badge}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-0 border-t border-border p-2">
        <p className="mono-label px-2.5 pb-2 text-[10px] leading-relaxed">
          Role · {role}
        </p>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              isActive={pathname === "/requests/new"}
              tooltip="Need help? Submit a request"
              className="h-9 gap-2.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 text-[12.5px] font-medium text-sky-700 transition-colors hover:bg-sky-500/15 dark:border-sky-400/30 dark:bg-sky-500/12 dark:text-sky-300 dark:hover:bg-sky-500/20"
            >
              <Link href="/requests/new">
                <LifeBuoy
                  className="size-4 shrink-0"
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
                <span className="truncate">Need help?</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {bottomItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton
                  asChild
                  isActive={isActive}
                  tooltip={item.title}
                  className={itemClass(isActive)}
                >
                  <Link href={item.href}>
                    <item.icon
                      className="size-4 shrink-0"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.title}</span>
                  </Link>
                </SidebarMenuButton>
                {item.badge && state !== "collapsed" && (
                  <SidebarMenuBadge className="rounded-full bg-secondary px-1.5 font-mono text-[10px] font-medium tabular-nums text-muted-foreground">
                    {item.badge}
                  </SidebarMenuBadge>
                )}
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
