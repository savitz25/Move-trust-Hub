'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import {
  enforceCustomerResearch,
  getAuthenticatedUser,
  requireAuthenticatedUser,
} from '@/lib/save-my-move/auth';
import type { InventoryItem } from '@/store/calculator-store';
import { ensureUserProfile } from '@/lib/save-my-move/ensure-user-profile';
import type {
  CompanySummary,
  MyMoveDashboardPayload,
} from '@/lib/save-my-move/dashboard-types';
import { logMyMoveActivity } from '@/lib/save-my-move/activity-log';
import { resolveRegulatoryEvidence } from '@/lib/fmcsa/regulatory-evidence';
import { fmcsaRawBelongsToCanonicalUsdot } from '@/lib/companies/public-display-name';
import { isContainedPublicCompany } from '@/lib/verification/identity-hold';
import { inventoryToJson, type SavedInventoryPayload } from '@/lib/save-my-move/types';
import type { MoveAccountCounts } from '@/lib/save-my-move/account-activity';
import {
  combineImportCandidates,
  comparisonAttemptName,
  IMPORT_LOOKUP_LIMIT,
  inventoryAttemptName,
  isImportAttemptId,
  missingImportAttemptColumn,
  planComparisonImport,
  planInventoryImport,
  recoverRacedImport,
} from '@/lib/save-my-move/guest-import-plan';

export type MergeLocalDataResult =
  | {
      ok: true;
      inventoryId?: string;
      comparisonId?: string;
      reusedInventory?: boolean;
      reusedComparison?: boolean;
    }
  | { ok: false; reason: 'import_attempt_conflict'; inventoryId?: string };

const IMPORT_CONFLICT: MergeLocalDataResult = { ok: false, reason: 'import_attempt_conflict' };

function importAttemptConflict(inventoryId?: string): MergeLocalDataResult {
  if (inventoryId) return { ok: false, reason: 'import_attempt_conflict', inventoryId };
  return IMPORT_CONFLICT;
}

async function refuseStaleSpecialistSession(user: { id: string; app_metadata?: unknown }): Promise<void> {
  const decision = await enforceCustomerResearch(user);
  if (!decision.ok) {
    throw new Error('This Move session cannot change saved research.');
  }
}

function inventoryTotals(inventory: InventoryItem[]) {
  const totalVolume = inventory.reduce((s, i) => s + i.volume * i.quantity, 0);
  const totalItems = inventory.reduce((s, i) => s + i.quantity, 0);
  return { totalVolume, totalItems };
}

export async function saveInventoryAction(input: {
  name?: string;
  inventory: InventoryItem[];
  mode?: string;
  movePreset?: string | null;
  id?: string;
  importAttemptId?: string | null;
}) {
  const user = await requireAuthenticatedUser();
  await refuseStaleSpecialistSession(user);
  const supabase = await createClient();
  const { totalVolume, totalItems } = inventoryTotals(input.inventory);
  const name = input.name?.trim() || 'My Move';

  if (input.id) {
    const { data, error } = await supabase
      .from('saved_inventories')
      .update({
        name,
        inventory: inventoryToJson(input.inventory),
        mode: input.mode ?? 'room',
        move_preset: input.movePreset ?? null,
        total_volume: totalVolume,
        total_items: totalItems,
      })
      .eq('id', input.id)
      .eq('user_id', user.id)
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    revalidatePath('/my-move');
    await logMyMoveActivity(user.id, 'save_inventory', { inventoryId: data.id, name });
    return { id: data.id };
  }

  const { data, error } = await supabase
    .from('saved_inventories')
    .insert({
      user_id: user.id,
      name,
      inventory: inventoryToJson(input.inventory),
      mode: input.mode ?? 'room',
      move_preset: input.movePreset ?? null,
      total_volume: totalVolume,
      total_items: totalItems,
      ...(input.importAttemptId ? { import_attempt_id: input.importAttemptId } : {}),
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  revalidatePath('/my-move');
  await logMyMoveActivity(user.id, 'save_inventory', { inventoryId: data.id, name });
  return { id: data.id };
}

export async function deleteInventoryAction(id: string) {
  const user = await requireAuthenticatedUser();
  await refuseStaleSpecialistSession(user);
  const supabase = await createClient();
  const { error } = await supabase
    .from('saved_inventories')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);
  if (error) throw new Error(error.message);
  revalidatePath('/my-move');
}

export type SaveMoverResult =
  | { ok: true; id?: string; cloud: boolean }
  | {
      ok: false;
      error: string;
      code?: string;
      /** Client should still keep local shortlist */
      allowLocal: boolean;
    };

/**
 * Cloud upsert for shortlist. Soft-fails with structured error — client keeps local save.
 * Empty session is not thrown as hard error (allowLocal).
 */
type PublicCompanyRow = {
  slug: string;
  publication_state?: string | null;
  usdot_number?: string | null;
};

function isPublicSavedRow(row: PublicCompanyRow): boolean {
  return isContainedPublicCompany({
    publicationState: row.publication_state,
    usdotNumber: row.usdot_number,
  });
}

async function publicSlugs(
  supabase: Awaited<ReturnType<typeof createClient>>,
  slugs: string[],
): Promise<Set<string> | null> {
  const unique = [...new Set(slugs.map((slug) => slug.trim()).filter(Boolean))];
  if (!unique.length) return new Set();
  const { data, error } = await supabase
    .from('companies')
    .select('slug, publication_state, usdot_number')
    .in('slug', unique);
  if (error || !data) return null;
  return new Set(data.filter((row) => isPublicSavedRow(row)).map((row) => row.slug));
}

export async function saveMoverAction(input: {
  companySlug: string;
  notes?: string;
}): Promise<SaveMoverResult> {
  const slug = input.companySlug?.trim();
  if (!slug) {
    return { ok: false, error: 'Missing company slug', code: 'BAD_INPUT', allowLocal: true };
  }

  const user = await getAuthenticatedUser();
  if (!user) {
    console.warn('[saveMoverAction] no session on server', { slug });
    return {
      ok: false,
      error: 'Not signed in on server (session cookie missing)',
      code: 'NO_SESSION',
      allowLocal: true,
    };
  }
  if (!(await enforceCustomerResearch(user)).ok) {
    return {
      ok: false,
      error: 'This Move session cannot change saved research.',
      code: 'GENERATION_REFUSED',
      allowLocal: true,
    };
  }

  try {
    const supabase = await createClient();
    // Ensure profile exists (soft) so FKs / admin views stay happy
    try {
      await ensureUserProfile(supabase, user);
    } catch (e) {
      console.warn('[saveMoverAction] ensureUserProfile', e);
    }

    const visible = await publicSlugs(supabase, [slug]);
    if (!visible || !visible.has(slug)) {
      return {
        ok: false,
        error: 'That mover is not available to save.',
        code: 'NOT_PUBLIC',
        allowLocal: false,
      };
    }

    const { data, error } = await supabase
      .from('saved_movers')
      .upsert(
        {
          user_id: user.id,
          company_slug: slug,
          notes: input.notes?.trim() || null,
        },
        { onConflict: 'user_id,company_slug' }
      )
      .select('id')
      .single();

    if (error) {
      console.error('[saveMoverAction] supabase', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
        slug,
        userId: user.id,
      });
      return {
        ok: false,
        error: error.message,
        code: error.code,
        allowLocal: true,
      };
    }

    revalidatePath('/my-move');
    await logMyMoveActivity(user.id, 'save_mover', {
      companySlug: slug,
      savedMoverId: data?.id,
    });
    return { ok: true, id: data?.id, cloud: true };
  } catch (e) {
    console.error('[saveMoverAction] fatal', e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : 'Could not save mover',
      code: 'EXCEPTION',
      allowLocal: true,
    };
  }
}

export type SavedMoverSlugRead = { ok: true; slugs: string[] } | { ok: false };

const MOVER_SLUG_PAGE = 1000;
const MOVER_SLUG_MAX = 20000;

/**
 * Owner-scoped slug list. A failed or truncated read is `ok: false` so the
 * caller does not treat a partial or missing list as an empty account.
 */
export async function getSavedMoverSlugsAction(): Promise<SavedMoverSlugRead> {
  const user = await getAuthenticatedUser();
  if (!user) return { ok: true, slugs: [] };
  try {
    const supabase = await createClient();
    const slugs: string[] = [];
    for (let from = 0; from <= MOVER_SLUG_MAX; from += MOVER_SLUG_PAGE) {
      const { data, error } = await supabase
        .from('saved_movers')
        .select('company_slug')
        .eq('user_id', user.id)
        .order('company_slug', { ascending: true })
        .range(from, from + MOVER_SLUG_PAGE - 1);
      if (error) {
        console.error('[getSavedMoverSlugsAction]', {
          code: error.code,
          message: error.message,
        });
        return { ok: false };
      }
      const rows = data ?? [];
      for (const row of rows) slugs.push(row.company_slug);
      if (rows.length < MOVER_SLUG_PAGE) return { ok: true, slugs };
    }
    return { ok: false };
  } catch (e) {
    console.error('[getSavedMoverSlugsAction] fatal', e);
    return { ok: false };
  }
}

export async function removeSavedMoverAction(id: string) {
  // Local-only rows use id prefix local: — no-op on server
  if (id.startsWith('local:')) {
    revalidatePath('/my-move');
    return { ok: true as const };
  }
  const user = await getAuthenticatedUser();
  if (!user) {
    revalidatePath('/my-move');
    return { ok: false as const, error: 'NO_SESSION' };
  }
  if (!(await enforceCustomerResearch(user)).ok) {
    return { ok: false as const, error: 'GENERATION_REFUSED' };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from('saved_movers')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);
  if (error) {
    console.error('[removeSavedMoverAction]', {
      code: error.code,
      message: error.message,
      details: error.details,
    });
    return { ok: false as const, error: error.message };
  }
  revalidatePath('/my-move');
  return { ok: true as const };
}

/**
 * Unsave by company slug for the profile Save control. Soft: a missing session
 * is not an error because the device shortlist is the consumer's source of
 * truth when they are not signed in to the legacy Move workspace.
 */
export async function removeSavedMoverBySlugAction(companySlug: string) {
  const slug = companySlug?.trim();
  if (!slug) return { ok: false as const, error: 'BAD_INPUT' };
  const user = await getAuthenticatedUser();
  if (!user) return { ok: true as const, cloud: false };
  if (!(await enforceCustomerResearch(user)).ok) {
    return { ok: false as const, error: 'GENERATION_REFUSED' };
  }
  try {
    const supabase = await createClient();
    const { error } = await supabase
      .from('saved_movers')
      .delete()
      .eq('company_slug', slug)
      .eq('user_id', user.id);
    if (error) {
      console.error('[removeSavedMoverBySlugAction]', { code: error.code, message: error.message, slug });
      return { ok: false as const, error: error.message };
    }
    revalidatePath('/my-move');
    return { ok: true as const, cloud: true };
  } catch (e) {
    console.error('[removeSavedMoverBySlugAction] fatal', e);
    return { ok: false as const, error: e instanceof Error ? e.message : 'Could not remove mover' };
  }
}

export async function updateMoverNotesAction(id: string, notes: string) {
  const user = await requireAuthenticatedUser();
  await refuseStaleSpecialistSession(user);
  const supabase = await createClient();
  const { error } = await supabase
    .from('saved_movers')
    .update({ notes: notes.trim() || null })
    .eq('id', id)
    .eq('user_id', user.id);
  if (error) throw new Error(error.message);
  revalidatePath('/my-move');
}

export async function saveComparisonAction(input: {
  companySlugs: string[];
  name?: string;
  id?: string;
  importAttemptId?: string | null;
}) {
  const user = await requireAuthenticatedUser();
  await refuseStaleSpecialistSession(user);
  const supabase = await createClient();
  const companySlugs = [...new Set(input.companySlugs.map((slug) => slug.trim()).filter(Boolean))];
  const visible = await publicSlugs(supabase, companySlugs);
  if (!visible || companySlugs.some((slug) => !visible.has(slug))) {
    throw new Error('That comparison includes a mover that is not publicly listed.');
  }
  const name = input.name?.trim() || `Comparison (${companySlugs.length} movers)`;

  if (input.id) {
    const { data, error } = await supabase
      .from('saved_comparisons')
      .update({ company_slugs: companySlugs, name })
      .eq('id', input.id)
      .eq('user_id', user.id)
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    revalidatePath('/my-move');
    await logMyMoveActivity(user.id, 'save_comparison', {
      comparisonId: data.id,
      companySlugs,
    });
    return { id: data.id };
  }

  const { data, error } = await supabase
    .from('saved_comparisons')
    .insert({
      user_id: user.id,
      company_slugs: companySlugs,
      name,
      ...(input.importAttemptId ? { import_attempt_id: input.importAttemptId } : {}),
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  revalidatePath('/my-move');
  await logMyMoveActivity(user.id, 'save_comparison', {
    comparisonId: data.id,
    companySlugs,
  });
  return { id: data.id };
}

export async function deleteComparisonAction(id: string) {
  const user = await requireAuthenticatedUser();
  await refuseStaleSpecialistSession(user);
  const supabase = await createClient();
  const { error } = await supabase
    .from('saved_comparisons')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);
  if (error) throw new Error(error.message);
  revalidatePath('/my-move');
}

export async function mergeLocalDataAction(input: {
  inventory?: SavedInventoryPayload | null;
  compareSlugs?: string[];
  attemptId?: string | null;
}): Promise<MergeLocalDataResult> {
  if (!input.attemptId || !isImportAttemptId(input.attemptId)) {
    throw new Error('A valid import attempt is required before any device research is copied.');
  }
  const user = await requireAuthenticatedUser();
  await refuseStaleSpecialistSession(user);
  const supabase = await createClient();
  const results: { inventoryId?: string; comparisonId?: string; reusedInventory?: boolean; reusedComparison?: boolean } = {};
  const missingAttemptColumn = missingImportAttemptColumn;
  let attemptColumnReady = true;

  if (input.inventory && input.inventory.inventory.length > 0) {
    const payload = {
      inventory: input.inventory.inventory,
      mode: input.inventory.mode ?? null,
      movePreset: input.inventory.movePreset ?? null,
    };
    const name = inventoryAttemptName(input.attemptId);
    const inventoryRows = await loadInventoryImportRows(supabase, user.id, input.attemptId, name, (ready) => {
      attemptColumnReady = ready;
    });
    const decision = planInventoryImport(
      inventoryRows.map(toInventoryImportRow),
      payload,
      input.attemptId,
    );
    if (decision.action === 'rejected' || decision.action === 'conflict' || decision.action === 'incomplete') {
      return IMPORT_CONFLICT;
    }
    if (decision.action === 'reuse') {
      results.inventoryId = decision.rowId;
      results.reusedInventory = true;
    } else {
      try {
        const saved = await saveInventoryAction({
          name: decision.name,
          inventory: input.inventory.inventory,
          mode: input.inventory.mode,
          movePreset: input.inventory.movePreset,
          importAttemptId: attemptColumnReady ? input.attemptId : undefined,
        });
        results.inventoryId = saved.id;
        results.reusedInventory = false;
      } catch (error) {
        if (missingAttemptColumn(error)) {
          const saved = await saveInventoryAction({
            name: decision.name,
            inventory: input.inventory.inventory,
            mode: input.inventory.mode,
            movePreset: input.inventory.movePreset,
          });
          results.inventoryId = saved.id;
          results.reusedInventory = false;
        } else if (!isUniqueViolation(error)) {
          throw error;
        } else {
          const raced = await loadInventoryImportRows(supabase, user.id, input.attemptId, name, (ready) => {
            attemptColumnReady = ready;
          });
          const recovered = recoverRacedImport(planInventoryImport(raced.map(toInventoryImportRow), payload, input.attemptId));
          if (recovered.outcome === 'unexplained') throw error;
          if (recovered.outcome === 'conflict') return IMPORT_CONFLICT;
          results.inventoryId = recovered.rowId;
          results.reusedInventory = true;
        }
      }
    }
  }

  if (input.compareSlugs && input.compareSlugs.length > 0) {
    const name = comparisonAttemptName(input.attemptId);
    const comparisonRows = await loadComparisonImportRows(supabase, user.id, input.attemptId, name, (ready) => {
      attemptColumnReady = ready;
    });
    const decision = planComparisonImport(
      comparisonRows.map(toComparisonImportRow),
      input.compareSlugs,
      input.attemptId,
    );
    if (decision.action === 'rejected' || decision.action === 'conflict' || decision.action === 'incomplete') {
      return importAttemptConflict(results.inventoryId);
    }
    if (decision.action === 'reuse') {
      results.comparisonId = decision.rowId;
      results.reusedComparison = true;
    } else {
      try {
        const saved = await saveComparisonAction({
          companySlugs: input.compareSlugs,
          name: decision.name,
          importAttemptId: attemptColumnReady ? input.attemptId : undefined,
        });
        results.comparisonId = saved.id;
        results.reusedComparison = false;
      } catch (error) {
        if (missingAttemptColumn(error)) {
          const saved = await saveComparisonAction({
            companySlugs: input.compareSlugs,
            name: decision.name,
          });
          results.comparisonId = saved.id;
          results.reusedComparison = false;
        } else if (!isUniqueViolation(error)) {
          throw error;
        } else {
          const raced = await loadComparisonImportRows(supabase, user.id, input.attemptId, name, (ready) => {
            attemptColumnReady = ready;
          });
          const recovered = recoverRacedImport(planComparisonImport(raced.map(toComparisonImportRow), input.compareSlugs, input.attemptId));
          if (recovered.outcome === 'unexplained') throw error;
          if (recovered.outcome === 'conflict') return importAttemptConflict(results.inventoryId);
          results.comparisonId = recovered.rowId;
          results.reusedComparison = true;
        }
      }
    }
  }

  return { ok: true, ...results };
}

type InventoryImportLookupRow = {
  id: string;
  name: string;
  inventory: unknown;
  mode: string | null;
  move_preset: string | null;
  import_attempt_id?: string | null;
};

type ComparisonImportLookupRow = {
  id: string;
  name: string | null;
  company_slugs: string[];
  import_attempt_id?: string | null;
};

function toInventoryImportRow(row: InventoryImportLookupRow) {
  return {
    id: row.id,
    name: row.name,
    inventory: row.inventory,
    mode: row.mode,
    movePreset: row.move_preset,
    attemptId: row.import_attempt_id ?? null,
  };
}

function toComparisonImportRow(row: ComparisonImportLookupRow) {
  return {
    id: row.id,
    name: row.name ?? '',
    companySlugs: row.company_slugs ?? [],
    attemptId: row.import_attempt_id ?? null,
  };
}

/**
 * Owner-scoped rows for this attempt, including historical rows whose
 * import_attempt_id is null and whose name is the generated attempt name.
 * A missing column uses the name lookup only. Rows are not updated.
 */
async function loadInventoryImportRows(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  attemptId: string,
  name: string,
  setColumnReady: (ready: boolean) => void,
): Promise<InventoryImportLookupRow[]> {
  const byAttempt = await supabase
    .from('saved_inventories')
    .select('id,name,inventory,mode,move_preset,import_attempt_id')
    .eq('user_id', userId)
    .eq('import_attempt_id', attemptId)
    .limit(IMPORT_LOOKUP_LIMIT);
  if (missingImportAttemptColumn(byAttempt.error)) {
    setColumnReady(false);
    const legacy = await supabase
      .from('saved_inventories')
      .select('id,name,inventory,mode,move_preset')
      .eq('user_id', userId)
      .eq('name', name)
      .limit(IMPORT_LOOKUP_LIMIT);
    if (legacy.error) throw new Error(legacy.error.message);
    return legacy.data ?? [];
  }
  if (byAttempt.error) throw new Error(byAttempt.error.message);
  const historical = await supabase
    .from('saved_inventories')
    .select('id,name,inventory,mode,move_preset,import_attempt_id')
    .eq('user_id', userId)
    .is('import_attempt_id', null)
    .eq('name', name)
    .limit(IMPORT_LOOKUP_LIMIT);
  if (historical.error) throw new Error(historical.error.message);
  return combineImportCandidates(byAttempt.data ?? [], historical.data ?? []);
}

/** Same owner scope and historical-null rule as the inventory lookup. */
async function loadComparisonImportRows(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  attemptId: string,
  name: string,
  setColumnReady: (ready: boolean) => void,
): Promise<ComparisonImportLookupRow[]> {
  const byAttempt = await supabase
    .from('saved_comparisons')
    .select('id,name,company_slugs,import_attempt_id')
    .eq('user_id', userId)
    .eq('import_attempt_id', attemptId)
    .limit(IMPORT_LOOKUP_LIMIT);
  if (missingImportAttemptColumn(byAttempt.error)) {
    setColumnReady(false);
    const legacy = await supabase
      .from('saved_comparisons')
      .select('id,name,company_slugs')
      .eq('user_id', userId)
      .eq('name', name)
      .limit(IMPORT_LOOKUP_LIMIT);
    if (legacy.error) throw new Error(legacy.error.message);
    return legacy.data ?? [];
  }
  if (byAttempt.error) throw new Error(byAttempt.error.message);
  const historical = await supabase
    .from('saved_comparisons')
    .select('id,name,company_slugs,import_attempt_id')
    .eq('user_id', userId)
    .is('import_attempt_id', null)
    .eq('name', name)
    .limit(IMPORT_LOOKUP_LIMIT);
  if (historical.error) throw new Error(historical.error.message);
  return combineImportCandidates(byAttempt.data ?? [], historical.data ?? []);
}

function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  return /duplicate key|unique constraint|23505/i.test(message);
}

async function exactOwnerCount(
  run: () => PromiseLike<{ count: number | null; error: { message: string } | null }>,
): Promise<number | null> {
  try {
    const result = await run();
    if (result.error || result.count == null || result.count < 0) return null;
    return result.count;
  } catch {
    return null;
  }
}

/** Owner-scoped counts. A null field means that read failed and must not be shown as zero. */
export async function getMoveAccountActivity(): Promise<MoveAccountCounts | null> {
  const user = await getAuthenticatedUser();
  if (!user) return null;
  const supabase = await createClient();
  const owned = () => supabase;
  const [movers, notes, inventories, comparisons, plans, reports] = await Promise.all([
    exactOwnerCount(() => owned().from('saved_movers').select('id', { count: 'exact', head: true }).eq('user_id', user.id)),
    exactOwnerCount(() => owned().from('saved_movers').select('id', { count: 'exact', head: true }).eq('user_id', user.id).not('notes', 'is', null).neq('notes', '')),
    exactOwnerCount(() => owned().from('saved_inventories').select('id', { count: 'exact', head: true }).eq('user_id', user.id)),
    exactOwnerCount(() => owned().from('saved_comparisons').select('id', { count: 'exact', head: true }).eq('user_id', user.id)),
    exactOwnerCount(() => owned().from('saved_move_plans').select('id', { count: 'exact', head: true }).eq('user_id', user.id).is('archived_at', null)),
    exactOwnerCount(() => owned().from('saved_move_plans').select('id', { count: 'exact', head: true }).eq('user_id', user.id).is('archived_at', null).eq('payload->>step', 'report')),
  ]);
  return { movers, notes, inventories, comparisons, plans, reports };
}

export async function getSavedInventoryAction(id: string) {
  const user = await requireAuthenticatedUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('saved_inventories')
    .select('*')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function getCompanySummariesBySlugs(
  slugs: string[]
): Promise<Record<string, CompanySummary>> {
  const unique = [...new Set(slugs.map((s) => s.trim()).filter(Boolean))];
  if (unique.length === 0) return {};

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('companies')
    .select(
      'slug, name, avg_price_per_move, fmcsa_safety_rating, is_verified, usdot_number, mc_number, service_scope, authority_active, fmcsa_last_checked, fmcsa_raw, fmcsa_legal_name, publication_state'
    )
    .in('slug', unique);

  if (error) {
    console.error('[getCompanySummariesBySlugs]', error.message);
    return {};
  }

  const summaries: Record<string, CompanySummary> = {};
  for (const row of data ?? []) {
    if (!isPublicSavedRow(row)) continue;
    summaries[row.slug] = {
      slug: row.slug,
      name: row.name,
      overallRating: 0,
      reviewCount: 0,
      reputationScore: 0,
      avgPricePerMove: Number(row.avg_price_per_move) || 0,
      fmcsaSafetyRating: resolveRegulatoryEvidence({
        usdotNumber: row.usdot_number,
        mcNumber: row.mc_number,
        serviceScope:
          row.service_scope === 'intrastate' || row.service_scope === 'interstate'
            ? row.service_scope
            : null,
        authorityActive: row.authority_active,
        fmcsaLastChecked: row.fmcsa_last_checked,
        fmcsaSafetyRating: row.fmcsa_safety_rating,
        fmcsaLegalName: row.fmcsa_legal_name,
        fmcsaRaw: fmcsaRawBelongsToCanonicalUsdot(row.fmcsa_raw, row.usdot_number)
          ? (row.fmcsa_raw as Record<string, unknown> | null)
          : null,
      }).safetyRating,
      isVerified: Boolean(row.is_verified),
      usdotNumber: row.usdot_number ?? '',
    };
  }

  return summaries;
}

export async function getCompanyNamesBySlugs(
  slugs: string[]
): Promise<Record<string, string>> {
  const unique = [...new Set(slugs.map((s) => s.trim()).filter(Boolean))];
  if (unique.length === 0) return {};

  const supabase = await createClient();
  const { data } = await supabase
    .from('companies')
    .select('slug, name, publication_state, usdot_number')
    .in('slug', unique);

  const names: Record<string, string> = {};
  for (const row of data ?? []) {
    if (!isPublicSavedRow(row)) continue;
    names[row.slug] = row.name;
  }
  return names;
}

function emptyDashboardPayload(
  user: { id: string; email?: string | null },
  opts?: { cloudSyncWarning?: string }
): MyMoveDashboardPayload {
  return {
    user: { id: user.id, email: user.email ?? '' },
    profile: null,
    inventories: [],
    movers: [],
    comparisons: [],
    companyNames: {},
    companySummaries: {},
    cloudSyncWarning: opts?.cloudSyncWarning,
  };
}

/**
 * Move HQ cloud payload. Empty account (0 rows) is success, not an error.
 * Soft-fails on relation/RLS/column issues — never throws for empty data.
 */
export async function getMyMoveDashboardData(): Promise<MyMoveDashboardPayload | null> {
  let user = await getAuthenticatedUser();
  if (!user) {
    await new Promise((r) => setTimeout(r, 350));
    user = await getAuthenticatedUser();
  }
  if (!user) return null;

  try {
    const supabase = await createClient();

    let profile: MyMoveDashboardPayload['profile'] = null;
    try {
      const p = await ensureUserProfile(supabase, user);
      if (p) {
        profile = {
          marketing_opt_in: Boolean(
            (p as { marketing_opt_in?: boolean }).marketing_opt_in
          ),
          mover_alerts_opt_in: Boolean(
            (p as { mover_alerts_opt_in?: boolean }).mover_alerts_opt_in
          ),
        };
      }
    } catch (e) {
      console.error('[getMyMoveDashboardData] ensureUserProfile', e);
    }

    const [inventoriesRes, moversRes, comparisonsRes] = await Promise.all([
      supabase
        .from('saved_inventories')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false }),
      supabase
        .from('saved_movers')
        .select('*')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false }),
      supabase
        .from('saved_comparisons')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
    ]);

    const warnings: string[] = [];
    for (const [label, res] of [
      ['saved_inventories', inventoriesRes],
      ['saved_movers', moversRes],
      ['saved_comparisons', comparisonsRes],
    ] as const) {
      if (res.error) {
        console.error(`[getMyMoveDashboardData] ${label}`, {
          code: res.error.code,
          message: res.error.message,
          details: res.error.details,
          hint: res.error.hint,
        });
        warnings.push(`${label}: ${res.error.message}`);
      }
    }

    const inventories = inventoriesRes.data ?? [];
    const movers = moversRes.data ?? [];
    const comparisons = comparisonsRes.data ?? [];
    const listCapped =
      inventories.length >= 1000 || movers.length >= 1000 || comparisons.length >= 1000;

    const moverSlugs = movers.map((m) => m.company_slug);
    const comparisonSlugs = comparisons.flatMap((c) => c.company_slugs ?? []);
    const allSlugs = [...moverSlugs, ...comparisonSlugs];

    let companyNames: Record<string, string> = {};
    let companySummaries: Record<string, CompanySummary> = {};
    try {
      [companyNames, companySummaries] = await Promise.all([
        getCompanyNamesBySlugs(allSlugs),
        getCompanySummariesBySlugs(allSlugs),
      ]);
    } catch (e) {
      console.error('[getMyMoveDashboardData] company enrich', e);
    }

    return {
      user: {
        id: user.id,
        email: user.email ?? '',
      },
      profile,
      inventories,
      movers,
      comparisons,
      companyNames,
      companySummaries,
      cloudSyncWarning:
        warnings.length > 0
          ? 'Cloud plans unavailable. Tools on this device still work.'
          : listCapped
            ? 'This page loaded only part of the account list. Device research is not labeled as removed from the account.'
            : undefined,
    };
  } catch (e) {
    console.error('[getMyMoveDashboardData] fatal', e);
    return emptyDashboardPayload(user, {
      cloudSyncWarning: 'Cloud plans unavailable. Tools on this device still work.',
    });
  }
}
