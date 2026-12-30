/**
 * Tin Elaka — Phase 9C authoritative match Edge Function (single grouped function).
 *
 * Player operations use `Authorization: Bearer <Supabase access token>`.
 * Match creation accepts only the server's service-role bearer. The shared core
 * verifies credentials before handling the request and is
 * bundled in `../_shared/serverCore.js`. Database access uses the auto-injected
 * `SUPABASE_SERVICE_ROLE_KEY` and service-role-only RPCs; the key never leaves the
 * Edge Function. No private state or tokens are logged or returned in errors.
 *
 * Required secrets (auto-injected by Supabase): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
 * Deploy: supabase functions deploy match-api
 */
/* global Deno */
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  createSupabaseMatchStore,
  handleMatchApiRequest,
  handleRoomRequest,
  handleQueueRequest,
  sweepOnlineDeadlines,
  InvalidMatchBody,
  readMatchBody,
} from "../_shared/serverCore.js";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function errorResponse(error: string, message: string, status: number): Response {
  return jsonResponse({ ok: false, error, message }, status);
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== "POST") {
    return errorResponse("INVALID_REQUEST", "Only POST requests are supported", 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return errorResponse("SERVER_ERROR", "Server configuration is incomplete", 500);
    }

    let record: Record<string, unknown>;
    try {
      record = await readMatchBody(request);
    } catch (error) {
      if (error instanceof InvalidMatchBody) return errorResponse("INVALID_REQUEST", error.message, error.status);
      throw error;
    }

    const authorization = request.headers.get("Authorization") ?? request.headers.get("authorization");
    const accessToken = authorization && /^Bearer\s+/i.test(authorization)
      ? authorization.replace(/^Bearer\s+/i, "").trim()
      : null;

    const client = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const store = createSupabaseMatchStore(client, { supabaseUrl, serviceRoleKey });
    if (record.operation === "deadline-sweep") {
      const schedulerToken = Deno.env.get("TIN_ELAKA_DEADLINE_SWEEP_TOKEN");
      const schedulerAuthorized = schedulerToken && request.headers.get("X-Tin-Elaka-Scheduler") === schedulerToken;
      if (accessToken !== serviceRoleKey && !schedulerAuthorized) return errorResponse("FORBIDDEN", "Deadline sweeps require scheduler authorization", 403);
      const outcome = await sweepOnlineDeadlines(store);
      return jsonResponse({ ok: outcome.failed === 0, ...outcome }, outcome.failed === 0 ? 200 : 500);
    }
    if (record.operation === "casual-queue") {
      const result = await handleQueueRequest(client, store, {
        operation: record.operation, request: record.request, accessToken,
      }, serviceRoleKey);
      return jsonResponse(result.body, result.httpStatus);
    }
    if (record.operation === "private-room") {
      const result = await handleRoomRequest(client, store, {
        operation: record.operation, request: record.request, accessToken,
      }, serviceRoleKey);
      return jsonResponse(result.body, result.httpStatus);
    }
    const result = await handleMatchApiRequest(store, {
      operation: record.operation,
      request: record.request,
      accessToken,
    }, { matchCreationKey: serviceRoleKey });
    return jsonResponse(result.body, result.httpStatus);
  } catch {
    // Never echo internal errors, tokens, state or SQL details to callers.
    return errorResponse("SERVER_ERROR", "The match operation failed safely", 500);
  }
});
