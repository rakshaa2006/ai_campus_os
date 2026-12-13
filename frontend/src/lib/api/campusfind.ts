import { supabase } from "@/lib/supabase";
import {
  CAMPUSFIND_ALLOWED_PHOTO_TYPES,
  CAMPUSFIND_LIMITS,
  LOST_ITEM_CATEGORIES,
  LOST_ITEM_KINDS,
  type ItemClaimRecord,
  type ListLostItemsParams,
  type ListLostItemsResult,
  type LostItemCategory,
  type LostItemDetail,
  type LostItemInput,
  type LostItemKind,
  type LostItemRecord,
  type LostItemStatus,
} from "@/types/campusfind";

const BUCKET_NAME = "campusfind-photos";
const SIGNED_URL_EXPIRES_SECONDS = 3600;

const ITEM_COLUMNS =
  "id, kind, title, category, description, location_text, occurred_on, status, photo_path, reporter_id, reporter_name, created_at, updated_at";

const CLAIM_COLUMNS =
  "id, item_id, claimant_id, claimant_name, message, contact_note, status, reviewed_by, reviewed_at, created_at, updated_at";

interface LostItemRow {
  id: string;
  kind: LostItemKind;
  title: string;
  category: LostItemCategory;
  description: string;
  location_text: string;
  occurred_on: string;
  status: LostItemStatus;
  photo_path: string | null;
  reporter_id: string;
  reporter_name: string;
  created_at: string;
  updated_at: string;
}

interface NormalizedLostItemPayload {
  kind: LostItemKind;
  title: string;
  category: LostItemCategory;
  description: string;
  location_text: string;
  occurred_on: string;
  photo_path: string | null;
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
  statusCode?: string | number;
}

export class CampusFindApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CampusFindApiError";
  }
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function toFriendlyError(error: unknown, fallback: string): CampusFindApiError {
  if (error instanceof CampusFindApiError) {
    return error;
  }

  const err = (error ?? {}) as PostgrestLikeError;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (msg.includes("cannot claim your own")) {
    return new CampusFindApiError("You cannot claim an item you reported.");
  }

  if (msg.includes("only open items can receive a claim")) {
    return new CampusFindApiError(
      "This item is no longer open for new claims."
    );
  }

  if (msg.includes("only be edited while status is open")) {
    return new CampusFindApiError(
      "Item details can only be edited while the report is open."
    );
  }

  if (msg.includes("only pending claims")) {
    return new CampusFindApiError("This claim has already been reviewed.");
  }

  if (
    msg.includes("payload too large") ||
    msg.includes("maximum allowed size")
  ) {
    return new CampusFindApiError("Photo must be 5 MB or smaller.");
  }

  if (msg.includes("mime type")) {
    return new CampusFindApiError(
      "Photo must be a JPEG, PNG, or WebP image."
    );
  }

  if (
    code === "42501" ||
    msg.includes("row-level security") ||
    msg.includes("permission denied") ||
    msg.includes("insufficient_privilege") ||
    msg.includes("only administrators") ||
    msg.includes("only the reporter")
  ) {
    return new CampusFindApiError(
      "You do not have permission to perform this action."
    );
  }

  if (code === "23514") {
    return new CampusFindApiError(
      "Check your fields and ensure the date is not in the future."
    );
  }

  if (code === "PGRST116" || code === "22P02" || code === "23503") {
    return new CampusFindApiError("Item not found.");
  }

  if (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("fetch")
  ) {
    return new CampusFindApiError(
      "Unable to reach the server. Please check your connection and try again."
    );
  }

  return new CampusFindApiError(fallback);
}

function isValidIsoDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed);
}

export function validatePhotoFile(file: File): "jpg" | "png" | "webp" {
  const mimeType = file.type as (typeof CAMPUSFIND_ALLOWED_PHOTO_TYPES)[number];
  if (!CAMPUSFIND_ALLOWED_PHOTO_TYPES.includes(mimeType)) {
    throw new CampusFindApiError(
      "Photo must be a JPEG, PNG, or WebP image."
    );
  }

  if (file.size <= 0) {
    throw new CampusFindApiError("Selected image file appears empty.");
  }

  if (file.size > CAMPUSFIND_LIMITS.maxPhotoBytes) {
    throw new CampusFindApiError("Photo must be 5 MB or smaller.");
  }

  if (mimeType === "image/jpeg") return "jpg";
  if (mimeType === "image/png") return "png";
  return "webp";
}

export function validateLostItemInput(
  input: LostItemInput
): NormalizedLostItemPayload {
  if (!LOST_ITEM_KINDS.includes(input.kind)) {
    throw new CampusFindApiError("Choose whether the item was lost or found.");
  }

  const title = input.title.trim();
  if (title.length < CAMPUSFIND_LIMITS.titleMin) {
    throw new CampusFindApiError(
      `Title must be at least ${CAMPUSFIND_LIMITS.titleMin} characters.`
    );
  }
  if (title.length > CAMPUSFIND_LIMITS.titleMax) {
    throw new CampusFindApiError(
      `Title cannot exceed ${CAMPUSFIND_LIMITS.titleMax} characters.`
    );
  }

  if (!LOST_ITEM_CATEGORIES.includes(input.category)) {
    throw new CampusFindApiError("Choose a valid item category.");
  }

  const description = input.description.trim();
  if (description.length < CAMPUSFIND_LIMITS.descriptionMin) {
    throw new CampusFindApiError("Enter identifying details about the item.");
  }
  if (description.length > CAMPUSFIND_LIMITS.descriptionMax) {
    throw new CampusFindApiError(
      `Details cannot exceed ${CAMPUSFIND_LIMITS.descriptionMax.toLocaleString()} characters.`
    );
  }

  const locationText = input.location_text.trim();
  if (locationText.length < CAMPUSFIND_LIMITS.locationMin) {
    throw new CampusFindApiError("Enter the campus location.");
  }
  if (locationText.length > CAMPUSFIND_LIMITS.locationMax) {
    throw new CampusFindApiError(
      `Location cannot exceed ${CAMPUSFIND_LIMITS.locationMax} characters.`
    );
  }

  const occurredOn = input.occurred_on.trim();
  if (!isValidIsoDateOnly(occurredOn)) {
    throw new CampusFindApiError("Select a valid date.");
  }

  const todayUtc = new Date().toISOString().slice(0, 10);
  if (occurredOn > todayUtc) {
    throw new CampusFindApiError("Occurred date cannot be in the future.");
  }

  const photoPath = input.photo_path ? input.photo_path.trim() : null;

  return {
    kind: input.kind,
    title,
    category: input.category,
    description,
    location_text: locationText,
    occurred_on: occurredOn,
    photo_path: photoPath || null,
  };
}

export function validateClaimInput(
  message: string,
  contactNote = ""
): { message: string; contact_note: string } {
  const trimmedMessage = message.trim();
  if (trimmedMessage.length < CAMPUSFIND_LIMITS.claimMessageMin) {
    throw new CampusFindApiError(
      "Explain why you believe this item belongs to you or where it can be verified."
    );
  }
  if (trimmedMessage.length > CAMPUSFIND_LIMITS.claimMessageMax) {
    throw new CampusFindApiError(
      `Message cannot exceed ${CAMPUSFIND_LIMITS.claimMessageMax.toLocaleString()} characters.`
    );
  }

  const trimmedContact = contactNote.trim();
  if (trimmedContact.length > CAMPUSFIND_LIMITS.contactNoteMax) {
    throw new CampusFindApiError(
      `Contact note cannot exceed ${CAMPUSFIND_LIMITS.contactNoteMax} characters.`
    );
  }

  return {
    message: trimmedMessage,
    contact_note: trimmedContact,
  };
}

async function getCurrentUserId(): Promise<string> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user?.id) {
    return sessionData.session.user.id;
  }

  const { data: userData, error } = await supabase.auth.getUser();
  if (error || !userData.user?.id) {
    throw new CampusFindApiError("Sign in to access CampusFind.");
  }
  return userData.user.id;
}

export async function uploadPhoto(file: File): Promise<string> {
  const ext = validatePhotoFile(file);
  const userId = await getCurrentUserId();
  const objectPath = `${userId}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(objectPath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (error) {
    throw toFriendlyError(error, "Unable to upload photo. Please try again.");
  }

  return objectPath;
}

export async function deleteUploadedPhoto(photoPath: string): Promise<void> {
  const trimmed = photoPath.trim();
  if (!trimmed) return;

  const { error } = await supabase.storage.from(BUCKET_NAME).remove([trimmed]);
  if (error) {
    throw toFriendlyError(error, "Unable to remove photo.");
  }
}

export async function getSignedPhotoUrl(
  photoPath: string | null
): Promise<string | null> {
  if (!photoPath) return null;

  const { data, error } = await supabase.storage
    .from(BUCKET_NAME)
    .createSignedUrl(photoPath, SIGNED_URL_EXPIRES_SECONDS);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

async function getBatchSignedPhotoUrls(
  rows: LostItemRow[]
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  const uniquePaths = [
    ...new Set(
      rows.map((row) => row.photo_path).filter((p): p is string => Boolean(p))
    ),
  ];

  if (uniquePaths.length === 0) return map;

  const { data, error } = await supabase.storage
    .from(BUCKET_NAME)
    .createSignedUrls(uniquePaths, SIGNED_URL_EXPIRES_SECONDS);

  if (error || !data) {
    return map;
  }

  for (const entry of data) {
    if (entry.path) {
      map.set(entry.path, entry.signedUrl ?? null);
    }
  }

  return map;
}

async function hydrateSingleItem(row: LostItemRow): Promise<LostItemRecord> {
  const signedUrl = await getSignedPhotoUrl(row.photo_path);
  return {
    ...row,
    signed_photo_url: signedUrl,
  };
}

export async function listLostItems({
  search = "",
  kind = "all",
  category = "all",
  status = "all",
  page = 1,
  pageSize = 12,
}: ListLostItemsParams = {}): Promise<ListLostItemsResult> {
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.min(50, Math.max(1, Math.floor(pageSize)));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;
  const trimmedSearch = search.trim();

  let searchMatchedIds: string[] | null = null;
  if (trimmedSearch) {
    const pattern = `%${escapeIlikePattern(trimmedSearch)}%`;
    const [titleMatches, locationMatches, descriptionMatches] = await Promise.all([
      supabase.from("lost_items").select("id").ilike("title", pattern),
      supabase
        .from("lost_items")
        .select("id")
        .ilike("location_text", pattern),
      supabase
        .from("lost_items")
        .select("id")
        .ilike("description", pattern),
    ]);

    if (titleMatches.error) {
      throw toFriendlyError(
        titleMatches.error,
        "Unable to search lost and found items."
      );
    }
    if (locationMatches.error) {
      throw toFriendlyError(
        locationMatches.error,
        "Unable to search lost and found items."
      );
    }
    if (descriptionMatches.error) {
      throw toFriendlyError(
        descriptionMatches.error,
        "Unable to search lost and found items."
      );
    }

    const idSet = new Set<string>();
    for (const row of titleMatches.data ?? []) {
      idSet.add(String(row.id));
    }
    for (const row of locationMatches.data ?? []) {
      idSet.add(String(row.id));
    }
    for (const row of descriptionMatches.data ?? []) {
      idSet.add(String(row.id));
    }

    searchMatchedIds = [...idSet];
    if (searchMatchedIds.length === 0) {
      return {
        items: [],
        totalCount: 0,
        hasMore: false,
        page: safePage,
        pageSize: safePageSize,
      };
    }
  }

  let query = supabase
    .from("lost_items")
    .select(ITEM_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });

  if (kind !== "all") {
    query = query.eq("kind", kind);
  }
  if (category !== "all") {
    query = query.eq("category", category);
  }
  if (status !== "all") {
    query = query.eq("status", status);
  }
  if (searchMatchedIds !== null) {
    query = query.in("id", searchMatchedIds);
  }

  const { data, count, error } = await query.range(from, to);

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to load CampusFind reports. Please try again."
    );
  }

  const rows = (data ?? []) as LostItemRow[];
  const urlMap = await getBatchSignedPhotoUrls(rows);
  const totalCount = count ?? rows.length;

  const items: LostItemRecord[] = rows.map((row) => ({
    ...row,
    signed_photo_url: row.photo_path ? (urlMap.get(row.photo_path) ?? null) : null,
  }));

  return {
    items,
    totalCount,
    hasMore: from + items.length < totalCount,
    page: safePage,
    pageSize: safePageSize,
  };
}

export async function getLostItem(id: string): Promise<LostItemDetail | null> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new CampusFindApiError("Item not found.");
  }

  const { data: itemData, error: itemError } = await supabase
    .from("lost_items")
    .select(ITEM_COLUMNS)
    .eq("id", trimmedId)
    .maybeSingle();

  if (itemError) {
    throw toFriendlyError(
      itemError,
      "Unable to load item details. Please try again."
    );
  }

  if (!itemData) {
    return null;
  }

  const [item, claimsRes] = await Promise.all([
    hydrateSingleItem(itemData as LostItemRow),
    supabase
      .from("item_claims")
      .select(CLAIM_COLUMNS)
      .eq("item_id", trimmedId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }),
  ]);

  if (claimsRes.error) {
    throw toFriendlyError(
      claimsRes.error,
      "Unable to load claims for this item."
    );
  }

  return {
    item,
    claims: (claimsRes.data ?? []) as ItemClaimRecord[],
  };
}

export async function createLostItem(
  input: LostItemInput
): Promise<LostItemRecord> {
  const payload = validateLostItemInput(input);

  const { data, error } = await supabase
    .from("lost_items")
    .insert(payload)
    .select(ITEM_COLUMNS)
    .single();

  if (error || !data) {
    throw toFriendlyError(
      error,
      "Unable to submit CampusFind report. Please try again."
    );
  }

  return hydrateSingleItem(data as LostItemRow);
}

export async function updateLostItem(
  id: string,
  input: LostItemInput
): Promise<LostItemRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new CampusFindApiError("Item not found.");
  }

  const payload = validateLostItemInput(input);

  const { data, error } = await supabase
    .from("lost_items")
    .update(payload)
    .eq("id", trimmedId)
    .select(ITEM_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to update this report. Please try again."
    );
  }

  if (!data) {
    throw new CampusFindApiError(
      "You do not have permission to edit this report, or it is no longer editable."
    );
  }

  return hydrateSingleItem(data as LostItemRow);
}

export async function markItemReturned(id: string): Promise<LostItemRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new CampusFindApiError("Item not found.");
  }

  const { data, error } = await supabase
    .from("lost_items")
    .update({ status: "returned" })
    .eq("id", trimmedId)
    .select(ITEM_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to mark this item as returned. Please try again."
    );
  }

  if (!data) {
    throw new CampusFindApiError(
      "You do not have permission to mark this item as returned."
    );
  }

  return hydrateSingleItem(data as LostItemRow);
}

export async function removeLostItem(id: string): Promise<LostItemRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new CampusFindApiError("Item not found.");
  }

  const { data, error } = await supabase
    .from("lost_items")
    .update({ status: "removed" })
    .eq("id", trimmedId)
    .select(ITEM_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to remove this report. Please try again."
    );
  }

  if (!data) {
    throw new CampusFindApiError(
      "You do not have permission to remove this report."
    );
  }

  return hydrateSingleItem(data as LostItemRow);
}

export async function claimLostItem(
  itemId: string,
  message: string,
  contactNote = ""
): Promise<ItemClaimRecord> {
  const trimmedItemId = itemId.trim();
  if (!trimmedItemId) {
    throw new CampusFindApiError("Item not found.");
  }

  const validated = validateClaimInput(message, contactNote);

  const { data, error } = await supabase
    .from("item_claims")
    .insert({
      item_id: trimmedItemId,
      message: validated.message,
      contact_note: validated.contact_note,
    })
    .select(CLAIM_COLUMNS)
    .single();

  if (error || !data) {
    throw toFriendlyError(
      error,
      "Unable to submit claim. Please try again."
    );
  }

  return data as ItemClaimRecord;
}

export async function handleClaim(
  claimId: string,
  decision: "approved" | "rejected"
): Promise<ItemClaimRecord> {
  const trimmedClaimId = claimId.trim();
  if (!trimmedClaimId) {
    throw new CampusFindApiError("Claim not found.");
  }

  const { data, error } = await supabase
    .from("item_claims")
    .update({ status: decision })
    .eq("id", trimmedClaimId)
    .select(CLAIM_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to update this claim. Please try again."
    );
  }

  if (!data) {
    throw new CampusFindApiError(
      "You do not have permission to review this claim, or it has already been decided."
    );
  }

  return data as ItemClaimRecord;
}
