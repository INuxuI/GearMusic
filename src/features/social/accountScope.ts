import type { StateStorage } from "zustand/middleware";

const LOCAL_ID = "local";

/** Read the signed-in account id synchronously from Supabase's stored session. */
export function getAccountId(): string {
  if (typeof localStorage === "undefined") return LOCAL_ID;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith("sb-") || !key.endsWith("-auth-token"))
        continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { user?: { id?: string } };
      if (parsed?.user?.id) return parsed.user.id;
    }
  } catch {}
  return LOCAL_ID;
}

/** Remove every scoped key belonging to one account (used for brand-new accounts). */
export function clearAccountData(id: string = getAccountId()): void {
  if (typeof localStorage === "undefined") return;
  const suffix = `::${id}`;
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && key.endsWith(suffix)) keys.push(key);
  }
  for (const key of keys) localStorage.removeItem(key);
}

/** Namespace a storage backend by the current account id. */
export function scopedStorage(base: StateStorage): StateStorage {
  return {
    getItem: (name) => base.getItem(`${name}::${getAccountId()}`),
    setItem: (name, value) => base.setItem(`${name}::${getAccountId()}`, value),
    removeItem: (name) => base.removeItem(`${name}::${getAccountId()}`),
  };
}
