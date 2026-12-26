/**
 * Cloud plan sync rules for Candidate 7.
 * An equal or newer account timestamp does not replace the device plan.
 * A device plan that already has a cloud id, or whose id is already on an
 * account payload, is not inserted again.
 */

import type { MyMovePlanState } from '@/lib/my-move-plan/types';

export type SyncPlan = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  plan: MyMovePlanState;
  readiness: number;
  cloudId?: string | null;
  syncNotice?: string | null;
  /** "guest", an account id, or absent when the owner was never recorded. */
  owner?: 'guest' | string;
};

export type CloudPlanRow = {
  id: string;
  name: string;
  plan: SyncPlan["plan"];
  archived: boolean;
  created_at: string;
  updated_at: string;
};

export type SyncNotice = {
  localId: string;
  cloudId: string;
  reason: "account_timestamp_equal_or_newer";
};

function time(value: string): number {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergeCloudIntoPlans(library: SyncPlan[], cloudRows: CloudPlanRow[]): { records: SyncPlan[]; notices: SyncNotice[] } {
  const records = library.map((row) => ({ ...row }));
  const notices: SyncNotice[] = [];
  for (const row of cloudRows) {
    const existingIndex = records.findIndex((plan) => plan.cloudId === row.id);
    if (existingIndex >= 0) {
      const existing = records[existingIndex];
      if (time(row.updated_at) >= time(existing.updatedAt)) {
        records[existingIndex] = { ...existing, syncNotice: "account_timestamp_equal_or_newer" };
        notices.push({ localId: existing.id, cloudId: row.id, reason: "account_timestamp_equal_or_newer" });
      }
      continue;
    }
    records.push({
      id: `account:${row.id}`,
      cloudId: row.id,
      name: row.name,
      plan: row.plan,
      archived: row.archived,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      readiness: 0,
      syncNotice: null,
    });
  }
  return { records, notices };
}

export function localPlansToInsert<T extends SyncPlan>(
  local: T[],
  cloud: Array<{ id: string; plan?: { devicePlanId?: string } | null }>,
  accountId?: string | null,
): T[] {
  const claimed = new Set(cloud.map((row) => row.plan?.devicePlanId).filter((id): id is string => typeof id === "string" && id.length > 0));
  return local.filter((plan) => {
    if (plan.cloudId) return false;
    if (claimed.has(plan.id)) return false;
    const ownedByGuest = plan.owner === "guest";
    const ownedByAccount = Boolean(accountId) && plan.owner === accountId;
    if (!ownedByGuest && !ownedByAccount) return false;
    const inventory = plan.plan.inventory;
    const quoteChecks = plan.plan.quoteChecks;
    const hasInventory = Array.isArray(inventory) && inventory.length > 0;
    const hasQuoteChecks = Array.isArray(quoteChecks) && quoteChecks.length > 0;
    if (!plan.plan.fromPlace && !hasInventory && !hasQuoteChecks) return false;
    return true;
  });
}

export function adoptHiddenByCloudId<T extends { cloudId?: string | null }>(hidden: T[], cloudIds: readonly string[]): { adopt: T[]; remain: T[] } {
  const owned = new Set(cloudIds);
  return {
    adopt: hidden.filter((row) => row.cloudId != null && owned.has(row.cloudId)),
    remain: hidden.filter((row) => row.cloudId == null || !owned.has(row.cloudId)),
  };
}
