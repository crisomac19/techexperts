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
-- Who, which household, when. No question text, no answer, no
-- job id. No sequence (hosted Supabase grants new sequences to clients by default; the key is a random uuid).
-- ---------------------------------------------------------------------------------------------
create table if not exists private.ask_tim_uses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  household_id uuid not null references public.households (id) on delete cascade,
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
-- Called only by ask_tim_begin, after it holds the locks. Security invoker (review F-7): it runs as ask_tim_begin's owner
-- when called from there, so it reads the ledger without being a definer itself; execute is revoked from every client role.
-- ---------------------------------------------------------------------------------------------
create or replace function private.ask_tim_wait(p_user uuid, p_household uuid) returns int
language plpgsql security invoker set search_path = '' as $$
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
-- ask_tim_begin: /api/tim calls it BEFORE the Claude call, as the caller (docs/adr/0008-ask-tim.md section 3). A household is
-- REQUIRED: a person with no household may not use Tim. The browser names only an optional chore id; the job's title, room and
-- category come from the table, never from the client.
--   {ok:true,  job: {title, room, category} | null}            (a use row was inserted: this question is counted)
--   {ok:false, error:'no_household'}                           (nothing inserted)
--   {ok:false, error:'not_found'}                              (a chore that is missing, in another household, or cancelled)
--   {ok:false, error:'rate_limited', retry_after_seconds}      (nothing inserted)
-- not_authenticated is RAISED (28000).
-- Lock: the household row (ADR 0005/0006 lock order), so the person and household counts are exact under concurrency.
-- ---------------------------------------------------------------------------------------------
create or replace function public.ask_tim_begin(p_chore_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h uuid;
  v_job jsonb := null;
  v_wait int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;

  -- 1. the caller's household (v2: at most one)
  select m.household_id into v_h from public.household_members m where m.user_id = v_uid;
  if v_h is null then return jsonb_build_object('ok', false, 'error', 'no_household'); end if;

  -- 2. lock it, then read the membership again: the person may have left while we waited
  perform 1 from public.households h where h.id = v_h for no key update;
  if not found or not exists (select 1 from public.household_members m where m.household_id = v_h and m.user_id = v_uid) then
    return jsonb_build_object('ok', false, 'error', 'no_household');
  end if;

  -- 3. the chore must be in the caller's household and not cancelled: "missing", "not yours" and "removed" are one answer
  if p_chore_id is not null then
    select jsonb_build_object('title', c.title, 'room', c.room, 'category', c.category) into v_job
      from public.chores c where c.id = p_chore_id and c.household_id = v_h and c.status <> 'cancelled';
    if v_job is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  end if;

  -- 4. the caps
  v_wait := private.ask_tim_wait(v_uid, v_h);
  if v_wait > 0 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited', 'retry_after_seconds', v_wait);
  end if;

  -- 5. count this question (before the Claude call), and clear this household's rows older than 2 days
  insert into private.ask_tim_uses (user_id, household_id) values (v_uid, v_h);
  delete from private.ask_tim_uses s where s.household_id = v_h and s.used_at < now() - interval '2 days';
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
  raise notice 'Next (owner): the Ask Tim function and front end can ship (docs/adr/0008-ask-tim.md section 9, order on main).';
end
$done$;
