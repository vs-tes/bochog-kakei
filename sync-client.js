/** Shared multi-device sync client for Bochog apps. */

const STORAGE_KEY = "bochog-sync";
export const DEFAULT_SYNC_SERVER = "https://140.238.58.1";
const FETCH_TIMEOUT_MS = 20000;

export function loadSyncConfig() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

export function saveSyncConfig(partial) {
  const next = { ...loadSyncConfig(), ...partial };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearSyncSession() {
  const cfg = loadSyncConfig();
  delete cfg.token;
  delete cfg.username;
  delete cfg.serverUrl;
  cfg.enabled = false;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

export function isStandalone() {
  try {
    return (
      window.navigator.standalone === true ||
      window.matchMedia("(display-mode: standalone)").matches
    );
  } catch {
    return false;
  }
}

/** Oracle (and a local copy of this server) is the only origin whose storage can sync. */
export function useSameOriginApi() {
  try {
    const host = location.hostname;
    return host === "140.238.58.1" || host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

/**
 * A saved server URL used to win over the page origin. Pasting the GitHub Pages
 * address, or the app path (/kakei/, /plant-care/), sent /api at an HTML page.
 */
export function normalizeStoredConfig() {
  const cfg = loadSyncConfig();
  if (!cfg.serverUrl) return cfg;
  delete cfg.serverUrl;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  return cfg;
}

function apiBase() {
  if (useSameOriginApi()) return "";
  return DEFAULT_SYNC_SERVER;
}

async function api(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  const cfg = loadSyncConfig();
  const opts = { method, headers: { ...headers } };
  if (cfg.token) opts.headers.Authorization = `Bearer ${cfg.token}`;
  if (body !== undefined && !raw) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  } else if (raw) {
    opts.body = body;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  opts.signal = ctrl.signal;
  let res;
  try {
    res = await fetch(`${apiBase()}${path}`, opts);
  } catch (err) {
    const timedOut = err?.name === "AbortError";
    throw new Error(
      timedOut
        ? "The sync server took too long. This screen stays usable. Try Sync now again."
        : "Could not reach the sync server. Open the Oracle address (not GitHub Pages) and accept the certificate warning once."
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json()).error || "";
    } catch {
      detail = "";
    }
    throw new Error(detail || `Sync failed (HTTP ${res.status})`);
  }
  if (raw) return res;
  if (res.status === 204) return null;
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("The server returned a page instead of sync data. Reload from the Oracle address.");
  }
}

export async function login(username, password) {
  const data = await api("/api/login", {
    method: "POST",
    body: { username, password },
  });
  saveSyncConfig({
    token: data.token,
    username: data.username,
    enabled: true,
  });
  return data;
}

export async function changePassword(currentPassword, newPassword) {
  if (!newPassword || newPassword.length < 8) {
    throw new Error("New password must be at least 8 characters");
  }
  const data = await api("/api/change-password", {
    method: "POST",
    body: { currentPassword, newPassword },
  });
  if (data?.token) {
    saveSyncConfig({ token: data.token, enabled: true, username: data.username || loadSyncConfig().username });
  }
  return data;
}

export function isSyncEnabled() {
  const cfg = loadSyncConfig();
  return Boolean(cfg.enabled && cfg.token);
}

function newer(a, b) {
  return String(a || "") > String(b || "");
}

async function mapPool(items, limit, fn) {
  const queue = [...items];
  const size = Math.min(limit, queue.length);
  if (!size) return;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (queue.length) {
        const item = queue.shift();
        await fn(item);
      }
    })
  );
}

/**
 * Pull records, tell the app to draw them, then move photos.
 * Callers must not wait on photos before leaving the login form.
 */
export async function syncNow(app, adapters, { onRecords } = {}) {
  if (!isSyncEnabled()) throw new Error("Sync is not signed in");
  const cfg = loadSyncConfig();
  const sinceKey = `lastPullAt:${app}`;
  const since = cfg[sinceKey] || "";

  const remote = await api(`/api/${app}/pull?since=${encodeURIComponent(since)}`);
  let applied = 0;

  for (const [store, items] of Object.entries(remote.records || {})) {
    const localRows = await adapters.list(store);
    const localMap = new Map(localRows.map((row) => [String(row.id), row]));
    for (const item of items) {
      const local = localMap.get(String(item.id));
      if (item.deleted) {
        if (!local || !newer(local.updatedAt, item.updatedAt)) {
          await adapters.remove(store, item.id);
          applied += 1;
        }
        continue;
      }
      if (!local || newer(item.updatedAt, local.updatedAt)) {
        await adapters.put(store, { ...item.doc, id: item.id, updatedAt: item.updatedAt });
        applied += 1;
      }
    }
  }

  if (onRecords) {
    try {
      await onRecords({ applied });
    } catch (err) {
      console.warn("sync refresh failed", err);
    }
  }

  let photoErrors = 0;
  if (adapters.putPhoto && remote.photos?.length) {
    const localStamps = new Map();
    if (adapters.listPhotoStamps) {
      for (const row of await adapters.listPhotoStamps()) {
        localStamps.set(String(row.id), row.updatedAt || "");
      }
    }
    await mapPool(remote.photos, 3, async (photo) => {
      try {
        if (photo.deleted) {
          if (adapters.removePhoto) await adapters.removePhoto(photo.id);
          return;
        }
        const stamp = localStamps.get(String(photo.id)) || "";
        if (stamp && !newer(photo.updatedAt, stamp)) return;
        const res = await api(`/api/${app}/photos/${encodeURIComponent(photo.id)}`, { raw: true });
        const blob = await res.blob();
        await adapters.putPhoto(photo.id, blob, photo.updatedAt);
      } catch (err) {
        photoErrors += 1;
        console.warn("photo download failed", err);
      }
    });
  }

  const pushRecords = {};
  for (const store of adapters.stores) {
    const rows = await adapters.list(store);
    pushRecords[store] = rows.map((row) => ({
      id: row.id,
      updatedAt: row.updatedAt || new Date().toISOString(),
      deleted: false,
      doc: row,
    }));
  }
  if (adapters.deletedSince) {
    const deleted = await adapters.deletedSince(since);
    for (const item of deleted) {
      pushRecords[item.store] = pushRecords[item.store] || [];
      pushRecords[item.store].push({
        id: item.id,
        updatedAt: item.updatedAt,
        deleted: true,
        doc: null,
      });
    }
  }

  const pushResult = await api(`/api/${app}/push`, {
    method: "POST",
    body: { records: pushRecords },
  });

  if (adapters.listDirtyPhotos && adapters.readPhoto) {
    const dirty = await adapters.listDirtyPhotos();
    await mapPool(dirty, 2, async (photo) => {
      const blob = await adapters.readPhoto(photo.id);
      if (!blob) return;
      const stamp = photo.updatedAt || new Date().toISOString();
      await api(`/api/${app}/photos/${encodeURIComponent(photo.id)}`, {
        method: "PUT",
        raw: true,
        body: blob,
        headers: {
          "Content-Type": blob.type || "application/octet-stream",
          "X-Updated-At": stamp,
        },
      });
      if (adapters.markPhotoClean) await adapters.markPhotoClean(photo.id, stamp);
    });
  }

  const stamp = {
    lastSyncAt: new Date().toISOString(),
    lastSyncApp: app,
  };
  if (!photoErrors) stamp[sinceKey] = remote.serverTime;
  saveSyncConfig(stamp);

  return { applied, pushResult, serverTime: remote.serverTime, photoErrors };
}
