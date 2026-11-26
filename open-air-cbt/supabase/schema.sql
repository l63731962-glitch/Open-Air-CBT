-- OPEN AIR CBT: run this whole file once in Supabase > SQL Editor > New query > Run.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  plan_expires_at timestamptz,
  welcomed boolean not null default false,
  reminder_sent_for timestamptz
);
create index if not exists profiles_email_idx on public.profiles (lower(email));

create table if not exists public.payments (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reference text not null unique,
  amount_kobo integer not null,
  fees_kobo integer,
  currency text not null default 'NGN',
  paid_at timestamptz not null default now(),
  extends_to timestamptz,
  raw jsonb
);
create index if not exists payments_paid_at_idx on public.payments (paid_at desc);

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
create table if not exists public.free_usage (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null, tests integer not null default 0,
  primary key (user_id, day)
);

-- Row level security: students can only read their own rows; the server (service role) does all writes.
alter table public.profiles enable row level security;
alter table public.payments enable row level security;
alter table public.exam_results enable row level security;
alter table public.presence enable row level security;
alter table public.usage_daily enable row level security;
alter table public.free_usage enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "own payments" on public.payments;
create policy "own payments" on public.payments for select using (auth.uid() = user_id);
drop policy if exists "own results" on public.exam_results;
create policy "own results" on public.exam_results for select using (auth.uid() = user_id);
-- presence, usage_daily, free_usage: no policies = no access except the service role.

-- Create a profile automatically for every new auth user.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, lower(new.email)) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
-- Back-fill anyone who already exists.
insert into public.profiles (id, email) select id, lower(email) from auth.users where email is not null on conflict (id) do nothing;

-- Atomic, idempotent payment application: same Paystack reference can never extend twice.
create or replace function public.apply_payment(p_user uuid, p_ref text, p_amount integer, p_fees integer, p_raw jsonb, p_days integer default 30)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_exp timestamptz; v_new timestamptz;
begin
  select plan_expires_at into v_exp from public.profiles where id = p_user for update;
  if not found then return null; end if;
  v_new := greatest(coalesce(v_exp, now()), now()) + make_interval(days => p_days);
  insert into public.payments (user_id, reference, amount_kobo, fees_kobo, extends_to, raw)
    values (p_user, p_ref, p_amount, p_fees, v_new, p_raw) on conflict (reference) do nothing;
  if not found then return null; end if; -- already applied
  update public.profiles set plan_expires_at = v_new where id = p_user;
  return v_new;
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

-- Free-plan daily test counter: returns the new count, or -1 when the daily limit is already used.
create or replace function public.bump_free_test(p_user uuid, p_limit integer) returns integer
language plpgsql security definer set search_path = public as $$
declare c integer;
begin
  insert into public.free_usage (user_id, day, tests) values (p_user, current_date, 0) on conflict do nothing;
  update public.free_usage set tests = tests + 1 where user_id = p_user and day = current_date and tests < p_limit returning tests into c;
  return coalesce(c, -1);
end $$;

-- Only the server (service role) may call these.
revoke all on function public.apply_payment(uuid, text, integer, integer, jsonb, integer) from public, anon, authenticated;
revoke all on function public.incr_usage(text, bigint) from public, anon, authenticated;
revoke all on function public.max_usage(text, bigint) from public, anon, authenticated;
revoke all on function public.db_size_bytes() from public, anon, authenticated;
revoke all on function public.bump_free_test(uuid, integer) from public, anon, authenticated;
grant execute on function public.apply_payment(uuid, text, integer, integer, jsonb, integer) to service_role;
grant execute on function public.incr_usage(text, bigint) to service_role;
grant execute on function public.max_usage(text, bigint) to service_role;
grant execute on function public.db_size_bytes() to service_role;
grant execute on function public.bump_free_test(uuid, integer) to service_role;
