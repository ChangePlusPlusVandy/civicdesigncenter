// Teacher accounts (ARCH-040): Better Auth with email + password, and Google
// when it is configured. Creating an account takes the invite code.

import type { IncomingHttpHeaders } from "node:http";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import type { RequestHandler } from "express";
import type { MeResponse } from "@cs/shared";
import { isTrustedRequest, type OriginCheck } from "../cors.ts";
import * as schema from "../db/drizzle-schema.ts";
import { secretMatches } from "../db/tokens.ts";
import { HttpError } from "../http-error.ts";
import { errorKind, type Db } from "../realtime/index.ts";

export type TeacherAuthOptions = {
  getDb: () => Promise<Db> | Db;
  // SESSION_SECRET.
  secret: string;
  isProduction: boolean;
  isAllowedOrigin: OriginCheck;
  inviteCode?: string | undefined;
  google?: { clientId: string; clientSecret: string } | undefined;
  // The server's own public origin. Google needs it for its redirect.
  publicUrl?: string | undefined;
};

export type TeacherAuth = {
  // Serves /api/auth/*. Mount it before any body parser.
  handler: RequestHandler;
  // The signed-in teacher a request or socket handshake belongs to.
  teacherOf: (headers: IncomingHttpHeaders) => Promise<MeResponse | null>;
};

const MAX_BODY_BYTES = 16 * 1024;
const CLIENT_IP_HEADER = "x-citysettlers-client-ip";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function teacherAuth(options: TeacherAuthOptions): TeacherAuth {
  if (!options.inviteCode) {
    console.warn(
      options.isProduction
        ? "TEACHER_INVITE_CODE is not set: teacher sign-up is closed"
        : "TEACHER_INVITE_CODE is not set: any invite code is accepted",
    );
  }
  // Built on first use, because opening the database is (index.ts).
  let auth: Promise<ReturnType<typeof build>> | undefined;
  const getAuth = () =>
    (auth ??= Promise.resolve(options.getDb()).then((db) =>
      build(options, db),
    ));

  return {
    handler: async (req, res) => {
      // ARCH-044: Better Auth also takes form posts, which any site's form
      // can send. Only JSON reaches it; reads such as the Google callback
      // are left alone. A request with no body is not JSON either, so the
      // web client sends `{}` to sign out.
      if (!SAFE_METHODS.has(req.method) && !req.is("application/json")) {
        throw new HttpError(415, "BAD_REQUEST", "Send JSON.");
      }
      // Better Auth reads a body of any size.
      if (
        req.headers["transfer-encoding"] !== undefined ||
        Number(req.headers["content-length"] ?? 0) > MAX_BODY_BYTES
      ) {
        throw new HttpError(413, "TOO_LARGE", "That is too big to send.");
      }
      // Its rate limit is per IP; req.ip already accounts for the proxy.
      // Pass it unchanged: Better Auth counts an IPv6 /64 as one address
      // itself (ARCH-030), and ignores a value that is not an address.
      req.headers[CLIENT_IP_HEADER] = req.ip;
      await toNodeHandler(await getAuth())(req, res);
    },
    teacherOf: async (headers) => {
      if (!headers.cookie) return null;
      const session = await (
        await getAuth()
      ).api.getSession({ headers: fromNodeHeaders(headers) });
      if (!session) return null;
      const { id, name, email } = session.user;
      return { id, name, email };
    },
  };
}

function build(options: TeacherAuthOptions, db: Db) {
  const { isProduction, isAllowedOrigin, inviteCode, google } = options;
  const https = options.publicUrl
    ? options.publicUrl.startsWith("https://")
    : isProduction;

  const mayJoin = (given: unknown) =>
    inviteCode
      ? typeof given === "string" && secretMatches(given, inviteCode)
      : !isProduction;

  return betterAuth({
    ...(options.publicUrl && { baseURL: options.publicUrl }),
    secret: options.secret,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    telemetry: { enabled: false },
    emailAndPassword: { enabled: true },
    ...(google && {
      // A new Google user must ask to sign up, so the hook below sees them.
      socialProviders: { google: { ...google, disableImplicitSignUp: true } },
    }),
    // ARCH-062: the request's own origin, if the CORS allow-list has it.
    // Better Auth's patterns are looser than ours, so it never gets one.
    trustedOrigins: (request) => {
      const headers = Object.fromEntries(request?.headers ?? []);
      return headers.origin && isTrustedRequest(isAllowedOrigin, headers)
        ? [headers.origin]
        : [];
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const signsUp =
          ctx.path === "/sign-up/email" ||
          (ctx.path === "/sign-in/social" && ctx.body?.requestSignUp);
        if (signsUp && !mayJoin(ctx.body?.inviteCode)) {
          throw new APIError("FORBIDDEN", {
            code: "INVALID_INVITE_CODE",
            message: "That invite code is not right. Ask for a new one.",
          });
        }
      }),
    },
    advanced: {
      // Better Auth turns this off under test runners unless told not to.
      disableOriginCheck: false,
      useSecureCookies: https,
      // The web client may be on another site (ARCHITECTURE §9), and only
      // SameSite=None cookies travel there; browsers require Secure with it.
      // isTrustedRequest is what stops other sites from using the cookie.
      defaultCookieAttributes: { sameSite: https ? "none" : "lax" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    // The default is 3 per 10 seconds per IP, but a school is often one IP
    // address. This still stops guessing a password. Better Auth turns its
    // limit off unless NODE_ENV=production; ARCH-040 applies everywhere.
    rateLimit: {
      enabled: true,
      customRules: {
        "/sign-in/*": { window: 60, max: 30 },
        "/sign-up/*": { window: 60, max: 30 },
      },
    },
    // ARCH-082: Better Auth's messages can quote an email address, and a
    // query error its parameters. Refusals (a wrong password) are not logged.
    onAPIError: {
      onError: (error) => {
        if (!(error instanceof APIError)) {
          console.error("auth failed:", errorKind(error));
        }
      },
    },
    logger: {
      level: "error",
      log: (_level, message) =>
        console.error(
          "auth:",
          message.split("\n")[0]!.replace(/\S+@\S+/g, "<email>"),
        ),
    },
  });
}
