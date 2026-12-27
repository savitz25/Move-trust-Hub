/**
 * Multi-plan library for My Move Reports.
 * Guests: localStorage. Active wizard plan remains in sessionStorage.
 */

import { normalizeQuoteChecks, planHasSavedWork } from '@/lib/my-move-plan/connect';
import { computeMoveReadiness } from '@/lib/my-move-plan/readiness';
import { planInventoryTotals } from '@/lib/my-move-plan/inventory';
import { estimateWeight, getMoveRecommendation } from '@/lib/moving-calculator/estimates';
import {
  EMPTY_PLAN_STATE,
  type MyMovePlanState,
} from '@/lib/my-move-plan/types';
import { clearMyMovePlan, loadMyMovePlan, noteCalculatorPlanOwner, notifyMoveViewerChanged, notifyMyMovePlan, readTabCopyId, saveMyMovePlan } from '@/lib/my-move-plan/storage';
import { noteTouchedPlan, normalizePlanOwner, ownerForNewPlan, staleAccountWrite, type PlanOwnerLabel } from '@/lib/my-move-plan/plan-owner';
import { activeAccountPartition, HIDDEN_UNKNOWN_OWNER_KEY, isOpaqueAccountId, storageKeyFor } from '@/lib/save-my-move/device-partition';
import { adoptHiddenByCloudId, mergeCloudIntoPlans, type SyncNotice } from '@/lib/my-move-plan/plan-sync';

export const PLAN_LIBRARY_KEY = 'mth-my-move-plans-library-v1';
export const ACTIVE_PLAN_ID_KEY = 'mth-my-move-plan-active-id';

export type MovePlanRecord = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  plan: MyMovePlanState;
  readiness: number;
  /** Present when synced from Supabase */
  cloudId?: string | null;
  /** Set when an account copy was not allowed to replace this device plan. */
  syncNotice?: string | null;
  /** "guest" or an account id. Absent means the owner is unknown. */
  owner?: PlanOwnerLabel;
};

function newId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `plan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function buildPlanName(plan: MyMovePlanState | null | undefined): string {
  const from = plan?.fromPlace?.label?.split(',')[0]?.trim() || 'Origin';
  const to = plan?.toPlace?.label?.split(',')[0]?.trim();
  const route = to ? `${from} → ${to}` : from;
  const { totalVolume } = planInventoryTotals(plan?.inventory);
  if (totalVolume > 0) {
    return `${route} · ${totalVolume.toLocaleString()} cu ft`;
  }
  const shortlist = Array.isArray(plan?.shortlist) ? plan!.shortlist : [];
  if (shortlist.length > 0) {
    return `${route} · ${shortlist.length} mover${shortlist.length === 1 ? '' : 's'}`;
  }
  return route;
}

export function planStats(plan: MyMovePlanState) {
  const safePlan: MyMovePlanState = {
    ...EMPTY_PLAN_STATE,
    ...plan,
    shortlist: Array.isArray(plan?.shortlist) ? plan.shortlist.filter(Boolean) : [],
    inventory: Array.isArray(plan?.inventory) ? plan.inventory.filter(Boolean) : [],
  };
  const { totalVolume, totalItems } = planInventoryTotals(safePlan.inventory);
  const weight = estimateWeight(totalVolume);
  const truck = getMoveRecommendation(totalVolume);
  return {
    totalVolume,
    totalItems,
    weight,
    truckLabel: truck.truck,
    truckSize: truck.label,
    readiness: computeMoveReadiness(safePlan),
    routeFrom: safePlan.fromPlace?.label ?? null,
    routeTo: safePlan.toPlace?.label ?? null,
    drivingMiles: safePlan.drivingMiles,
    shortlistNames: safePlan.shortlist
      .map((m) => m?.name)
      .filter((n): n is string => typeof n === 'string' && n.trim().length > 0),
    shortlistCount: safePlan.shortlist.length,
  };
}

function planBody(plan: MyMovePlanState): MyMovePlanState {
  const body = { ...plan };
  delete body.planOwner;
  return body;
}

/** Route, inventory, shortlist, preset, and Quote Check findings. Not step, time, or mileage. */
function planContentKey(plan: MyMovePlanState | null | undefined): string {
  return JSON.stringify({
    fromPlace: plan?.fromPlace ?? null,
    toPlace: plan?.toPlace ?? null,
    shortlist: Array.isArray(plan?.shortlist) ? plan.shortlist : [],
    preset: plan?.preset ?? null,
    inventory: Array.isArray(plan?.inventory) ? plan.inventory : [],
    quoteChecks: normalizeQuoteChecks(plan?.quoteChecks),
  });
}

function contentChanged(previous: MyMovePlanState | null | undefined, next: MyMovePlanState): boolean {
  return planContentKey(previous) !== planContentKey(next);
}

function normalizePlan(record: MovePlanRecord): MovePlanRecord {
  const owner = normalizePlanOwner(record.owner);
  return {
    ...record,
    ...(owner ? { owner } : { owner: undefined }),
    plan: {
      ...EMPTY_PLAN_STATE,
      ...planBody(record.plan),
      shortlist: Array.isArray(record.plan.shortlist) ? record.plan.shortlist : [],
      inventory: Array.isArray(record.plan.inventory) ? record.plan.inventory : [],
      quoteChecks: normalizeQuoteChecks(record.plan?.quoteChecks),
    },
    archived: Boolean(record.archived),
    readiness: typeof record.readiness === 'number' ? record.readiness : computeMoveReadiness(record.plan),
  };
}

function readPlanKey(key: string): MovePlanRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MovePlanRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((plan) => plan && typeof plan.id === 'string' && plan.plan).map(normalizePlan);
  } catch {
    return [];
  }
}

function writePlanKey(key: string, records: MovePlanRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(key, JSON.stringify(records));
}

function readLibraryRaw(): MovePlanRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const stored = readPlanKey(PLAN_LIBRARY_KEY);
    const hiddenLegacy = stored.filter((plan) => plan.cloudId && plan.owner == null);
    const labelledAccount = stored.filter((plan) => isOpaqueAccountId(plan.owner));
    const guestVisible = stored.filter((plan) => !hiddenLegacy.includes(plan) && !labelledAccount.includes(plan));
    if (hiddenLegacy.length > 0 || labelledAccount.length > 0) {
      if (hiddenLegacy.length > 0) {
        const hidden = readPlanKey(HIDDEN_UNKNOWN_OWNER_KEY);
        const seen = new Set(hidden.map((plan) => plan.id));
        writePlanKey(HIDDEN_UNKNOWN_OWNER_KEY, [...hidden, ...hiddenLegacy.filter((plan) => !seen.has(plan.id))]);
      }
      for (const row of labelledAccount) {
        const key = storageKeyFor(PLAN_LIBRARY_KEY, row.owner as string);
        const existing = readPlanKey(key).filter((plan) => plan.id !== row.id);
        writePlanKey(key, [row, ...existing]);
      }
      writePlanKey(PLAN_LIBRARY_KEY, guestVisible);
    }
    const accountId = activeAccountPartition();
    if (!accountId) return guestVisible;
    const accountRows = readPlanKey(storageKeyFor(PLAN_LIBRARY_KEY, accountId)).map((plan) => ({
      ...plan,
      owner: plan.owner ?? accountId,
    }));
    return [...guestVisible, ...accountRows];
  } catch {
    return [];
  }
}

function writeLibrary(records: MovePlanRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const guest: MovePlanRecord[] = [];
    const byAccount = new Map<string, MovePlanRecord[]>();
    const hiddenAdd: MovePlanRecord[] = [];
    for (const record of records) {
      if (record.owner == null && record.cloudId) {
        hiddenAdd.push(record);
        continue;
      }
      if (isOpaqueAccountId(record.owner)) {
        const list = byAccount.get(record.owner) ?? [];
        list.push(record);
        byAccount.set(record.owner, list);
        continue;
      }
      guest.push(record.owner === 'guest' ? record : { ...record, owner: undefined });
    }
    writePlanKey(PLAN_LIBRARY_KEY, guest);
    const current = activeAccountPartition();
    if (current) {
      writePlanKey(storageKeyFor(PLAN_LIBRARY_KEY, current), byAccount.get(current) ?? []);
      byAccount.delete(current);
    }
    for (const [accountId, rows] of byAccount) {
      const key = storageKeyFor(PLAN_LIBRARY_KEY, accountId);
      const incoming = new Set(rows.map((row) => row.id));
      const kept = readPlanKey(key).filter((row) => !incoming.has(row.id));
      writePlanKey(key, [...rows, ...kept]);
    }
    if (hiddenAdd.length > 0) {
      const hidden = readPlanKey(HIDDEN_UNKNOWN_OWNER_KEY);
      const seen = new Set(hidden.map((plan) => plan.id));
      writePlanKey(HIDDEN_UNKNOWN_OWNER_KEY, [...hidden, ...hiddenAdd.filter((plan) => !seen.has(plan.id))]);
    }
    notifyMyMovePlan();
  } catch {
    // quota
  }
}

function quoteCheckOnlyPlan(plan: MyMovePlanState): boolean {
  const checks = normalizeQuoteChecks(plan.quoteChecks);
  if (checks.length === 0) return false;
  const shortlist = Array.isArray(plan.shortlist) ? plan.shortlist.filter(Boolean) : [];
  const inventory = Array.isArray(plan.inventory) ? plan.inventory : [];
  return !plan.fromPlace?.label?.trim()
    && !plan.toPlace?.label?.trim()
    && shortlist.length === 0
    && inventory.length === 0;
}

function rowVisibleTo(accountId: string | null, id: string): boolean {
  if (readPlanKey(PLAN_LIBRARY_KEY).some((plan) => plan.id === id && !plan.cloudId)) return true;
  if (!isOpaqueAccountId(accountId)) return false;
  return readPlanKey(storageKeyFor(PLAN_LIBRARY_KEY, accountId)).some((plan) => plan.id === id);
}

export function listLocalPlans(opts?: { includeArchived?: boolean }): MovePlanRecord[] {
  const all = readLibraryRaw();
  const filtered = opts?.includeArchived ? all : all.filter((p) => !p.archived);
  return filtered.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function getLocalPlan(id: string): MovePlanRecord | null {
  return readLibraryRaw().find((p) => p.id === id) ?? null;
}

export function getActivePlanId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(ACTIVE_PLAN_ID_KEY);
  } catch {
    return null;
  }
}

export function setActivePlanId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!id) localStorage.removeItem(ACTIVE_PLAN_ID_KEY);
    else localStorage.setItem(ACTIVE_PLAN_ID_KEY, id);
  } catch {
    // ignore
  }
}

/**
 * Clear this tab from the owner recorded on its own copy.
 * The shared active id is cleared only when the next viewer cannot see that row.
 */
export function releaseAccountPlanFromTab(nextAccountId: string | null): void {
  const previous = activeAccountPartition();
  const session = loadMyMovePlan();
  const owner = normalizePlanOwner(session?.planOwner);
  const activeId = getActivePlanId();
  const next = isOpaqueAccountId(nextAccountId) ? nextAccountId : null;
  let keep = false;
  if (owner === 'guest' || (owner != null && owner === next)) {
    keep = true;
  } else if (owner != null) {
    keep = false;
  } else if (activeId && readPlanKey(PLAN_LIBRARY_KEY).some((plan) => plan.id === activeId && !plan.cloudId)) {
    keep = true;
  } else if (!activeId) {
    keep = !isOpaqueAccountId(previous);
  } else {
    keep = Boolean(next && rowVisibleTo(next, activeId));
  }
  const activeHidden = Boolean(activeId && !rowVisibleTo(next, activeId));
  if (!keep) {
    // Drop the shared id before the plan event. A listener that reads the plan
    // again must not copy this account's row back into the tab.
    if (activeHidden) setActivePlanId(null);
    clearMyMovePlan();
    return;
  }
  if (activeHidden) setActivePlanId(null);
}

/** Label rows this page load saved before the sign-in check finished. */
export function labelTouchedPlans(ids: string[], nextAccountId: string | null): void {
  if (ids.length === 0) return;
  const owner: PlanOwnerLabel = isOpaqueAccountId(nextAccountId) ? nextAccountId : 'guest';
  const guest = readPlanKey(PLAN_LIBRARY_KEY).map((row) =>
    ids.includes(row.id) && row.owner == null ? { ...row, owner } : row,
  );
  const current = activeAccountPartition();
  const currentRows = current
    ? readPlanKey(storageKeyFor(PLAN_LIBRARY_KEY, current)).map((row) => ({ ...row, owner: row.owner ?? current }))
    : [];
  writeLibrary([...guest, ...currentRows]);
  const activeId = getActivePlanId();
  const session = loadMyMovePlan();
  if (session && activeId && ids.includes(activeId) && !staleAccountWrite(owner)) {
    saveMyMovePlan(session, { owner });
  }
}

/**
 * A refused save must not leave the previous account's plan in this tab.
 * The library row from the last successful save is left where it is.
 */
function refuseStalePlanWrite(): null {
  const activeId = getActivePlanId();
  if (activeId && !rowVisibleTo(activeAccountPartition(), activeId)) setActivePlanId(null);
  clearMyMovePlan();
  notifyMoveViewerChanged();
  return null;
}

/**
 * Owner of a row created by this save.
 * defer means the sign-in check has not finished, so the row is labelled when it ends.
 * An automatic copy of an unlabelled plan is not deferred: unknown stays unknown.
 */
function ownerForCreatedPlan(
  state: MyMovePlanState,
  plan: MyMovePlanState,
  prior: MyMovePlanState | null,
  opts?: { forceNew?: boolean; claim?: boolean },
): { owner: PlanOwnerLabel | undefined; defer: boolean } {
  const stated = normalizePlanOwner(state.planOwner);
  const priorOwner = opts?.forceNew ? undefined : normalizePlanOwner(prior?.planOwner);
  const sessionWork = !opts?.forceNew && planHasSavedWork(prior);
  const automaticUnknown =
    sessionWork &&
    priorOwner == null &&
    stated == null &&
    !opts?.claim &&
    !contentChanged(prior, plan);
  if (automaticUnknown) return { owner: undefined, defer: false };
  // The tab copy being saved already belongs to an account. Keep that account,
  // including while the sign-in check is still running. A new plan does not inherit it.
  if (sessionWork && priorOwner && priorOwner !== 'guest' && stated == null) {
    return { owner: priorOwner, defer: false };
  }
  const accountId = activeAccountPartition();
  if (opts?.claim && isOpaqueAccountId(accountId)) return { owner: accountId, defer: false };
  if (stated && stated !== 'guest') return { owner: stated, defer: false };
  if (stated === 'guest') return { owner: 'guest', defer: false };
  const owner = ownerForNewPlan();
  return { owner, defer: owner == null };
}

/**
 * Upsert the current wizard plan into the local library.
 * Creates a new record if no active id / not found.
 */
export function upsertActivePlanFromState(
  state: MyMovePlanState,
  opts?: { forceNew?: boolean; name?: string; claim?: boolean; expectedCopyId?: string | null }
): MovePlanRecord | null {
  const screenChecked = Boolean(opts && Object.prototype.hasOwnProperty.call(opts, 'expectedCopyId'));
  const tabCopyId = readTabCopyId();
  if (screenChecked && (opts?.expectedCopyId ?? null) !== tabCopyId) return null;
  const priorTab = loadMyMovePlan();
  const statedOwner = normalizePlanOwner(state.planOwner);
  const priorOwner = normalizePlanOwner(priorTab?.planOwner);
  if (staleAccountWrite(statedOwner ?? priorOwner)) return refuseStalePlanWrite();
  const now = new Date().toISOString();
  const library = readLibraryRaw();
  const freshScreen = screenChecked && (opts?.expectedCopyId ?? null) == null && tabCopyId == null;
  const activeId = opts?.forceNew || freshScreen ? null : getActivePlanId();
  const existingIdx = activeId ? library.findIndex((p) => p.id === activeId) : -1;
  const accountId = activeAccountPartition();

  const previous = existingIdx >= 0 ? library[existingIdx].plan : null;
  const plan: MyMovePlanState = {
    ...EMPTY_PLAN_STATE,
    ...planBody(state),
    shortlist: Array.isArray(state?.shortlist) ? state.shortlist.filter(Boolean) : [],
    inventory: Array.isArray(state?.inventory) ? state.inventory.filter(Boolean) : [],
    quoteChecks: Array.isArray(state?.quoteChecks)
      ? normalizeQuoteChecks(state.quoteChecks)
      : normalizeQuoteChecks(previous?.quoteChecks),
    updatedAt: now,
  };
  const readiness = computeMoveReadiness(plan);
  const name = opts?.name?.trim() || buildPlanName(plan);

  if (existingIdx >= 0) {
    const prev = library[existingIdx];
    let owner = prev.owner;
    const claims = Boolean(opts?.claim) || contentChanged(prev.plan, plan);
    if (isOpaqueAccountId(accountId) && (owner === 'guest' || owner == null) && claims) {
      owner = accountId;
    }
    const updated: MovePlanRecord = {
      ...prev,
      ...(owner ? { owner } : { owner: undefined }),
      name: opts?.name?.trim() ? name : prev.name || name,
      updatedAt: now,
      plan,
      readiness,
      archived: false,
    };
    if (owner == null && claims) noteTouchedPlan(updated.id);
    library[existingIdx] = updated;
    writeLibrary(library);
    setActivePlanId(updated.id);
    noteCalculatorPlanOwner(updated.id, updated.owner ?? null);
    return updated;
  }

  // The active id points at a plan this viewer cannot see. Do not copy it
  // into the guest library.
  if (activeId) {
    setActivePlanId(null);
    clearMyMovePlan();
    notifyMoveViewerChanged();
    return null;
  }

  const createdOwner = ownerForCreatedPlan(state, plan, priorTab, opts);
  // A quote-check-only row still waiting for the sign-in check is not a guest plan.
  // Publishing it would leave it visible to the next account if this tab closes.
  if (createdOwner.defer && quoteCheckOnlyPlan(plan)) return null;
  const owner = createdOwner.owner;
  const created: MovePlanRecord = {
    id: newId(),
    ...(owner ? { owner } : {}),
    name,
    createdAt: now,
    updatedAt: now,
    archived: false,
    plan,
    readiness,
  };
  if (createdOwner.defer) noteTouchedPlan(created.id);
  library.unshift(created);
  writeLibrary(library);
  setActivePlanId(created.id);
  noteCalculatorPlanOwner(created.id, created.owner ?? null);
  return created;
}

/** Save whatever is currently in sessionStorage into the library. */
export function snapshotSessionPlanToLibrary(opts?: { claim?: boolean }): MovePlanRecord | null {
  const session = loadMyMovePlan();
  if (!session || !planHasSavedWork(session)) return null;
  return upsertActivePlanFromState(session, { claim: opts?.claim });
}

export function openPlanInSession(id: string): MovePlanRecord | null {
  const record = getLocalPlan(id);
  if (!record) return null;
  saveMyMovePlan(record.plan, { owner: record.owner ?? null, placeNewCopy: true });
  setActivePlanId(record.id);
  return record;
}

export function deleteLocalPlan(id: string): void {
  const next = readLibraryRaw().filter((p) => p.id !== id);
  writeLibrary(next);
  if (getActivePlanId() === id) setActivePlanId(null);
}

export function archiveLocalPlan(id: string, archived = true): void {
  const library = readLibraryRaw();
  const idx = library.findIndex((p) => p.id === id);
  if (idx < 0) return;
  library[idx] = {
    ...library[idx],
    archived,
    updatedAt: new Date().toISOString(),
  };
  writeLibrary(library);
}

export function renameLocalPlan(id: string, name: string): void {
  const library = readLibraryRaw();
  const idx = library.findIndex((p) => p.id === id);
  if (idx < 0) return;
  const accountId = activeAccountPartition();
  const current = library[idx];
  const owner = current.owner == null && isOpaqueAccountId(accountId) ? accountId : current.owner;
  library[idx] = {
    ...current,
    ...(owner ? { owner } : { owner: undefined }),
    name: name.trim() || current.name,
    updatedAt: new Date().toISOString(),
  };
  writeLibrary(library);
}

/** Merge cloud rows without letting an equal or newer account copy replace a device plan. */
export function mergeCloudPlansIntoLocal(
  cloudRows: Array<{
    id: string;
    name: string;
    plan: MyMovePlanState;
    archived: boolean;
    created_at: string;
    updated_at: string;
  }>,
  opts?: { listedForAccountId?: string | null },
): SyncNotice[] {
  const accountId = activeAccountPartition();
  if (opts?.listedForAccountId && opts.listedForAccountId !== accountId) return [];
  const library = readLibraryRaw();
  if (accountId && typeof localStorage !== 'undefined') {
    const hidden = readPlanKey(HIDDEN_UNKNOWN_OWNER_KEY);
    const adopted = adoptHiddenByCloudId(hidden, cloudRows.map((row) => row.id));
    if (adopted.adopt.length > 0) {
      writePlanKey(HIDDEN_UNKNOWN_OWNER_KEY, adopted.remain);
      const accountKey = storageKeyFor(PLAN_LIBRARY_KEY, accountId);
      writePlanKey(accountKey, [...readPlanKey(accountKey), ...adopted.adopt]);
    }
  }
  const visible = readLibraryRaw();
  const source = visible.length > 0 ? visible : library;
  const deviceByCloudId = new Map(
    source.filter((plan) => plan.cloudId).map((plan) => [plan.cloudId as string, plan])
  );
  const merged = mergeCloudIntoPlans(source, cloudRows.map((row) => {
    const device = deviceByCloudId.get(row.id);
    return {
      ...row,
      plan: {
        ...EMPTY_PLAN_STATE,
        ...row.plan,
        shortlist: Array.isArray(row.plan?.shortlist) ? row.plan.shortlist : [],
        inventory: Array.isArray(row.plan?.inventory) ? row.plan.inventory : [],
        quoteChecks: Array.isArray(row.plan?.quoteChecks)
          ? normalizeQuoteChecks(row.plan.quoteChecks)
          : normalizeQuoteChecks(device?.plan.quoteChecks),
      },
    };
  }));
  const withReadiness = merged.records.map((record) => {
    const owner = record.owner ?? (record.cloudId && isOpaqueAccountId(accountId) ? accountId : undefined);
    return {
      ...record,
      ...(owner ? { owner } : { owner: undefined }),
      readiness: record.cloudId && record.readiness === 0 ? computeMoveReadiness(record.plan) : record.readiness,
    };
  });
  writeLibrary(withReadiness);
  return merged.notices;
}

export function upsertLocalWithCloudId(
  localId: string,
  cloudId: string,
  expectedAccountId?: string | null,
): void {
  const accountId = activeAccountPartition();
  if (expectedAccountId && expectedAccountId !== accountId) return;
  const library = readLibraryRaw();
  const idx = library.findIndex((p) => p.id === localId);
  if (idx < 0) return;
  const current = library[idx];
  const owner = isOpaqueAccountId(accountId) && (current.owner == null || current.owner === 'guest')
    ? accountId
    : current.owner;
  library[idx] = {
    ...current,
    cloudId,
    ...(owner ? { owner } : { owner: undefined }),
  };
  writeLibrary(library);
  if (getActivePlanId() === localId && isOpaqueAccountId(owner)) {
    const session = loadMyMovePlan();
    if (session) saveMyMovePlan(session, { owner });
  }
}
