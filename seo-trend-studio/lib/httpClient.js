/**
 * Zero-dependency HTTP/HTTPS client with timeout and exponential backoff retry
 */

import http from "http";
import https from "https";

function safeUrlForLogs(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    for (const key of ["api_key", "key", "token", "access_token", "assertion"]) {
      if (parsed.searchParams.has(key)) parsed.searchParams.set(key, "[redacted]");
    }
    return parsed.toString();
  } catch {
    return "[invalid URL]";
  }
}

function rawHttpRequest(targetUrl, options = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === "https:";
    const client = isHttps ? https : http;

    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: options.method || "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        ...(options.headers || {}),
      },
      timeout: options.timeoutMs || 15000,
      ...(options.lookup ? { lookup: options.lookup } : {}),
    };

    const req = client.request(reqOptions, res => {
      let body = "";
      let bodyBytes = 0;
      res.setEncoding("utf8");
      res.on("data", chunk => {
        bodyBytes += Buffer.byteLength(chunk, "utf8");
        if (bodyBytes > (options.maxResponseBytes || 15 * 1024 * 1024)) {
          req.destroy(new Error("Response body exceeded the configured size limit."));
          return;
        }
        body += chunk;
      });
      res.on("end", () => {
        resolve({
          status: res.statusCode || 500,
          headers: res.headers,
          body,
        });
      });
    });

    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(
        new Error(
          `Request timed out after ${options.timeoutMs || 15000}ms: ${safeUrlForLogs(targetUrl)}`,
        ),
      );
    });

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function requestWithRetry(targetUrl, options = {}, maxRetries = 3) {
  let lastError = null;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const res = await rawHttpRequest(targetUrl, {
        timeoutMs: 15000,
        ...options,
      });

      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status} from ${safeUrlForLogs(targetUrl)}`);
        if (attempt < maxRetries - 1) {
          await sleep(400 * Math.pow(2, attempt));
          continue;
        }
      }

      return res;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries - 1) {
        await sleep(400 * Math.pow(2, attempt));
      }
    }
  }
  throw lastError || new Error(`Request failed: ${safeUrlForLogs(targetUrl)}`);
}
