import type { MatchApiOperation, OnlineErrorResponse } from "./protocol";
import type { RoomAction, RoomResult } from "./rooms";
import type { QueueAction, QueueResult } from "./queue";
import { getSupabaseClient, getSupabaseConfig } from "../services/supabase";
import { useAuthStore } from "../store/useAuthStore";

export class OnlineRequestError extends Error {
  constructor(public readonly code: string, message: string, public readonly uncertain = false) {
    super(message);
  }
}

export async function onlineRequest<T>(
  accountId: string, operation: MatchApiOperation | "private-room" | "casual-queue", request: unknown,
): Promise<Exclude<T, OnlineErrorResponse>> {
  const config = getSupabaseConfig();
  const client = await getSupabaseClient();
  if (!config?.onlineEnabled || !client) throw new OnlineRequestError("ONLINE_DISABLED", "Private battles are unavailable.");
  const { data, error } = await client.auth.getSession();
  if (error || data.session?.user.id !== accountId || useAuthStore.getState().user?.id !== accountId) {
    throw new OnlineRequestError("UNAUTHENTICATED", "Your session changed. Sign in to continue.");
  }

  let response: Response;
  try {
    response = await fetch(`${config.url}/functions/v1/match-api`, {
      method: "POST",
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${data.session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ operation, request }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new OnlineRequestError("CONNECTION", "Connection interrupted. Retry to sync the battle.", true);
  }

  const body = await response.json().catch(() => null);
  if (useAuthStore.getState().user?.id !== accountId) throw new OnlineRequestError("UNAUTHENTICATED", "Your session changed.");
  if (!response.ok || !body?.ok) {
    const code = body?.error ?? "SERVER_ERROR";
    const message = body?.validationErrors?.[0] ?? body?.message ?? "The server did not confirm the request. Try again.";
    throw new OnlineRequestError(code, message, response.status >= 500 && code !== "ONLINE_DISABLED");
  }
  return body;
}

export function roomRequest(accountId: string, action: RoomAction) {
  return onlineRequest<RoomResult>(accountId, "private-room", action);
}

export function queueRequest(accountId: string, action: QueueAction) {
  return onlineRequest<QueueResult>(accountId, "casual-queue", action);
}
