from __future__ import annotations


class ApiError(Exception):
    """An error that is safe to return to the caller (no internals)."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
