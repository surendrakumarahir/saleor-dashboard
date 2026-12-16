/**
 * Security Helpers: SSRF Protection, Strict CORS, Rate Limiting & Structured Logging
 */

import net from "net";
import dns from "dns/promises";

const RATE_BUCKETS = new Map();
let lastRateLimitCleanup = 0;

export function isPrivateIp(ip) {
  if (!ip) return true;
  const normalized = String(ip)
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (
      parts[0] === 0 ||
      parts[0] >= 224 ||
      (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    )
      return true;
    if (parts[0] === 192 && parts[1] === 0 && parts[2] === 0) return true;
    if (parts[0] === 192 && parts[1] === 0 && parts[2] === 2) return true;
    if (
      parts[0] === 198 &&
      (parts[1] === 18 || parts[1] === 19 || (parts[1] === 51 && parts[2] === 100))
    )
      return true;
    if (parts[0] === 203 && parts[1] === 0 && parts[2] === 113) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized.startsWith("::ffff:")) return true;
    return (
      normalized === "::" ||
      normalized === "::1" ||
      /^f[cd]/.test(normalized) ||
      /^fe[89ab]/.test(normalized) ||
      /^ff/.test(normalized)
    );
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
  if (parsed.username || parsed.password)
    throw new Error("URLs containing credentials are not allowed.");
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

/** Re-resolve crawl hosts before each request to reduce DNS-rebinding exposure. */
export async function resolvePublicHost(rawUrl, allowedHosts = []) {
  const safeUrl = assertSafeExternalUrl(rawUrl, allowedHosts);
  const host = new URL(safeUrl).hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return { url: safeUrl, lookup: undefined };
  const addresses = await dns.lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateIp(address))) {
    throw new Error(
      "Blocked hostname resolving to a private or reserved network address (SSRF protection).",
    );
  }
  const selected = addresses[0];
  return {
    url: safeUrl,
    // Pin the connection to the checked IP so a second DNS answer cannot rebind it.
    lookup: (_hostname, _options, callback) => callback(null, selected.address, selected.family),
  };
}

export async function assertPublicHostResolution(rawUrl, allowedHosts = []) {
  return (await resolvePublicHost(rawUrl, allowedHosts)).url;
}

export function getAllowedCorsOrigin(reqOrigin, port) {
  const configured = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

  const defaults = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
  const allowlist = new Set([...defaults, ...configured]);

  if (!reqOrigin) return `http://localhost:${port}`;
  if (allowlist.has(reqOrigin)) return reqOrigin;
  return `http://localhost:${port}`;
}

export function checkRateLimit(clientKey, maxRequests = 120, windowMs = 60000) {
  const now = Date.now();
  if (now - lastRateLimitCleanup > 60000) {
    for (const [key, bucket] of RATE_BUCKETS) if (now > bucket.resetAt) RATE_BUCKETS.delete(key);
    lastRateLimitCleanup = now;
  }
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
