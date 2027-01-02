begin;

-- Account initialization and profile updates use caller-scoped RPCs.
-- Keep the public profile readable by name without exposing account metadata.
revoke select on table public.profiles from public, anon, authenticated;
revoke select (user_id, created_at, updated_at, onboarding_completed_at)
  on table public.profiles from public, anon, authenticated;

grant select (username, display_name, avatar_asset_id, preferred_faction)
  on table public.profiles to anon, authenticated;

commit;
