/**
 * Where a My Move sign-in should land.
 * Ask one-click arrivals already have a TrustHub session, so they skip the
 * optional create-password screen. Native sign-ins still see that screen.
 * The create-password page stays available from account settings.
 */
import { DEFAULT_POST_LOGIN_PATH, sanitizePostLoginPath } from "@/lib/save-my-move/redirect";

export function specialistArrivalSkipsCreatePassword(appMetadata: unknown): boolean {
  if (!appMetadata || typeof appMetadata !== "object" || Array.isArray(appMetadata)) return false;
  const record = appMetadata as Record<string, unknown>;
  if (record.mth_federated === true) return true;
  if (typeof record.mth_provision_ask_sub === "string" && record.mth_provision_ask_sub.length > 0) return true;
  const generation = record.session_generation;
  if (typeof generation === "number" && Number.isInteger(generation) && generation >= 0) return true;
  if (typeof generation === "string" && /^[0-9]+$/.test(generation)) return true;
  return false;
}

/** Same-origin My Move path. Password and portal screens are not an arrival destination. */
export function oneClickArrivalPath(nextPath?: string | null): string {
  const next = sanitizePostLoginPath(nextPath);
  if (next.startsWith("/my-move/create-password") || next.startsWith("/portal")) {
    return DEFAULT_POST_LOGIN_PATH;
  }
  return next;
}

export function myMoveLandingPath(input: {
  appMetadata: unknown;
  shouldOfferCreatePassword: boolean;
  nextPath?: string | null;
}): string {
  const next = oneClickArrivalPath(input.nextPath);
  if (input.shouldOfferCreatePassword && !specialistArrivalSkipsCreatePassword(input.appMetadata)) {
    return `/my-move/create-password?next=${encodeURIComponent(next)}`;
  }
  return next;
}
