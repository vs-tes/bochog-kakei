import { DEFAULT_AUTO_DEBITS, DEFAULT_LOW_MARGIN, mergeAutoDebits } from "./debits.js";

const DB_NAME = "bochog-kakei";
const DB_VERSION = 2;
const STORE_NAMES = [
  "assets",
  "transactions",
  "goals",
  "snapshots",
  "attachments",
  "settings",
  "moneyLogs",
  "monthlyBudgets",
];

export const CURRENCIES = ["JPY", "PHP", "USD"];

export const DEFAULT_SETTINGS = {
  defaultCurrency: "JPY",
  theme: "light",
  rates: { JPY: 1, USD: 150, PHP: 2.65 },
  incomeCategories: [
    { id: "salary", label: "Salary" },
    { id: "business", label: "Business" },
    { id: "dividends", label: "Dividends" },
    { id: "interest", label: "Interest" },
    { id: "other-income", label: "Other Income" },
  ],
  expenseCategories: [
    { id: "food", label: "Food" },
    { id: "utilities", label: "Utilities" },
    { id: "insurance", label: "Insurance" },
    { id: "transportation", label: "Transportation" },
    { id: "housing", label: "Housing" },
    { id: "healthcare", label: "Healthcare" },
    { id: "shopping", label: "Shopping" },
    { id: "travel", label: "Travel" },
    { id: "schooling", label: "Schooling" },
    { id: "entertainment", label: "Entertainment" },
    { id: "other-expense", label: "Other" },
  ],
  assetCategories: [
    { id: "cash", label: "Cash", liability: false, group: "in" },
    { id: "bank", label: "Bank accounts", liability: false, group: "in" },
    { id: "savings", label: "Savings", liability: false, group: "in" },
    { id: "credit-card", label: "Credit cards", liability: true, group: "out" },
    { id: "loan", label: "Loan", liability: true, group: "out" },
    { id: "insurance", label: "Insurance", liability: true, group: "out" },
    { id: "utilities", label: "Utilities", liability: true, group: "out" },
    { id: "tithes", label: "Tithes", liability: true, group: "out" },
    { id: "travel", label: "Travel", liability: false, group: "other" },
    { id: "healthcare", label: "Healthcare", liability: false, group: "other" },
    { id: "schooling", label: "Schooling", liability: false, group: "other" },
    { id: "investments", label: "Investments", liability: false, group: "other" },
    { id: "custom", label: "Custom", liability: false, group: "other" },
  ],
  autoRates: true,
  ratesUpdatedAt: "",
  ratesSource: "default",
  collapsedGroups: {},
  autoDebits: DEFAULT_AUTO_DEBITS,
  lowMargin: DEFAULT_LOW_MARGIN,
};

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORE_NAMES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: "id" });
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        dbPromise = null;
      };
      db.onerror = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

function all(store) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const request = tx.objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      })
  );
}

function one(store, id) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const request = tx.objectStore(store).get(id);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      })
  );
}

function put(store, row) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).put(row);
        tx.oncomplete = () => resolve(row);
        tx.onerror = () => reject(tx.error);
      })
  );
}

function remove(store, id) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

export const listAssets = () => all("assets");
export const getAsset = (id) => one("assets", id);
export const saveAsset = (row) => put("assets", row);
export async function deleteAsset(id) {
  await remove("assets", id);
  await remove("attachments", `asset:${id}`);
}

export const listTransactions = () => all("transactions");
export const getTransaction = (id) => one("transactions", id);
export const saveTransaction = (row) => put("transactions", row);
export async function deleteTransaction(id) {
  await remove("transactions", id);
  await remove("attachments", `tx:${id}`);
}

export const listGoals = () => all("goals");
export const saveGoal = (row) => put("goals", row);
export const deleteGoal = (id) => remove("goals", id);

export const listMoneyLogs = () => all("moneyLogs");
export const saveMoneyLog = (row) => put("moneyLogs", row);
export const deleteMoneyLog = (id) => remove("moneyLogs", id);

export const getMonthlyBudget = (id) => one("monthlyBudgets", id);
export const saveMonthlyBudget = (row) => put("monthlyBudgets", row);

export const listSnapshots = () => all("snapshots");
export const saveSnapshot = (row) => put("snapshots", row);
export const deleteSnapshot = (id) => remove("snapshots", id);

export async function wipeSnapshots() {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction("snapshots", "readwrite");
    tx.objectStore("snapshots").clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function snapshotKeys() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("snapshots", "readonly");
    const request = tx.objectStore("snapshots").getAllKeys();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function autoBackupKeys(keys) {
  return keys.filter((id) => String(id).startsWith("auto:")).sort();
}

export async function saveAutoBackup({ force = false } = {}) {
  if (!force) {
    const latest = await latestAutoBackup();
    if (latest?.createdAt && Date.now() - Date.parse(latest.createdAt) < 6 * 60 * 60 * 1000) {
      return latest;
    }
  }
  const data = await exportData({ includeAttachments: false });
  const row = {
    id: `auto:${Date.now()}`,
    createdAt: new Date().toISOString(),
    payload: data,
  };
  await put("snapshots", row);
  const extras = autoBackupKeys(await snapshotKeys()).slice(0, -3);
  for (const id of extras) await deleteSnapshot(id);
  return row;
}

export async function latestAutoBackup() {
  const latestKey = autoBackupKeys(await snapshotKeys()).at(-1);
  return latestKey ? one("snapshots", latestKey) : null;
}

export async function saveAttachment(id, blob, name, mime) {
  return put("attachments", { id, blob, name: name || "file", mime: mime || blob.type || "application/octet-stream" });
}

export async function getAttachment(id) {
  return one("attachments", id);
}

export async function getAttachmentUrl(id) {
  const row = await getAttachment(id);
  return row?.blob ? URL.createObjectURL(row.blob) : null;
}

function mergeCategories(saved, defaults) {
  const list = Array.isArray(saved) && saved.length ? [...saved] : [];
  for (const item of defaults) {
    if (!list.some((row) => row.id === item.id)) list.push(item);
  }
  return list.map((row) => {
    const fallback = defaults.find((item) => item.id === row.id);
    return fallback ? { ...fallback, ...row } : row;
  });
}

export async function getSettings() {
  const row = await one("settings", "app");
  if (!row) {
    return {
      ...DEFAULT_SETTINGS,
      autoDebits: mergeAutoDebits([], DEFAULT_AUTO_DEBITS),
    };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...row,
    rates: { ...DEFAULT_SETTINGS.rates, ...(row.rates || {}) },
    incomeCategories: mergeCategories(row.incomeCategories, DEFAULT_SETTINGS.incomeCategories),
    expenseCategories: mergeCategories(row.expenseCategories, DEFAULT_SETTINGS.expenseCategories),
    assetCategories: DEFAULT_SETTINGS.assetCategories,
    collapsedGroups: { ...DEFAULT_SETTINGS.collapsedGroups, ...(row.collapsedGroups || {}) },
    autoDebits: mergeAutoDebits(row.autoDebits, DEFAULT_AUTO_DEBITS),
    lowMargin: Number(row.lowMargin) >= 0 ? Number(row.lowMargin) : DEFAULT_LOW_MARGIN,
  };
}

export async function saveSettings(settings, { preserveUpdatedAt = false } = {}) {
  return put("settings", {
    id: "app",
    ...settings,
    updatedAt: preserveUpdatedAt && settings.updatedAt ? settings.updatedAt : new Date().toISOString(),
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

export async function exportData({ includeAttachments = false } = {}) {
  const [assets, transactions, goals, settings] = await Promise.all([
    listAssets(),
    listTransactions(),
    listGoals(),
    getSettings(),
  ]);
  let files = [];
  if (includeAttachments) {
    const db = await openDb();
    const attachments = await new Promise((resolve, reject) => {
      const tx = db.transaction("attachments", "readonly");
      const request = tx.objectStore("attachments").getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
    files = (
      await Promise.all(
        attachments.map(async (row) => {
          try {
            if (!row?.blob) return null;
            return {
              id: row.id,
              name: row.name,
              mime: row.mime,
              dataUrl: await blobToDataUrl(row.blob),
            };
          } catch {
            return null;
          }
        })
      )
    ).filter(Boolean);
  }
  return {
    app: "bochog-kakei",
    version: 1,
    exportedAt: new Date().toISOString(),
    assets,
    transactions,
    goals,
    snapshots: [],
    settings,
    attachments: files,
  };
}

export const exportAll = () => exportData({ includeAttachments: true });

export async function importAll(payload) {
  if (!payload || payload.app !== "bochog-kakei" || !Array.isArray(payload.transactions)) {
    throw new Error("Invalid Bochog Kakei backup");
  }
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const names = ["assets", "transactions", "goals", "snapshots", "attachments", "settings"];
    const tx = db.transaction(names, "readwrite");
    for (const name of names) tx.objectStore(name).clear();
    for (const row of payload.assets || []) tx.objectStore("assets").put(row);
    for (const row of payload.transactions || []) tx.objectStore("transactions").put(row);
    for (const row of payload.goals || []) tx.objectStore("goals").put(row);
    if (payload.settings) tx.objectStore("settings").put({ id: "app", ...payload.settings });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  for (const file of payload.attachments || []) {
    const blob = await (await fetch(file.dataUrl)).blob();
    await saveAttachment(file.id, blob, file.name, file.mime);
  }
}
