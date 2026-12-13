"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CameraOff,
  Compass,
  FileSearch,
  FileText,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  formatCampusFindDate,
  LOST_ITEM_CATEGORY_LABELS,
  LOST_ITEM_KIND_LABELS,
  LostItemStatusBadge,
} from "@/components/modules/campusfind-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CampusFindApiError, listLostItems } from "@/lib/api/campusfind";
import { supabase } from "@/lib/supabase";
import {
  LOST_ITEM_CATEGORIES,
  type LostItemCategory,
  type LostItemKind,
  type LostItemRecord,
} from "@/types/campusfind";

const PAGE_SIZE = 12;

type KindFilter = "all" | LostItemKind;

const KIND_TABS: Array<{ value: KindFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "lost", label: "Lost" },
  { value: "found", label: "Found" },
];

interface FileSearchState {
  fileName: string;
  previewUrl: string | null;
  summary: string;
  keywords: string[];
  suggestedCategory: "all" | LostItemCategory;
}

const KEYWORD_SYNONYMS: Record<string, string[]> = {
  earphone: ["earbuds", "bluetooth", "wireless", "audio"],
  earphones: ["earbuds", "bluetooth", "wireless", "audio"],
  earbuds: ["earphones", "bluetooth", "wireless"],
  headphone: ["earbuds", "earphones", "wireless"],
  headphones: ["earbuds", "earphones", "wireless"],
  airpods: ["earbuds", "wireless", "bluetooth"],
  bottle: ["water", "insulated", "flask", "metallic"],
  flask: ["bottle", "water", "insulated"],
  notebook: ["book", "spiral", "lab", "observation", "notes"],
  book: ["notebook", "spiral", "notes"],
  charger: ["adapter", "power", "usb", "usb-c", "laptop"],
  adapter: ["charger", "power", "usb-c", "laptop"],
  card: ["id", "badge", "rfid", "lanyard"],
  id: ["card", "badge", "rfid", "lanyard"],
  key: ["keys", "keychain", "rfid", "locker"],
  keys: ["key", "keychain", "rfid", "locker"],
};

async function detectDominantColorKeywords(file: File): Promise<string[]> {
  if (!file.type.startsWith("image/")) return [];
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve([]);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const { data } = ctx.getImageData(0, 0, 24, 24);
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let samples = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          // Ignore pure white/transparent background edges
          if (r > 240 && g > 240 && b > 240) continue;
          rSum += r;
          gSum += g;
          bSum += b;
          samples += 1;
        }
        URL.revokeObjectURL(url);
        if (samples === 0) {
          resolve([]);
          return;
        }
        const r = rSum / samples;
        const g = gSum / samples;
        const b = bSum / samples;
        const avg = (r + g + b) / 3;
        const colors: string[] = [];
        if (avg < 65) colors.push("black", "dark");
        else if (avg > 185 && Math.abs(r - b) < 25) colors.push("silver", "white");
        if (b > r + 24 && b > g + 10) colors.push("blue");
        if (r > b + 35 && r > g + 25) colors.push("red");
        if (g > r + 25 && g > b + 20) colors.push("green");
        resolve(colors);
      } catch {
        URL.revokeObjectURL(url);
        resolve([]);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve([]);
    };
    img.src = url;
  });
}

function scoreItemMatch(
  item: LostItemRecord,
  keywords: string[],
  suggestedCategory: "all" | LostItemCategory
): { score: number; matched: string[] } {
  const haystack = `${item.title} ${item.description} ${item.location_text} ${item.category} ${item.kind}`.toLowerCase();
  const matched: string[] = [];
  let score = 0;

  for (const kw of keywords) {
    const clean = kw.toLowerCase().trim();
    if (!clean) continue;
    const forms = [clean, ...(KEYWORD_SYNONYMS[clean] ?? [])];
    const hit = forms.find((term) => haystack.includes(term));
    if (hit) {
      matched.push(clean);
      score += item.title.toLowerCase().includes(hit) ? 3 : 2;
    }
  }

  if (suggestedCategory !== "all" && item.category === suggestedCategory) {
    score += 2;
  }

  return { score, matched: [...new Set(matched)] };
}

function CampusFindGridSkeleton() {
  return (
    <div
      className="grid gap-5 md:grid-cols-2 xl:grid-cols-3"
      role="status"
      aria-label="Loading CampusFind reports"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="overflow-hidden rounded-xl border border-border bg-card"
        >
          <Skeleton className="aspect-4/3 w-full rounded-none" />
          <div className="space-y-3 p-5">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function CampusFindExperience() {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();

  const [kind, setKind] = React.useState<KindFilter>("all");
  const [category, setCategory] = React.useState<"all" | LostItemCategory>("all");
  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");

  const [items, setItems] = React.useState<LostItemRecord[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [analyzingFile, setAnalyzingFile] = React.useState(false);
  const [fileSearch, setFileSearch] = React.useState<FileSearchState | null>(null);
  const [newTagInput, setNewTagInput] = React.useState("");

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const requestSeqRef = React.useRef(0);

  React.useEffect(() => {
    return () => {
      if (fileSearch?.previewUrl) {
        URL.revokeObjectURL(fileSearch.previewUrl);
      }
    };
  }, [fileSearch?.previewUrl]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;
    const reqId = ++requestSeqRef.current;

    const timer = window.setTimeout(async () => {
      if (!active || reqId !== requestSeqRef.current) return;

      setLoading(true);
      setLoadingMore(false);
      setError(null);

      try {
        // When searching by file, load up to 50 reports so client scoring evaluates all candidates
        const result = await listLostItems({
          search: fileSearch ? "" : debouncedQuery,
          kind,
          category: fileSearch ? "all" : category,
          page: 1,
          pageSize: fileSearch ? 50 : PAGE_SIZE,
        });
        if (!active || reqId !== requestSeqRef.current) return;
        setItems(result.items);
        setTotalCount(result.totalCount);
        setHasMore(result.hasMore);
        setPage(1);
      } catch (err: unknown) {
        if (!active || reqId !== requestSeqRef.current) return;
        const message =
          err instanceof CampusFindApiError
            ? err.message
            : "Unable to load CampusFind reports. Please try again.";
        setError(message);
      } finally {
        if (active && reqId === requestSeqRef.current) {
          setLoading(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, profile, debouncedQuery, kind, category, reloadNonce, fileSearch]);

  const handleLoadMore = async () => {
    if (loading || loadingMore || !hasMore) return;

    const reqId = ++requestSeqRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);

    try {
      const result = await listLostItems({
        search: debouncedQuery,
        kind,
        category,
        page: nextPage,
        pageSize: PAGE_SIZE,
      });

      if (reqId !== requestSeqRef.current) return;

      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        const appended = result.items.filter((item) => !seen.has(item.id));
        return [...current, ...appended];
      });
      setTotalCount(result.totalCount);
      setHasMore(result.hasMore);
      setPage(nextPage);
    } catch (err: unknown) {
      if (reqId !== requestSeqRef.current) return;
      const message =
        err instanceof CampusFindApiError
          ? err.message
          : "Unable to load more reports.";
      toast.error(message);
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleSearchFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setAnalyzingFile(true);

    const previewUrl = file.type.startsWith("image/")
      ? URL.createObjectURL(file)
      : null;

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      const formData = new FormData();
      formData.append("file", file);

      const [apiRes, colorKeywords] = await Promise.all([
        fetch("/api/campusfind/visual-search", {
          method: "POST",
          headers: session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {},
          body: formData,
        }),
        detectDominantColorKeywords(file),
      ]);

      const payload = (await apiRes.json().catch(() => null)) as {
        summary?: string;
        suggestedCategory?: "all" | LostItemCategory;
        keywords?: string[];
        error?: string;
      } | null;

      if (!apiRes.ok || !payload) {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        toast.error(payload?.error || "Could not analyze that file.");
        return;
      }

      const combinedKeywords = [
        ...new Set([...(payload.keywords ?? []), ...colorKeywords]),
      ].slice(0, 12);

      setFileSearch((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          fileName: file.name,
          previewUrl,
          summary: payload.summary || `Matching items for ${file.name}`,
          keywords: combinedKeywords,
          suggestedCategory: payload.suggestedCategory ?? "all",
        };
      });

      toast.success("File analyzed for lost & found matching");
    } catch {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      toast.error("Unable to analyze file right now.");
    } finally {
      setAnalyzingFile(false);
    }
  };

  const clearFileSearch = () => {
    setFileSearch((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setNewTagInput("");
  };

  const removeSearchTag = (tag: string) => {
    setFileSearch((prev) =>
      prev
        ? { ...prev, keywords: prev.keywords.filter((k) => k !== tag) }
        : null
    );
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTagInput.trim().toLowerCase();
    if (!cleaned || !fileSearch) return;
    if (!fileSearch.keywords.includes(cleaned)) {
      setFileSearch({
        ...fileSearch,
        keywords: [...fileSearch.keywords, cleaned],
      });
    }
    setNewTagInput("");
  };

  const rankedEntries = React.useMemo(() => {
    if (!fileSearch) {
      return items.map((item) => ({ item, score: 0, matched: [] as string[] }));
    }

    const withScores = items.map((item) => ({
      item,
      ...scoreItemMatch(
        item,
        fileSearch.keywords,
        fileSearch.suggestedCategory
      ),
    }));

    const matchedOnly = withScores.filter((entry) => entry.score > 0);
    const listToShow = matchedOnly.length > 0 ? matchedOnly : withScores;
    return listToShow.sort((a, b) => b.score - a.score);
  }, [items, fileSearch]);

  const hasActiveFilters =
    kind !== "all" ||
    category !== "all" ||
    debouncedQuery.length > 0 ||
    fileSearch !== null;

  return (
    <div className="space-y-8 sm:space-y-10">
      <section
        className="grid overflow-hidden rounded-xl border border-border bg-card shadow-2xs lg:grid-cols-[1fr_0.85fr] dark:bg-neutral-900/55"
        aria-label="CampusFind introduction"
      >
        <div className="flex flex-col justify-center gap-5 p-5 sm:p-8">
          <p className="eyebrow">CampusFind · Lost and found</p>
          <div className="space-y-2">
            <h1 className="page-title mt-4">Lost something? Start here.</h1>
            <p className="lede mt-3 max-w-xl">
              Browse lost and found items reported across campus, search by photo
              or file, or submit a new report and claim.
            </p>
          </div>
          {!loading && !error && (
            <p className="mono-label text-[10px]">
              {totalCount} {totalCount === 1 ? "report" : "reports"}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button asChild className="h-10 gap-2 rounded-lg">
              <Link href="/campusfind/new?kind=lost">
                <Plus className="size-4" aria-hidden="true" />
                <span>Report lost item</span>
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-10 gap-2 rounded-lg">
              <Link href="/campusfind/new?kind=found">
                <Plus className="size-4" aria-hidden="true" />
                <span>Report found item</span>
              </Link>
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={analyzingFile}
              onClick={() => fileInputRef.current?.click()}
              className="h-10 gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
            >
              {analyzingFile ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileSearch className="size-4" aria-hidden="true" />
              )}
              <span>
                {analyzingFile ? "Analyzing file..." : "Search by photo / file"}
              </span>
            </Button>
          </div>
        </div>
        <div className="relative min-h-56 sm:min-h-72">
          <Image
            src="/media/ajiet-campus.png"
            alt="Campus courtyard and main academic building"
            fill
            priority
            sizes="(max-width: 1024px) 100vw, 45vw"
            className="object-cover object-top"
          />
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 border-t border-white/15 bg-[#0c0e12]/85 p-3 text-slate-100 backdrop-blur-xs">
            <MapPin className="size-3.5" aria-hidden="true" />
            <span className="font-mono text-[10px] uppercase tracking-[0.12em]">
              Browse reports & visual file matching
            </span>
          </div>
        </div>
      </section>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf,.txt,.md"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          void handleSearchFileSelected(picked);
        }}
      />

      <section className="space-y-6" aria-label="Lost and found reports">
        <div className="section-head flex flex-col gap-4 py-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="eyebrow">Search the board</p>
              <h2 className="text-xl font-semibold tracking-tight">
                Item reports
              </h2>
            </div>

            <Tabs
              value={kind}
              onValueChange={(value) => setKind(value as KindFilter)}
            >
              <TabsList className="h-10">
                {KIND_TABS.map((item) => (
                  <TabsTrigger key={item.value} value={item.value} className="px-0">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative sm:w-64">
              <Label htmlFor="campusfind-search" className="sr-only">
                Search item, description, or location
              </Label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="campusfind-search"
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  if (fileSearch) clearFileSearch();
                }}
                placeholder="Item, description, or location"
                className="h-10 pl-9"
              />
            </div>

            <div className="sm:w-44">
              <Label htmlFor="campusfind-category-filter" className="sr-only">
                Filter by category
              </Label>
              <Select
                value={category}
                onValueChange={(value) =>
                  setCategory(value as "all" | LostItemCategory)
                }
              >
                <SelectTrigger id="campusfind-category-filter" className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {LOST_ITEM_CATEGORIES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {LOST_ITEM_CATEGORY_LABELS[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={analyzingFile}
              onClick={() => fileInputRef.current?.click()}
              className="h-10 shrink-0 gap-2 rounded-lg"
            >
              {analyzingFile ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="size-4" aria-hidden="true" />
              )}
              <span>Upload file to search</span>
            </Button>
          </div>
        </div>

        {fileSearch && (
          <div className="rounded-xl border border-sky-500/35 bg-sky-500/8 p-4 dark:border-sky-400/30 dark:bg-sky-500/10">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                {fileSearch.previewUrl ? (
                  <div className="relative size-14 shrink-0 overflow-hidden rounded-lg border border-border bg-card">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={fileSearch.previewUrl}
                      alt={`Uploaded search preview for ${fileSearch.fileName}`}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="flex size-14 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-sky-600 dark:text-sky-400">
                    <FileText className="size-6" aria-hidden="true" />
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                      <Sparkles className="size-3" aria-hidden="true" />
                      File search active
                    </span>
                    <span className="text-xs font-medium text-foreground">
                      {fileSearch.fileName}
                    </span>
                    {fileSearch.suggestedCategory !== "all" && (
                      <Badge variant="outline">
                        Category:{" "}
                        {LOST_ITEM_CATEGORY_LABELS[fileSearch.suggestedCategory]}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {fileSearch.summary}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {fileSearch.keywords.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => removeSearchTag(kw)}
                        className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-background/80 px-2.5 py-0.5 font-mono text-[10.5px] text-foreground transition-colors hover:border-destructive/50 hover:text-destructive"
                        title={`Remove keyword "${kw}"`}
                      >
                        <span>{kw}</span>
                        <X className="size-2.5" aria-hidden="true" />
                      </button>
                    ))}
                    <form onSubmit={handleAddTag} className="inline-flex gap-1">
                      <Input
                        type="text"
                        placeholder="+ Add tag"
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        className="h-6 w-28 rounded-full px-2.5 text-[11px]"
                        aria-label="Add matching keyword tag"
                      />
                    </form>
                  </div>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={clearFileSearch}
                className="h-8 gap-1.5 rounded-lg"
              >
                <X className="size-3.5" aria-hidden="true" />
                <span>Clear file</span>
              </Button>
            </div>
          </div>
        )}

        {authLoading || loading ? (
          <CampusFindGridSkeleton />
        ) : error ? (
          <ErrorState
            title="Unable to load CampusFind"
            description={error}
            onRetry={() => setReloadNonce((count) => count + 1)}
          />
        ) : rankedEntries.length > 0 ? (
          <div className="space-y-6">
            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {rankedEntries.map(({ item, score, matched }) => (
                <article
                  key={item.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xs transition-colors hover:border-sky-500/40 dark:bg-neutral-900/55"
                >
                  <Link
                    href={`/campusfind/${item.id}`}
                    className="relative aspect-4/3 overflow-hidden border-b border-border bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
                  >
                    {item.signed_photo_url ? (
                      <Image
                        src={item.signed_photo_url}
                        alt={`Photo of ${item.title}`}
                        fill
                        unoptimized
                        className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
                        <CameraOff className="size-6" aria-hidden="true" />
                        <span className="mono-label text-[10px]">
                          No photo provided
                        </span>
                      </div>
                    )}
                    <span className="absolute left-3 top-3 rounded-md border border-white/20 bg-[#0c0e12]/85 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-100 backdrop-blur-xs">
                      {LOST_ITEM_KIND_LABELS[item.kind]}
                    </span>
                    {fileSearch && score > 0 && (
                      <span className="absolute right-3 top-3 rounded-full border border-sky-400/50 bg-sky-500/90 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-950 shadow-sm">
                        Match · {matched.length > 0 ? matched.slice(0, 2).join(", ") : "category"}
                      </span>
                    )}
                  </Link>

                  <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <LostItemStatusBadge status={item.status} showDot />
                        <Badge variant="secondary">
                          {LOST_ITEM_CATEGORY_LABELS[item.category]}
                        </Badge>
                      </div>

                      <div className="space-y-1.5">
                        <h3 className="text-base font-semibold leading-snug tracking-tight">
                          <Link
                            href={`/campusfind/${item.id}`}
                            className="transition-colors hover:text-sky-600 dark:hover:text-sky-400"
                          >
                            {item.title}
                          </Link>
                        </h3>
                        <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-border pt-3">
                      <div className="space-y-1 text-xs text-muted-foreground">
                        <p className="flex items-center gap-1.5">
                          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{item.location_text}</span>
                        </p>
                        <p>
                          {formatCampusFindDate(item.occurred_on)} · Reported by{" "}
                          {item.reporter_name}
                        </p>
                      </div>

                      <Button asChild variant="outline" className="h-10 w-full rounded-lg">
                        <Link href={`/campusfind/${item.id}`}>
                          View details & claim
                        </Link>
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
              <p className="mono-label text-[10px]">
                Showing {rankedEntries.length} of {totalCount}{" "}
                {totalCount === 1 ? "report" : "reports"}
              </p>
              {hasMore && !fileSearch && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-lg"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore ? "Loading more..." : "Load more"}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <EmptyState
            icon={Compass}
            title="No reports found"
            description={
              hasActiveFilters
                ? "Try clearing your search, file filter, Lost/Found tab, or category filter."
                : "No lost or found items have been posted yet."
            }
            actionLabel={hasActiveFilters ? "Clear filters" : "Report an item"}
            onAction={
              hasActiveFilters
                ? () => {
                    setKind("all");
                    setCategory("all");
                    setQuery("");
                    setDebouncedQuery("");
                    clearFileSearch();
                  }
                : () => router.push("/campusfind/new")
            }
          />
        )}
      </section>
    </div>
  );
}
