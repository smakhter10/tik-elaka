-- Tin Elaka — Phase 9A Realtime authorization for private match channels.
-- Clients may only RECEIVE broadcasts on "match:<match-uuid>" channels where they are a seated player.
-- Trusted server code (service_role) publishes messages; authenticated clients have no insert policy,
-- and shared-channel payloads never include private hands, queues, deck order or authoritative state.

drop policy if exists match_participants_receive_broadcasts on realtime.messages;
create policy match_participants_receive_broadcasts
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.is_match_participant(public.match_topic_id((select realtime.topic())))
  );
