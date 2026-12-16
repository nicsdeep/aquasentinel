import type { NextRequest } from "next/server";
import { answer, openCaller } from "@/lib/admin/admin-route";

interface Body {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
}

const valid = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

/**
 * POST /api/push/subscribe — saves this browser's push subscription for the signed-in person.
 * DELETE — removes it. The person comes from their own session cookie, never from the request body.
 */
export async function POST(request: NextRequest) {
  const ctx = await openCaller(request);
  if (ctx instanceof Response) return ctx;
  const body = (await request.json().catch(() => null)) as Body | null;
  const endpoint = body?.endpoint;
  if (!valid(endpoint, 1000) || !endpoint.startsWith("https://") || !valid(body?.keys?.p256dh, 200) || !valid(body?.keys?.auth, 100)) {
    return answer(400, "invalid_subscription");
  }
  const { error } = await ctx.admin.rpc("push_save_subscription", {
    p_profile: ctx.callerId, p_endpoint: endpoint, p_p256dh: body!.keys!.p256dh, p_auth: body!.keys!.auth,
  });
  return error ? answer(500, "failed") : answer(200, "ok");
}

export async function DELETE(request: NextRequest) {
  const ctx = await openCaller(request);
  if (ctx instanceof Response) return ctx;
  const body = (await request.json().catch(() => null)) as Body | null;
  if (!valid(body?.endpoint, 1000)) return answer(400, "invalid_subscription");
  const { error } = await ctx.admin.rpc("push_remove_subscription", { p_profile: ctx.callerId, p_endpoint: body!.endpoint });
  return error ? answer(500, "failed") : answer(200, "ok");
}
