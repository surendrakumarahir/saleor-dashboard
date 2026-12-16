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

/** Serialize read-modify-write operations as one unit to prevent lost updates. */
export function updateJsonSerialized(filename, updater, fallback = null, schemaVersion = 1) {
  const prev = WRITE_QUEUES.get(filename) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const current = readJsonFile(filename, fallback);
      const updated = await updater(current);
      const legacyFiles = new Set(["jobs.json", "drafts.json", "gsc-cache.json"]);
      writeJsonAtomic(
        filename,
        legacyFiles.has(filename)
          ? updated
          : {
              _schemaVersion: schemaVersion,
              updatedAt: new Date().toISOString(),
              payload: updated,
            },
      );
      return updated;
    });
  WRITE_QUEUES.set(filename, next);
  return next;
}

export async function createDataBackup() {
  await Promise.allSettled([...WRITE_QUEUES.values()]);
  ensureDir(DATA_DIR);
  ensureDir(BACKUP_DIR);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const targetDir = path.join(BACKUP_DIR, stamp);
  ensureDir(targetDir);

  const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith(".json"));
  for (const f of files) {
    fs.copyFileSync(path.join(DATA_DIR, f), path.join(targetDir, f));
  }
  // Keep the newest 30 snapshots so repeated manual backups cannot fill the disk indefinitely.
  const oldBackups = fs
    .readdirSync(BACKUP_DIR, { withFileTypes: true })
    .filter(item => item.isDirectory())
    .map(item => item.name)
    .sort()
    .reverse()
    .slice(30);
  for (const oldId of oldBackups)
    fs.rmSync(path.join(BACKUP_DIR, oldId), { recursive: true, force: true });
  return { backupId: stamp, filesCount: files.length };
}

export async function restoreDataBackup(backupId) {
  await Promise.allSettled([...WRITE_QUEUES.values()]);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(String(backupId || ""))) {
    throw new Error("Invalid backup id.");
  }
  const targetDir = path.resolve(BACKUP_DIR, backupId);
  if (!targetDir.startsWith(`${BACKUP_DIR}${path.sep}`) || !fs.existsSync(targetDir)) {
    throw new Error("Backup not found.");
  }
  const files = fs
    .readdirSync(targetDir)
    .filter(file => /^[a-z0-9][a-z0-9._-]*\.json$/i.test(file));
  if (files.length === 0) throw new Error("Backup does not contain any JSON data files.");
  const payloads = files.map(file => [file, fs.readFileSync(path.join(targetDir, file))]);
  const safetyBackup = await createDataBackup();
  const restored = new Set(files);
  for (const existing of fs
    .readdirSync(DATA_DIR)
    .filter(file => file.endsWith(".json") && !restored.has(file))) {
    fs.rmSync(path.join(DATA_DIR, existing), { force: true });
  }
  for (const [file, payload] of payloads) {
    const target = path.join(DATA_DIR, file);
    const temp = `${target}.${process.pid}.restore.tmp`;
    fs.writeFileSync(temp, payload);
    fs.renameSync(temp, target);
  }
  return {
    restoredBackupId: backupId,
    safetyBackupId: safetyBackup.backupId,
    filesCount: files.length,
  };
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
