import type { ErrorRequestHandler } from "express";
import type { ApiError } from "@cs/shared";
import { errorKind } from "./realtime/index.ts";

// Thrown by a route; jsonErrors turns it into an ApiError body. `message` is
// shown to a teacher or a student.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: ApiError["issues"],
  ) {
    super(message);
  }
}

export const jsonErrors: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error); // a broken download: Express closes the connection
    return;
  }
  const { status, code, message, issues } = toHttpError(error);
  const body: ApiError = { error: code, message, ...(issues && { issues }) };
  res.status(status).json(body);
};

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  // express.json() errors carry a `type`.
  switch ((error as { type?: unknown } | null)?.type) {
    case "entity.too.large":
      return new HttpError(413, "TOO_LARGE", "That is too big to send.");
    case "entity.parse.failed":
      return new HttpError(400, "BAD_REQUEST", "The request is not JSON.");
  }
  // ARCH-082: a query error quotes its parameters, so only its kind is logged.
  console.error("request failed:", errorKind(error));
  return new HttpError(
    500,
    "INTERNAL",
    "Something went wrong on the server. Try again.",
  );
}
