/**
 * Upload validation: declared metadata first, then actual content (magic bytes).
 * Only formats Amazon Macie can classify are accepted. Images are rejected because
 * Macie does not OCR images (Amazon Textract would be a separate optional extension).
 */
import { ApiError } from "../utils/errors";

export const ALLOWED: Record<string, readonly string[]> = {
  ".pdf": ["application/pdf"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ".csv": ["text/csv", "application/vnd.ms-excel"],
  ".json": ["application/json"],
  ".txt": ["text/plain"],
};
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,120}$/;

export interface DeclaredUpload {
  filename: string;
  content_type: string;
  size_bytes: number;
  extension: string;
}

export function validateDeclared(filename: string, contentType: string, size: number, maxBytes: number): DeclaredUpload {
  const name = filename.trim();
  if (!SAFE_NAME.test(name) || name.includes("..")) throw new ApiError(422, "invalid_filename", "Filename contains unsupported characters");
  const ext = name.includes(".") ? `.${name.split(".").pop()!.toLowerCase()}` : "";
  const allowed = ALLOWED[ext];
  if (!allowed) throw new ApiError(415, "unsupported_type", "Only PDF, DOCX, CSV, JSON and plain-text files are accepted (formats Amazon Macie can classify)");
  if (!allowed.includes(contentType)) throw new ApiError(415, "content_type_mismatch", "Declared content type does not match the file extension");
  if (size <= 0) throw new ApiError(422, "empty_file", "File is empty");
  if (size > maxBytes) throw new ApiError(413, "file_too_large", `File exceeds the ${Math.floor(maxBytes / 1024 / 1024)} MB limit`);
  return { filename: name, content_type: contentType, size_bytes: size, extension: ext };
}

function isText(data: Uint8Array): boolean {
  if (data.includes(0)) return false;
  const dec = new TextDecoder("utf-8", { fatal: true });
  try {
    dec.decode(data);
    return true;
  } catch {
    try {
      dec.decode(data.slice(0, Math.max(0, data.length - 3))); // truncated multibyte at a range boundary
      return true;
    } catch {
      return false;
    }
  }
}

/** Minimal ZIP central-directory scan: is "word/document.xml" present? */
export function isDocx(data: Uint8Array): boolean {
  const buf = Buffer.from(data);
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return false;
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count && off + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) return false;
    const nameLen = buf.readUInt16LE(off + 28);
    const extra = buf.readUInt16LE(off + 30);
    const comment = buf.readUInt16LE(off + 32);
    if (buf.toString("utf8", off + 46, off + 46 + nameLen) === "word/document.xml") return true;
    off += 46 + nameLen + extra + comment;
  }
  return false;
}

export function validateContent(d: DeclaredUpload, head: Uint8Array, full?: Uint8Array): void {
  let ok: boolean;
  const startsWith = (bytes: number[]) => bytes.every((b, i) => head[i] === b);
  if (d.extension === ".pdf") ok = startsWith([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
  else if (d.extension === ".docx") ok = startsWith([0x50, 0x4b, 0x03, 0x04]) && (!full || isDocx(full));
  else {
    const sample = full ?? head;
    ok = isText(sample);
    if (ok && d.extension === ".json" && full) {
      try {
        JSON.parse(Buffer.from(full).toString("utf8"));
      } catch {
        ok = false;
      }
    }
  }
  if (!ok) throw new ApiError(422, "content_mismatch", "File content does not match its declared type");
}

