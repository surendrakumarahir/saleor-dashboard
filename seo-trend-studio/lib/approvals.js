/**
 * History, Approvals Queue & 1-Click Rollback Manager
 */

import crypto from "crypto";
import { readJsonFile, updateJsonSerialized } from "./storage.js";

const APPROVALS_FILE = "approvals.json";

function loadStore() {
  return readJsonFile(APPROVALS_FILE, { items: [] });
}

export function listApprovals(filterStatus = "all") {
  const store = loadStore();
  const items = Array.isArray(store.items) ? store.items : [];
  const filtered =
    filterStatus === "all" ? items : items.filter(i => i.approvalStatus === filterStatus);
  return filtered
    .map(item => ({
      ...item,
      rollbackAvailable:
        ["published", "partial"].includes(item.publishingStatus) &&
        item.entityType === "product" &&
        ["seoTitle", "seoDescription"].every(key =>
          Object.hasOwn(item.previousMetadata || {}, key),
        ),
    }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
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
  actor = "local operator",
  provenance = null,
}) {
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
    actor,
    provenance,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await updateJsonSerialized(
    APPROVALS_FILE,
    store => {
      store.items = Array.isArray(store.items) ? store.items : [];
      store.items.unshift(entry);
      if (store.items.length > 500) store.items = store.items.slice(0, 500);
      return store;
    },
    { items: [] },
    1,
  );
  return entry;
}

export async function updateApprovalStatus(id, updates) {
  let updatedItem = null;
  await updateJsonSerialized(
    APPROVALS_FILE,
    store => {
      store.items = Array.isArray(store.items) ? store.items : [];
      const idx = store.items.findIndex(i => i.id === id);
      if (idx !== -1) {
        store.items[idx] = { ...store.items[idx], ...updates, updatedAt: new Date().toISOString() };
        updatedItem = store.items[idx];
      }
      return store;
    },
    { items: [] },
    1,
  );
  return updatedItem;
}

export function getApprovalById(id) {
  const store = loadStore();
  return store.items.find(i => i.id === id) || null;
}
