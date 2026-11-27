-- OPEN AIR CBT: run this whole file once in Supabase > SQL Editor > New query > Run.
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
