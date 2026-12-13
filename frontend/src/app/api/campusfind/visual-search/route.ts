import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { extractText, getDocumentProxy } from "unpdf";
import {
  LOST_ITEM_CATEGORIES,
  type LostItemCategory,
} from "@/types/campusfind";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_DOC_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
]);

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "have",
  "lost",
  "found",
  "item",
  "campus",
  "near",
  "img",
  "image",
  "photo",
  "pic",
  "screenshot",
  "file",
  "doc",
  "pdf",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "txt",
]);

const CATEGORY_HINTS: Array<{ category: LostItemCategory; terms: string[] }> = [
  {
    category: "electronics",
    terms: [
      "earbuds",
      "earphones",
      "headphones",
      "airpods",
      "laptop",
      "charger",
      "adapter",
      "usb",
      "phone",
      "watch",
      "calculator",
      "mouse",
      "powerbank",
      "cable",
    ],
  },
  {
    category: "id_cards",
    terms: ["id", "card", "badge", "rfid", "lanyard", "wallet", "license"],
  },
  {
    category: "books",
    terms: ["book", "notebook", "diary", "record", "textbook", "notes", "folder", "lab"],
  },
  {
    category: "clothing",
    terms: ["jacket", "hoodie", "shirt", "cap", "coat", "umbrella", "bag", "backpack"],
  },
  {
    category: "keys",
    terms: ["key", "keys", "keychain", "keyring", "fob", "locker"],
  },
];

function inferCategory(tokens: string[]): LostItemCategory | "all" {
  for (const hint of CATEGORY_HINTS) {
    if (tokens.some((t) => hint.terms.includes(t))) {
      return hint.category;
    }
  }
  return "all";
}

function extractTokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s_-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w));

  return [...new Set(words)].slice(0, 12);
}

export async function POST(req: Request) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const supabaseAnonKey = (
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    )?.trim();

    if (!supabaseUrl || !supabaseAnonKey) {
      return NextResponse.json(
        { error: "Supabase configuration is missing." },
        { status: 500 }
      );
    }

    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return NextResponse.json(
        { error: "Sign in to search CampusFind with a file." },
        { status: 401 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData.user) {
      return NextResponse.json(
        { error: "Session expired. Please sign in again." },
        { status: 401 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Attach a photo, PDF, or text file to search." },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File must be non-empty and 5 MB or smaller." },
        { status: 400 }
      );
    }

    const mime = file.type.toLowerCase();
    const lowerName = file.name.toLowerCase();
    const isImage = ALLOWED_IMAGE_TYPES.has(mime);
    const isPdf = mime === "application/pdf" || lowerName.endsWith(".pdf");
    const isText =
      ALLOWED_DOC_TYPES.has(mime) ||
      lowerName.endsWith(".txt") ||
      lowerName.endsWith(".md") ||
      lowerName.endsWith(".csv");

    if (!isImage && !isPdf && !isText) {
      return NextResponse.json(
        {
          error:
            "Supported search files: JPEG, PNG, WebP photos, PDF, or TXT/MD files.",
        },
        { status: 400 }
      );
    }

    const filenameTokens = extractTokens(file.name);

    if (isPdf) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdf = await getDocumentProxy(bytes);
      const { text } = await extractText(pdf, { mergePages: true });
      const combinedTokens = [
        ...new Set([...extractTokens(text), ...filenameTokens]),
      ].slice(0, 12);

      return NextResponse.json({
        mode: "document",
        summary: text.trim().slice(0, 140) || `Extracted cues from ${file.name}`,
        suggestedCategory: inferCategory(combinedTokens),
        keywords: combinedTokens,
      });
    }

    if (!isImage && isText) {
      const text = await file.text();
      const combinedTokens = [
        ...new Set([...extractTokens(text), ...filenameTokens]),
      ].slice(0, 12);

      return NextResponse.json({
        mode: "document",
        summary: text.trim().slice(0, 140) || `Extracted cues from ${file.name}`,
        suggestedCategory: inferCategory(combinedTokens),
        keywords: combinedTokens,
      });
    }

    // Image analysis: use Gemini Vision if configured on Next.js server, otherwise filename heuristics
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      try {
        const ai = new GoogleGenAI({ apiKey: geminiKey });
        const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
        const prompt = `Analyze this photo of a lost or found campus item. Return strict JSON with keys:
- "summary": short 5-10 word item description
- "category": one of ${LOST_ITEM_CATEGORIES.join(", ")}
- "keywords": array of 5-8 lowercase single-word search keywords (object type, color, brand, material).`;

        const response = await ai.models.generateContent({
          model: "gemini-3.5-flash-lite",
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType: mime, data: base64 } },
                { text: prompt },
              ],
            },
          ],
          config: { responseMimeType: "application/json" },
        });

        const parsed = JSON.parse(response.text ?? "{}") as {
          summary?: string;
          category?: string;
          keywords?: unknown;
        };

        const aiKeywords = Array.isArray(parsed.keywords)
          ? parsed.keywords
              .map((k) => String(k).toLowerCase().trim())
              .filter((k) => k.length >= 2)
          : [];
        const mergedKeywords = [...new Set([...aiKeywords, ...filenameTokens])].slice(
          0,
          12
        );
        const category = LOST_ITEM_CATEGORIES.includes(
          parsed.category as LostItemCategory
        )
          ? (parsed.category as LostItemCategory)
          : inferCategory(mergedKeywords);

        return NextResponse.json({
          mode: "vision",
          summary: parsed.summary || `Visual match from ${file.name}`,
          suggestedCategory: category,
          keywords: mergedKeywords,
        });
      } catch {
        // Fall through cleanly to local heuristics
      }
    }

    return NextResponse.json({
      mode: "image_heuristics",
      summary: `Image cues extracted from ${file.name}`,
      suggestedCategory: inferCategory(filenameTokens),
      keywords: filenameTokens,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to analyze the uploaded file right now." },
      { status: 500 }
    );
  }
}
