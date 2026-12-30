import { describe, expect, it, vi } from "vitest";
import { readMatchBody } from "../../src/multiplayer/server/requestBody";
import { handleQueueRequest } from "../../src/multiplayer/server/queue";
import { InMemoryMatchStore } from "../../src/multiplayer/server/memoryStore";
import type { SupabaseLikeClient } from "../../src/multiplayer/server/supabaseStore";
import { handleMatchApiRequest } from "../../src/multiplayer/server/operations";

const actor = "11111111-1111-4111-8111-111111111111";
const actorToken = "fixture-player";
const serverToken = "fixture-server";

describe("release request protections", () => {
  it("counts UTF-8 bytes before parsing and rejects non-object requests", async () => {
    const request = (body: string, contentLength?: string) => new Request("https://example.test", {
      method: "POST", body, headers: contentLength ? { "Content-Length": contentLength } : {},
    });
    await expect(readMatchBody(request('{"ok":true}'), 20)).resolves.toEqual({ ok: true });
    await expect(readMatchBody(request('{"x":"বাংলা"}'), 15)).rejects.toMatchObject({ status: 413 });
    await expect(readMatchBody(request("{}", "90000"))).rejects.toMatchObject({ status: 413 });
    await expect(readMatchBody(request("[]"))).rejects.toMatchObject({ status: 400 });
  });

  it("uses the verified account for queue rate limits", async () => {
    const store = new InMemoryMatchStore({ tokens: { [actorToken]: actor } });
    const rpc = vi.fn(async () => ({ data: false, error: null }));
    const client: SupabaseLikeClient = { rpc, from: vi.fn(), auth: { getUser: vi.fn() } };
    const reply = await handleQueueRequest(client, store, {
      accessToken: actorToken, operation: "casual-queue",
      request: { action: "join", playerId: "somebody-else", queuedAt: "yesterday" },
    }, serverToken);
    expect(reply).toMatchObject({ httpStatus: 429, body: { error: "RATE_LIMITED" } });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("take_queue_admission", { p_actor: actor });
  });

  it("blocks trusted match creation while admissions are paused", async () => {
    const store = new InMemoryMatchStore({ settings: { admissionsEnabled: false } });
    const reply = await handleMatchApiRequest(store, { operation: "create-match", accessToken: serverToken, request: {} },
      { matchCreationKey: serverToken });
    expect(reply).toMatchObject({ httpStatus: 503, body: { error: "MAINTENANCE" } });
  });
});
