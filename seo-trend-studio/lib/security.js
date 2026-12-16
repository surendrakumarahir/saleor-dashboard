/**
 * Security Helpers: SSRF Protection, Strict CORS, Rate Limiting & Structured Logging
 */

import net from "net";

const RATE_BUCKETS = new Map();

export function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 0) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    return norm === "::1" || norm.startsWith("fc") || norm.startsWith("fd") || norm.startsWith("fe80");
  }
  return false;
}

export function assertSafeExternalUrl(rawUrl, allowedHosts = []) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only HTTP/HTTPS protocols are allowed.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    isPrivateIp(host)
  ) {
    throw new Error("Blocked private or internal network address (SSRF protection).");
  }

  if (allowedHosts.length > 0) {
    const matched = allowedHosts.some(allowed => {
      const clean = allowed.toLowerCase().replace(/^www\./, "");
      const target = host.replace(/^www\./, "");
      return target === clean || target.endsWith(`.${clean}`);
    });
    if (!matched) {
      throw new Error(`Domain "${host}" is not in the allowed crawl domain list.`);
    }
  }

  return parsed.toString();
}

export function getAllowedCorsOrigin(reqOrigin, port) {
  const configured = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  const defaults = [
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`,
    "http://localhost:9000",
    "http://127.0.0.1:9000",
  ];
  const allowlist = new Set([...defaults, ...configured]);

  if (!reqOrigin) return `http://localhost:${port}`;
  if (allowlist.has(reqOrigin)) return reqOrigin;
  return `http://localhost:${port}`;
}

export function checkRateLimit(clientKey, maxRequests = 120, windowMs = 60000) {
  const now = Date.now();
  const entry = RATE_BUCKETS.get(clientKey);
  if (!entry || now > entry.resetAt) {
    RATE_BUCKETS.set(clientKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxRequests - 1 };
  }
  entry.count += 1;
  if (entry.count > maxRequests) {
    return { allowed: false, remaining: 0, retryAfterMs: entry.resetAt - now };
  }
  return { allowed: true, remaining: maxRequests - entry.count };
}

export function logEvent(level, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    ...meta,
  };
  if (level === "error") {
    console.error(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}
