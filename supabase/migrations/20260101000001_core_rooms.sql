-- =====================================================================
-- 001  Core: profiles, family rooms, members, invites, join requests
-- Roles live in room_members (per room), never on the account.
-- All writes to membership tables go through SECURITY DEFINER RPCs.
-- =====================================================================

-- ---------- tables ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null check (char_length(display_name) between 1 and 60),
  account_type text not null check (account_type in ('parent','child')),
  created_at timestamptz not null default now()
);

create table public.family_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  timezone text not null default 'Asia/Kolkata',
  location_enabled boolean not null default true,
  proof_retention_days int check (proof_retention_days is null or proof_retention_days between 7 and 3650),
  created_at timestamptz not null default now()
);
create index family_rooms_owner_idx on public.family_rooms(owner_id);

create table public.room_members (
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner','parent','child')),
  relationship_label text check (relationship_label in ('Father','Mother','Brother','Sister','Guardian','Other')),
  can_manage_members boolean not null default false,
  can_approve_joins boolean not null default false,
  can_manage_tasks boolean not null default false,
  can_review_submissions boolean not null default false,
  can_view_location boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  constraint child_has_no_parent_perms check (
    role <> 'child' or not (can_manage_members or can_approve_joins or can_manage_tasks
                            or can_review_submissions or can_view_location))
);
create unique index one_owner_per_room on public.room_members(room_id) where role = 'owner';
create index room_members_user_idx on public.room_members(user_id);

create table public.room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJKMNP-Z2-9]{10}$'),
  is_active boolean not null default true,
  expires_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index room_invites_room_idx on public.room_invites(room_id);

create table public.join_requests (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index one_pending_per_user_room on public.join_requests(room_id, user_id) where status = 'pending';
create index join_requests_room_idx on public.join_requests(room_id, status);
create index join_requests_user_idx on public.join_requests(user_id);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.family_rooms(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_user uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_room_idx on public.audit_logs(room_id, created_at desc);

create table public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index security_events_user_idx on public.security_events(user_id, event_type, created_at desc);

-- server-only tunables (no client access at all)
create table public.app_config (key text primary key, value jsonb not null);
insert into public.app_config(key, value) values
  ('max_members_per_room', '25'),
  ('max_pending_requests_per_room', '20'),
  ('max_rooms_per_owner', '5'),
  ('max_active_tasks_per_room', '500'),
  ('storage_cap_bytes', '900000000'),
  ('require_edge_validation', 'true'),
  ('submit_grace_seconds', '120');

create function public.cfg(p_key text) returns jsonb language sql stable security definer
set search_path = public as $$ select value from public.app_config where key = p_key $$;

-- ---------- new-user trigger ----------
create function public.handle_new_user() returns trigger language plpgsql security definer
set search_path = public as $$
declare v_name text; v_type text;
begin
  v_name := left(btrim(coalesce(new.raw_user_meta_data->>'display_name', split_part(coalesce(new.email,'user'),'@',1))), 60);
  if v_name = '' then v_name := 'User'; end if;
  v_type := case when new.raw_user_meta_data->>'account_type' = 'parent' then 'parent' else 'child' end;
  insert into public.profiles(id, email, display_name, account_type)
  values (new.id, lower(coalesce(new.email,'')), v_name, v_type);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RLS helper functions (definer => no policy recursion) ----------
create function public.is_room_member(r uuid) returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from public.room_members where room_id = r and user_id = auth.uid()) $$;

create function public.room_role(r uuid) returns text language sql stable security definer
set search_path = public as $$
  select role from public.room_members where room_id = r and user_id = auth.uid() $$;

create function public.has_perm(r uuid, perm text) returns boolean language sql stable security definer
set search_path = public as $$
  select coalesce((
    select m.role = 'owner' or case perm
      when 'manage_members' then m.can_manage_members
      when 'approve_joins'  then m.can_approve_joins
      when 'manage_tasks'   then m.can_manage_tasks
      when 'review'         then m.can_review_submissions
      when 'view_location'  then m.can_view_location
      else false end
    from public.room_members m where m.room_id = r and m.user_id = auth.uid()), false) $$;

create function public.shares_room_as_parent(target uuid) returns boolean language sql stable security definer
set search_path = public as $$
  select exists (
    select 1 from public.room_members me join public.room_members them on them.room_id = me.room_id
    where me.user_id = auth.uid() and me.role in ('owner','parent') and them.user_id = target) $$;

create function public.can_see_requester(target uuid) returns boolean language sql stable security definer
set search_path = public as $$
  select exists (select 1 from public.join_requests jr
    where jr.user_id = target and jr.status = 'pending' and public.has_perm(jr.room_id, 'approve_joins')) $$;

-- internal helpers (not executable by clients; see grants migration)
create function public.log_audit(p_room uuid, p_action text, p_target uuid, p_details jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs(room_id, actor_id, action, target_user, details)
  values (p_room, auth.uid(), p_action, p_target, coalesce(p_details,'{}')) $$;

create function public.perm_holders(p_room uuid, p_perm text) returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.user_id from public.room_members m where m.room_id = p_room and (m.role = 'owner' or case p_perm
    when 'manage_members' then m.can_manage_members when 'approve_joins' then m.can_approve_joins
    when 'manage_tasks' then m.can_manage_tasks when 'review' then m.can_review_submissions
    when 'view_location' then m.can_view_location else false end) $$;

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.family_rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_invites enable row level security;
alter table public.join_requests enable row level security;
alter table public.audit_logs enable row level security;
alter table public.security_events enable row level security;
alter table public.app_config enable row level security;

create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid() or public.shares_room_as_parent(id) or public.can_see_requester(id));
create policy rooms_select on public.family_rooms for select to authenticated using (public.is_room_member(id));
create policy members_select on public.room_members for select to authenticated using (
  user_id = auth.uid() or public.room_role(room_id) in ('owner','parent'));
create policy invites_select on public.room_invites for select to authenticated using (public.has_perm(room_id, 'approve_joins'));
create policy jr_select on public.join_requests for select to authenticated using (
  user_id = auth.uid() or public.has_perm(room_id, 'approve_joins'));
create policy audit_select on public.audit_logs for select to authenticated using (
  room_id is not null and public.has_perm(room_id, 'manage_members'));
-- security_events and app_config: RLS enabled, no policies => unreadable by clients.

-- ---------- last-owner protection ----------
create function public.protect_owner() returns trigger language plpgsql as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
     and coalesce(current_setting('app.allow_owner_change', true), '') <> 'on'
     and exists (select 1 from public.family_rooms r where r.id = old.room_id) then
    raise exception 'owner_protected' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger room_members_protect_owner before update or delete on public.room_members
  for each row execute function public.protect_owner();

-- ---------- invite code generator (rejection sampling, 31-symbol alphabet) ----------
create function public.gen_invite_code() returns text language plpgsql volatile as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  res text := ''; b bytea; i int;
begin
  while length(res) < 10 loop
    b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    for i in 0..15 loop
      continue when i in (6, 8);               -- skip uuid version/variant bytes
      if get_byte(b, i) < 248 and length(res) < 10 then
        res := res || substr(alphabet, (get_byte(b, i) % 31) + 1, 1);
      end if;
    end loop;
  end loop;
  return res;
end $$;

create function public.normalize_code(p text) returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p,''), '[^A-Za-z0-9]', '', 'g')) $$;

-- ---------- RPCs ----------
create function public.update_profile(p_display_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  p_display_name := btrim(coalesce(p_display_name,''));
  if char_length(p_display_name) not between 1 and 60 then raise exception 'invalid_name'; end if;
  update public.profiles set display_name = p_display_name where id = auth.uid();
end $$;

create function public.create_room(p_name text, p_timezone text default 'Asia/Kolkata') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_room uuid; v_code text; v_type text; v_count int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select account_type into v_type from public.profiles where id = v_uid;
  if v_type is distinct from 'parent' then raise exception 'parent_account_required' using errcode = '42501'; end if;
  p_name := btrim(coalesce(p_name,''));
  if char_length(p_name) not between 1 and 80 then raise exception 'invalid_room_name'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_timezone) then raise exception 'invalid_timezone'; end if;
  select count(*) into v_count from public.family_rooms where owner_id = v_uid;
  if v_count >= (public.cfg('max_rooms_per_owner'))::int then raise exception 'room_limit_reached'; end if;

  insert into public.family_rooms(name, owner_id, timezone) values (p_name, v_uid, p_timezone) returning id into v_room;
  insert into public.room_members(room_id, user_id, role, can_manage_members, can_approve_joins, can_manage_tasks, can_review_submissions, can_view_location)
  values (v_room, v_uid, 'owner', true, true, true, true, true);
  loop
    v_code := public.gen_invite_code();
    begin
      insert into public.room_invites(room_id, code, created_by) values (v_room, v_code, v_uid);
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  perform public.log_audit(v_room, 'room_created', v_uid, jsonb_build_object('name', p_name));
  return jsonb_build_object('room_id', v_room, 'code', v_code);
end $$;

create function public.update_room(p_room uuid, p_name text default null, p_timezone text default null,
  p_location_enabled boolean default null, p_retention_days int default null, p_clear_retention boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.room_role(p_room) is distinct from 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_name is not null and char_length(btrim(p_name)) not between 1 and 80 then raise exception 'invalid_room_name'; end if;
  if p_timezone is not null and not exists (select 1 from pg_timezone_names where name = p_timezone) then raise exception 'invalid_timezone'; end if;
  if p_retention_days is not null and p_retention_days not between 7 and 3650 then raise exception 'invalid_retention'; end if;
  update public.family_rooms set
    name = coalesce(btrim(p_name), name),
    timezone = coalesce(p_timezone, timezone),
    location_enabled = coalesce(p_location_enabled, location_enabled),
    proof_retention_days = case when p_clear_retention then null else coalesce(p_retention_days, proof_retention_days) end
  where id = p_room;
  perform public.log_audit(p_room, 'room_updated', null,
    jsonb_build_object('name', p_name, 'timezone', p_timezone, 'location_enabled', p_location_enabled, 'retention_days', p_retention_days));
end $$;

-- Returns jsonb instead of raising so that failed attempts are persisted in security_events.
create function public.request_join(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_code text := public.normalize_code(p_code); v_inv public.room_invites;
  v_room public.family_rooms; v_fails int; v_id uuid; v_pending int; v_members int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select count(*) into v_fails from public.security_events
   where user_id = v_uid and event_type = 'invite_fail' and created_at > now() - interval '1 hour';
  if v_fails >= 5 then
    insert into public.security_events(user_id, event_type, details) values (v_uid, 'invite_throttled', '{}');
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select * into v_inv from public.room_invites where code = v_code and is_active and (expires_at is null or expires_at > now());
  if not found then
    insert into public.security_events(user_id, event_type, details) values (v_uid, 'invite_fail', '{}');
    return jsonb_build_object('ok', false, 'error', 'invalid_or_expired');
  end if;
  select * into v_room from public.family_rooms where id = v_inv.room_id;

  if exists (select 1 from public.room_members where room_id = v_room.id and user_id = v_uid) then
    return jsonb_build_object('ok', false, 'error', 'already_member');
  end if;
  if exists (select 1 from public.join_requests where room_id = v_room.id and user_id = v_uid and status = 'pending') then
    return jsonb_build_object('ok', false, 'error', 'already_pending');
  end if;
  if exists (select 1 from public.join_requests where room_id = v_room.id and user_id = v_uid and status = 'rejected'
             and decided_at > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'error', 'cooldown');
  end if;
  select count(*) into v_pending from public.join_requests where room_id = v_room.id and status = 'pending';
  if v_pending >= (public.cfg('max_pending_requests_per_room'))::int then
    return jsonb_build_object('ok', false, 'error', 'too_many_pending');
  end if;
  select count(*) into v_members from public.room_members where room_id = v_room.id;
  if v_members >= (public.cfg('max_members_per_room'))::int then
    return jsonb_build_object('ok', false, 'error', 'room_full');
  end if;

  insert into public.join_requests(room_id, user_id) values (v_room.id, v_uid) returning id into v_id;
  insert into public.audit_logs(room_id, actor_id, action, target_user) values (v_room.id, v_uid, 'join_requested', v_uid);
  return jsonb_build_object('ok', true, 'request_id', v_id, 'room_name', v_room.name);
end $$;

create function public.cancel_join_request(p_request_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.join_requests set status = 'cancelled', decided_at = now()
   where id = p_request_id and user_id = auth.uid() and status = 'pending';
  if not found then raise exception 'request_not_found'; end if;
end $$;

create function public.approve_join_request(p_request_id uuid, p_role text default 'child',
  p_perms jsonb default '{}'::jsonb, p_label text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_req public.join_requests; v_caller text; v_members int; v_is_parent boolean;
  v_perm boolean := false;
begin
  select * into v_req from public.join_requests where id = p_request_id for update;
  if not found or v_req.status <> 'pending' then raise exception 'request_not_pending'; end if;
  if not public.has_perm(v_req.room_id, 'approve_joins') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role not in ('child','parent') then raise exception 'invalid_role'; end if;
  v_caller := public.room_role(v_req.room_id);
  if p_role = 'parent' and v_caller <> 'owner' then raise exception 'only_owner_can_grant_parent' using errcode = '42501'; end if;
  if p_role = 'parent' and (select account_type from public.profiles where id = v_req.user_id) <> 'parent' then
    raise exception 'account_type_mismatch' using errcode = '42501';
  end if;
  if p_label is not null and p_label not in ('Father','Mother','Brother','Sister','Guardian','Other') then raise exception 'invalid_label'; end if;
  select count(*) into v_members from public.room_members where room_id = v_req.room_id;
  if v_members >= (public.cfg('max_members_per_room'))::int then raise exception 'room_full'; end if;

  insert into public.room_members(room_id, user_id, role, relationship_label,
    can_manage_members, can_approve_joins, can_manage_tasks, can_review_submissions, can_view_location)
  values (v_req.room_id, v_req.user_id, p_role, p_label,
    p_role = 'parent' and coalesce((p_perms->>'can_manage_members')::boolean, false),
    p_role = 'parent' and coalesce((p_perms->>'can_approve_joins')::boolean, false),
    p_role = 'parent' and coalesce((p_perms->>'can_manage_tasks')::boolean, false),
    p_role = 'parent' and coalesce((p_perms->>'can_review_submissions')::boolean, false),
    p_role = 'parent' and coalesce((p_perms->>'can_view_location')::boolean, false));
  update public.join_requests set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = p_request_id;
  perform public.log_audit(v_req.room_id, 'join_approved', v_req.user_id, jsonb_build_object('role', p_role));
  insert into public.notifications(room_id, user_id, type, title, body)
  values (v_req.room_id, v_req.user_id, 'join_approved', 'Join request approved', 'You are now a member of the room.');
end $$;

create function public.reject_join_request(p_request_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_req public.join_requests;
begin
  select * into v_req from public.join_requests where id = p_request_id for update;
  if not found or v_req.status <> 'pending' then raise exception 'request_not_pending'; end if;
  if not public.has_perm(v_req.room_id, 'approve_joins') then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.join_requests set status = 'rejected', decided_by = auth.uid(), decided_at = now() where id = p_request_id;
  perform public.log_audit(v_req.room_id, 'join_rejected', v_req.user_id, '{}');
end $$;

create function public.rotate_invite(p_room uuid, p_expires_in_days int default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if public.room_role(p_room) is distinct from 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_expires_in_days is not null and p_expires_in_days not between 1 and 365 then raise exception 'invalid_expiry'; end if;
  update public.room_invites set is_active = false where room_id = p_room and is_active;
  loop
    v_code := public.gen_invite_code();
    begin
      insert into public.room_invites(room_id, code, created_by, expires_at)
      values (p_room, v_code, auth.uid(), case when p_expires_in_days is null then null else now() + make_interval(days => p_expires_in_days) end);
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  perform public.log_audit(p_room, 'invite_rotated', null, '{}');
  return v_code;
end $$;

create function public.set_invite_active(p_room uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.room_role(p_room) is distinct from 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.room_invites set is_active = p_active
   where id = (select id from public.room_invites where room_id = p_room order by created_at desc limit 1);
  perform public.log_audit(p_room, case when p_active then 'invite_enabled' else 'invite_disabled' end, null, '{}');
end $$;

create function public.update_member(p_room uuid, p_user uuid, p_role text default null,
  p_perms jsonb default null, p_label text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_m public.room_members; v_new_role text;
begin
  if public.room_role(p_room) is distinct from 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_m from public.room_members where room_id = p_room and user_id = p_user for update;
  if not found then raise exception 'member_not_found'; end if;
  if v_m.role = 'owner' then raise exception 'owner_protected'; end if;
  v_new_role := coalesce(p_role, v_m.role);
  if v_new_role not in ('parent','child') then raise exception 'invalid_role'; end if;
  if v_new_role = 'parent' and (select account_type from public.profiles where id = p_user) <> 'parent' then
    raise exception 'account_type_mismatch' using errcode = '42501';
  end if;
  if p_label is not null and p_label not in ('Father','Mother','Brother','Sister','Guardian','Other') then raise exception 'invalid_label'; end if;
  update public.room_members set
    role = v_new_role,
    relationship_label = coalesce(p_label, relationship_label),
    can_manage_members     = v_new_role = 'parent' and coalesce((p_perms->>'can_manage_members')::boolean,     case when v_m.role='parent' then can_manage_members else false end),
    can_approve_joins      = v_new_role = 'parent' and coalesce((p_perms->>'can_approve_joins')::boolean,      case when v_m.role='parent' then can_approve_joins else false end),
    can_manage_tasks       = v_new_role = 'parent' and coalesce((p_perms->>'can_manage_tasks')::boolean,       case when v_m.role='parent' then can_manage_tasks else false end),
    can_review_submissions = v_new_role = 'parent' and coalesce((p_perms->>'can_review_submissions')::boolean, case when v_m.role='parent' then can_review_submissions else false end),
    can_view_location      = v_new_role = 'parent' and coalesce((p_perms->>'can_view_location')::boolean,      case when v_m.role='parent' then can_view_location else false end)
  where room_id = p_room and user_id = p_user;
  perform public.log_audit(p_room, 'member_updated', p_user, jsonb_build_object('role', v_new_role, 'perms', p_perms));
  insert into public.notifications(room_id, user_id, type, title, body)
  values (p_room, p_user, 'role_changed', 'Your room permissions changed', 'The room owner updated your role or permissions.');
end $$;

create function public.remove_member(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_target public.room_members; v_caller text;
begin
  if not public.has_perm(p_room, 'manage_members') then raise exception 'forbidden' using errcode = '42501'; end if;
  v_caller := public.room_role(p_room);
  select * into v_target from public.room_members where room_id = p_room and user_id = p_user for update;
  if not found then raise exception 'member_not_found'; end if;
  if v_target.role = 'owner' or p_user = auth.uid() then raise exception 'cannot_remove_this_member' using errcode = '42501'; end if;
  if v_target.role = 'parent' and v_caller <> 'owner' then raise exception 'only_owner_can_remove_parent' using errcode = '42501'; end if;
  -- keep history, close open work
  update public.tasks set status = 'CANCELLED' where room_id = p_room and assigned_to = p_user and status in ('PENDING','REJECTED','MISSED');
  update public.task_submissions set status = 'EXPIRED' where room_id = p_room and member_id = p_user and status in ('DRAFT','VALIDATED');
  update public.location_sessions set ended_at = now() where room_id = p_room and user_id = p_user and ended_at is null;
  delete from public.room_members where room_id = p_room and user_id = p_user;
  perform public.log_audit(p_room, 'member_removed', p_user, '{}');
  insert into public.notifications(room_id, user_id, type, title, body)
  values (null, p_user, 'member_removed', 'Removed from a room', 'You were removed from a family room.');
end $$;

create function public.leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text := public.room_role(p_room);
begin
  if v_role is null then raise exception 'member_not_found'; end if;
  if v_role = 'owner' then raise exception 'owner_protected'; end if;
  update public.tasks set status = 'CANCELLED' where room_id = p_room and assigned_to = auth.uid() and status in ('PENDING','REJECTED','MISSED');
  update public.task_submissions set status = 'EXPIRED' where room_id = p_room and member_id = auth.uid() and status in ('DRAFT','VALIDATED');
  update public.location_sessions set ended_at = now() where room_id = p_room and user_id = auth.uid() and ended_at is null;
  delete from public.room_members where room_id = p_room and user_id = auth.uid();
  perform public.log_audit(p_room, 'member_left', auth.uid(), '{}');
end $$;

create function public.transfer_ownership(p_room uuid, p_new_owner uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.room_role(p_room) is distinct from 'owner' then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_new_owner = auth.uid() then raise exception 'already_owner'; end if;
  if not exists (select 1 from public.room_members where room_id = p_room and user_id = p_new_owner) then raise exception 'member_not_found'; end if;
  if (select account_type from public.profiles where id = p_new_owner) <> 'parent' then raise exception 'account_type_mismatch' using errcode = '42501'; end if;
  perform set_config('app.allow_owner_change', 'on', true);
  update public.room_members set role = 'parent' where room_id = p_room and user_id = auth.uid();
  update public.room_members set role = 'owner', can_manage_members = true, can_approve_joins = true, can_manage_tasks = true,
         can_review_submissions = true, can_view_location = true where room_id = p_room and user_id = p_new_owner;
  update public.family_rooms set owner_id = p_new_owner where id = p_room;
  perform set_config('app.allow_owner_change', 'off', true);
  perform public.log_audit(p_room, 'ownership_transferred', p_new_owner, '{}');
end $$;

create function public.room_directory(p_room uuid) returns table (
  user_id uuid, display_name text, role text, relationship_label text, joined_at timestamptz,
  can_manage_members boolean, can_approve_joins boolean, can_manage_tasks boolean,
  can_review_submissions boolean, can_view_location boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.room_role(p_room);
begin
  if v_role is null then raise exception 'not_a_member' using errcode = '42501'; end if;
  if v_role in ('owner','parent') then
    return query select m.user_id, p.display_name, m.role, m.relationship_label, m.joined_at,
      m.can_manage_members, m.can_approve_joins, m.can_manage_tasks, m.can_review_submissions, m.can_view_location
      from public.room_members m join public.profiles p on p.id = m.user_id
      where m.room_id = p_room order by (m.role = 'owner') desc, (m.role = 'parent') desc, p.display_name;
  else  -- children only see parents and themselves, without permission flags
    return query select m.user_id, p.display_name, m.role, m.relationship_label, m.joined_at,
      false, false, false, false, false
      from public.room_members m join public.profiles p on p.id = m.user_id
      where m.room_id = p_room and (m.role in ('owner','parent') or m.user_id = auth.uid())
      order by (m.role = 'owner') desc, p.display_name;
  end if;
end $$;

create function public.list_join_requests(p_room uuid) returns table (
  id uuid, user_id uuid, display_name text, email text, account_type text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm(p_room, 'approve_joins') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select j.id, j.user_id, p.display_name, p.email, p.account_type, j.created_at
    from public.join_requests j join public.profiles p on p.id = j.user_id
    where j.room_id = p_room and j.status = 'pending' order by j.created_at;
end $$;

create function public.my_join_requests() returns table (
  id uuid, room_id uuid, room_name text, status text, created_at timestamptz, decided_at timestamptz)
language sql stable security definer set search_path = public as $$
  select j.id, j.room_id, r.name, j.status, j.created_at, j.decided_at
  from public.join_requests j join public.family_rooms r on r.id = j.room_id
  where j.user_id = auth.uid() and j.created_at > now() - interval '30 days'
  order by j.created_at desc $$;
