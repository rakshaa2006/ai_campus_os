export const LOST_ITEM_KINDS = ["lost", "found"] as const;

export type LostItemKind = (typeof LOST_ITEM_KINDS)[number];

export const LOST_ITEM_CATEGORIES = [
  "electronics",
  "id_cards",
  "books",
  "clothing",
  "keys",
  "other",
] as const;

export type LostItemCategory = (typeof LOST_ITEM_CATEGORIES)[number];

export const LOST_ITEM_STATUSES = [
  "open",
  "claim_pending",
  "returned",
  "removed",
] as const;

export type LostItemStatus = (typeof LOST_ITEM_STATUSES)[number];

export const CLAIM_STATUSES = ["pending", "approved", "rejected"] as const;

export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CAMPUSFIND_ALLOWED_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const CAMPUSFIND_LIMITS = {
  titleMin: 3,
  titleMax: 150,
  descriptionMin: 1,
  descriptionMax: 2000,
  locationMin: 1,
  locationMax: 150,
  claimMessageMin: 1,
  claimMessageMax: 1000,
  contactNoteMax: 200,
  maxPhotoBytes: 5 * 1024 * 1024,
} as const;

export interface LostItemRecord {
  id: string;
  kind: LostItemKind;
  title: string;
  category: LostItemCategory;
  description: string;
  location_text: string;
  occurred_on: string;
  status: LostItemStatus;
  photo_path: string | null;
  signed_photo_url: string | null;
  reporter_id: string;
  reporter_name: string;
  created_at: string;
  updated_at: string;
}

export interface ItemClaimRecord {
  id: string;
  item_id: string;
  claimant_id: string;
  claimant_name: string;
  message: string;
  contact_note: string;
  status: ClaimStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LostItemDetail {
  item: LostItemRecord;
  claims: ItemClaimRecord[];
}

export interface LostItemInput {
  kind: LostItemKind;
  title: string;
  category: LostItemCategory;
  description: string;
  location_text: string;
  occurred_on: string;
  photo_path: string | null;
}

export interface ListLostItemsParams {
  search?: string;
  kind?: "all" | LostItemKind;
  category?: "all" | LostItemCategory;
  status?: "all" | LostItemStatus;
  page?: number;
  pageSize?: number;
}

export interface ListLostItemsResult {
  items: LostItemRecord[];
  totalCount: number;
  hasMore: boolean;
  page: number;
  pageSize: number;
}
