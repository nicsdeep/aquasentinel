import webpush from "web-push";

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushOutcome {
  ok: boolean;
  /** Endpoints the push service says no longer exist (404/410): their subscriptions are removed. */
  gone: string[];
}

/**
 * Sends one notification to every browser a person subscribed. "ok" means at least one push service accepted it;
 * browsers give no delivery receipt, so the status is never more than "sent".
 */
export async function pushToAll(
  vapid: { publicKey: string; privateKey: string; subject: string },
  targets: PushTarget[],
  payload: { title: string; body: string; url: string },
): Promise<PushOutcome> {
  const gone: string[] = [];
  let ok = false;
  for (const t of targets) {
    try {
      await webpush.sendNotification(
        { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
        JSON.stringify(payload),
        { vapidDetails: vapid, TTL: 6 * 60 * 60, urgency: "high", timeout: 8000 },
      );
      ok = true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) gone.push(t.endpoint);
    }
  }
  return { ok, gone };
}
