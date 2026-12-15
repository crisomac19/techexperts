-- Hearthlist "Ask Tim" (D38, D39), migration 1 of 1: the private use ledger and the ask_tim_begin RPC that applies the question caps
-- before the Claude call. Card T6. Spec: docs/api/data-ask-tim.md. Pattern: 20261210100000_pros.sql, 20261211100000_notify.sql.
-- Security change (security definer, grants): needs security-expert review.
--
-- OWNER: run in the Supabase SQL editor, dev project first, then production, AFTER 20261211100000_notify.sql and BEFORE the
-- Ask Tim function and front end are pushed to main (D23).
-- Safe to re-run: IF NOT EXISTS, CREATE OR REPLACE, grants idempotent. Forward-only: nothing is dropped. It touches no existing
-- table, view or row. The SQL editor runs the whole script as one transaction, so a failure leaves nothing half-applied.
-- No Supabase secret key and no service_role: ask_tim_begin is a security definer RPC that checks auth.uid(); the Netlify
-- function calls it as the caller.
-- Nothing about the question or the answer is stored (D39 item 4): the ledger holds a user id, a household id and a time.

do $pre$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users not found: this must run on a Supabase project.';
  end if;
  if to_regclass('public.households') is null or to_regclass('public.household_members') is null or to_regclass('public.chores') is null then
    raise exception 'The v2 job board is missing: run 20261209100000_households.sql and 20261209100100_chores.sql first.';
  end if;
  if to_regprocedure('private.is_member(uuid)') is null then
    raise exception 'The v2 job board helpers are missing: run the 20261209 migrations first.';
  end if;
end
$pre$;

-- ---------------------------------------------------------------------------------------------
-- private.ask_tim_uses: one row per question STARTED (counted before the Claude call: a failed or refused answer still costs us).
-- Who, which household (null when the person has none, or the household was deleted), when. No question text, no answer, no
-- job id. No sequence (hosted Supabase grants new sequences to clients by default; the key is a random uuid).
-- ---------------------------------------------------------------------------------------------
create table if not exists private.ask_tim_uses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  household_id uuid references public.households (id) on delete set null,
  used_at      timestamptz not null default now()
);
create index if not exists ask_tim_uses_user_idx on private.ask_tim_uses (user_id, used_at);
create index if not exists ask_tim_uses_household_idx on private.ask_tim_uses (household_id, used_at);
alter table private.ask_tim_uses enable row level security;
revoke all on table private.ask_tim_uses from public, anon, authenticated;
-- Deliberately no policy and no grant: only the definer RPC below touches it.

-- ---------------------------------------------------------------------------------------------
-- private.ask_tim_wait: seconds until a new question by this person / in this household is allowed. 0 = allowed now.
-- Limits (D39 item 4): 10 per person per rolling hour, 30 per person per rolling 24 hours, 60 per household per rolling 24 hours.
-- The household cap is skipped when p_household is null (a person with no household is counted per person only).
-- Called only by ask_tim_begin, after it holds the locks.
-- ---------------------------------------------------------------------------------------------
create or replace function private.ask_tim_wait(p_user uuid, p_household uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_n int;
  v_at timestamptz;
  v_wait int := 0;
  v_hit boolean := false;
begin
  for r in select * from (values ('user', 10, interval '1 hour'), ('user', 30, interval '1 day'), ('household', 60, interval '1 day'))
             as t (scope, lim, win)
  loop
    continue when r.scope = 'household' and p_household is null;
    select count(*) into v_n from private.ask_tim_uses s
     where s.used_at > now() - r.win
       and case r.scope when 'user' then s.user_id = p_user else s.household_id = p_household end;
    if v_n >= r.lim then
      -- the (n - limit + 1)th oldest row must age out before there is room again
      select s.used_at into v_at from private.ask_tim_uses s
       where s.used_at > now() - r.win
         and case r.scope when 'user' then s.user_id = p_user else s.household_id = p_household end
       order by s.used_at offset (v_n - r.lim) limit 1;
      v_hit := true;
      v_wait := greatest(v_wait, ceil(extract(epoch from (v_at + r.win - now())))::int);
    end if;
  end loop;
  return case when v_hit then greatest(v_wait, 1) else 0 end;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- ask_tim_begin: /api/ask-tim calls it BEFORE the Claude call, as the caller. Any signed-in account may ask; a household is
-- not required (general questions are fine, counted per person only). The browser names only an optional job id; the job's
-- title, room and category come from the table, never from the client.
--   {ok:true,  job: {title, room, category} | null}          (a use row was inserted: this question is counted)
--   {ok:false, reason:'rate_limited', retry_after_seconds}   (nothing inserted)
--   {ok:false, reason:'not_found'}                           (a job id that is missing or not in the caller's household: one
--                                                             answer for both; nothing inserted)
-- not_authenticated is RAISED (28000).
-- Locks: a per-person advisory lock (so one person's concurrent calls count exactly, with or without a household), then the
-- household row (ADR 0005/0006 lock order) so the household total is exact. Nothing else takes the advisory lock, so no cycle.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ask_tim_begin(p_job_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h uuid;
  v_job jsonb := null;
  v_wait int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;

  -- the caller's household, if any (v2: at most one)
  select m.household_id into v_h from public.household_members m where m.user_id = v_uid;

  perform pg_advisory_xact_lock(hashtextextended('ask_tim:' || v_uid::text, 0));
  if v_h is not null then
    perform 1 from public.households h where h.id = v_h for no key update;
  end if;
  -- read again under the locks: the person may have joined, left or switched household while we waited
  select m.household_id into v_h from public.household_members m where m.user_id = v_uid;

  if p_job_id is not null then
    -- only a job in the caller's own household; "missing" and "not yours" are one answer
    select jsonb_build_object('title', c.title, 'room', c.room, 'category', c.category) into v_job
      from public.chores c where c.id = p_job_id and v_h is not null and c.household_id = v_h;
    if v_job is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  end if;

  -- opportunistic purge: this person's rows and this household's rows older than 2 days
  delete from private.ask_tim_uses s
   where s.used_at < now() - interval '2 days' and (s.user_id = v_uid or (v_h is not null and s.household_id = v_h));

  v_wait := private.ask_tim_wait(v_uid, v_h);
  if v_wait > 0 then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited', 'retry_after_seconds', v_wait);
  end if;

  insert into private.ask_tim_uses (user_id, household_id) values (v_uid, v_h);
  return jsonb_build_object('ok', true, 'job', v_job);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Function privileges. Supabase grants execute to anon by default, so revoke it by name.
-- ---------------------------------------------------------------------------------------------
revoke all on function private.ask_tim_wait(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ask_tim_begin(uuid) from public, anon;
grant execute on function public.ask_tim_begin(uuid) to authenticated;

do $done$
begin
  raise notice 'Hearthlist Ask Tim migration applied: private.ask_tim_uses, private.ask_tim_wait and the ask_tim_begin RPC.';
  raise notice 'Next (owner): the Ask Tim function and front end can ship (docs/api/data-ask-tim.md section 6).';
end
$done$;
