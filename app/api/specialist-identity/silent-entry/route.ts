import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { readSilentEntrySession } from "@/lib/save-my-move/silent-entry-session";
import { moveAskOneClickEnabled } from "@/lib/save-my-move/specialist-identity-handoff";
import { productionLinkingStatus } from "@/lib/save-my-move/specialist-identity-production";
import {
  SILENT_ENTRY_ATTEMPT_COOKIE,
  SILENT_ENTRY_ATTEMPT_MAX_AGE,
  resolveSilentEntry,
  silentEntryEnabled,
  silentEntryRequestIsPrefetch,
  silentEntryRoutePlan,
} from "@/lib/save-my-move/silent-entry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (silentEntryRequestIsPrefetch(request.headers)) {
    return new NextResponse(null, {
      status: 204,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
      },
    });
  }

  const session = await readSilentEntrySession();
  const jar = await cookies();
  const decision = resolveSilentEntry({
    session: session.state,
    silentEnabled: silentEntryEnabled(process.env),
    sessionCheckReady: moveAskOneClickEnabled(process.env) && productionLinkingStatus(process.env).ok,
    attemptCookie: jar.get(SILENT_ENTRY_ATTEMPT_COOKIE)?.value ?? null,
    preserveGuest: false,
  });
  const plan = silentEntryRoutePlan(decision);
  const location = plan.location.startsWith("https://")
    ? plan.location
    : new URL(plan.location, request.url).toString();
  const response = NextResponse.redirect(location, plan.status);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex");
  if (plan.setAttemptCookie) {
    response.cookies.set({
      name: SILENT_ENTRY_ATTEMPT_COOKIE,
      value: "1",
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SILENT_ENTRY_ATTEMPT_MAX_AGE,
    });
  }
  return response;
}
