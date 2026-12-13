"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Bell,
  Search,
  LogOut,
  Settings,
  ShieldCheck,
  GraduationCap,
  Briefcase,
  ChevronDown,
  Sparkles,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/auth/AuthProvider";
import {
  getProfileDisplayName,
  getProfileInitials,
  type UserRole,
} from "@/types/profile";
import { useUnreadNotificationsCount } from "@/hooks/use-unread-notifications";
import { listAnnouncements } from "@/lib/api/announcements";
import { listLostItems } from "@/lib/api/campusfind";
import { listEvents } from "@/lib/api/events";

interface QuickSearchHit {
  id: string;
  title: string;
  meta: string;
  href: string;
  group: "Announcement" | "Event" | "CampusFind";
}

const SECTION_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  announcements: "Announcements",
  events: "Events",
  calendar: "Campus calendar",
  placements: "Placements",
  campusfind: "CampusFind",
  requests: "Service requests",
  users: "Directory",
  documents: "Document library",
  moderation: "Moderation",
  assistant: "Campus Intelligence",
  notifications: "Notifications",
  settings: "Profile & settings",
};

export function AppHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const { profile, signOut } = useAuth();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [searching, setSearching] = React.useState(false);
  const [searchHits, setSearchHits] = React.useState<QuickSearchHit[]>([]);
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  const searchContainerRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const searchSeqRef = React.useRef(0);

  const role: UserRole = profile?.role ?? "student";
  const displayName = getProfileDisplayName(profile);
  const initials = getProfileInitials(profile);
  const email = profile?.email ?? "";
  const accountDetail =
    profile?.department?.trim() ||
    (profile ? `ID ${profile.id.slice(0, 8).toUpperCase()}` : "");

  const section = SECTION_LABELS[pathname.split("/")[1] ?? ""] ?? "Campus";

  const unreadCount = useUnreadNotificationsCount();

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName ?? "";
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target?.isContentEditable
        ) {
          return;
        }
        if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
          event.preventDefault();
          searchInputRef.current.focus();
          setSearchFocused(true);
        }
      } else if (event.key === "Escape") {
        setSearchFocused(false);
        searchInputRef.current?.blur();
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setSearchFocused(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, []);

  React.useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!profile || trimmed.length < 2) {
      return;
    }

    let active = true;
    const seq = ++searchSeqRef.current;

    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const [annRes, evtRes, cfRes] = await Promise.allSettled([
          listAnnouncements({ search: trimmed, pageSize: 3 }),
          listEvents({ search: trimmed, pageSize: 3 }),
          role !== "faculty"
            ? listLostItems({ search: trimmed, pageSize: 3 })
            : Promise.resolve({ items: [] }),
        ]);

        if (!active || seq !== searchSeqRef.current) return;

        const nextHits: QuickSearchHit[] = [];
        if (annRes.status === "fulfilled") {
          for (const ann of annRes.value.items) {
            nextHits.push({
              id: `ann-${ann.id}`,
              title: ann.title,
              meta: ann.category,
              href: `/announcements/${ann.id}`,
              group: "Announcement",
            });
          }
        }
        if (evtRes.status === "fulfilled") {
          for (const evt of evtRes.value.items) {
            nextHits.push({
              id: `evt-${evt.id}`,
              title: evt.title,
              meta: evt.venue,
              href: `/events/${evt.id}`,
              group: "Event",
            });
          }
        }
        if (cfRes.status === "fulfilled") {
          for (const item of cfRes.value.items) {
            nextHits.push({
              id: `cf-${item.id}`,
              title: item.title,
              meta: item.location_text,
              href: `/campusfind/${item.id}`,
              group: "CampusFind",
            });
          }
        }
        setSearchHits(nextHits);
      } finally {
        if (active && seq === searchSeqRef.current) {
          setSearching(false);
        }
      }
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [profile, role, searchQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    setSearchFocused(false);
    if (searchHits.length > 0) {
      router.push(searchHits[0].href);
      return;
    }
    router.push(`/assistant?q=${encodeURIComponent(trimmed)}`);
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      const { error } = await signOut();
      if (error) {
        toast.error("Unable to sign out right now");
        return;
      }
      toast.success("Signed out", {
        description: "Returning to sign in.",
      });
      router.replace("/login");
    } finally {
      setIsSigningOut(false);
    }
  };

  const roleIcon = (r: UserRole) => {
    switch (r) {
      case "student":
        return <GraduationCap className="size-3" aria-hidden="true" />;
      case "faculty":
        return <Briefcase className="size-3" aria-hidden="true" />;
      case "admin":
        return <ShieldCheck className="size-3" aria-hidden="true" />;
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/90 px-3 backdrop-blur-md sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        <SidebarTrigger className="size-8 rounded-lg text-muted-foreground hover:text-foreground" />
        <span className="hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
        <span className="truncate text-sm font-semibold tracking-tight text-foreground">{section}</span>
      </div>

      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
        <div ref={searchContainerRef} className="relative hidden sm:block sm:w-52 lg:w-64">
          <form onSubmit={handleSearchSubmit}>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              placeholder="Search campus..."
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                const nextValue = e.target.value;
                setSearchQuery(nextValue);
                setSearchFocused(true);
                if (nextValue.trim().length < 2) {
                  setSearchHits([]);
                  setSearching(false);
                } else {
                  setSearching(true);
                }
              }}
              className="h-8 w-full rounded-lg border border-border bg-card/80 pl-8 pr-9 text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none"
              aria-label="Search campus"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border bg-background px-1 font-mono text-[10px] leading-4 text-muted-foreground">
              /
            </kbd>
          </form>

          {searchFocused && searchQuery.trim().length >= 2 && (
            <div
              role="region"
              aria-label="Campus search results"
              className="absolute right-0 top-10 z-50 w-80 max-w-[90vw] rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-lg"
            >
              {searching ? (
                <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  Searching campus…
                </div>
              ) : searchHits.length === 0 ? (
                <p className="px-2 py-2.5 text-xs text-muted-foreground">
                  No direct matches in notices or events.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {searchHits.map((hit) => (
                    <li key={hit.id}>
                      <Link
                        href={hit.href}
                        onClick={() => setSearchFocused(false)}
                        className="block rounded-lg px-2 py-2 transition-colors hover:bg-secondary"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="mono-label text-[9.5px] text-accent-foreground">
                            {hit.group}
                          </span>
                          <span className="truncate font-mono text-[9.5px] text-muted-foreground">
                            {hit.meta}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs font-medium text-foreground">
                          {hit.title}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-1 border-t border-border pt-1.5">
                <Link
                  href={`/assistant?q=${encodeURIComponent(searchQuery.trim())}`}
                  onClick={() => setSearchFocused(false)}
                  className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Sparkles className="size-3 text-accent-foreground" aria-hidden="true" />
                    <span className="truncate">
                      Ask AI about “{searchQuery.trim()}”
                    </span>
                  </span>
                  <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
        </div>

        <Link
          href="/assistant"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/12 px-2.5 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-500/20 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
          aria-label="Ask Campus AI"
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Ask AI</span>
        </Link>

        <Link
          href="/notifications"
          aria-label={`Notifications (${unreadCount} unread)`}
          className="relative inline-flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card/60 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <Bell className="size-4" strokeWidth={1.7} aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[9.5px] font-semibold leading-none text-white">
              {unreadCount}
            </span>
          )}
        </Link>

        <ThemeToggle />

        <span className="hidden h-4 w-px bg-border sm:block" aria-hidden="true" />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-1.5 transition-colors hover:bg-secondary"
              aria-label="Open user menu"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-sky-600 text-[11px] font-semibold leading-none text-white shadow-xs">
                {initials}
              </span>
              <span className="hidden min-w-0 flex-col text-left leading-none lg:flex">
                <span className="truncate text-[12px] font-medium">{displayName}</span>
                <span className="mono-label mt-1 text-[9.5px]">{role}</span>
              </span>
              <ChevronDown className="size-3 text-muted-foreground" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60 rounded-xl">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-semibold leading-none">{displayName}</p>
                <p className="font-mono text-[10px] leading-none text-muted-foreground">
                  {email}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em]">
                    {roleIcon(role)}
                    {role}
                  </span>
                  {accountDetail && (
                    <span className="truncate font-mono text-[10px] text-muted-foreground">
                      {accountDetail}
                    </span>
                  )}
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings" className="cursor-pointer text-[12px]">
                <Settings className="size-3.5" aria-hidden="true" />
                <span>Profile & settings</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/notifications" className="cursor-pointer text-[12px]">
                <Bell className="size-3.5" aria-hidden="true" />
                <span>Notifications</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="cursor-pointer text-[12px] text-destructive focus:text-destructive"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span>{isSigningOut ? "Signing out..." : "Sign out"}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
