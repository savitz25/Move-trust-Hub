/**
 * Device research is split by an opaque account id.
 * The id is a UUID. An email address is rejected.
 * Class G rows stay on their existing keys and remain visible after sign-out.
 * Account-partition keys stay on the device and are hidden when that account
 * is not the active session. Rows are not deleted by a sign-out.
 */

export const ACTIVE_PARTITION_KEY = "mth-active-account-partition";
export const HIDDEN_UNKNOWN_OWNER_KEY = "mth-hidden-unknown-owner-v1";
export const GUEST_PARTITION = "guest";

export const CLASS_G_STORAGE_KEYS = [
  "mth-quote-check-compare-summaries-v1",
  "mth-quote-check-summaries-v1",
  "ath:research-session:v1",
  "move-calculator-inventory",
  "im-compare-storage",
  "mth-my-move-plans-library-v1",
  "mth-local-saved-movers",
] as const;

const OPAQUE_ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isOpaqueAccountId(value: string | null | undefined): value is string {
  return typeof value === "string" && OPAQUE_ACCOUNT_ID.test(value) && !value.includes("@");
}

export function storageKeyFor(base: string, partition: string): string {
  if (partition === GUEST_PARTITION) return base;
  if (!isOpaqueAccountId(partition)) throw new Error("partition_rejected");
  if (CLASS_G_STORAGE_KEYS.includes(base as (typeof CLASS_G_STORAGE_KEYS)[number]) && partition !== GUEST_PARTITION) {
    return `${base}::acct:${partition}`;
  }
  if (base.includes("@")) throw new Error("partition_rejected");
  return `${base}::acct:${partition}`;
}

export function readActivePartition(raw: string | null): string | null {
  return isOpaqueAccountId(raw) ? raw : null;
}

export function rememberAccountPartition(userId: string | null): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (isOpaqueAccountId(userId)) sessionStorage.setItem(ACTIVE_PARTITION_KEY, userId);
    else sessionStorage.removeItem(ACTIVE_PARTITION_KEY);
  } catch {
    // Session storage can be blocked. Account rows then stay unread.
  }
}

export function activeAccountPartition(): string | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    return readActivePartition(sessionStorage.getItem(ACTIVE_PARTITION_KEY));
  } catch {
    return null;
  }
}

/** Sign-out hides account partitions by clearing the active id. It does not delete Class G keys. */
export function hideAccountResearchOnSignOut(storage: { removeItem: (key: string) => void }): void {
  storage.removeItem(ACTIVE_PARTITION_KEY);
}

export function clearAccountPartition(
  storage: { removeItem: (key: string) => void },
  accountId: string,
  bases: readonly string[],
): void {
  if (!isOpaqueAccountId(accountId)) throw new Error("partition_rejected");
  for (const base of bases) {
    storage.removeItem(storageKeyFor(base, accountId));
  }
}
