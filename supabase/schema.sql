-- TOKLAK CBT: run this whole file once in Supabase > SQL Editor > New query > Run.
-- It is safe to run again later: nothing is deleted, missing pieces are just added.
--
-- Money model: ONE payment of N5,000 activates a student for life (profiles.is_activated = true).
-- Activation happens through Paystack (payments table) or through an activation key (activation_keys table).

-- ------------------------------------------------------------------ tables
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  welcomed boolean not null default false,
  is_activated boolean not null default false,   -- true forever once paid or a key is used
  activated_at timestamptz
);
-- (if you ran an older version of this file, these two lines add the new columns)
alter table public.profiles add column if not exists is_activated boolean not null default false;
alter table public.profiles add column if not exists activated_at timestamptz;
create index if not exists profiles_email_idx on public.profiles (lower(email));

create table if not exists public.payments (            -- Paystack payments
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reference text not null unique,
  amount_kobo integer not null,
  fees_kobo integer,
  currency text not null default 'NGN',
  paid_at timestamptz not null default now(),
  device_id text,
  raw jsonb
);
alter table public.payments add column if not exists device_id text;
create index if not exists payments_paid_at_idx on public.payments (paid_at desc);

create table if not exists public.activations (         -- every time a student got activated, and on which device
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  method text not null,                                 -- 'paystack' or 'key'
  reference text,                                       -- Paystack reference or the key code
  device_id text,
  activated_at timestamptz not null default now()
);
create index if not exists activations_at_idx on public.activations (activated_at desc);

create table if not exists public.activation_keys (      -- codes you hand out for bank-transfer / agent sales
  code text primary key,
  note text,
  created_at timestamptz not null default now(),
  used_by uuid references public.profiles(id) on delete set null,
  used_device text,
  used_at timestamptz
);

create table if not exists public.demo_usage (           -- free demo: questions used per subject
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  used integer not null default 0,
  primary key (user_id, subject)
);

create table if not exists public.exam_results (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  mode text, exam_type text,
  finished_at timestamptz, duration_used integer,
  total integer, max integer, percent numeric,
  subjects jsonb, topics jsonb,
  created_at timestamptz not null default now()
);
create index if not exists exam_results_user_idx on public.exam_results (user_id, finished_at desc);

create table if not exists public.presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen timestamptz not null default now(),
  state text not null default 'browsing'
);
create index if not exists presence_last_seen_idx on public.presence (last_seen);

create table if not exists public.usage_daily (
  day date not null, key text not null, value bigint not null default 0,
  primary key (day, key)
);

-- ------------------------------------------------------------------ row level security
-- The website server uses the service_role key (which skips these rules). Nobody else gets in.
alter table public.profiles enable row level security;
alter table public.payments enable row level security;
alter table public.activations enable row level security;
alter table public.activation_keys enable row level security;
alter table public.demo_usage enable row level security;
alter table public.exam_results enable row level security;
alter table public.presence enable row level security;
alter table public.usage_daily enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "own payments" on public.payments;
create policy "own payments" on public.payments for select using (auth.uid() = user_id);
drop policy if exists "own results" on public.exam_results;
create policy "own results" on public.exam_results for select using (auth.uid() = user_id);

-- ------------------------------------------------------------------ automatic profile for every new login
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, lower(new.email)) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
insert into public.profiles (id, email) select id, lower(email) from auth.users where email is not null on conflict (id) do nothing;

-- ------------------------------------------------------------------ functions used by the server
-- Pay once, activated forever. The same Paystack reference can never be applied twice.
-- Returns true when this call activated/recorded a NEW payment, false when it had already been applied.
drop function if exists public.apply_payment(uuid, text, integer, integer, jsonb, integer);
create or replace function public.apply_payment(p_user uuid, p_ref text, p_amount integer, p_fees integer, p_raw jsonb, p_device text default null)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.profiles where id = p_user for update;
  if not found then return false; end if;
  insert into public.payments (user_id, reference, amount_kobo, fees_kobo, device_id, raw)
    values (p_user, p_ref, p_amount, p_fees, p_device, p_raw) on conflict (reference) do nothing;
  if not found then return false; end if;               -- already applied
  update public.profiles set is_activated = true, activated_at = coalesce(activated_at, now()) where id = p_user;
  insert into public.activations (user_id, method, reference, device_id) values (p_user, 'paystack', p_ref, p_device);
  return true;
end $$;

-- Use an activation key. Returns 'ok', 'used' (someone already used it) or 'invalid' (no such key).
create or replace function public.redeem_activation_key(p_code text, p_user uuid, p_device text default null)
returns text language plpgsql security definer set search_path = public as $$
declare v_exists boolean;
begin
  update public.activation_keys set used_by = p_user, used_device = p_device, used_at = now()
    where code = p_code and used_by is null;
  if found then
    update public.profiles set is_activated = true, activated_at = coalesce(activated_at, now()) where id = p_user;
    insert into public.activations (user_id, method, reference, device_id) values (p_user, 'key', p_code, p_device);
    return 'ok';
  end if;
  select exists(select 1 from public.activation_keys where code = p_code) into v_exists;
  return case when v_exists then 'used' else 'invalid' end;
end $$;

-- Free demo: use up to p_want questions in a subject, never more than p_cap in total. Returns how many were granted.
create or replace function public.use_demo_questions(p_user uuid, p_subject text, p_want integer, p_cap integer)
returns integer language plpgsql security definer set search_path = public as $$
declare v_used integer; v_grant integer;
begin
  insert into public.demo_usage (user_id, subject, used) values (p_user, p_subject, 0) on conflict do nothing;
  select used into v_used from public.demo_usage where user_id = p_user and subject = p_subject for update;
  v_grant := greatest(0, least(p_want, p_cap - v_used));
  update public.demo_usage set used = used + v_grant where user_id = p_user and subject = p_subject;
  return v_grant;
end $$;

create or replace function public.incr_usage(p_key text, p_by bigint) returns void
language sql security definer set search_path = public as $$
  insert into public.usage_daily (day, key, value) values (current_date, p_key, p_by)
  on conflict (day, key) do update set value = public.usage_daily.value + excluded.value;
$$;
create or replace function public.max_usage(p_key text, p_val bigint) returns void
language sql security definer set search_path = public as $$
  insert into public.usage_daily (day, key, value) values (current_date, p_key, p_val)
  on conflict (day, key) do update set value = greatest(public.usage_daily.value, excluded.value);
$$;
create or replace function public.db_size_bytes() returns bigint
language sql security definer set search_path = public as $$ select pg_database_size(current_database()); $$;

-- Only the server (service role) may call these.
revoke all on function public.apply_payment(uuid, text, integer, integer, jsonb, text) from public, anon, authenticated;
revoke all on function public.redeem_activation_key(text, uuid, text) from public, anon, authenticated;
revoke all on function public.use_demo_questions(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.incr_usage(text, bigint) from public, anon, authenticated;
revoke all on function public.max_usage(text, bigint) from public, anon, authenticated;
revoke all on function public.db_size_bytes() from public, anon, authenticated;
grant execute on function public.apply_payment(uuid, text, integer, integer, jsonb, text) to service_role;
grant execute on function public.redeem_activation_key(text, uuid, text) to service_role;
grant execute on function public.use_demo_questions(uuid, text, integer, integer) to service_role;
grant execute on function public.incr_usage(text, bigint) to service_role;
grant execute on function public.max_usage(text, bigint) to service_role;
grant execute on function public.db_size_bytes() to service_role;

-- =====================================================================================================
-- UPGRADE: AI tutor, weakness drills, 1v1 battles, weekly leaderboard, theory grader
-- Run the whole file again in Supabase > SQL Editor > New query > Run. Nothing is deleted.
-- =====================================================================================================

-- AI explanations are saved once and reused for every student (saves money).
create table if not exists public.ai_explanations_cache (
  question_hash text primary key,                          -- SHA-256 of the normalised question text + mode
  mode text not null check (mode in ('standard', 'simple', 'formula')),
  explanation_text text not null,
  created_at timestamptz not null default now()
);

-- How each student is doing on each syllabus topic (feeds the Smart Weakness Drill).
create table if not exists public.user_topic_stats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  topic text not null,
  attempts_count integer not null default 0,
  correct_count integer not null default 0,
  last_practiced timestamptz not null default now(),
  unique (user_id, subject, topic)
);
create index if not exists user_topic_stats_user_idx on public.user_topic_stats (user_id);

-- 1v1 speed battles.
create table if not exists public.battles (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,                          -- 6 characters, capital letters and digits
  subject text not null,
  questions_json jsonb not null,
  player1_id text, player1_name text, player1_score integer not null default 0, player1_finished boolean not null default false,
  player2_id text, player2_name text, player2_score integer not null default 0, player2_finished boolean not null default false,
  status text not null default 'waiting' check (status in ('waiting', 'active', 'completed')),
  created_at timestamptz not null default now()
);
alter table public.battles add column if not exists started_at timestamptz;      -- when the 2nd player joined (the 3 minutes start here)
alter table public.battles add column if not exists player1_time integer;        -- seconds used
alter table public.battles add column if not exists player2_time integer;
create index if not exists battles_created_idx on public.battles (created_at desc);

-- Weekly JAMB mock leaderboard: one row per student per week (their best score).
create table if not exists public.weekly_leaderboard (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  display_name text not null,
  week_start date not null,                                -- the Monday of that week (Nigerian time)
  mock_score integer not null,
  time_taken_seconds integer not null default 0,
  unique (user_id, week_start)
);
create index if not exists weekly_leaderboard_rank_idx on public.weekly_leaderboard (week_start, mock_score desc, time_taken_seconds asc);

-- Every theory answer that was marked (used to count the free trial and the daily limit).
create table if not exists public.theory_grades (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text,
  score numeric,
  max_score numeric,
  created_at timestamptz not null default now()
);
create index if not exists theory_grades_user_idx on public.theory_grades (user_id, created_at desc);

alter table public.ai_explanations_cache enable row level security;
alter table public.user_topic_stats enable row level security;
alter table public.battles enable row level security;
alter table public.weekly_leaderboard enable row level security;
alter table public.theory_grades enable row level security;
-- (no policies on purpose: only the server, using the service_role key, can read or write these tables)

-- Adds a batch of topic results for one student in one go. p_rows looks like
-- [{"subject":"mathematics","topic":"Algebra","attempts":6,"correct":4}, ...]
create or replace function public.bump_topic_stats(p_user uuid, p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.user_topic_stats (user_id, subject, topic, attempts_count, correct_count, last_practiced)
    values (p_user, r->>'subject', r->>'topic', (r->>'attempts')::integer, (r->>'correct')::integer, now())
    on conflict (user_id, subject, topic) do update
      set attempts_count = public.user_topic_stats.attempts_count + excluded.attempts_count,
          correct_count = public.user_topic_stats.correct_count + excluded.correct_count,
          last_practiced = now();
  end loop;
end $$;

-- Keeps only the student's highest score for the week (a faster time wins a tie).
create or replace function public.submit_weekly_score(p_user text, p_name text, p_week date, p_score integer, p_time integer)
returns void language sql security definer set search_path = public as $$
  insert into public.weekly_leaderboard (user_id, display_name, week_start, mock_score, time_taken_seconds)
  values (p_user, p_name, p_week, p_score, p_time)
  on conflict (user_id, week_start) do update
    set mock_score = excluded.mock_score, time_taken_seconds = excluded.time_taken_seconds, display_name = excluded.display_name
    where excluded.mock_score > public.weekly_leaderboard.mock_score
       or (excluded.mock_score = public.weekly_leaderboard.mock_score and excluded.time_taken_seconds < public.weekly_leaderboard.time_taken_seconds);
$$;

revoke all on function public.bump_topic_stats(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.submit_weekly_score(text, text, date, integer, integer) from public, anon, authenticated;

-- Make sure the server role can use everything above (this is what fixed "permission denied for table profiles").
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Offline subject packs are built once from ALOC (it costs credits) and kept here so a restart never rebuilds them.
create table if not exists public.offline_packs (
  subject text primary key,
  source text not null default 'aloc',
  bundle text not null,                                      -- the gzip-compressed pack, base64 text
  built_at timestamptz not null default now()
);
alter table public.offline_packs enable row level security;
grant all on public.offline_packs to service_role;

-- AI practice questions (used only to fill gaps in the real question bank; see services/aibank.py).
-- To remove a question you think is wrong: delete its row here.
create table if not exists public.ai_questions (
  id text primary key,                                       -- "ai-" + a fingerprint of the question
  subject text not null,
  topic text not null,                                       -- one of the syllabus topic names in services/syllabus.py
  question text not null,
  options jsonb not null,                                    -- {"A": "...", "B": "...", "C": "...", "D": "..."}
  answer text not null check (answer in ('A','B','C','D')),
  passage text,                                              -- reading passage (comprehension questions only)
  passage_group text,                                        -- questions about the same passage share this
  explanation text,
  created_at timestamptz not null default now()
);
create index if not exists ai_questions_topic_idx on public.ai_questions (subject, topic);
alter table public.ai_questions enable row level security;
grant all on public.ai_questions to service_role;

-- =====================================================================================================
-- UPGRADE: TOKLAK Pro (N2,000 / 30 days), score targets, guarantee, parent reports, Saturday National Mock
-- Run the whole file again in Supabase > SQL Editor > New query > Run. Nothing is deleted.
-- =====================================================================================================
alter table public.profiles add column if not exists pro_until timestamptz;           -- Pro is on while this is in the future
alter table public.profiles add column if not exists target jsonb;                    -- {university, course, score, subjects:[3 slugs], examDate}
alter table public.profiles add column if not exists parent_email text;               -- weekly parent report goes here (Pro)
alter table public.profiles add column if not exists parent_report_at timestamptz;    -- when the last parent report was sent
alter table public.profiles add column if not exists pro_reminded_at timestamptz;     -- "your Pro ends in 3 days" email
alter table public.payments add column if not exists purpose text not null default 'lifetime';   -- 'lifetime' or 'pro'
alter table public.activation_keys add column if not exists kind text not null default 'lifetime'; -- 'lifetime' or 'pro'
alter table public.activation_keys add column if not exists days integer;              -- Pro keys: days of Pro

-- One row per Pro month. The "Improve or next month is free" check reads these.
create table if not exists public.pro_periods (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  source text not null,                                    -- 'paystack', 'key' or 'guarantee' (a free month is not itself guaranteed)
  reference text,
  evaluated_at timestamptz,
  start_score integer, end_score integer,                  -- predicted JAMB scores at the start and end of the month
  mocks_ok boolean,                                        -- did the student do the required mocks every week?
  granted boolean not null default false,                  -- true = a free month was given
  created_at timestamptz not null default now()
);
create index if not exists pro_periods_user_idx on public.pro_periods (user_id, ends_at desc);
create index if not exists pro_periods_due_idx on public.pro_periods (ends_at) where evaluated_at is null;

-- Course cut-off marks YOU enter on /admin/pro (they change every year, so the app never guesses them).
create table if not exists public.course_targets (
  id bigint generated always as identity primary key,
  university text not null,
  course text not null,
  cutoff integer not null check (cutoff between 100 and 400),
  note text,
  created_at timestamptz not null default now()
);
create unique index if not exists course_targets_uni_course_idx on public.course_targets (university, course);

-- Saturday National Mock: one fixed paper per subject per week (everyone gets the same questions; answers stay on the server).
create table if not exists public.national_papers (
  week date not null,                                      -- the Saturday
  subject text not null,
  questions jsonb not null,
  created_at timestamptz not null default now(),
  primary key (week, subject)
);
create table if not exists public.national_attempts (
  week date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  display_name text not null,
  subjects jsonb not null,                                 -- ["english", "mathematics", ...]
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  submitted_at timestamptz,
  score integer,                                           -- out of 400, marked on the server
  seconds integer,
  breakdown jsonb,
  primary key (week, user_id)
);
create index if not exists national_attempts_rank_idx on public.national_attempts (week, score desc, seconds asc);

-- A Pro payment: adds PRO days (from today, or from the end of the current Pro month if it is still running).
-- The same Paystack reference can never be applied twice. Returns true when this call applied a NEW payment.
create or replace function public.apply_pro_payment(p_user uuid, p_ref text, p_amount integer, p_fees integer, p_raw jsonb, p_days integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_start timestamptz; v_end timestamptz;
begin
  perform 1 from public.profiles where id = p_user for update;
  if not found then return false; end if;
  insert into public.payments (user_id, reference, amount_kobo, fees_kobo, raw, purpose)
    values (p_user, p_ref, p_amount, p_fees, p_raw, 'pro') on conflict (reference) do nothing;
  if not found then return false; end if;
  select greatest(now(), coalesce(pro_until, now())) into v_start from public.profiles where id = p_user;
  v_end := v_start + make_interval(days => p_days);
  update public.profiles set pro_until = v_end, pro_reminded_at = null where id = p_user;
  insert into public.pro_periods (user_id, starts_at, ends_at, source, reference) values (p_user, v_start, v_end, 'paystack', p_ref);
  return true;
end $$;

-- Use a key of either kind. Returns 'ok' (lifetime activated), 'pro' (Pro days added), 'already' (lifetime key, already activated: not used up), 'needs_activation'
-- (a Pro key, but the student has not activated yet: the key is NOT used up), 'used' or 'invalid'.
create or replace function public.redeem_key(p_code text, p_user uuid, p_device text default null)
returns text language plpgsql security definer set search_path = public as $$
declare v_key record; v_start timestamptz; v_end timestamptz; v_active boolean;
begin
  select * into v_key from public.activation_keys where code = p_code for update;
  if not found then return 'invalid'; end if;
  if v_key.used_by is not null then return 'used'; end if;
  if v_key.kind = 'pro' then
    select is_activated, greatest(now(), coalesce(pro_until, now())) into v_active, v_start from public.profiles where id = p_user for update;
    if not coalesce(v_active, false) then return 'needs_activation'; end if;
    v_end := v_start + make_interval(days => coalesce(v_key.days, 30));
    update public.activation_keys set used_by = p_user, used_device = p_device, used_at = now() where code = p_code;
    update public.profiles set pro_until = v_end, pro_reminded_at = null where id = p_user;
    insert into public.pro_periods (user_id, starts_at, ends_at, source, reference) values (p_user, v_start, v_end, 'key', p_code);
    return 'pro';
  end if;
  select is_activated into v_active from public.profiles where id = p_user for update;
  if coalesce(v_active, false) then return 'already'; end if;    -- already activated: keep the lifetime key for someone else
  update public.activation_keys set used_by = p_user, used_device = p_device, used_at = now() where code = p_code;
  update public.profiles set is_activated = true, activated_at = coalesce(activated_at, now()) where id = p_user;
  insert into public.activations (user_id, method, reference, device_id) values (p_user, 'key', p_code, p_device);
  return 'ok';
end $$;

-- "Improve or next month is free": adds a free Pro month (not itself covered by the guarantee). Runs once per period.
create or replace function public.grant_guarantee(p_period bigint, p_days integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_start timestamptz; v_end timestamptz;
begin
  update public.pro_periods set granted = true where id = p_period and not granted returning user_id into v_user;
  if v_user is null then return false; end if;
  select greatest(now(), coalesce(pro_until, now())) into v_start from public.profiles where id = v_user for update;
  v_end := v_start + make_interval(days => p_days);
  update public.profiles set pro_until = v_end, pro_reminded_at = null where id = v_user;
  insert into public.pro_periods (user_id, starts_at, ends_at, source, reference) values (v_user, v_start, v_end, 'guarantee', p_period::text);
  return true;
end $$;

alter table public.pro_periods enable row level security;
alter table public.course_targets enable row level security;
alter table public.national_papers enable row level security;
alter table public.national_attempts enable row level security;
revoke all on function public.apply_pro_payment(uuid, text, integer, integer, jsonb, integer) from public, anon, authenticated;
revoke all on function public.redeem_key(text, uuid, text) from public, anon, authenticated;
revoke all on function public.grant_guarantee(bigint, integer) from public, anon, authenticated;
grant execute on function public.apply_pro_payment(uuid, text, integer, integer, jsonb, integer) to service_role;
grant execute on function public.redeem_key(text, uuid, text) to service_role;
grant execute on function public.grant_guarantee(bigint, integer) to service_role;
grant all on public.pro_periods, public.course_targets, public.national_papers, public.national_attempts to service_role;
