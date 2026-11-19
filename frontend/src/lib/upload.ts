import { z } from "zod";
import { apiRequest, ApiError, getDemoUser } from "./api/client";
import { Specimen, UploadAuthorisation } from "./api/schemas";

export const CONTENT_TYPES: Record<string, string[]> = {
  ".pdf": ["application/pdf"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".csv": ["text/csv", "application/vnd.ms-excel"],
  ".json": ["application/json"],
  ".txt": ["text/plain"],
};

export type UploadStage = "validating" | "authorising" | "uploading" | "verifying" | "done";

/** Client-side pre-check for fast feedback. The server re-validates metadata and content. */
export function precheckFile(file: { name: string; type: string; size: number }, maxBytes: number): string | null {
  const ext = file.name.includes(".") ? `.${file.name.split(".").pop()!.toLowerCase()}` : "";
  const allowed = CONTENT_TYPES[ext];
  if (!allowed) {
    return file.type.startsWith("image/")
      ? "Images are not accepted: Amazon Macie does not perform OCR on images."
      : "Unsupported file type. Use PDF, DOCX, CSV, JSON or plain text.";
  }
  if (file.size === 0) return "The file is empty.";
  if (file.size > maxBytes) return `The file exceeds the ${Math.round(maxBytes / 1024 / 1024)} MB limit.`;
  if (!z.string().max(128).safeParse(file.name).success) return "The filename is too long.";
  return null;
}

export function contentTypeFor(file: { name: string; type: string }): string {
  const ext = `.${file.name.split(".").pop()!.toLowerCase()}`;
  const allowed = CONTENT_TYPES[ext] ?? [];
  return allowed.includes(file.type) ? file.type : (allowed[0] ?? file.type);
}

export async function uploadSpecimen(file: File, onStage: (s: UploadStage) => void): Promise<Specimen> {
  const contentType = contentTypeFor(file);
  onStage("authorising");
  const auth = await apiRequest("/api/documents/upload-requests", UploadAuthorisation, {
    method: "POST",
    body: { filename: file.name, content_type: contentType, size_bytes: file.size },
  });

  onStage("uploading");
  let res: Response;
  if (auth.method === "POST") {
    // S3 presigned POST: policy fields first, file last. No AWS credentials in the browser.
    const form = new FormData();
    for (const [k, v] of Object.entries(auth.fields)) form.append(k, v);
    form.append("file", file);
    res = await fetch(auth.url, { method: "POST", body: form });
  } else {
    res = await fetch(auth.url, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": contentType, "X-CareShield-Demo-User": getDemoUser() },
    });
  }
  if (!res.ok) throw new ApiError(res.status, "upload_failed", "The file could not be stored. Please try again.");

  onStage("verifying");
  const spec = await apiRequest("/api/documents/confirm", Specimen, { method: "POST", body: { upload_id: auth.upload_id } });
  onStage("done");
  return spec;
}

