/**
 * Atomic JSON file persistence, serialized write queue, schema versioning, backups & TTL cache
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DATA_DIR = path.resolve(__dirname, "..", "data");
export const BACKUP_DIR = path.join(DATA_DIR, "backups");

const WRITE_QUEUES = new Map();

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function readJsonFile(filename, fallback = null) {
  ensureDir(DATA_DIR);
  const fullPath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(fullPath)) return fallback;
  try {
    const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8"));
    // Support versioned envelope seamlessly while keeping backward compatibility
    if (parsed && typeof parsed === "object" && "_schemaVersion" in parsed && "payload" in parsed) {
      return parsed.payload;
    }
    return parsed;
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filename, data) {
  ensureDir(DATA_DIR);
  const fullPath = path.join(DATA_DIR, filename);
  const tmpPath = `${fullPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, fullPath);
}

export function writeJsonSerialized(filename, data, schemaVersion = 1) {
  const prev = WRITE_QUEUES.get(filename) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(() => {
      // Preserve raw format for legacy jobs.json / drafts.json / gsc-cache.json compatibility
      const legacyFiles = new Set(["jobs.json", "drafts.json", "gsc-cache.json"]);
      if (legacyFiles.has(filename)) {
        writeJsonAtomic(filename, data);
      } else {
        writeJsonAtomic(filename, {
          _schemaVersion: schemaVersion,
          updatedAt: new Date().toISOString(),
          payload: data,
        });
      }
    });
  WRITE_QUEUES.set(filename, next);
  return next;
}

export function createDataBackup() {
  ensureDir(DATA_DIR);
  ensureDir(BACKUP_DIR);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const targetDir = path.join(BACKUP_DIR, stamp);
  ensureDir(targetDir);

  const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith(".json"));
  for (const f of files) {
    fs.copyFileSync(path.join(DATA_DIR, f), path.join(targetDir, f));
  }
  return { backupId: stamp, filesCount: files.length, path: targetDir };
}

export function listDataBackups() {
  ensureDir(BACKUP_DIR);
  return fs
    .readdirSync(BACKUP_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort()
    .reverse();
}

export class MemoryTtlCache {
  constructor() {
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, ttlMs) {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }
}
