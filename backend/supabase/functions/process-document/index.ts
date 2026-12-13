import {
  definePDFJSModule,
  extractText,
  getDocumentProxy,
} from "npm:unpdf@3.1.0";
import { chunkPageTexts } from "../_shared/chunking.ts";
import { LIMITS } from "../_shared/config.ts";
import { embedTexts } from "../_shared/gemini.ts";
import {
  AppError,
  handlePreflight,
  isValidUuid,
  jsonResponse,
  readJsonBody,
  resolveCors,
  toErrorResponse,
} from "../_shared/http.ts";
import { requireActiveAdmin } from "../_shared/supabase.ts";

const STALE_PROCESSING_MS = 10 * 60 * 1000;

function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  const scanLimit = Math.min(bytes.byteLength, 1024);
  if (scanLimit < 5) return false;
  for (let i = 0; i <= scanLimit - 5; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

let pdfModuleReady = false;

function ensurePdfJsModule(): void {
  if (pdfModuleReady) return;
  definePDFJSModule(() => import("npm:unpdf@3.1.0/pdfjs"));
  pdfModuleReady = true;
}

async function extractPdfPageTexts(pdfBytes: Uint8Array): Promise<{
  totalPages: number;
  pageTexts: string[];
}> {
  ensurePdfJsModule();
  const pdf = await getDocumentProxy(pdfBytes, { verbosity: 0 });
  try {
    const extracted = await extractText(pdf, { mergePages: false });
    const pageTexts = Array.isArray(extracted.text)
      ? extracted.text
      : [String(extracted.text ?? "")];
    return {
      totalPages: Number(extracted.totalPages ?? pageTexts.length),
      pageTexts,
    };
  } finally {
    await pdf.loadingTask?.destroy?.();
    const destroyable = pdf as unknown as {
      destroy?: () => Promise<void> | void;
    };
    await destroyable.destroy?.();
  }
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const cors = resolveCors(req);
  if (!cors.allowed) {
    return jsonResponse({ error: "Origin not allowed." }, 403, cors.headers);
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, cors.headers);
  }

  let versionId = "";
  let markedProcessing = false;
  let serviceClientRef: Awaited<ReturnType<typeof requireActiveAdmin>>["serviceClient"] | null =
    null;

  try {
    const ctx = await requireActiveAdmin(req);
    serviceClientRef = ctx.serviceClient;

    const body = await readJsonBody<{
      version_id?: unknown;
    }>(req);

    if (!isValidUuid(body?.version_id)) {
      throw new AppError("A valid version_id is required.", 400);
    }
    versionId = body.version_id.trim();

    const { data: version, error: versionErr } = await ctx.serviceClient
      .from("document_versions")
      .select(
        "id, document_id, status, file_path, size_bytes, processing_started_at, created_at"
      )
      .eq("id", versionId)
      .maybeSingle();

    if (versionErr || !version) {
      throw new AppError("Document version not found.", 404);
    }

    const startedAtMs = Date.parse(
      String(version.processing_started_at ?? version.created_at ?? "")
    );
    const isStaleProcessing =
      version.status === "processing" &&
      Number.isFinite(startedAtMs) &&
      Date.now() - startedAtMs >= STALE_PROCESSING_MS;

    if (
      version.status !== "draft" &&
      version.status !== "rejected" &&
      !isStaleProcessing
    ) {
      throw new AppError(
        `Version in "${version.status}" status cannot be processed right now.`,
        409
      );
    }

    if (
      Number(version.size_bytes) <= 0 ||
      Number(version.size_bytes) > LIMITS.maxFileSizeBytes
    ) {
      throw new AppError("PDF size must be 10 MB or smaller.", 422);
    }

    // Atomically transition draft/rejected (or stale processing >10m) -> processing
    const nowIso = new Date().toISOString();
    const claimBase = ctx.serviceClient.from("document_versions").update({
      status: "processing",
      processing_started_at: nowIso,
      error_message: null,
    });

    const { data: claimed, error: claimErr } = isStaleProcessing
      ? await claimBase
          .eq("id", versionId)
          .eq("status", "processing")
          .or(
            `processing_started_at.is.null,processing_started_at.lt.${new Date(
              Date.now() - STALE_PROCESSING_MS
            ).toISOString()}`
          )
          .select("id")
          .maybeSingle()
      : await claimBase
          .eq("id", versionId)
          .in("status", ["draft", "rejected"])
          .select("id")
          .maybeSingle();

    if (claimErr || !claimed) {
      throw new AppError(
        "This document version is already being processed.",
        409
      );
    }
    markedProcessing = true;

    const { data: fileBlob, error: downloadErr } =
      await ctx.serviceClient.storage
        .from(LIMITS.storageBucket)
        .download(version.file_path);

    if (downloadErr || !fileBlob) {
      throw new AppError(
        "Unable to download the uploaded PDF from storage.",
        500
      );
    }

    const pdfBytes = new Uint8Array(await fileBlob.arrayBuffer());
    if (
      pdfBytes.byteLength <= 0 ||
      pdfBytes.byteLength > LIMITS.maxFileSizeBytes
    ) {
      throw new AppError("PDF size exceeds the 10 MB limit.", 422);
    }
    if (!hasPdfMagicHeader(pdfBytes)) {
      throw new AppError("The uploaded file is not a valid PDF.", 422);
    }

    const { totalPages, pageTexts } = await extractPdfPageTexts(pdfBytes);
    if (totalPages <= 0) {
      throw new AppError("This PDF appears to have no readable pages.", 422);
    }
    if (totalPages > LIMITS.maxPageCount) {
      throw new AppError(
        `PDF has ${totalPages} pages, exceeding the 150-page limit.`,
        422
      );
    }

    const chunks = chunkPageTexts(pageTexts);
    if (chunks.length === 0) {
      throw new AppError(
        "No selectable text was found in this PDF. Upload a text-based PDF instead of scanned images.",
        422
      );
    }

    const vectors = await embedTexts(chunks.map((c) => c.content));

    const { error: deleteErr } = await ctx.serviceClient
      .from("document_chunks")
      .delete()
      .eq("version_id", versionId);

    if (deleteErr) {
      throw new AppError("Unable to replace previous document chunks.", 500);
    }

    const INSERT_BATCH_SIZE = 50;
    for (let i = 0; i < chunks.length; i += INSERT_BATCH_SIZE) {
      const slice = chunks.slice(i, i + INSERT_BATCH_SIZE).map((chunk, idx) => ({
        version_id: versionId,
        chunk_index: chunk.chunk_index,
        page_number: chunk.page_number,
        heading: chunk.heading,
        content: chunk.content,
        embedding: JSON.stringify(vectors[i + idx]),
      }));

      const { error: insertErr } = await ctx.serviceClient
        .from("document_chunks")
        .insert(slice);

      if (insertErr) {
        throw new AppError("Unable to store processed document chunks.", 500);
      }
    }

    const { data: updatedVersion, error: finishErr } = await ctx.serviceClient
      .from("document_versions")
      .update({
        status: "pending_approval",
        page_count: totalPages,
        processing_started_at: null,
        error_message: null,
      })
      .eq("id", versionId)
      .select("*")
      .single();

    if (finishErr || !updatedVersion) {
      throw new AppError(
        "Chunks were saved, but updating version status failed.",
        500
      );
    }

    markedProcessing = false;
    console.info("process-document complete", {
      versionId,
      pageCount: totalPages,
      chunkCount: chunks.length,
    });

    return jsonResponse(
      {
        version: updatedVersion,
        pageCount: totalPages,
        chunkCount: chunks.length,
      },
      200,
      cors.headers
    );
  } catch (err) {
    const publicMessage =
      err instanceof AppError
        ? err.publicMessage
        : "Unable to process this PDF right now.";
    const status = err instanceof AppError ? err.status : 500;

    if (markedProcessing && serviceClientRef && versionId) {
      await serviceClientRef
        .from("document_versions")
        .update({
          status: "draft",
          processing_started_at: null,
          error_message: publicMessage.slice(0, 500),
        })
        .eq("id", versionId);
    }

    console.error("process-document failed", { versionId, status });
    return toErrorResponse(
      err instanceof AppError ? err : new AppError(publicMessage, status),
      cors.headers,
      publicMessage
    );
  }
});
