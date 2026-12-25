// Response headers that limit what a page from this server may load and who
// may embed it (ARCH-065). The built client is one module script and one
// stylesheet from /assets, with no inline script.

import type { RequestHandler } from "express";

// Inline styles stay allowed: libraries set them at run time, and a style
// cannot run code. Scripts come only from this origin, so zod's eval probe
// fails and it parses without eval. 'self' covers the Socket.IO websocket to
// the same host. Blob URLs are file downloads and three.js textures. Only
// this origin may frame a page: the development lab (/sandbox/lab) frames
// the app's own pages, and nothing else needs to.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

// 180 days. No includeSubDomains: the domain's other hosts are not ours.
const HSTS = "max-age=15552000";

export function securityHeaders({ hsts }: { hsts: boolean }): RequestHandler {
  return (req, res, next) => {
    res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Browsers that predate frame-ancestors.
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    // Room codes are in paths (/play/ABC123); other sites never see them.
    // Not no-referrer: that makes a same-origin POST send `Origin: null`,
    // which the origin checks of ARCH-044 refuse.
    res.setHeader("Referrer-Policy", "same-origin");
    // req.secure trusts X-Forwarded-Proto only from our own proxy (ARCH-066).
    // Browsers ignore this header over plain HTTP anyway.
    if (hsts && req.secure) {
      res.setHeader("Strict-Transport-Security", HSTS);
    }
    next();
  };
}
