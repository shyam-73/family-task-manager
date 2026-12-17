-- =====================================================================
-- 002  Tasks, notifications, scheduled processing
-- No client INSERT/UPDATE/DELETE on any table: every write is an RPC.
-- =====================================================================

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  assigned_to uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  instructions text not null default '' check (char_length(instructions) <= 2000),
  start_at timestamptz not null,
  deadline_at timestamptz not null,
  reminder_at timestamptz,
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  proof_type text not null check (proof_type in ('PHOTO','VIDEO')),
  max_resubmissions int not null default 1 check (max_resubmissions between 0 and 5),
  attempts int not null default 0,
  status text not null default 'PENDING'
    check (status in ('PENDING','SUBMITTED','COMPLETED','REJECTED','MISSED','CANCELLED')),
  upcoming_sent_at timestamptz, reminder_sent_at timestamptz, deadline_warn_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint deadline_after_start check (deadline_at > start_at),
  constraint reminder_before_deadline check (reminder_at is null or reminder_at < deadline_at)
);
create index tasks_room_status_idx on public.tasks(room_id, status);
create index tasks_assignee_idx on public.tasks(assigned_to, status);
create index tasks_deadline_idx on public.tasks(deadline_at) where status in ('PENDING','REJECTED');

-- defense in depth: assignee must currently belong to the same room
create function public.tasks_validate() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to or new.room_id is distinct from old.room_id then
    if not exists (select 1 from public.room_members m where m.room_id = new.room_id and m.user_id = new.assigned_to) then
      raise exception 'assignee_not_in_room' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger tasks_validate_trg before insert or update on public.tasks
  for each row execute function public.tasks_validate();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.family_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  type text not null check (type in ('task_new','task_upcoming','task_reminder','task_submitted','task_approved',
    'task_rejected','deadline_approaching','task_missed','location_unavailable','join_request','join_approved',
    'join_rejected','member_removed','role_changed')),
  title text not null,
  body text not null default '',
  subject_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);

alter table public.tasks enable row level security;
alter table public.notifications enable row level security;

create policy tasks_select on public.tasks for select to authenticated using (
  (assigned_to = auth.uid() and public.is_room_member(room_id))
  or public.has_perm(room_id, 'manage_tasks') or public.has_perm(room_id, 'review'));
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());

-- ---------- internal notify ----------
create function public.notify(p_room uuid, p_user uuid, p_type text, p_title text, p_body text default '', p_task uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into public.notifications(room_id, user_id, type, title, body, task_id) values (p_room, p_user, p_type, p_title, p_body, p_task) $$;

create function public.mark_notifications_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids)) $$;

-- ---------- task RPCs ----------
create function public.create_task(p_room uuid, p_assigned_to uuid, p_title text, p_description text,
  p_instructions text, p_start_at timestamptz, p_deadline_at timestamptz, p_reminder_at timestamptz,
  p_priority text, p_proof_type text, p_max_resubmissions int default 1) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_active int; v_title text := btrim(coalesce(p_title,''));
begin
  if not public.has_perm(p_room, 'manage_tasks') then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(v_title) not between 1 and 120 then raise exception 'invalid_title'; end if;
  if not exists (select 1 from public.room_members where room_id = p_room and user_id = p_assigned_to) then
    raise exception 'assignee_not_in_room'; end if;
  if p_proof_type not in ('PHOTO','VIDEO') then raise exception 'invalid_proof_type'; end if;
  if p_priority not in ('low','medium','high') then raise exception 'invalid_priority'; end if;
  if p_deadline_at <= p_start_at then raise exception 'deadline_before_start'; end if;
  if p_deadline_at <= now() then raise exception 'deadline_in_past'; end if;
  if p_reminder_at is not null and p_reminder_at >= p_deadline_at then raise exception 'invalid_reminder'; end if;
  if p_max_resubmissions not between 0 and 5 then raise exception 'invalid_resubmissions'; end if;
  select count(*) into v_active from public.tasks where room_id = p_room and status in ('PENDING','SUBMITTED','REJECTED');
  if v_active >= (public.cfg('max_active_tasks_per_room'))::int then raise exception 'task_limit_reached'; end if;

  insert into public.tasks(room_id, created_by, assigned_to, title, description, instructions, start_at, deadline_at,
    reminder_at, priority, proof_type, max_resubmissions)
  values (p_room, auth.uid(), p_assigned_to, v_title, left(coalesce(p_description,''),2000), left(coalesce(p_instructions,''),2000),
    p_start_at, p_deadline_at, p_reminder_at, p_priority, p_proof_type, p_max_resubmissions) returning id into v_id;
  perform public.notify(p_room, p_assigned_to, 'task_new', 'New task: ' || v_title, 'You have a new task assigned.', v_id);
  perform public.log_audit(p_room, 'task_created', p_assigned_to, jsonb_build_object('task_id', v_id));
  return v_id;
end $$;

create function public.update_task(p_task uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tasks; n public.tasks; v_has_sub boolean;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'task_not_found'; end if;
  if not public.has_perm(t.room_id, 'manage_tasks') then raise exception 'forbidden' using errcode = '42501'; end if;
  if t.status not in ('PENDING','REJECTED','MISSED') then raise exception 'task_not_editable'; end if;
  select exists (select 1 from public.task_submissions where task_id = p_task and status in ('SUBMITTED','APPROVED','REJECTED')) into v_has_sub;
  n := t;
  if p_patch ? 'title' then n.title := btrim(p_patch->>'title'); end if;
  if p_patch ? 'description' then n.description := left(coalesce(p_patch->>'description',''),2000); end if;
  if p_patch ? 'instructions' then n.instructions := left(coalesce(p_patch->>'instructions',''),2000); end if;
  if p_patch ? 'start_at' then n.start_at := (p_patch->>'start_at')::timestamptz; end if;
  if p_patch ? 'deadline_at' then n.deadline_at := (p_patch->>'deadline_at')::timestamptz; end if;
  if p_patch ? 'reminder_at' then n.reminder_at := (p_patch->>'reminder_at')::timestamptz; end if;
  if p_patch ? 'priority' then n.priority := p_patch->>'priority'; end if;
  if p_patch ? 'max_resubmissions' then n.max_resubmissions := (p_patch->>'max_resubmissions')::int; end if;
  if p_patch ? 'proof_type' then
    if v_has_sub and (p_patch->>'proof_type') <> t.proof_type then raise exception 'proof_type_locked'; end if;
    n.proof_type := p_patch->>'proof_type';
  end if;
  if p_patch ? 'assigned_to' then
    if v_has_sub and (p_patch->>'assigned_to')::uuid <> t.assigned_to then raise exception 'assignee_locked'; end if;
    n.assigned_to := (p_patch->>'assigned_to')::uuid;
  end if;
  if char_length(n.title) not between 1 and 120 then raise exception 'invalid_title'; end if;
  if n.priority not in ('low','medium','high') then raise exception 'invalid_priority'; end if;
  if n.proof_type not in ('PHOTO','VIDEO') then raise exception 'invalid_proof_type'; end if;
  if n.max_resubmissions not between 0 and 5 then raise exception 'invalid_resubmissions'; end if;
  if n.deadline_at <= n.start_at then raise exception 'deadline_before_start'; end if;
  if t.status = 'MISSED' and n.deadline_at <= now() then raise exception 'deadline_in_past'; end if;
  if n.reminder_at is not null and n.reminder_at >= n.deadline_at then raise exception 'invalid_reminder'; end if;

  update public.tasks set title = n.title, description = n.description, instructions = n.instructions,
    start_at = n.start_at, deadline_at = n.deadline_at, reminder_at = n.reminder_at, priority = n.priority,
    proof_type = n.proof_type, max_resubmissions = n.max_resubmissions, assigned_to = n.assigned_to,
    status = case when t.status = 'MISSED' then 'PENDING' else t.status end,
    upcoming_sent_at = null, reminder_sent_at = null, deadline_warn_sent_at = null
  where id = p_task;
  perform public.log_audit(t.room_id, 'task_updated', n.assigned_to, jsonb_build_object('task_id', p_task));
  if n.assigned_to <> t.assigned_to then
    perform public.notify(t.room_id, n.assigned_to, 'task_new', 'New task: ' || n.title, 'A task was assigned to you.', p_task);
  end if;
end $$;

create function public.cancel_task(p_task uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then raise exception 'task_not_found'; end if;
  if not public.has_perm(t.room_id, 'manage_tasks') then raise exception 'forbidden' using errcode = '42501'; end if;
  if t.status not in ('PENDING','REJECTED','MISSED') then raise exception 'task_not_editable'; end if;
  update public.tasks set status = 'CANCELLED' where id = p_task;
  update public.task_submissions set status = 'EXPIRED' where task_id = p_task and status in ('DRAFT','VALIDATED');
  perform public.log_audit(t.room_id, 'task_cancelled', t.assigned_to, jsonb_build_object('task_id', p_task));
end $$;

-- ---------- scheduled processing: missed tasks + reminders ----------
create function public.process_task_events(p_room uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare v_count int := 0; v_n int; v_grace interval := make_interval(secs => (public.cfg('submit_grace_seconds'))::int);
begin
  -- missed
  with m as (
    update public.tasks set status = 'MISSED'
     where (p_room is null or room_id = p_room) and status in ('PENDING','REJECTED') and deadline_at + v_grace < now()
     returning id, room_id, assigned_to, title)
  , e as (update public.task_submissions s set status = 'EXPIRED'
          from m where s.task_id = m.id and s.status in ('DRAFT','VALIDATED') returning s.id)
  , n1 as (insert into public.notifications(room_id, user_id, task_id, type, title, body)
           select m.room_id, m.assigned_to, m.id, 'task_missed', 'Task missed: ' || m.title, 'The deadline passed without an accepted submission.' from m returning 1)
  , n2 as (insert into public.notifications(room_id, user_id, task_id, type, title, body)
           select m.room_id, h.uid, m.id, 'task_missed', 'Task missed: ' || m.title, 'A task was not completed before its deadline.'
           from m cross join lateral public.perm_holders(m.room_id, 'review') as h(uid) where h.uid <> m.assigned_to returning 1)
  select count(*) into v_n from m;
  v_count := v_count + v_n;

  -- upcoming (15 minutes before start)
  with u as (update public.tasks set upcoming_sent_at = now()
     where (p_room is null or room_id = p_room) and status in ('PENDING','REJECTED') and upcoming_sent_at is null
       and start_at - interval '15 minutes' <= now() and start_at > now() returning id, room_id, assigned_to, title, start_at)
  insert into public.notifications(room_id, user_id, task_id, type, title, body)
  select room_id, assigned_to, id, 'task_upcoming', 'Upcoming: ' || title, 'Starts soon.' from u;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  -- reminder
  with r as (update public.tasks set reminder_sent_at = now()
     where (p_room is null or room_id = p_room) and status in ('PENDING','REJECTED') and reminder_at is not null
       and reminder_sent_at is null and reminder_at <= now() and deadline_at > now() returning id, room_id, assigned_to, title)
  insert into public.notifications(room_id, user_id, task_id, type, title, body)
  select room_id, assigned_to, id, 'task_reminder', 'Reminder: ' || title, 'Do not forget this task.' from r;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  -- deadline approaching (10 minutes)
  with d as (update public.tasks set deadline_warn_sent_at = now()
     where (p_room is null or room_id = p_room) and status in ('PENDING','REJECTED') and deadline_warn_sent_at is null
       and start_at <= now() and deadline_at - interval '10 minutes' <= now() and deadline_at > now() returning id, room_id, assigned_to, title)
  insert into public.notifications(room_id, user_id, task_id, type, title, body)
  select room_id, assigned_to, id, 'deadline_approaching', 'Deadline approaching: ' || title, 'Less than 10 minutes left.' from d;
  get diagnostics v_n = row_count; v_count := v_count + v_n;
  return v_count;
end $$;

-- called by members' browsers while the app is open; deterministic and based on server time
create function public.refresh_room(p_room uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not public.is_room_member(p_room) then raise exception 'not_a_member' using errcode = '42501'; end if;
  v := public.process_task_events(p_room);
  update public.location_sessions set ended_at = last_seen_at where room_id = p_room and ended_at is null and last_seen_at < now() - interval '3 minutes';
  return v;
end $$;

create function public.run_scheduled_jobs() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.process_task_events(null);
  update public.location_sessions set ended_at = last_seen_at where ended_at is null and last_seen_at < now() - interval '3 minutes';
  delete from public.location_points where recorded_at < now() - interval '7 days';
  delete from public.notifications where created_at < now() - interval '90 days';
  delete from public.security_events where created_at < now() - interval '30 days';
end $$;

-- ---------- analytics ----------
create function public.room_stats(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not (public.has_perm(p_room, 'manage_tasks') or public.has_perm(p_room, 'review')) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object(
    'members', (select count(*) from public.room_members where room_id = p_room),
    'total', count(*) filter (where status <> 'CANCELLED'),
    'completed', count(*) filter (where status = 'COMPLETED'),
    'pending', count(*) filter (where status in ('PENDING','REJECTED') and deadline_at > now()),
    'missed', count(*) filter (where status = 'MISSED'),
    'submitted', count(*) filter (where status = 'SUBMITTED'),
    'rejected', count(*) filter (where status = 'REJECTED'),
    'completion_pct', case when count(*) filter (where status in ('COMPLETED','MISSED')) = 0 then 0
       else round(100.0 * count(*) filter (where status = 'COMPLETED') / count(*) filter (where status in ('COMPLETED','MISSED'))) end,
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d::date, 'completed', c.done, 'missed', c.miss) order by d)
        from generate_series(current_date - 13, current_date, interval '1 day') d
        left join lateral (select count(*) filter (where status = 'COMPLETED') done, count(*) filter (where status = 'MISSED') miss
             from public.tasks where room_id = p_room and deadline_at::date = d::date) c on true), '[]'::jsonb),
    'by_member', coalesce((select jsonb_agg(x) from (select jsonb_build_object('user_id', t2.assigned_to, 'name', p.display_name,
        'completed', count(*) filter (where t2.status = 'COMPLETED'), 'missed', count(*) filter (where t2.status = 'MISSED'),
        'open', count(*) filter (where t2.status in ('PENDING','REJECTED','SUBMITTED'))) x
        from public.tasks t2 join public.profiles p on p.id = t2.assigned_to
        where t2.room_id = p_room and t2.status <> 'CANCELLED' group by t2.assigned_to, p.display_name) q), '[]'::jsonb))
  into v from public.tasks where room_id = p_room;
  return v;
end $$;
