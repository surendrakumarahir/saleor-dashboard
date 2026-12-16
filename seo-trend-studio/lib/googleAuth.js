/**
 * Unified Google Auth Helper:
 * 1. User OAuth2 ("Sign in with Google") with auto-discovery of GSC Site & GA4 Property
 * 2. Service Account JWT (RS256) fallback
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { requestWithRetry } from "./httpClient.js";
import { readJsonFile, writeJsonSerialized } from "./storage.js";

const OAUTH_FILE = "google-oauth.json";
const OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/analytics.readonly",
  "openid",
  "email",
].join(" ");

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const tokenCache = new Map();
const pendingStates = new Map();

export function isOAuthClientConfigured() {
  return Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
}

export function getStoredOAuth() {
  return readJsonFile(OAUTH_FILE, null);
}

export async function disconnectGoogleOAuth() {
  tokenCache.delete("oauth_user_token");
  await writeJsonSerialized(OAUTH_FILE, null, 1);
  return { ok: true };
}

export function getOAuthConsentUrl(redirectUri) {
  if (!isOAuthClientConfigured()) {
    throw new Error("GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are not set in .env.");
  }
  const state = crypto.randomBytes(16).toString("hex");
  pendingStates.set(state, Date.now() + 10 * 60 * 1000);

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: OAUTH_SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function discoverGoogleProperties(accessToken, storefrontHost = "easytopick.in") {
  let gscSiteUrl = process.env.GSC_SITE_URL || "";
  let ga4PropertyId = process.env.GA4_PROPERTY_ID || "";
  let email = "";

  try {
    const uRes = await requestWithRetry("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeoutMs: 8000,
    });
    if (uRes.status === 200) {
      email = JSON.parse(uRes.body).email || "";
    }
  } catch {
    // ignore
  }

  if (!gscSiteUrl) {
    try {
      const sRes = await requestWithRetry("https://www.googleapis.com/webmasters/v3/sites", {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeoutMs: 10000,
      });
      if (sRes.status === 200) {
        const sites = JSON.parse(sRes.body).siteEntry || [];
        const cleanHost = storefrontHost.replace(/^www\./, "").toLowerCase();
        const preferred =
          sites.find(s => (s.siteUrl || "").toLowerCase().includes(cleanHost)) || sites[0];
        if (preferred?.siteUrl) gscSiteUrl = preferred.siteUrl;
      }
    } catch {
      // ignore
    }
  }

  if (!ga4PropertyId) {
    try {
      const aRes = await requestWithRetry(
        "https://analyticsadmin.googleapis.com/v1beta/accountSummaries",
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeoutMs: 10000,
        },
      );
      if (aRes.status === 200) {
        const summaries = JSON.parse(aRes.body).accountSummaries || [];
        for (const acc of summaries) {
          const prop = (acc.propertySummaries || []).find(p =>
            (p.displayName || "").toLowerCase().includes("easytopick"),
          ) || acc.propertySummaries?.[0];
          if (prop?.property) {
            ga4PropertyId = prop.property.replace(/^properties\//, "");
            break;
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return { email, gscSiteUrl, ga4PropertyId };
}

export async function exchangeOAuthCode({ code, state, redirectUri, storefrontHost = "easytopick.in" }) {
  const exp = pendingStates.get(state);
  pendingStates.delete(state);
  if (!exp || Date.now() > exp) {
    throw new Error("Invalid or expired OAuth state. Please try signing in again.");
  }

  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
    client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  }).toString();

  const res = await requestWithRetry("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  const data = JSON.parse(res.body);
  if (res.status !== 200 || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth code exchange failed (${res.status})`);
  }

  const discovered = await discoverGoogleProperties(data.access_token, storefrontHost);
  const existing = getStoredOAuth();

  const saved = {
    email: discovered.email || existing?.email || "",
    refreshToken: data.refresh_token || existing?.refreshToken || "",
    gscSiteUrl: discovered.gscSiteUrl || existing?.gscSiteUrl || "",
    ga4PropertyId: discovered.ga4PropertyId || existing?.ga4PropertyId || "",
    connectedAt: new Date().toISOString(),
  };

  if (!saved.refreshToken) {
    throw new Error("Google did not return a refresh_token. Revoke app access in myaccount.google.com/permissions and retry.");
  }

  tokenCache.set("oauth_user_token", {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  });

  await writeJsonSerialized(OAUTH_FILE, saved, 1);
  return saved;
}

export async function getOAuthAccessToken() {
  if (!isOAuthClientConfigured()) return null;
  const stored = getStoredOAuth();
  if (!stored?.refreshToken) return null;

  const cached = tokenCache.get("oauth_user_token");
  if (cached && Date.now() < cached.expiresAt - 60000) return cached.token;

  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_OAUTH_CLIENT_ID,
    client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    refresh_token: stored.refreshToken,
    grant_type: "refresh_token",
  }).toString();

  const res = await requestWithRetry("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = JSON.parse(res.body);
  if (res.status !== 200 || !data.access_token) {
    throw new Error(data.error_description || data.error || `OAuth refresh failed (${res.status})`);
  }

  tokenCache.set("oauth_user_token", {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  });
  return data.access_token;
}

export function getGoogleOAuthStatus() {
  const stored = getStoredOAuth();
  return {
    oauthClientConfigured: isOAuthClientConfigured(),
    connected: Boolean(isOAuthClientConfigured() && stored?.refreshToken),
    email: stored?.email || null,
    gscSiteUrl: stored?.gscSiteUrl || process.env.GSC_SITE_URL || null,
    ga4PropertyId: stored?.ga4PropertyId || process.env.GA4_PROPERTY_ID || null,
    connectedAt: stored?.connectedAt || null,
  };
}

export function loadServiceAccountCreds(rootDir) {
  const jsonPath = process.env.GSC_SERVICE_ACCOUNT_JSON_PATH || "";
  if (!jsonPath) return null;
  const resolved = path.isAbsolute(jsonPath) ? jsonPath : path.resolve(rootDir, jsonPath);
  if (!fs.existsSync(resolved)) return null;
  try {
    const creds = JSON.parse(fs.readFileSync(resolved, "utf8"));
    return creds.client_email && creds.private_key ? creds : null;
  } catch {
    return null;
  }
}

export async function getGoogleAccessToken(creds, scope) {
  const cacheKey = `${creds.client_email}:${scope}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt - 60000) return cached.token;

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope,
      aud: "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
    }),
  );
  const sign = crypto.createSign("RSA-SHA256");
  sign.update(`${header}.${claim}`);
  sign.end();
  const assertion = `${header}.${claim}.${base64UrlEncode(sign.sign(creds.private_key))}`;
  const body = `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${encodeURIComponent(assertion)}`;
  const res = await requestWithRetry("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = JSON.parse(res.body);
  if (res.status !== 200 || !data.access_token) {
    throw new Error(data.error_description || data.error || `Google OAuth error (${res.status})`);
  }
  tokenCache.set(cacheKey, {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  });
  return data.access_token;
}

export async function resolveGoogleAccessToken({ rootDir, scope }) {
  const oauthToken = await getOAuthAccessToken();
  if (oauthToken) {
    const stored = getStoredOAuth();
    return {
      token: oauthToken,
      mode: "oauth",
      email: stored?.email || "",
      gscSiteUrl: stored?.gscSiteUrl || process.env.GSC_SITE_URL || "sc-domain:easytopick.in",
      ga4PropertyId: stored?.ga4PropertyId || process.env.GA4_PROPERTY_ID || "",
    };
  }

  const creds = loadServiceAccountCreds(rootDir);
  if (creds) {
    const token = await getGoogleAccessToken(creds, scope);
    return {
      token,
      mode: "service-account",
      email: creds.client_email,
      gscSiteUrl: process.env.GSC_SITE_URL || "sc-domain:easytopick.in",
      ga4PropertyId: process.env.GA4_PROPERTY_ID || "",
    };
  }

  return null;
}
