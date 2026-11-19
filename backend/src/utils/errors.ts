/** An error that is safe to return to the caller (never contains internals). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class SetupRequired extends ApiError {
  constructor(service: string) {
    super(503, "setup_required", `${service} is not connected in this environment (synthetic mode). Deploy the AWS stack to enable it.`);
  }
}

export const notFound = () => new ApiError(404, "not_found", "Resource not found");
export const forbidden = () => new ApiError(403, "forbidden", "You are not authorised to perform this action");
