/**
 * Account membership and device shortlist stay separate.
 * A slug removed from the account must not re-enter the account saved set
 * because another device still has it. Device rows are not deleted here.
 * Email is not an input and is never used to decide ownership.
 */
export type SavedMoverLayers = {
  accountAuthoritative: boolean;
  accountSlugs: string[];
  deviceOnlySlugs: string[];
  savedControlSlugs: string[];
};

function unique(slugs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const slug of slugs) {
    const value = slug.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/**
 * Ignore an older account read. A late response that still contains a slug
 * removed on this device must not replace the newer saved set.
 */
export function applySlugRead(input: {
  generation: number;
  appliedGeneration: number;
  accountSlugs: string[] | null;
  deviceSlugs: string[];
}): { ignored: true } | { ignored: false; appliedGeneration: number; layers: SavedMoverLayers } {
  if (input.generation < input.appliedGeneration) return { ignored: true };
  return {
    ignored: false,
    appliedGeneration: input.generation,
    layers: reconcileSavedMovers({
      accountSlugs: input.accountSlugs,
      deviceSlugs: input.deviceSlugs,
    }),
  };
}

export function reconcileSavedMovers(input: {
  /** Null means the account list did not load. An empty array is a real empty account. */
  accountSlugs: string[] | null;
  deviceSlugs: string[];
}): SavedMoverLayers {
  const device = unique(input.deviceSlugs);
  if (input.accountSlugs == null) {
    return {
      accountAuthoritative: false,
      accountSlugs: [],
      deviceOnlySlugs: device,
      savedControlSlugs: device,
    };
  }
  const account = unique(input.accountSlugs);
  const owned = new Set(account);
  return {
    accountAuthoritative: true,
    accountSlugs: account,
    deviceOnlySlugs: device.filter((slug) => !owned.has(slug)),
    savedControlSlugs: account,
  };
}
