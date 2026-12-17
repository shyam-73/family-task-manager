-- =====================================================================
-- 003  Proof submissions (4 photos | >=10s video), private storage policies
-- Flow: begin_submission -> upload to private bucket -> validate-proof Edge
-- Function (magic bytes, counts) -> submit_task_proof -> review_submission
-- =====================================================================

create table public.task_submissions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  attempt int not null default 1,
  proof_type text not null check (proof_type in ('PHOTO','VIDEO')),
  status text not null default 'DRAFT' check (status in ('DRAFT','VALIDATED','SUBMITTED','APPROVED','REJECTED','EXPIRED')),
  validated_at timestamptz,
  validated_objects jsonb,
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text check (rejection_reason is null or char_length(rejection_reason) <= 500),
  purged_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index one_open_submission_per_task on public.task_submissions(task_id)
  where status in ('DRAFT','VALIDATED','SUBMITTED');
create index submissions_room_idx on public.task_submissions(room_id, status);
create index submissions_member_idx on public.task_submissions(member_id);

create table public.submission_photos (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  submission_id uuid not null references public.task_submissions(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/jpeg','image/webp')),
  size_bytes bigint not null check (size_bytes between 1 and 5242880),
  captured_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index submission_photos_sub_idx on public.submission_photos(submission_id);

create table public.submission_videos (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  submission_id uuid not null unique references public.task_submissions(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('video/webm','video/mp4')),
  size_bytes bigint not null check (size_bytes between 20000 and 52428800),
  duration_seconds numeric not null check (duration_seconds >= 10 and duration_seconds <= 600),
  recorded_started_at timestamptz not null,
  recorded_ended_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (recorded_ended_at > recorded_started_at)
);

alter table public.task_submissions enable row level security;
alter table public.submission_photos enable row level security;
alter table public.submission_videos enable row level security;

create policy sub_select on public.task_submissions for select to authenticated using (
  (member_id = auth.uid() and public.is_room_member(room_id)) or public.has_perm(room_id, 'review'));
create policy photos_select on public.submission_photos for select to authenticated using (
  (member_id = auth.uid() and public.is_room_member(room_id)) or public.has_perm(room_id, 'review'));
create policy videos_select on public.submission_videos for select to authenticated using (
  (member_id = auth.uid() and public.is_room_member(room_id)) or public.has_perm(room_id, 'review'));

-- ---------- RPCs ----------
create function public.total_proof_bytes() returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select sum(size_bytes) from public.submission_photos), 0)
       + coalesce((select sum(size_bytes) from public.submission_videos), 0) $$;

create function public.begin_submission(p_task uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare t public.tasks; v_sub uuid; v_grace interval := make_interval(secs => (public.cfg('submit_grace_seconds'))::int);
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or t.assigned_to <> auth.uid() or not public.is_room_member(t.room_id) then
    raise exception 'task_not_found'; end if;
  if t.status not in ('PENDING','REJECTED') then raise exception 'task_not_open'; end if;
  if now() < t.start_at then raise exception 'task_not_started'; end if;
  if now() > t.deadline_at then raise exception 'task_expired'; end if;
  if t.attempts > t.max_resubmissions then raise exception 'no_resubmissions_left'; end if;
  if public.total_proof_bytes() >= (public.cfg('storage_cap_bytes'))::bigint then raise exception 'storage_quota_exceeded'; end if;

  select id into v_sub from public.task_submissions where task_id = p_task and status in ('DRAFT') and member_id = auth.uid();
  if v_sub is not null then
    update public.task_submissions set created_at = now() where id = v_sub;   -- restart the server-side timing window
    return v_sub;
  end if;
  insert into public.task_submissions(room_id, task_id, member_id, attempt, proof_type)
  values (t.room_id, t.id, auth.uid(), t.attempts + 1, t.proof_type) returning id into v_sub;
  return v_sub;
end $$;

create function public.discard_submission(p_submission uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.task_submissions set status = 'EXPIRED' where id = p_submission and member_id = auth.uid() and status = 'DRAFT';
  if not found then raise exception 'submission_not_found'; end if;
end $$;

-- service_role only: called by the validate-proof Edge Function after it has inspected the files
create function public.mark_submission_validated(p_submission uuid, p_paths text[]) returns void
language plpgsql security definer set search_path = public as $$
declare s public.task_submissions; v_prefix text; v_objs jsonb; v_cnt int;
begin
  select * into s from public.task_submissions where id = p_submission and status = 'DRAFT' for update;
  if not found then raise exception 'submission_not_found'; end if;
  v_prefix := 'families/' || s.room_id || '/tasks/' || s.task_id || '/submissions/' || s.id || '/';
  select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'id', o.id,
           'size', (o.metadata->>'size')::bigint, 'mime', o.metadata->>'mimetype')), '[]'::jsonb), count(*)
    into v_objs, v_cnt from storage.objects o where o.bucket_id = 'proofs' and o.name like v_prefix || '%';
  if v_cnt <> coalesce(array_length(p_paths, 1), 0) then raise exception 'object_count_mismatch'; end if;
  if exists (select 1 from unnest(p_paths) pth where not exists (select 1 from jsonb_array_elements(v_objs) e where e->>'name' = pth)) then
    raise exception 'object_set_mismatch'; end if;
  update public.task_submissions set status = 'VALIDATED', validated_at = now(), validated_objects = v_objs where id = p_submission;
end $$;

create function public.submit_task_proof(p_submission uuid, p_meta jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s public.task_submissions; t public.tasks; v_prefix text; v_grace interval;
  v_require boolean := (public.cfg('require_edge_validation'))::text::boolean;
  e jsonb; v_path text; v_paths text[] := '{}'; v_cap timestamptz; v_size bigint; v_mime text; v_oid uuid;
  v_cnt int; v_dur numeric; v_start timestamptz; v_end timestamptz;
begin
  v_grace := make_interval(secs => (public.cfg('submit_grace_seconds'))::int);
  select * into s from public.task_submissions where id = p_submission and member_id = auth.uid() for update;
  if not found then raise exception 'submission_not_found'; end if;
  if s.status = 'SUBMITTED' then raise exception 'duplicate_submission'; end if;
  if s.status not in ('DRAFT','VALIDATED') then raise exception 'submission_not_open'; end if;
  if v_require and s.status <> 'VALIDATED' then raise exception 'proof_not_validated'; end if;
  select * into t from public.tasks where id = s.task_id for update;
  if t.status not in ('PENDING','REJECTED') or t.assigned_to <> auth.uid() then raise exception 'task_not_open'; end if;
  if now() > t.deadline_at + v_grace then raise exception 'task_expired'; end if;
  v_prefix := 'families/' || s.room_id || '/tasks/' || s.task_id || '/submissions/' || s.id || '/';

  if s.proof_type = 'PHOTO' then
    if jsonb_typeof(p_meta->'photos') is distinct from 'array' or jsonb_array_length(p_meta->'photos') <> 4
       or coalesce(jsonb_typeof(p_meta->'video'), 'null') <> 'null' then raise exception 'invalid_photo_count'; end if;
    select count(*) into v_cnt from storage.objects where bucket_id = 'proofs' and name like v_prefix || 'photos/%';
    if v_cnt <> 4 then raise exception 'invalid_photo_count'; end if;
    for e in select x from jsonb_array_elements(p_meta->'photos') t2(x) loop
      v_path := e->>'path';
      if v_path is null or left(v_path, length(v_prefix || 'photos/')) <> v_prefix || 'photos/' then raise exception 'invalid_photo_path'; end if;
      if v_path = any(v_paths) then raise exception 'duplicate_photo'; end if;
      v_paths := v_paths || v_path;
      select o.id, (o.metadata->>'size')::bigint, o.metadata->>'mimetype' into v_oid, v_size, v_mime
        from storage.objects o where o.bucket_id = 'proofs' and o.name = v_path;
      if not found then raise exception 'photo_missing'; end if;
      if v_mime not in ('image/jpeg','image/webp') then raise exception 'invalid_file_type'; end if;
      if v_size is null or v_size not between 1 and 5242880 then raise exception 'invalid_file_size'; end if;
      if v_require and not exists (select 1 from jsonb_array_elements(s.validated_objects) z where z->>'name' = v_path and (z->>'id')::uuid = v_oid) then
        raise exception 'proof_changed_after_validation'; end if;
      v_cap := (e->>'captured_at')::timestamptz;
      if v_cap < s.created_at - interval '2 minutes' or v_cap > now() + interval '2 minutes' then raise exception 'invalid_capture_time'; end if;
      insert into public.submission_photos(room_id, task_id, submission_id, member_id, storage_path, mime_type, size_bytes, captured_at)
      values (s.room_id, s.task_id, s.id, s.member_id, v_path, v_mime, v_size, v_cap);
    end loop;
  else
    e := p_meta->'video';
    if coalesce(jsonb_typeof(e), 'null') <> 'object' or coalesce(jsonb_typeof(p_meta->'photos'), 'null') <> 'null' then
      raise exception 'invalid_video'; end if;
    v_path := e->>'path';
    if v_path is null or left(v_path, length(v_prefix || 'videos/')) <> v_prefix || 'videos/' then raise exception 'invalid_video_path'; end if;
    select count(*) into v_cnt from storage.objects where bucket_id = 'proofs' and name like v_prefix || 'videos/%';
    if v_cnt <> 1 then raise exception 'invalid_video'; end if;
    select o.id, (o.metadata->>'size')::bigint, o.metadata->>'mimetype' into v_oid, v_size, v_mime
      from storage.objects o where o.bucket_id = 'proofs' and o.name = v_path;
    if not found then raise exception 'video_missing'; end if;
    if v_mime not in ('video/webm','video/mp4') then raise exception 'invalid_file_type'; end if;
    if v_size is null or v_size not between 20000 and 52428800 then raise exception 'invalid_file_size'; end if;
    if v_require and not exists (select 1 from jsonb_array_elements(s.validated_objects) z where z->>'name' = v_path and (z->>'id')::uuid = v_oid) then
      raise exception 'proof_changed_after_validation'; end if;
    v_dur := (e->>'duration_seconds')::numeric;
    v_start := (e->>'recorded_started_at')::timestamptz;
    v_end := (e->>'recorded_ended_at')::timestamptz;
    if v_dur is null or v_dur < 10 then raise exception 'video_too_short'; end if;
    -- server-side lower bound: the recording cannot be longer than the time since the draft was opened
    if now() - s.created_at < interval '10 seconds' then raise exception 'video_too_short'; end if;
    if v_start < s.created_at - interval '2 minutes' or v_end > now() + interval '2 minutes' or v_end <= v_start then
      raise exception 'invalid_capture_time'; end if;
    insert into public.submission_videos(room_id, task_id, submission_id, member_id, storage_path, mime_type, size_bytes,
      duration_seconds, recorded_started_at, recorded_ended_at)
    values (s.room_id, s.task_id, s.id, s.member_id, v_path, v_mime, v_size, least(v_dur, 600), v_start, v_end);
  end if;

  update public.task_submissions set status = 'SUBMITTED', submitted_at = now() where id = s.id;
  update public.tasks set status = 'SUBMITTED', attempts = attempts + 1 where id = t.id;
  insert into public.notifications(room_id, user_id, task_id, type, title, body)
    select s.room_id, h.uid, t.id, 'task_submitted', 'Proof submitted: ' || t.title, 'Waiting for your review.'
    from public.perm_holders(s.room_id, 'review') as h(uid) where h.uid <> s.member_id;
  perform public.log_audit(s.room_id, 'proof_submitted', s.member_id, jsonb_build_object('task_id', t.id, 'submission_id', s.id));
end $$;

create function public.review_submission(p_submission uuid, p_decision text, p_reason text default null,
  p_new_deadline timestamptz default null) returns void
language plpgsql security definer set search_path = public as $$
declare s public.task_submissions; t public.tasks; v_reason text := btrim(coalesce(p_reason,''));
begin
  select * into s from public.task_submissions where id = p_submission for update;
  if not found then raise exception 'submission_not_found'; end if;
  if not public.has_perm(s.room_id, 'review') then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.member_id = auth.uid() then raise exception 'cannot_review_own_submission' using errcode = '42501'; end if;
  if s.status <> 'SUBMITTED' then raise exception 'not_awaiting_review'; end if;
  select * into t from public.tasks where id = s.task_id for update;
  if p_decision = 'approve' then
    update public.task_submissions set status = 'APPROVED', reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = null where id = s.id;
    update public.tasks set status = 'COMPLETED' where id = t.id;
    perform public.notify(s.room_id, s.member_id, 'task_approved', 'Approved: ' || t.title, 'Your proof was approved.', t.id);
  elsif p_decision = 'reject' then
    if char_length(v_reason) not between 1 and 500 then raise exception 'rejection_reason_required'; end if;
    if p_new_deadline is not null then
      if not public.has_perm(s.room_id, 'manage_tasks') then raise exception 'forbidden' using errcode = '42501'; end if;
      if p_new_deadline <= now() then raise exception 'deadline_in_past'; end if;
    end if;
    update public.task_submissions set status = 'REJECTED', reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = v_reason where id = s.id;
    update public.tasks set status = 'REJECTED', deadline_at = coalesce(p_new_deadline, deadline_at),
      deadline_warn_sent_at = case when p_new_deadline is null then deadline_warn_sent_at else null end where id = t.id;
    perform public.notify(s.room_id, s.member_id, 'task_rejected', 'Rejected: ' || t.title, v_reason, t.id);
  else
    raise exception 'invalid_decision';
  end if;
  perform public.log_audit(s.room_id, 'submission_' || p_decision, s.member_id, jsonb_build_object('task_id', t.id, 'submission_id', s.id));
end $$;

-- ---------- storage: private bucket + path-based policies ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 52428800, array['image/jpeg','image/webp','video/webm','video/mp4'])
on conflict (id) do update set public = false, file_size_limit = 52428800,
  allowed_mime_types = array['image/jpeg','image/webp','video/webm','video/mp4'];

create function public.parse_proof_path(p_name text) returns text[] language sql immutable as $$
  select regexp_match(p_name,
    '^families/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/tasks/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/submissions/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/(photos|videos)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|webp|webm|mp4)$') $$;

create function public.can_upload_proof(p_name text) returns boolean language plpgsql stable security definer
set search_path = public as $$
declare m text[] := public.parse_proof_path(p_name); s public.task_submissions; v_cnt int; v_prefix text;
begin
  if m is null then return false; end if;
  if not ((m[4] = 'photos' and m[5] in ('jpg','webp')) or (m[4] = 'videos' and m[5] in ('webm','mp4'))) then return false; end if;
  select * into s from public.task_submissions where id = m[3]::uuid and room_id = m[1]::uuid and task_id = m[2]::uuid
     and member_id = auth.uid() and status = 'DRAFT';
  if not found then return false; end if;
  if (m[4] = 'photos') <> (s.proof_type = 'PHOTO') then return false; end if;
  if not public.is_room_member(s.room_id) then return false; end if;
  v_prefix := 'families/' || m[1] || '/tasks/' || m[2] || '/submissions/' || m[3] || '/' || m[4] || '/';
  select count(*) into v_cnt from storage.objects where bucket_id = 'proofs' and name like v_prefix || '%';
  return v_cnt < case when m[4] = 'photos' then 4 else 1 end;
end $$;

create function public.can_read_proof(p_name text) returns boolean language plpgsql stable security definer
set search_path = public as $$
declare m text[] := public.parse_proof_path(p_name);
begin
  if m is null then return false; end if;
  return exists (select 1 from public.task_submissions s where s.id = m[3]::uuid and s.room_id = m[1]::uuid and s.task_id = m[2]::uuid
    and ((s.member_id = auth.uid() and public.is_room_member(s.room_id)) or public.has_perm(s.room_id, 'review')));
end $$;

create function public.can_delete_draft_proof(p_name text) returns boolean language plpgsql stable security definer
set search_path = public as $$
declare m text[] := public.parse_proof_path(p_name);
begin
  if m is null then return false; end if;
  return exists (select 1 from public.task_submissions s where s.id = m[3]::uuid and s.room_id = m[1]::uuid
    and s.task_id = m[2]::uuid and s.member_id = auth.uid() and s.status = 'DRAFT');
end $$;

create policy proofs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and public.can_upload_proof(name));
create policy proofs_select on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and public.can_read_proof(name));
create policy proofs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'proofs' and public.can_delete_draft_proof(name));
-- intentionally NO update policy: files are immutable once written.
