import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Structural verification of the version-controlled SQL migrations.
 * These assertions run without a database. They confirm table inventory, RLS enablement,
 * deny-by-default grants and key helper/search-path/security-definer invariants.
 * They do NOT replace applying and testing the migrations against a live Supabase project.
 */

const schemaSql = readFileSync(new URL("../../supabase/migrations/20261228000100_multiplayer_schema.sql", import.meta.url), "utf8");
const securitySql = readFileSync(new URL("../../supabase/migrations/20261228000200_multiplayer_security.sql", import.meta.url), "utf8");
const realtimeSql = readFileSync(new URL("../../supabase/migrations/20261228000300_multiplayer_realtime.sql", import.meta.url), "utf8");
const accountsSql = readFileSync(new URL("../../supabase/migrations/20261228000400_player_accounts.sql", import.meta.url), "utf8");
const combatSql = readFileSync(new URL("../../supabase/migrations/20261228000500_authoritative_combat.sql", import.meta.url), "utf8");

function normalize(sql: string): string {
  return sql.replace(/--[^\n]*/g, " ").replace(/\s+/g, " ");
}

const schema = normalize(schemaSql).toLowerCase();
const security = normalize(securitySql).toLowerCase();
const realtime = normalize(realtimeSql).toLowerCase();
const accounts = normalize(accountsSql).toLowerCase();
const combat = normalize(combatSql).toLowerCase();

function tableBody(name: string): string {
  const match = new RegExp(`create table public\\.${name} \\((.*?)\\);`).exec(schema);
  if (!match) throw new Error(`Table ${name} not found in schema migration`);
  return match[1];
}

function policyBlocks(): Array<{ name: string; table: string; command: string; body: string }> {
  const blocks: Array<{ name: string; table: string; command: string; body: string }> = [];
  const pattern = /create policy (\w+) on ([\w.]+) for (\w+)(.*?);/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(security)) !== null) {
    blocks.push({ name: match[1], table: match[2], command: match[3], body: match[4] });
  }
  return blocks;
}

const policies = policyBlocks();

describe("multiplayer schema migration inventory", () => {
  const expectedTables = [
    "profiles", "player_decks", "matches", "match_players", "match_private_state",
    "match_turn_submissions", "match_events", "private_rooms", "matchmaking_queue", "online_settings",
  ];

  it("creates every Phase 9A table with its primary key", () => {
    for (const table of expectedTables) {
      expect(schema).toContain(`create table public.${table} (`);
    }
    expect(tableBody("profiles")).toContain("user_id uuid primary key references auth.users (id) on delete cascade");
    expect(tableBody("player_decks")).toContain("id uuid primary key");
    expect(tableBody("match_players")).toContain("primary key (match_id, player_id)");
    expect(tableBody("match_private_state")).toContain("match_id uuid primary key");
    expect(tableBody("match_turn_submissions")).toContain("primary key (match_id, player_id, turn_number)");
    expect(tableBody("match_events")).toContain("primary key (match_id, sequence)");
    expect(tableBody("private_rooms")).toContain("code text primary key");
    expect(tableBody("matchmaking_queue")).toContain("player_id uuid primary key");
  });

  it("keeps profiles public-safe (no email column) and enforces unique case-insensitive usernames", () => {
    expect(tableBody("profiles")).not.toContain("email");
    expect(schema).toContain("create unique index profiles_username_lower_key on public.profiles (lower(username))");
    expect(schema).toContain("username ~ '^[a-za-z0-9_]{3,20}$'");
    expect(schema).toContain("preferred_faction in ('guardian', 'shadow')");
  });

  it("stores card identifiers only in deck snapshots and prefers identity IDs over definitions", () => {
    expect(tableBody("player_decks")).toContain("card_ids text[] not null");
    expect(tableBody("player_decks")).toContain("cardinality(card_ids) = 12");
    expect(tableBody("player_decks")).toContain("array_to_string(card_ids, ',') ~ '^te-[0-9]{3}(,te-[0-9]{3}){11}$'");
    expect(tableBody("match_players")).toContain("deck_snapshot jsonb not null");
    expect(tableBody("match_players")).not.toContain("abilities");
    expect(tableBody("match_players")).not.toContain("artwork");
  });

  it("constrains match lifecycle, revision, turn and completion semantics", () => {
    const matches = tableBody("matches");
    for (const status of ["waiting_for_players", "planning", "resolving", "presentation", "completed", "abandoned"]) {
      expect(matches).toContain(`'${status}'`);
    }
    expect(matches).toContain("state_revision integer not null default 0");
    expect(matches).toContain("current_turn between 1 and 6");
    expect(matches).toContain("(status = 'completed') = (completed_at is not null)");
    expect(matches).toContain("status <> 'completed' or winner_side is not null");
    expect(matches).toContain("winner_side is null or winner_side in ('guardian', 'shadow', 'draw')");
    expect(schema).toContain("create index matches_status_activity_idx on public.matches (status, last_activity_at)");
  });

  it("enforces unique seats, unique command ids and safe foreign-key deletion rules", () => {
    expect(tableBody("match_players")).toContain("unique (match_id, faction)");
    expect(tableBody("match_players")).toContain("references public.matches (id) on delete cascade");
    expect(tableBody("match_players")).toContain("references auth.users (id) on delete cascade");
    expect(tableBody("match_turn_submissions")).toContain("unique (command_id)");
    expect(tableBody("match_turn_submissions")).toContain("references public.match_players (match_id, player_id) on delete cascade");
    expect(tableBody("match_turn_submissions")).toContain("(locked = true) = (locked_at is not null)");
    expect(tableBody("match_events")).toContain("visibility in ('public', 'guardian', 'shadow')");
    expect(tableBody("private_rooms")).toContain("match_id uuid unique references public.matches (id) on delete cascade");
    expect(tableBody("private_rooms")).toContain("code ~ '^[a-hj-np-z2-9]{6}$'");
    expect(tableBody("matchmaking_queue")).toContain("references public.player_decks (id) on delete cascade");
  });

  it("derives player statistics from verified completed matches instead of client-writable counters", () => {
    expect(schema).toContain("create or replace view public.player_stats");
    expect(schema).toContain("where m.status = 'completed'");
    expect(tableBody("profiles")).not.toMatch(/\bwins\b|\blosses\b|\bdraws\b/);
  });

  it("includes free-tier maintenance and configurable limits", () => {
    expect(schema).toContain("create table public.online_settings");
    expect(schema).toContain("online_enabled boolean not null default true");
    expect(schema).toContain("max_concurrent_matches_per_player");
    expect(schema).toContain("max_active_matches");
    expect(schema).toContain("create or replace function public.run_multiplayer_maintenance(p_now timestamptz default now())");
    expect(schema).toContain("set search_path = ''");
  });
});

describe("multiplayer security migration", () => {
  it("enables row level security on every application table", () => {
    for (const table of [
      "profiles", "player_decks", "matches", "match_players", "match_private_state",
      "match_turn_submissions", "match_events", "private_rooms", "matchmaking_queue", "online_settings",
    ]) {
      expect(security).toContain(`alter table public.${table} enable row level security`);
    }
  });

  it("revokes default access and grants clients only the intended table privileges", () => {
    for (const table of [
      "profiles", "player_decks", "matches", "match_players", "match_private_state",
      "match_turn_submissions", "match_events", "private_rooms", "matchmaking_queue", "online_settings",
    ]) {
      expect(security).toContain(`revoke all on table public.${table} from anon, authenticated`);
    }
    expect(security).toContain("revoke all on table public.match_private_state from anon, authenticated");
    expect(security).not.toMatch(/grant [^;]* on table public\.match_private_state to (anon|authenticated)/);
    // No client write grants on authoritative match tables.
    for (const table of ["matches", "match_private_state", "match_turn_submissions", "match_events", "private_rooms", "online_settings"]) {
      expect(security).not.toMatch(new RegExp(`grant (insert|update|delete)[^;]* on table public\\.${table} to (anon|authenticated)`));
    }
    expect(security).not.toMatch(/grant (insert|update|delete)[^;]* on table public\.match_players to (anon|authenticated)/);
  });

  it("gives every policy a table, command and target role", () => {
    expect(policies.length).toBeGreaterThanOrEqual(18);
    for (const policy of policies) {
      expect(policy.table).toMatch(/^public\./);
      expect(["select", "insert", "update", "delete"]).toContain(policy.command);
      expect(policy.body).toMatch(/to (anon|authenticated|service_role)/);
      expect(policy.body).toMatch(/using \(|with check \(/);
    }
  });

  it("limits profile policies to public projection and owner writes", () => {
    const profilePolicies = policies.filter((policy) => policy.table === "public.profiles");
    expect(profilePolicies.map((policy) => `${policy.command}:${policy.name}`)).toEqual([
      "select:profiles_select_public",
      "insert:profiles_insert_own",
      "update:profiles_update_own",
      "delete:profiles_delete_own",
    ]);
    for (const policy of profilePolicies.filter((item) => item.command !== "select")) {
      expect(policy.body).toContain("user_id = (select auth.uid())");
    }
    // Column-level grants stop clients from changing ownership or timestamps.
    expect(security).toContain("grant insert (user_id, username, display_name, avatar_asset_id, preferred_faction) on table public.profiles to authenticated");
    expect(security).toContain("grant update (username, display_name, avatar_asset_id, preferred_faction) on table public.profiles to authenticated");
  });

  it("keeps player decks private to their owner", () => {
    const deckPolicies = policies.filter((policy) => policy.table === "public.player_decks");
    expect(deckPolicies).toHaveLength(4);
    for (const policy of deckPolicies) {
      expect(policy.body).toContain("owner_id = (select auth.uid())");
    }
  });

  it("restricts match data to participants and hides private state and opponent submissions", () => {
    const matchesSelect = policies.find((policy) => policy.name === "matches_select_participant");
    expect(matchesSelect?.body).toContain("public.is_match_participant(id)");

    const playersSelect = policies.find((policy) => policy.name === "match_players_select_participant");
    expect(playersSelect?.body).toContain("public.is_match_participant(match_id)");
    // deck_snapshot is excluded from the client column grant.
    expect(security).toContain("grant select (match_id, player_id, faction, participation_status, acknowledged_revision, joined_at, last_seen_at) on table public.match_players to authenticated");
    expect(security).not.toMatch(/grant select \([^)]*deck_snapshot[^)]*\) on table public\.match_players/);

    expect(policies.filter((policy) => policy.table === "public.match_private_state")).toHaveLength(0);

    const submissionPolicies = policies.filter((policy) => policy.table === "public.match_turn_submissions");
    expect(submissionPolicies).toHaveLength(1);
    expect(submissionPolicies[0].body).toContain("player_id = (select auth.uid())");
    expect(submissionPolicies[0].body).toContain("public.is_match_participant(match_id)");

    const eventPolicy = policies.find((policy) => policy.name === "match_events_select_visible");
    expect(eventPolicy?.body).toContain("public.is_match_participant(match_id)");
    expect(eventPolicy?.body).toContain("visibility = 'public'");
    expect(eventPolicy?.body).toContain("visibility = public.match_faction(match_id)");
  });

  it("blocks direct client changes to outcomes, statistics and settings", () => {
    expect(policies.filter((policy) => policy.table === "public.matches")).toHaveLength(1);
    expect(policies.filter((policy) => policy.table === "public.online_settings")).toHaveLength(1);
    expect(policies.find((policy) => policy.name === "online_settings_select_public")?.command).toBe("select");
    expect(security).not.toMatch(/create policy [^;]* on public\.matches for (insert|update|delete)/);
    expect(security).not.toMatch(/create policy [^;]* on public\.player_stats /);
    expect(security).not.toMatch(/create policy [^;]* on public\.online_settings for (insert|update|delete)/);
  });

  it("uses fixed search paths for privileged helpers and restricts their execution", () => {
    const helperBodies = [
      /create or replace function public\.is_match_participant\(p_match_id uuid\)(.*?)\$\$;/,
      /create or replace function public\.match_faction\(p_match_id uuid\)(.*?)\$\$;/,
      /create or replace function public\.match_topic_id\(p_topic text\)(.*?)\$\$;/,
    ];
    for (const pattern of helperBodies) {
      const match = pattern.exec(security);
      expect(match, `helper ${pattern} missing`).not.toBeNull();
      expect(match![1]).toContain("set search_path = ''");
    }
    expect(security).toContain("security definer set search_path = ''");
    expect(security).toContain("revoke all on function public.is_match_participant(uuid) from public, anon, authenticated");
    expect(security).toContain("grant execute on function public.is_match_participant(uuid) to authenticated, service_role");
    expect(security).toContain("revoke all on function public.match_faction(uuid) from public, anon, authenticated");
    expect(security).toContain("grant execute on function public.match_faction(uuid) to authenticated, service_role");
    expect(security).toContain("revoke all on function public.handle_new_user() from public, anon, authenticated");
    expect(security).toContain("revoke all on function public.run_multiplayer_maintenance(timestamptz) from public, anon, authenticated");
    expect(security).toContain("grant execute on function public.run_multiplayer_maintenance(timestamptz) to service_role");
    // Trusted server code always keeps full table access.
    expect(security).toMatch(/grant all on table [^;]*public\.match_private_state[^;]* to service_role/);
    expect(security).toMatch(/grant all on table [^;]*public\.match_turn_submissions[^;]* to service_role/);
    expect(security).toMatch(/grant all on table [^;]*public\.match_events[^;]* to service_role/);
  });

  it("authorizes private match channels only for seated participants on broadcast", () => {
    expect(realtime).not.toContain("alter table realtime.messages");
    expect(realtime).toContain("realtime.messages.extension = 'broadcast'");
    expect(realtime).not.toContain("realtime.mode()");
    expect(realtime).toContain("public.is_match_participant(public.match_topic_id((select realtime.topic())))");
    // Clients only receive broadcasts; no insert/update/delete policy for realtime.messages.
    expect(realtime).not.toMatch(/create policy [^;]* on realtime\.messages for (insert|update|delete)/);
  });
});

describe("Phase 9B player accounts migration", () => {
  const functions = [
    "ensure_profile()",
    "update_my_profile(text, text, text, text, boolean)",
    "create_player_deck(uuid, text, text, text[], text)",
    "save_player_deck(uuid, text, text, text[], integer)",
    "delete_player_deck(uuid, integer)",
    "get_my_player_stats()",
  ];

  it("adds revision-checked deck columns and a per-owner idempotent import key", () => {
    expect(accounts).toContain("alter table public.player_decks add column revision integer not null default 1");
    expect(accounts).toContain("player_decks_revision_check check (revision >= 1)");
    expect(accounts).toContain("add column source_local_id text");
    expect(accounts).toContain("player_decks_source_local_id_length");
    expect(accounts).toContain("create unique index player_decks_owner_source_idx on public.player_decks (owner_id, source_local_id) where source_local_id is not null");
  });

  it("keeps profiles public-safe and locks direct profile writes behind RPCs", () => {
    expect(accounts).toContain("add column onboarding_completed_at timestamptz");
    expect(accounts).toContain("profiles_avatar_asset_format");
    expect(accounts).toContain("avatar_asset_id ~ '^te-[0-9]{3}$'");
    expect(accounts).toContain("revoke insert, update, delete on table public.profiles from anon, authenticated");
    expect(accounts).toContain("grant select on table public.profiles to anon, authenticated");
    expect(accounts).not.toMatch(/grant (insert|update|delete)[^;]* on table public\.profiles to (anon|authenticated)/);
    expect(accounts).not.toContain("email");
  });

  it("validates profile fields server-side and resolves concurrent username claims via 23505", () => {
    expect(accounts).toContain("if v_username !~ '^[a-za-z0-9_]{3,20}$' then");
    expect(accounts).toContain("if char_length(v_display) < 1 or char_length(v_display) > 32 then");
    expect(accounts).toContain("if p_preferred_faction is null or p_preferred_faction not in ('guardian', 'shadow') then");
    expect(accounts).toContain("if v_avatar is not null and v_avatar !~ '^te-[0-9]{3}$' then");
    expect(accounts).toContain("onboarding_completed_at = case when p_complete_onboarding then coalesce(p.onboarding_completed_at, now())");
    expect(accounts).toContain("where p.user_id = v_uid");
  });

  it("makes every account RPC security-definer with a fixed search path and executes only for authenticated callers", () => {
    for (const signature of functions) {
      const name = signature.replace(/\(.*$/, "");
      const pattern = new RegExp(`create or replace function public\\.${name}\\([^)]*\\)(.*?)\\$\\$;`);
      const match = pattern.exec(accounts);
      expect(match, `function ${name} missing`).not.toBeNull();
      const body = match![1];
      expect(body).toContain("security definer");
      expect(body).toContain("set search_path = ''");
      expect(accounts).toContain(`revoke all on function public.${signature} from public, anon, authenticated`);
      expect(accounts).toContain(`grant execute on function public.${signature} to authenticated, service_role`);
    }
  });

  it("derives ownership from auth.uid() for every read and write function", () => {
    expect(accounts).toContain("v_uid uuid := auth.uid()");
    expect(accounts).toContain("if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;");
    expect(accounts).toContain("where d.owner_id = v_uid and d.source_local_id = v_source");
    expect(accounts).toContain("where d.id = p_id and d.owner_id = v_uid for update");
    expect(accounts).toContain("delete from public.player_decks d where d.id = p_id and d.owner_id = v_uid");
    expect(accounts).toContain("where mp.player_id = auth.uid()");
    // No function accepts a caller-supplied owner id parameter.
    expect(accounts).not.toMatch(/p_owner_id|p_user_id/);
  });

  it("guards cloud deck updates and deletes with revision checks and explicit conflicts", () => {
    expect(accounts).toContain("if v_current.revision <> p_expected_revision then return jsonb_build_object('status', 'conflict', 'deck', to_jsonb(v_current)); end if;");
    expect(accounts).toContain("set name = v_name, card_ids = p_card_ids, revision = d.revision + 1");
    expect(accounts).toContain("return jsonb_build_object('status', 'saved', 'deck', to_jsonb(v_row))");
    expect(accounts).toContain("return jsonb_build_object('status', 'deleted')");
    expect(accounts).toContain("return jsonb_build_object('status', 'exists', 'deck', to_jsonb(v_existing))");
    expect(accounts).toContain("return jsonb_build_object('status', 'conflict', 'deck', to_jsonb(v_current))");
    expect(accounts).toContain("return jsonb_build_object('status', 'name_conflict')");
    // 12 distinct TE-### card IDs only; no client-controlled names/tokens.
    expect(accounts).toContain("cardinality(p_card_ids) <> 12");
    expect(accounts).toContain("(select count(distinct c) from unnest(p_card_ids) c) <> 12");
  });

  it("revokes direct deck writes and derives player stats only from the caller's completed records", () => {
    expect(accounts).toContain("revoke insert, update, delete on table public.player_decks from anon, authenticated");
    expect(accounts).not.toMatch(/grant (insert|update|delete)[^;]* on table public\.player_decks to (anon|authenticated)/);
    expect(accounts).toContain("revoke all on table public.player_stats from anon, authenticated");
    expect(accounts).toContain("grant select on table public.player_stats to service_role");
    expect(accounts).not.toMatch(/grant (select|insert|update|delete)[^;]* on table public\.player_stats to (anon|authenticated)/);
    expect(accounts).toContain("from public.match_players mp join public.matches m on m.id = mp.match_id where mp.player_id = auth.uid()");
    expect(accounts).toContain("count(*) filter (where m.status = 'completed')");
    expect(accounts).toContain("count(*) filter (where m.status = 'completed' and m.winner_side = mp.faction)");
    expect(accounts).toContain("count(*) filter (where m.status = 'completed' and m.winner_side = 'draw')");
    expect(accounts).not.toMatch(/create policy [^;]* on public\.player_stats /);
    expect(accounts).not.toMatch(/create table public\.player_stats|insert into public\.player_stats|update public\.player_stats/);
  });
});

describe("Phase 9C authoritative combat migration", () => {
  const functions: Array<{ name: string; signature: string }> = [
    {
      name: "get_match_server_snapshot",
      signature: "get_match_server_snapshot(uuid)",
    },
    {
      name: "fetch_authorized_match_events",
      signature: "fetch_authorized_match_events(uuid, uuid, integer, integer)",
    },
    {
      name: "create_authoritative_match",
      signature:
        "create_authoritative_match(uuid, text, text, text, uuid, uuid, jsonb, jsonb, jsonb, jsonb, timestamptz, timestamptz)",
    },
    {
      name: "lock_online_turn_submission",
      signature: "lock_online_turn_submission(uuid, uuid, smallint, integer, jsonb, uuid, timestamptz)",
    },
    {
      name: "claim_match_resolution",
      signature: "claim_match_resolution(uuid, integer, uuid, timestamptz, integer)",
    },
    {
      name: "commit_match_resolution",
      signature: "commit_match_resolution(uuid, uuid, integer, jsonb, jsonb, smallint, timestamptz, jsonb, timestamptz)",
    },
    {
      name: "ack_match_presentation",
      signature: "ack_match_presentation(uuid, uuid, integer, uuid, timestamptz, timestamptz)",
    },
    {
      name: "complete_match_concession",
      signature: "complete_match_concession(uuid, uuid, integer, uuid, jsonb, jsonb, jsonb, timestamptz)",
    },
  ];

  function functionBody(name: string): string {
    const pattern = new RegExp(`create or replace function public\\.${name}\\([^)]*\\)(.*?)\\$\\$;`);
    const match = pattern.exec(combat);
    if (!match) throw new Error(`function ${name} missing from Phase 9C migration`);
    return match[1];
  }

  it("adds server-only resolution lease, event range, result and concession columns", () => {
    expect(combat).toContain("add column result jsonb,");
    for (const column of [
      "resolution_owner uuid",
      "resolution_lease_expires_at timestamptz",
      "last_resolved_turn smallint",
      "last_resolution_from_seq integer",
      "last_resolution_to_seq integer",
      "concession_command_id uuid",
      "conceded_by_side text",
    ]) {
      expect(combat).toContain(column);
    }
    expect(combat).toContain("matches_result_object_check");
    expect(combat).toContain("matches_resolution_lease_check");
    expect(combat).toContain("matches_last_resolved_turn_check");
    expect(combat).toContain("matches_resolution_range_check");
    expect(combat).toContain("matches_concession_side_check");
  });

  it("creates a server-only presentation acknowledgement table with RLS and no client grants", () => {
    expect(combat).toContain("create table public.match_presentation_acks (");
    expect(combat).toContain("primary key (match_id, player_id, revision)");
    expect(combat).toContain("unique (command_id)");
    expect(combat).toContain("references public.match_players (match_id, player_id) on delete cascade");
    expect(combat).toContain("alter table public.match_presentation_acks enable row level security");
    expect(combat).toContain("revoke all on table public.match_presentation_acks from anon, authenticated");
    expect(combat).toContain("grant all on table public.match_presentation_acks to service_role");
    expect(combat).not.toMatch(/grant [^;]* on table public\.match_presentation_acks to (anon|authenticated)/);
    expect(combat).not.toMatch(/create policy [^;]* on public\.match_presentation_acks/);
  });

  it("narrows matches client SELECT to public columns and hides lease/concession internals", () => {
    expect(combat).toContain("revoke select on table public.matches from anon, authenticated");
    const grantMatch = /grant select \(([^)]*)\) on table public\.matches to authenticated/.exec(combat);
    expect(grantMatch, "reduced matches column grant missing").not.toBeNull();
    const columns = grantMatch![1].split(",").map((column) => column.trim());
    for (const visible of [
      "id",
      "status",
      "current_turn",
      "state_revision",
      "winner_side",
      "result_reason",
      "result",
      "completed_at",
    ]) {
      expect(columns).toContain(visible);
    }
    for (const secret of [
      "resolution_owner",
      "resolution_lease_expires_at",
      "concession_command_id",
      "conceded_by_side",
    ]) {
      expect(columns).not.toContain(secret);
    }
    expect(combat).not.toMatch(/grant select \(it[^)]*\) on table public\.matches/);
    expect(combat).not.toMatch(/grant (insert|update|delete)[^;]* on table public\.matches to (anon|authenticated)/);
  });

  it("defines every authoritative RPC as security definer with a fixed search path, executable only by service_role", () => {
    for (const fn of functions) {
      const body = functionBody(fn.name);
      expect(body, `function ${fn.name} lacks security definer`).toContain("security definer");
      expect(body, `function ${fn.name} lacks fixed search_path`).toContain("set search_path = ''");
      expect(combat).toContain(
        `revoke all on function public.${fn.signature} from public, anon, authenticated`,
      );
      expect(combat).toContain(`grant execute on function public.${fn.signature} to service_role`);
      expect(combat).not.toMatch(
        new RegExp(`grant execute on function public\\.${fn.name}\\([^)]*\\) to [^;]*(anon|authenticated)`),
      );
    }
  });

  it("reads the authoritative snapshot and visibility-filtered events server-side only", () => {
    const snapshot = functionBody("get_match_server_snapshot");
    expect(snapshot).toContain("from public.match_private_state mps");
    expect(snapshot).toContain("'decksnapshot', mp.deck_snapshot");
    expect(snapshot).toContain("from public.match_turn_submissions s");

    const events = functionBody("fetch_authorized_match_events");
    expect(events).toContain("select mp.faction into v_faction from public.match_players mp");
    expect(events).toContain("if not found then return jsonb_build_object('status', 'not_a_participant'); end if;");
    expect(events).toContain("me.visibility = 'public' or me.visibility = v_faction");
    expect(events).toContain("me.sequence > v_after");
    expect(events).toContain("limit v_limit + 1");
  });

  it("initializes matches transactionally with server state, deck snapshots and events", () => {
    const body = functionBody("create_authoritative_match");
    expect(body).toContain("if p_guardian_id = p_shadow_id then");
    expect(body).toContain("on conflict (id) do nothing");
    expect(body).toContain("if v_inserted = 0 then return jsonb_build_object('status', 'exists'); end if;");
    expect(body).toContain("insert into public.match_players");
    expect(body).toContain("insert into public.match_private_state");
    expect(body).toContain("insert into public.match_events");
    expect(body).toContain("'status', 'created'");
    expect(body).not.toMatch(/p_seed|p_rng|p_deck_order|p_hand/);
  });

  it("serializes turn locking per match, enforces command id uniqueness and preserves locked rows", () => {
    const body = functionBody("lock_online_turn_submission");
    expect(body).toContain("select * into v_match from public.matches m where m.id = p_match_id for update;");
    expect(body).toContain("if v_existing.command_id = p_command_id and v_existing.locked and v_existing.submitted_actions = p_actions then");
    expect(body).toContain("'status', 'duplicate', 'bothlocked', v_locked_count >= 2");
    expect(body).toContain("elsif v_existing.command_id = p_command_id then return jsonb_build_object('status', 'command_id_conflict');");
    expect(body).toContain("return jsonb_build_object('status', 'submission_locked', 'staterevision', v_match.state_revision);");
    expect(body).toContain("where s.command_id = p_command_id;");
    expect(body).toContain("if v_match.status <> 'planning' then");
    expect(body).toContain("if v_match.current_turn <> p_turn then");
    expect(body).toContain("if v_match.state_revision <> p_expected_revision then");
    expect(body).toContain("if v_match.planning_deadline is not null and p_now >= v_match.planning_deadline then");
    // No update to an existing submission row: locked plans are immutable.
    expect(body).not.toMatch(/update public\.match_turn_submissions/);
  });

  it("uses compare-and-swap plus an expiring lease for recoverable, exactly-once resolution", () => {
    const claim = functionBody("claim_match_resolution");
    expect(claim).toContain("select * into v_match from public.matches m where m.id = p_match_id for update;");
    expect(claim).toContain("v_match.status = 'resolving' and v_match.state_revision = p_expected_revision");
    expect(claim).toContain("v_match.resolution_lease_expires_at > p_now");
    expect(claim).toContain("'status', 'busy'");
    expect(claim).toContain("'resumed', true");
    expect(claim).toContain("'status', 'already_resolved'");
    expect(claim).toContain("set status = 'resolving', resolution_owner = p_owner, resolution_lease_expires_at = v_lease_until");
    expect(claim).toContain("if v_locked_count < 2 then");

    const commit = functionBody("commit_match_resolution");
    expect(commit).toContain("v_match.status <> 'resolving' or v_match.resolution_owner is distinct from p_owner or v_match.state_revision <> p_expected_revision");
    expect(commit).toContain("'status', 'lost_claim'");
    expect(commit).toContain("update public.match_private_state mps set state = p_new_state");
    expect(commit).toContain("select coalesce(max(me.sequence), 0) into v_seq from public.match_events me");
    expect(commit).toContain("v_new_revision := p_expected_revision + 1;");
    expect(commit).toContain("set status = 'presentation'");
    expect(commit).toContain("resolution_owner = null");
    expect(commit).toContain("resolution_lease_expires_at = null");
    expect(commit).toContain("result = coalesce(v_result, m.result)");
    // Events are written with the server-assigned sequence and the new revision.
    expect(commit).toContain("p_match_id, v_seq, (v_event->>'turnnumber')::smallint, v_event->>'visibility'");
  });

  it("acknowledges presentation from both seats before advancing or completing the match", () => {
    const body = functionBody("ack_match_presentation");
    expect(body).toContain("if v_ack_count < 2 then");
    expect(body).toContain("if v_result is not null and v_result <> 'null'::jsonb then");
    expect(body).toContain("set status = 'completed'");
    expect(body).toContain("update public.match_players mp set participation_status = 'completed'");
    expect(body).toContain("set status = 'planning'");
    expect(body).toContain("select (mps.state->>'turn')::smallint into v_next_turn");
    expect(body).toContain("acknowledged_revision = greatest(mp.acknowledged_revision, p_revision)");
    expect(body).toContain("if exists ( select 1 from public.match_presentation_acks a where a.command_id = p_command_id ) then");
  });

  it("completes concessions once with an immutable stored result and idempotent command id", () => {
    const body = functionBody("complete_match_concession");
    expect(body).toContain("select * into v_match from public.matches m where m.id = p_match_id for update;");
    expect(body).toContain("and v_match.concession_command_id = p_command_id and v_match.conceded_by_side = v_side then");
    expect(body).toContain("'status', 'duplicate', 'staterevision', v_match.state_revision, 'matchstatus', 'completed'");
    expect(body).toContain("'status', 'match_already_finished'");
    expect(body).toContain("set status = 'completed',");
    expect(body).toContain("result = p_result,");
    expect(body).toContain("concession_command_id = p_command_id,");
    expect(body).toContain("conceded_by_side = v_side");
    expect(body).toContain("'winnerplayerid', v_winner_player");
    // A second concession with another command cannot overwrite the stored result.
    expect(body).not.toMatch(/update public\.matches[^;]*where m\.id = p_match_id and m\.status <> 'completed'/);
  });
});
