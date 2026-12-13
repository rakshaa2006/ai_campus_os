"use client";

import * as React from "react";
import { CircleAlert, Lock, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/auth/AuthProvider";
import { supabase } from "@/lib/supabase";
import { toFriendlyProfileError } from "@/lib/friendly-error";
import {
  getProfileDisplayName,
  type AccountStatus,
  type Profile,
  type UserRole,
} from "@/types/profile";

type RoleFilter = UserRole | "all";
type StatusFilter = AccountStatus | "all";
type PendingAction = { kind: "role" | "status"; user: Profile } | null;

const PAGE_SIZE = 6;
const PROFILE_COLUMNS =
  "id, email, full_name, role, status, department, study_year, created_at, updated_at";

const ROLE_LABELS: Record<UserRole, string> = {
  student: "Student",
  faculty: "Faculty",
  admin: "Admin",
};

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function StatusBadge({ status }: { status: AccountStatus }) {
  return (
    <Badge variant="outline" className="rounded-[4px] capitalize">
      {status}
    </Badge>
  );
}

export default function AdminUsers() {
  const { profile } = useAuth();
  const [users, setUsers] = React.useState<Profile[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [query, setQuery] = React.useState("");
  const [roleFilter, setRoleFilter] = React.useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");
  const [page, setPage] = React.useState(1);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const [pendingAction, setPendingAction] = React.useState<PendingAction>(null);
  const [nextRole, setNextRole] = React.useState<UserRole>("student");
  const [isUpdating, setIsUpdating] = React.useState(false);

  const fetchSeqRef = React.useRef(0);

  React.useEffect(() => {
    let active = true;
    const seq = ++fetchSeqRef.current;
    const trimmed = query.trim();

    const timer = window.setTimeout(async () => {
      if (!active || seq !== fetchSeqRef.current) return;

      setIsLoading(true);
      setLoadError(null);

      const from = (page - 1) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      try {
        if (!trimmed) {
          let req = supabase
            .from("profiles")
            .select(PROFILE_COLUMNS, { count: "exact" })
            .order("created_at", { ascending: false })
            .order("id", { ascending: true });

          if (roleFilter !== "all") {
            req = req.eq("role", roleFilter);
          }
          if (statusFilter !== "all") {
            req = req.eq("status", statusFilter);
          }

          const { data, count, error } = await req.range(from, to);

          if (!active || seq !== fetchSeqRef.current) return;
          if (error) {
            setLoadError(
              toFriendlyProfileError(error, "Unable to load campus profiles.")
            );
            setUsers([]);
            setTotalCount(0);
            return;
          }

          setUsers((data ?? []) as Profile[]);
          setTotalCount(count ?? 0);
          return;
        }

        const pattern = `%${escapeIlikePattern(trimmed)}%`;

        let nameQuery = supabase
          .from("profiles")
          .select("id")
          .ilike("full_name", pattern);
        let emailQuery = supabase
          .from("profiles")
          .select("id")
          .ilike("email", pattern);

        if (roleFilter !== "all") {
          nameQuery = nameQuery.eq("role", roleFilter);
          emailQuery = emailQuery.eq("role", roleFilter);
        }
        if (statusFilter !== "all") {
          nameQuery = nameQuery.eq("status", statusFilter);
          emailQuery = emailQuery.eq("status", statusFilter);
        }

        const [nameRes, emailRes] = await Promise.all([
          nameQuery.limit(500),
          emailQuery.limit(500),
        ]);

        if (!active || seq !== fetchSeqRef.current) return;

        const searchError = nameRes.error ?? emailRes.error;
        if (searchError) {
          setLoadError(
            toFriendlyProfileError(searchError, "Unable to search campus profiles.")
          );
          setUsers([]);
          setTotalCount(0);
          return;
        }

        const matchingIds = Array.from(
          new Set([
            ...(nameRes.data ?? []).map((row) => String(row.id)),
            ...(emailRes.data ?? []).map((row) => String(row.id)),
          ])
        );

        if (matchingIds.length === 0) {
          setUsers([]);
          setTotalCount(0);
          return;
        }

        const { data, count, error } = await supabase
          .from("profiles")
          .select(PROFILE_COLUMNS, { count: "exact" })
          .in("id", matchingIds)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to);

        if (!active || seq !== fetchSeqRef.current) return;
        if (error) {
          setLoadError(
            toFriendlyProfileError(error, "Unable to load matching profiles.")
          );
          setUsers([]);
          setTotalCount(0);
          return;
        }

        setUsers((data ?? []) as Profile[]);
        setTotalCount(count ?? matchingIds.length);
      } finally {
        if (active && seq === fetchSeqRef.current) {
          setIsLoading(false);
        }
      }
    }, trimmed ? 200 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, query, roleFilter, statusFilter, reloadNonce]);

  const pageCount = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);

  const isSelf = (target: Profile) => Boolean(profile && target.id === profile.id);

  const beginRoleChange = (target: Profile) => {
    if (isSelf(target)) {
      setActionError("You cannot change your own role.");
      return;
    }
    setActionError(null);
    setNextRole(target.role);
    setPendingAction({ kind: "role", user: target });
  };

  const beginStatusChange = (target: Profile) => {
    if (isSelf(target)) {
      setActionError("You cannot suspend or reactivate your own account.");
      return;
    }
    setActionError(null);
    setPendingAction({ kind: "status", user: target });
  };

  const confirmAction = async () => {
    if (!pendingAction) return;

    const target = pendingAction.user;
    if (isSelf(target)) {
      setActionError("You cannot change your own role or status.");
      setPendingAction(null);
      return;
    }

    setIsUpdating(true);
    setActionError(null);

    try {
      const updates: Partial<Pick<Profile, "role" | "status">> =
        pendingAction.kind === "role"
          ? { role: nextRole }
          : { status: target.status === "suspended" ? "active" : "suspended" };

      const { data, error } = await supabase
        .from("profiles")
        .update(updates)
        .eq("id", target.id)
        .select(PROFILE_COLUMNS)
        .single();

      if (error || !data) {
        const message = toFriendlyProfileError(
          error,
          "The database rejected this update. Check your permissions and try again."
        );
        setActionError(`Update rejected: ${message}`);
        toast.error("Unable to update account", {
          description: message,
        });
        setPendingAction(null);
        return;
      }

      const updated = data as Profile;
      setUsers((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      );
      setPendingAction(null);

      if (pendingAction.kind === "role") {
        toast.success(`Role updated to ${ROLE_LABELS[updated.role]}`);
      } else {
        toast.success(
          updated.status === "suspended"
            ? `${getProfileDisplayName(updated)} suspended`
            : `${getProfileDisplayName(updated)} reactivated`
        );
      }

      // Refresh current page in case status/role filters exclude the updated row
      setReloadNonce((n) => n + 1);
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="eyebrow">Administration</p>
          <h1 className="page-title mt-4">User management.</h1>
          <p className="lede mt-3">
            Search and manage campus accounts, roles, and access status.
          </p>
        </div>
      </header>

      <section className="space-y-4" aria-label="Directory filters">
        <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_180px_180px]">
          <div className="relative">
            <Label htmlFor="user-search" className="sr-only">
              Search users
            </Label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="user-search"
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Search name or email"
              className="h-10 pl-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="user-role-filter">Role</Label>
            <Select
              value={roleFilter}
              onValueChange={(value) => {
                setRoleFilter(value as RoleFilter);
                setPage(1);
              }}
            >
              <SelectTrigger id="user-role-filter" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All roles</SelectItem>
                <SelectItem value="student">Student</SelectItem>
                <SelectItem value="faculty">Faculty</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="user-status-filter">Status</Label>
            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value as StatusFilter);
                setPage(1);
              }}
            >
              <SelectTrigger id="user-status-filter" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
                <SelectItem value="invited">Invited</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {isLoading
            ? "Loading directory..."
            : `${totalCount} ${totalCount === 1 ? "person" : "people"}`}
        </p>
      </section>

      {actionError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive"
        >
          <div className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setActionError(null)}
            className="h-7 px-2 text-xs text-destructive hover:text-destructive"
          >
            Dismiss
          </Button>
        </div>
      )}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 border-y border-destructive/40 bg-destructive/5 px-4 py-6"
        >
          <div className="flex items-center gap-2.5 text-sm text-destructive">
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-10 gap-2"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </div>
      ) : isLoading ? (
        <div
          className="space-y-3 border-y border-border py-4"
          role="status"
          aria-label="Loading campus directory"
        >
          {Array.from({ length: PAGE_SIZE }).map((_, index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="border-y border-border py-10 text-center">
          <p className="font-serif text-[18px] text-foreground">
            No users match these filters
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Try a different search or filter.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden border border-border md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => {
                  const displayName = getProfileDisplayName(user);
                  const lockedSelf = isSelf(user);
                  return (
                    <TableRow key={user.id}>
                      <TableCell className="min-w-52">
                        <p className="font-serif text-[15px]">
                          {displayName}
                          {lockedSelf && (
                            <span className="ml-2 text-xs text-muted-foreground">
                              You
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {user.email}
                        </p>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm">{ROLE_LABELS[user.role]}</span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={user.status} />
                      </TableCell>
                      <TableCell className="max-w-52 text-sm text-muted-foreground">
                        {user.department?.trim() || "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        {lockedSelf ? (
                          <Button
                            type="button"
                            variant="outline"
                            disabled
                            className="h-11 gap-1.5"
                            title="Your own role and status cannot be modified here"
                            aria-label="Your own account is locked"
                          >
                            <Lock className="size-3.5" aria-hidden="true" />
                            <span>Locked</span>
                          </Button>
                        ) : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                className="h-11"
                                aria-label={`Actions for ${displayName}`}
                              >
                                Actions
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onSelect={() => beginRoleChange(user)}
                              >
                                Change role
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => beginStatusChange(user)}
                              >
                                {user.status === "suspended"
                                  ? "Reactivate"
                                  : "Suspend"}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <ul
            className="divide-y divide-border border-y border-border md:hidden"
            aria-label="User directory cards"
          >
            {users.map((user) => {
              const displayName = getProfileDisplayName(user);
              const lockedSelf = isSelf(user);
              return (
                <li key={user.id} className="space-y-3 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {displayName}
                        {lockedSelf ? " (You)" : ""}
                      </p>
                      <p className="break-all text-xs text-muted-foreground">
                        {user.email}
                      </p>
                    </div>
                    {lockedSelf ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled
                        className="h-11 shrink-0 gap-1.5"
                        aria-label="Your own account is locked"
                      >
                        <Lock className="size-3.5" aria-hidden="true" />
                        <span>Locked</span>
                      </Button>
                    ) : (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            className="h-11 shrink-0"
                            aria-label={`Actions for ${displayName}`}
                          >
                            Actions
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => beginRoleChange(user)}
                          >
                            Change role
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => beginStatusChange(user)}
                          >
                            {user.status === "suspended"
                              ? "Reactivate"
                              : "Suspend"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="rounded-[4px]">
                      {ROLE_LABELS[user.role]}
                    </Badge>
                    <StatusBadge status={user.status} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {user.department?.trim() || "No department set"}
                  </p>
                </li>
              );
            })}
          </ul>

          {pageCount > 1 && (
            <Pagination>
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    href="#users"
                    onClick={(event) => {
                      event.preventDefault();
                      setPage(Math.max(1, safePage - 1));
                    }}
                    aria-disabled={safePage === 1}
                  />
                </PaginationItem>
                {Array.from({ length: pageCount }, (_, index) => index + 1).map(
                  (pageNumber) => (
                    <PaginationItem key={pageNumber}>
                      <PaginationLink
                        href="#users"
                        isActive={safePage === pageNumber}
                        onClick={(event) => {
                          event.preventDefault();
                          setPage(pageNumber);
                        }}
                      >
                        {pageNumber}
                      </PaginationLink>
                    </PaginationItem>
                  )
                )}
                <PaginationItem>
                  <PaginationNext
                    href="#users"
                    onClick={(event) => {
                      event.preventDefault();
                      setPage(Math.min(pageCount, safePage + 1));
                    }}
                    aria-disabled={safePage === pageCount}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </>
      )}

      <AlertDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !isUpdating) setPendingAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction?.kind === "role"
                ? "Change this person’s role?"
                : pendingAction?.user.status === "suspended"
                  ? "Reactivate this account?"
                  : "Suspend this account?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction?.kind === "role"
                ? `Changing ${getProfileDisplayName(pendingAction.user)}'s role alters what this person can see and do in the campus platform.`
                : pendingAction?.user.status === "suspended"
                  ? `${getProfileDisplayName(pendingAction.user)} will be marked active and regain workspace access.`
                  : `${getProfileDisplayName(pendingAction?.user ?? null)} will be suspended and blocked from accessing the app.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingAction?.kind === "role" && (
            <div className="space-y-1.5">
              <Label htmlFor="next-user-role">New role</Label>
              <Select
                value={nextRole}
                onValueChange={(value) => setNextRole(value as UserRole)}
              >
                <SelectTrigger id="next-user-role" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="student">Student</SelectItem>
                  <SelectItem value="faculty">Faculty</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isUpdating}
              className="h-11"
              onClick={() => setPendingAction(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isUpdating}
              className="h-11"
              onClick={() => void confirmAction()}
            >
              {isUpdating
                ? "Saving..."
                : pendingAction?.kind === "role"
                  ? "Confirm role change"
                  : "Confirm"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
