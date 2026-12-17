-- =====================================================================
-- 004  Location sharing: consent-based, active-use only, children only
-- =====================================================================
create table public.location_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  consent_at timestamptz not null default now(),
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index one_open_location_session on public.location_sessions(room_id, user_id) where ended_at is null;
create index location_sessions_room_idx on public.location_sessions(room_id);

create table public.location_points (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.location_sessions(id) on delete cascade,
  room_id uuid not null references public.family_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy_m real check (accuracy_m is null or accuracy_m between 0 and 100000),
  recorded_at timestamptz not null default now()
);
create index location_points_user_idx on public.location_points(room_id, user_id, recorded_at desc);

alter table public.location_sessions enable row level security;
alter table public.location_points enable row level security;
create policy ls_select on public.location_sessions for select to authenticated using (user_id = auth.uid() and public.is_room_member(room_id));
create policy lp_select on public.location_points for select to authenticated using (user_id = auth.uid() and public.is_room_member(room_id));

create function public.start_location_session(p_room uuid, p_consent boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_consent is not true then raise exception 'consent_required'; end if;
  if public.room_role(p_room) is distinct from 'child' then raise exception 'children_only' using errcode = '42501'; end if;
  if not (select location_enabled from public.family_rooms where id = p_room) then raise exception 'location_disabled'; end if;
  update public.location_sessions set ended_at = now() where room_id = p_room and user_id = auth.uid() and ended_at is null;
  insert into public.location_sessions(room_id, user_id) values (p_room, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.push_location(p_session uuid, p_lat double precision, p_lng double precision, p_accuracy real default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare s public.location_sessions; v_last timestamptz;
begin
  select * into s from public.location_sessions where id = p_session and user_id = auth.uid() for update;
  if not found or s.ended_at is not null then raise exception 'session_closed'; end if;
  if not public.is_room_member(s.room_id) then raise exception 'session_closed'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'invalid_coordinates'; end if;
  select max(recorded_at) into v_last from public.location_points where session_id = p_session;
  if v_last is not null and v_last > now() - interval '4 seconds' then return false; end if;   -- throttle
  insert into public.location_points(session_id, room_id, user_id, lat, lng, accuracy_m) values (p_session, s.room_id, s.user_id, p_lat, p_lng, p_accuracy);
  update public.location_sessions set last_seen_at = now() where id = p_session;
  return true;
end $$;

create function public.end_location_session(p_session uuid) returns void
language sql security definer set search_path = public as $$
  update public.location_sessions set ended_at = now() where id = p_session and user_id = auth.uid() and ended_at is null $$;

create function public.report_location_issue(p_room uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if public.room_role(p_room) is distinct from 'child' then return; end if;
  if exists (select 1 from public.notifications n where n.room_id = p_room and n.type = 'location_unavailable'
             and n.subject_id = auth.uid() and n.created_at > now() - interval '10 minutes') then return; end if;
  select display_name into v_name from public.profiles where id = auth.uid();
  insert into public.notifications(room_id, user_id, type, title, body, subject_id)
    select p_room, h.uid, 'location_unavailable', 'Location unavailable: ' || v_name,
           left(coalesce(p_reason,'unavailable'),80), auth.uid()
    from public.perm_holders(p_room, 'view_location') as h(uid);
end $$;

create function public.room_locations(p_room uuid) returns table (
  user_id uuid, display_name text, lat double precision, lng double precision, accuracy_m real,
  recorded_at timestamptz, is_live boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm(p_room, 'view_location') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not (select r.location_enabled from public.family_rooms r where r.id = p_room) then return; end if;
  return query
    select m.user_id, p.display_name, lp.lat, lp.lng, lp.accuracy_m, lp.recorded_at,
      coalesce(ls.ended_at is null and ls.last_seen_at > now() - interval '90 seconds', false)
    from public.room_members m
    join public.profiles p on p.id = m.user_id
    left join lateral (select x.lat, x.lng, x.accuracy_m, x.recorded_at from public.location_points x
        where x.room_id = p_room and x.user_id = m.user_id order by x.recorded_at desc limit 1) lp on true
    left join lateral (select y.ended_at, y.last_seen_at from public.location_sessions y
        where y.room_id = p_room and y.user_id = m.user_id order by y.started_at desc limit 1) ls on true
    where m.room_id = p_room and m.role = 'child' order by p.display_name;
end $$;

create function public.member_location_trail(p_room uuid, p_user uuid, p_minutes int default 120)
returns table (lat double precision, lng double precision, recorded_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm(p_room, 'view_location') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.room_members m where m.room_id = p_room and m.user_id = p_user and m.role = 'child') then
    raise exception 'member_not_found'; end if;
  return query select x.lat, x.lng, x.recorded_at from public.location_points x
    where x.room_id = p_room and x.user_id = p_user and x.recorded_at > now() - make_interval(mins => least(greatest(p_minutes, 1), 1440))
    order by x.recorded_at desc limit 200;
end $$;
