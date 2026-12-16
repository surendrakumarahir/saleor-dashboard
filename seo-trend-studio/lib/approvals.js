/**
 * History, Approvals Queue & 1-Click Rollback Manager
 */

import crypto from "crypto";
import { readJsonFile, writeJsonSerialized } from "./storage.js";

const APPROVALS_FILE = "approvals.json";

function loadStore() {
  return readJsonFile(APPROVALS_FILE, { items: [] });
}

async function saveStore(store) {
  await writeJsonSerialized(APPROVALS_FILE, store, 1);
}

export function listApprovals(filterStatus = "all") {
  const store = loadStore();
  const items = Array.isArray(store.items) ? store.items : [];
  const filtered =
    filterStatus === "all" ? items : items.filter(i => i.approvalStatus === filterStatus);
  return filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function recordChange({
  entityId,
  entityType = "product",
  entityName = "",
  previousMetadata = {},
  newMetadata = {},
  source = "manual",
  approvalStatus = "pending",
  publishingStatus = "draft",
  error = null,
}) {
  const store = loadStore();
  const entry = {
    id: `chg_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    entityId,
    entityType,
    entityName,
    previousMetadata,
    newMetadata,
    source,
    approvalStatus, // pending | approved | rejected | rolled_back
    publishingStatus, // draft | published | failed | rolled_back
    error,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  store.items.unshift(entry);
  if (store.items.length > 500) store.items = store.items.slice(0, 500);
  await saveStore(store);
  return entry;
}

export async function updateApprovalStatus(id, updates) {
  const store = loadStore();
  const idx = store.items.findIndex(i => i.id === id);
  if (idx === -1) return null;

  store.items[idx] = {
    ...store.items[idx],
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  await saveStore(store);
  return store.items[idx];
}

export function getApprovalById(id) {
  const store = loadStore();
  return store.items.find(i => i.id === id) || null;
}
