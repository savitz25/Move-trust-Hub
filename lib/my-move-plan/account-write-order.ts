/**
 * Account writes happen before any device mutation.
 * A failed or thrown account write leaves the device research unchanged.
 */

export type AccountWriteResult = { success: boolean; cloudId?: string };

export async function deleteDevicePlanAfterAccount(input: {
  cloudId: string | null | undefined;
  signedIn: boolean;
  deleteAccount: (cloudId: string) => Promise<AccountWriteResult>;
  deleteDevice: () => void;
}): Promise<"deleted" | "kept"> {
  if (input.cloudId && input.signedIn) {
    const result = await accountResult(input.deleteAccount(input.cloudId));
    if (!result.success) return "kept";
  }
  input.deleteDevice();
  return "deleted";
}

export async function archiveDevicePlanAfterAccount(input: {
  cloudId: string | null | undefined;
  signedIn: boolean;
  archived: boolean;
  archiveAccount: (cloudId: string, archived: boolean) => Promise<AccountWriteResult>;
  archiveDevice: () => void;
}): Promise<"archived" | "kept"> {
  if (input.cloudId && input.signedIn) {
    const result = await accountResult(input.archiveAccount(input.cloudId, input.archived));
    if (!result.success) return "kept";
  }
  input.archiveDevice();
  return "archived";
}

export async function renameDevicePlanAfterAccount<Plan>(input: {
  cloudId: string | null | undefined;
  signedIn: boolean;
  name: string;
  plan: Plan;
  archived: boolean;
  renameAccount: (payload: {
    cloudId: string | null;
    name: string;
    plan: Plan;
    archived: boolean;
  }) => Promise<AccountWriteResult>;
  renameDevice: (cloudId: string | null) => void;
}): Promise<"renamed" | "kept"> {
  if (input.signedIn) {
    const result = await accountResult(input.renameAccount({
      cloudId: input.cloudId ?? null,
      name: input.name,
      plan: input.plan,
      archived: input.archived,
    }));
    if (!result.success) return "kept";
    input.renameDevice(result.cloudId ?? input.cloudId ?? null);
    return "renamed";
  }
  input.renameDevice(input.cloudId ?? null);
  return "renamed";
}

export async function saveDevicePlanAfterAccount(input: {
  saveAccount: () => Promise<AccountWriteResult>;
  writeDevice: (cloudId: string) => boolean;
}): Promise<"saved" | "kept" | "account_only"> {
  const result = await accountResult(input.saveAccount());
  if (!result.success || !result.cloudId) return "kept";
  const wrote = input.writeDevice(result.cloudId);
  return wrote ? "saved" : "account_only";
}

async function accountResult(pending: Promise<AccountWriteResult>): Promise<AccountWriteResult> {
  try {
    const result = await pending;
    return result?.success ? result : { success: false };
  } catch {
    return { success: false };
  }
}
