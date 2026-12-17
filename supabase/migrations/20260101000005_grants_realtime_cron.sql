-- =====================================================================
-- 005  Least-privilege grants, realtime, scheduled jobs
-- Clients may only SELECT (through RLS). Every write is an RPC.
-- =====================================================================
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant usage on schema public to authenticated;
grant select on public.profiles, public.family_rooms, public.room_members, public.room_invites, public.join_requests,
  public.audit_logs, public.tasks, public.notifications, public.task_submissions, public.submission_photos,
  public.submission_videos, public.location_sessions, public.location_points to authenticated;

-- helpers used inside RLS policies
grant execute on function public.is_room_member(uuid), public.room_role(uuid), public.has_perm(uuid, text),
  public.shares_room_as_parent(uuid), public.can_see_requester(uuid),
  public.can_upload_proof(text), public.can_read_proof(text), public.can_delete_draft_proof(text),
  public.parse_proof_path(text) to authenticated;

-- client RPCs
grant execute on function
  public.update_profile(text), public.create_room(text, text), public.update_room(uuid, text, text, boolean, int, boolean),
  public.request_join(text), public.cancel_join_request(uuid), public.approve_join_request(uuid, text, jsonb, text),
  public.reject_join_request(uuid), public.rotate_invite(uuid, int), public.set_invite_active(uuid, boolean),
  public.update_member(uuid, uuid, text, jsonb, text), public.remove_member(uuid, uuid), public.leave_room(uuid),
  public.transfer_ownership(uuid, uuid), public.room_directory(uuid), public.list_join_requests(uuid), public.my_join_requests(),
  public.create_task(uuid, uuid, text, text, text, timestamptz, timestamptz, timestamptz, text, text, int),
  public.update_task(uuid, jsonb), public.cancel_task(uuid), public.mark_notifications_read(uuid[]),
  public.refresh_room(uuid), public.room_stats(uuid),
  public.begin_submission(uuid), public.discard_submission(uuid), public.submit_task_proof(uuid, jsonb),
  public.review_submission(uuid, text, text, timestamptz),
  public.start_location_session(uuid, boolean), public.push_location(uuid, double precision, double precision, real),
  public.end_location_session(uuid), public.report_location_issue(uuid, text), public.room_locations(uuid),
  public.member_location_trail(uuid, uuid, int)
to authenticated;

-- service_role only (Edge Functions / cron): never callable by clients
grant execute on function public.mark_submission_validated(uuid, text[]) to service_role;
grant execute on function public.run_scheduled_jobs() to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

-- realtime for in-app notifications (RLS still applies to subscribers)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
exception when duplicate_object then null; end $$;

-- scheduled job every minute (pg_cron is free on Supabase). Skipped silently if unavailable.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('family-room-jobs', '* * * * *', 'select public.run_scheduled_jobs()');
  end if;
exception when others then raise notice 'pg_cron not enabled: %', sqlerrm;
end $$;
