"""Upload validation: declared metadata first, then actual content (magic bytes).

Only formats Amazon Macie can classify are accepted. Images are rejected:
Macie does not OCR images (Amazon Textract would be a separate, optional
extension and is not part of this flow).
"""

from __future__ import annotations

import io
import json
import re
import zipfile
from dataclasses import dataclass
from datetime import datetime

from .errors import ApiError

ALLOWED: dict[str, tuple[str, ...]] = {
    ".pdf": ("application/pdf",),
    ".docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document",),
    ".csv": ("text/csv", "application/vnd.ms-excel"),
    ".json": ("application/json",),
    ".txt": ("text/plain",),
}
_SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,120}$")


@dataclass(frozen=True)
class DeclaredUpload:
    filename: str
    content_type: str
    size_bytes: int
    extension: str


@dataclass(frozen=True)
class PendingUpload:
    upload_id: str
    specimen_id: str
    org_id: str
    user_id: str
    key: str
    declared: DeclaredUpload
    expires_at: datetime


def validate_declared(filename: str, content_type: str, size_bytes: int, max_bytes: int) -> DeclaredUpload:
    name = filename.strip()
    if not _SAFE_NAME.match(name) or ".." in name:
        raise ApiError(422, "invalid_filename", "Filename contains unsupported characters")
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ALLOWED:
        raise ApiError(
            415,
            "unsupported_type",
            "Only PDF, DOCX, CSV, JSON and plain-text files are accepted (formats Amazon Macie can classify)",
        )
    if content_type not in ALLOWED[ext]:
        raise ApiError(415, "content_type_mismatch", "Declared content type does not match the file extension")
    if size_bytes <= 0:
        raise ApiError(422, "empty_file", "File is empty")
    if size_bytes > max_bytes:
        raise ApiError(413, "file_too_large", f"File exceeds the {max_bytes // (1024 * 1024)} MB limit")
    return DeclaredUpload(filename=name, content_type=content_type, size_bytes=size_bytes, extension=ext)


def validate_content(declared: DeclaredUpload, head: bytes, full: bytes | None = None) -> None:
    """Check the first bytes (and, for small text formats, the whole body) match the declared type."""
    ext = declared.extension
    if ext == ".pdf":
        ok = head.startswith(b"%PDF-")
    elif ext == ".docx":
        ok = head.startswith(b"PK\x03\x04") and (full is None or _is_docx(full))
    elif ext in (".csv", ".txt", ".json"):
        sample = full if full is not None else head
        ok = _is_text(sample)
        if ok and ext == ".json" and full is not None:
            try:
                json.loads(full.decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                ok = False
    else:  # pragma: no cover - guarded by validate_declared
        ok = False
    if not ok:
        raise ApiError(422, "content_mismatch", "File content does not match its declared type")


def _is_text(data: bytes) -> bool:
    if b"\x00" in data:
        return False
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        # A truncated multi-byte sequence at the end of a ranged read is acceptable.
        try:
            data[:-3].decode("utf-8")
        except UnicodeDecodeError:
            return False
    return True


def _is_docx(data: bytes) -> bool:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            return "word/document.xml" in z.namelist()
    except zipfile.BadZipFile:
        return False
