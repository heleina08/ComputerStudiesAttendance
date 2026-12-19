-- ====================================================================
--  QR Attendance System  -  Supabase schema
--
--  How to use: Supabase Dashboard > SQL Editor > New query >
--              paste this whole file > Run.   (Safe to re-run.)
-- ====================================================================

create extension if not exists pgcrypto;

-- --------------------------------------------------------------------
-- 1. TABLES
-- --------------------------------------------------------------------

-- Staff accounts that are allowed to scan / view / export.
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- One-row settings table. Controls how the AM / PM time stamp is decided.
--   mode     : 'auto'  -> AM before `cutoff`, PM from `cutoff` onward
--              'AM'    -> every scan is stamped AM (manual override)
--              'PM'    -> every scan is stamped PM (manual override)
--   cutoff   : time of day when auto mode switches from AM to PM
--   timezone : IANA time zone used for the stamp (e.g. Asia/Manila)
create table if not exists public.settings (
  id         int primary key default 1 check (id = 1),
  mode       text not null default 'auto' check (mode in ('auto', 'AM', 'PM')),
  cutoff     time not null default '12:00',
  timezone   text not null default 'Asia/Manila',
  event_name text not null default 'Attendance',
  updated_at timestamptz not null default now()
);

create table if not exists public.students (
  id         uuid primary key default gen_random_uuid(),
  student_id text not null,
  full_name  text not null,
  course     text not null,
  year_level text not null,
  qr_token   uuid not null unique default gen_random_uuid(),  -- value encoded in the QR
  created_at timestamptz not null default now()
);
-- section letter (A, B, C ...) chosen at sign-up; null for students registered before sections existed
alter table public.students add column if not exists section text;
-- student IDs are unique regardless of upper/lower case
create unique index if not exists students_student_id_key
  on public.students (lower(student_id));

-- How many sections each year level has (1 = A only, 8 = A to H, 26 = A to Z).
-- Admins change these numbers; the sign-up form reads them.
create table if not exists public.year_sections (
  year_level    text primary key,
  section_count int  not null default 8 check (section_count between 1 and 26),
  sort_order    int  not null default 0
);
insert into public.year_sections (year_level, section_count, sort_order) values
  ('1st Year', 8, 1), ('2nd Year', 8, 2), ('3rd Year', 8, 3), ('4th Year', 8, 4)
on conflict (year_level) do nothing;

create table if not exists public.attendance (
  id           bigint generated always as identity primary key,
  student_uuid uuid not null references public.students(id) on delete cascade,
  scanned_at   timestamptz not null default now(),
  scan_date    date not null,      -- local date  (in settings.timezone)
  scan_time    time not null,      -- local time  (in settings.timezone)
  period       text not null check (period in ('AM', 'PM')),
  -- a student can only be logged once per day per AM/PM session
  unique (student_uuid, scan_date, period)
);
create index if not exists attendance_scan_date_idx on public.attendance (scan_date);

-- --------------------------------------------------------------------
-- 2. HELPERS
-- --------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Normalised forms used to catch the "same student registered twice" cases that a
-- plain unique index misses:  "2026-00123" / "2026 00123" / "2026-00123 "  and
-- "Juan  Dela Cruz" / "juan dela cruz."
create or replace function public.norm_sid(p text)
returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

create or replace function public.norm_name(p text)
returns text language sql immutable as $$
  select lower(regexp_replace(coalesce(p, ''), '[\s.,]+', '', 'g'));
$$;

-- Hard guarantee (race-proof): one row per normalised student ID.
-- If old data already contains look-alike IDs the index cannot be built; the
-- register_student() check below still blocks new look-alikes, and you get a notice.
do $$
begin
  create unique index if not exists students_student_id_norm_key
    on public.students (public.norm_sid(student_id));
exception when others then
  raise notice 'Could not build students_student_id_norm_key (existing look-alike student IDs?): %', sqlerrm;
end $$;

-- Validate the time zone and keep updated_at fresh.
create or replace function public.settings_before_write()
returns trigger
language plpgsql
as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_settings_write on public.settings;
create trigger trg_settings_write
  before insert or update on public.settings
  for each row execute function public.settings_before_write();

insert into public.settings (id) values (1) on conflict (id) do nothing;

-- --------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY
--    The browser only ever holds the public "anon" key, so these rules are
--    what actually protect the data.
--      * visitors (anon)  -> can only call register_student()
--      * admins           -> can read / manage everything
-- --------------------------------------------------------------------

alter table public.admins     enable row level security;   -- no policies = API cannot touch it
alter table public.settings   enable row level security;
alter table public.students   enable row level security;
alter table public.attendance enable row level security;
alter table public.year_sections enable row level security;

drop policy if exists "settings: admin read"   on public.settings;
drop policy if exists "settings: admin update" on public.settings;
create policy "settings: admin read"   on public.settings for select to authenticated using (public.is_admin());
create policy "settings: admin update" on public.settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- anyone may read the section counts (the sign-up form needs them); only admins may change them
drop policy if exists "year_sections: public read"   on public.year_sections;
drop policy if exists "year_sections: admin update"  on public.year_sections;
create policy "year_sections: public read"  on public.year_sections for select to anon, authenticated using (true);
create policy "year_sections: admin update" on public.year_sections for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select on public.year_sections to anon, authenticated;
grant update (section_count) on public.year_sections to authenticated;

drop policy if exists "students: admin read"   on public.students;
drop policy if exists "students: admin delete" on public.students;
create policy "students: admin read"   on public.students for select to authenticated using (public.is_admin());
create policy "students: admin delete" on public.students for delete to authenticated using (public.is_admin());

drop policy if exists "attendance: admin read"   on public.attendance;
drop policy if exists "attendance: admin delete" on public.attendance;
create policy "attendance: admin read"   on public.attendance for select to authenticated using (public.is_admin());
create policy "attendance: admin delete" on public.attendance for delete to authenticated using (public.is_admin());

-- --------------------------------------------------------------------
-- 4. FUNCTIONS CALLED FROM THE BROWSER
-- --------------------------------------------------------------------

-- 4a. Public sign-up. Returns the secret that goes inside the student's QR.
drop function if exists public.register_student(text, text, text, text);
create or replace function public.register_student(
  p_full_name  text,
  p_course     text,
  p_year       text,
  p_student_id text,
  p_section    text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name   text := regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_course text := trim(coalesce(p_course, ''));
  v_year   text := trim(coalesce(p_year, ''));
  v_sid    text := trim(coalesce(p_student_id, ''));
  v_sec    text := upper(trim(coalesce(p_section, '')));
  v_count  int;
  v_token  uuid;
begin
  if char_length(v_name) not between 2 and 100 then
    return json_build_object('ok', false, 'error', 'invalid_input', 'message', 'Full name must be 2 to 100 characters.');
  end if;
  if char_length(v_sid) not between 3 and 30 then
    return json_build_object('ok', false, 'error', 'invalid_input', 'message', 'Student ID must be 3 to 30 characters.');
  end if;
  if char_length(v_course) not between 2 and 100 then
    return json_build_object('ok', false, 'error', 'invalid_input', 'message', 'Course must be 2 to 100 characters.');
  end if;
  if char_length(v_year) not between 1 and 20 then
    return json_build_object('ok', false, 'error', 'invalid_input', 'message', 'Please choose a year level.');
  end if;

  select section_count into v_count from public.year_sections where year_level = v_year;
  if v_count is null then
    return json_build_object('ok', false, 'error', 'invalid_input', 'message', 'Please choose a valid year level.');
  end if;
  if v_sec !~ '^[A-Z]$' or ascii(v_sec) - 64 > v_count then
    return json_build_object('ok', false, 'error', 'invalid_input', 'message', 'Please choose a valid section for your year level.');
  end if;

  -- same student ID (ignoring case, spaces, dashes)
  if exists (select 1 from public.students where public.norm_sid(student_id) = public.norm_sid(v_sid)) then
    return json_build_object('ok', false, 'error', 'already_registered', 'reason', 'student_id');
  end if;
  -- same person under a different / mistyped ID: same name in the same course, year and section
  if exists (
    select 1 from public.students
     where public.norm_name(full_name) = public.norm_name(v_name)
       and lower(course) = lower(v_course)
       and year_level = v_year
       and section is not distinct from v_sec
  ) then
    return json_build_object('ok', false, 'error', 'already_registered', 'reason', 'name');
  end if;

  insert into public.students (student_id, full_name, course, year_level, section)
  values (v_sid, v_name, v_course, v_year, v_sec)
  returning qr_token into v_token;

  return json_build_object(
    'ok', true,
    'qr_token', v_token,
    'student_id', v_sid,
    'full_name', v_name,
    'course', v_course,
    'year_level', v_year,
    'section', v_sec
  );
exception
  when unique_violation then
    return json_build_object('ok', false, 'error', 'already_registered', 'reason', 'student_id');
end;
$$;

-- 4b. Internal: stamp one student as present. Not callable from the browser.
create or replace function public.do_record_attendance(p_student uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  s        public.settings%rowtype;
  st       public.students%rowtype;
  v_local  timestamp;
  v_date   date;
  v_time   time;
  v_period text;
  v_id     bigint;
  v_prev   time;
begin
  select * into s  from public.settings where id = 1;
  select * into st from public.students where id = p_student;
  if not found then
    return json_build_object('status', 'invalid');
  end if;

  v_local := now() at time zone s.timezone;
  v_date  := v_local::date;
  v_time  := date_trunc('second', v_local)::time;

  v_period := case s.mode
    when 'AM' then 'AM'
    when 'PM' then 'PM'
    else case when v_time < s.cutoff then 'AM' else 'PM' end
  end;

  insert into public.attendance (student_uuid, scan_date, scan_time, period)
  values (st.id, v_date, v_time, v_period)
  on conflict (student_uuid, scan_date, period) do nothing
  returning id into v_id;

  if v_id is null then
    select scan_time into v_prev
      from public.attendance
     where student_uuid = st.id and scan_date = v_date and period = v_period;

    return json_build_object(
      'status', 'duplicate',
      'student_id', st.student_id, 'full_name', st.full_name,
      'course', st.course, 'year_level', st.year_level, 'section', st.section,
      'period', v_period, 'scan_date', v_date, 'scan_time', v_prev
    );
  end if;

  return json_build_object(
    'status', 'ok',
    'student_id', st.student_id, 'full_name', st.full_name,
    'course', st.course, 'year_level', st.year_level, 'section', st.section,
    'period', v_period, 'scan_date', v_date, 'scan_time', v_time
  );
end;
$$;

-- 4c. Scan a QR (staff only).
create or replace function public.record_attendance(p_token uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    return json_build_object('status', 'unauthorized');
  end if;

  select id into v_id from public.students where qr_token = p_token;
  if v_id is null then
    return json_build_object('status', 'invalid');
  end if;

  return public.do_record_attendance(v_id);
end;
$$;

-- 4d. Fallback when a student forgot / lost the QR: type the student ID (staff only).
create or replace function public.record_attendance_manual(p_student_id text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    return json_build_object('status', 'unauthorized');
  end if;

  select id into v_id
    from public.students
   where lower(student_id) = lower(trim(coalesce(p_student_id, '')));
  if v_id is null then
    return json_build_object('status', 'invalid');
  end if;

  return public.do_record_attendance(v_id);
end;
$$;

-- 4e. Issue a fresh QR secret (e.g. a QR image was shared by mistake). Staff only.
create or replace function public.regenerate_qr(p_student uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token uuid;
begin
  if not public.is_admin() then
    raise exception 'Not authorized';
  end if;

  update public.students
     set qr_token = gen_random_uuid()
   where id = p_student
  returning qr_token into v_token;

  return v_token;
end;
$$;

-- 4f. A student checks their own time in. The QR secret is the key, so a student
--     can only ever see their own records. Read-only, no login needed.
create or replace function public.my_attendance(p_token uuid)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  st   public.students%rowtype;
  s    public.settings%rowtype;
  v_records json;
begin
  select * into st from public.students where qr_token = p_token;
  if not found then
    return json_build_object('status', 'invalid');
  end if;

  select * into s from public.settings where id = 1;

  select coalesce(json_agg(json_build_object(
           'scan_date', a.scan_date, 'scan_time', a.scan_time, 'period', a.period
         ) order by a.scan_date desc, a.scan_time desc), '[]'::json)
    into v_records
    from (
      select scan_date, scan_time, period
        from public.attendance
       where student_uuid = st.id
       order by scan_date desc, scan_time desc
       limit 120
    ) a;

  return json_build_object(
    'status', 'ok',
    'student_id', st.student_id, 'full_name', st.full_name,
    'course', st.course, 'year_level', st.year_level, 'section', st.section,
    'timezone', s.timezone,
    'today', (now() at time zone s.timezone)::date,
    'records', v_records
  );
end;
$$;

-- --------------------------------------------------------------------
-- 5. WHO MAY CALL WHAT
-- --------------------------------------------------------------------
revoke all on function public.do_record_attendance(uuid)      from public, anon, authenticated;

revoke all on function public.register_student(text, text, text, text, text) from public;
grant execute on function public.register_student(text, text, text, text, text) to anon, authenticated;

revoke all on function public.record_attendance(uuid)         from public, anon;
revoke all on function public.record_attendance_manual(text)  from public, anon;
revoke all on function public.regenerate_qr(uuid)             from public, anon;
revoke all on function public.my_attendance(uuid)             from public;
grant execute on function public.my_attendance(uuid)            to anon, authenticated;

revoke all on function public.is_admin()                      from public, anon;

grant execute on function public.record_attendance(uuid)        to authenticated;
grant execute on function public.record_attendance_manual(text) to authenticated;
grant execute on function public.regenerate_qr(uuid)            to authenticated;
grant execute on function public.is_admin()                     to authenticated;

-- --------------------------------------------------------------------
-- 6. MAKE YOURSELF AN ADMIN  (run AFTER creating your user)
--    Dashboard > Authentication > Users > Add user (tick "Auto Confirm User"),
--    then run the line below with that same email:
-- --------------------------------------------------------------------
-- insert into public.admins (user_id)
-- select id from auth.users where email = 'you@school.edu'
-- on conflict do nothing;
