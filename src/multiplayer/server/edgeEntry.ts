/**
 * Bundle entry for the Supabase Edge Function (`supabase/functions/match-api`).
 * Built by `npm run build:edge` into `supabase/functions/_shared/serverCore.js`.
 * Contains only the trusted authoritative combat core: no React, DOM, storage,
 * audio, animation or client configuration code.
 */
export { handleMatchApiRequest, sweepOnlineDeadlines } from "./operations";
export { createSupabaseMatchStore } from "./supabaseStore";
export { handleRoomRequest } from "./rooms";
export { handleQueueRequest } from "./queue";
export { InvalidMatchBody, readMatchBody } from "./requestBody";
export type { MatchStore } from "./store";
