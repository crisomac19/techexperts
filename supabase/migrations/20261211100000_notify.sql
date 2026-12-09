-- Hearthlist v2.3 "Job notifications", migration 1 of 1: per-account alert switches, the notify_begin RPC that decides who
-- gets an alert, and the private table that holds its idempotency key, attempt count and rate-limit counters.
-- Shape: docs/adr/0007-job-notifications.md sections 1, 3 and 4 (card N1). Spec: docs/api/data-notify.md.
-- Security change (RLS, grants, security definer): needs security-expert review.
--
-- OWNER: run in the Supabase SQL editor, dev project first, then production, AFTER 20261210100000_pros.sql and BEFORE the
-- front end and the functions that use it are pushed to main (D23) and before ONESIGNAL_REST_API_KEY is added.
-- Safe to re-run: IF NOT EXISTS, CREATE OR REPLACE, policies dropped and recreated, grants idempotent. Forward-only: nothing
-- is dropped except policies this file recreates. It does not touch my_household, chores, chore_events or any existing row.
-- The SQL editor runs the whole script as one transaction, so a failure leaves nothing half-applied.
-- No Supabase secret key and no service_role: notify_begin is a security definer RPC that checks auth.uid(); the Netlify
-- function calls it as the caller.

do $pre$
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users not found: this must run on a Supabase project.';
  end if;
  if to_regclass('public.households') is null or to_regclass('public.household_members') is null
     or to_regclass('public.chores') is null or to_regclass('public.chore_events') is null then
    raise exception 'The v2 job board is missing: run 20261209100000_households.sql and 20261209100100_chores.sql first.';
  end if;
  if to_regprocedure('private.is_member(uuid)') is null or to_regprocedure('private.chore_is_active(public.chore_status)') is null then
    raise exception 'The v2 job board helpers are missing: run the 20261209 migrations first.';
  end if;
end
$pre$;

-- ---------------------------------------------------------------------------------------------
-- notification_prefs: per ACCOUNT (D33 item 7, Q2). No row means both alerts on: the device-level opt-in (the tap) is the
-- real consent, these two switches turn one alert off. Clients read their own row and write only through the RPC.
-- ---------------------------------------------------------------------------------------------
create table if not exists public.notification_prefs (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  push_assigned boolean not null default true,
  push_done     boolean not null default true,
  updated_at    timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;
revoke all on table public.notification_prefs from public, anon, authenticated;
grant select on table public.notification_prefs to authenticated;
drop policy if exists "notification_prefs: own row" on public.notification_prefs;
create policy "notification_prefs: own row" on public.notification_prefs for select to authenticated
  using ( user_id = (select auth.uid()) );
-- Deliberately no insert, update or delete policy and no such grant.

-- ---------------------------------------------------------------------------------------------
-- private.notify_sends: one row per claimed event. It is the idempotency record (the key OneSignal dedupes on), the
-- attempt counter and the rate-limit ledger in one. Rows live 2 days. chore_events stays append-only.
-- No identity column on purpose (hosted Supabase grants new sequences to clients by default; nothing here needs counting).
-- ---------------------------------------------------------------------------------------------
create table if not exists private.notify_sends (
  event_id        bigint primary key references public.chore_events (id) on delete cascade,
  household_id    uuid not null references public.households (id) on delete cascade,
  actor_id        uuid not null,
  kind            text not null check (kind in ('assigned', 'done')),
  -- fixed when the event is claimed; empty when the event was settled with nobody to tell (those rows are not counted)
  recipients      uuid[] not null default '{}',
  idempotency_key uuid not null default gen_random_uuid(),
  attempts        smallint not null default 1 check (attempts between 1 and 3),
  claimed_at      timestamptz not null default now()
);
create index if not exists notify_sends_actor_idx on private.notify_sends (actor_id, claimed_at);
create index if not exists notify_sends_household_idx on private.notify_sends (household_id, claimed_at);
alter table private.notify_sends enable row level security;
revoke all on table private.notify_sends from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Private helpers (not callable by clients)
-- ---------------------------------------------------------------------------------------------

-- Of these users: only current members of the household, minus anyone who switched this alert off. Sorted, so the list is stable.
create or replace function private.notify_eligible(p_users uuid[], p_household uuid, p_kind text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.user_id order by m.user_id), '{}'::uuid[])
    from public.household_members m
   where m.household_id = p_household
     and m.user_id = any (p_users)
     and not exists (
       select 1 from public.notification_prefs p
        where p.user_id = m.user_id
          and case p_kind when 'assigned' then not p.push_assigned else not p.push_done end);
$$;

-- Seconds until a new alert by this actor / in this household is allowed again. 0 = allowed now.
-- Limits (ADR 0007 section 3 and D34, plus security review NT-SEC-4 (c)): 20 per actor per rolling hour, 30 per actor per
-- rolling 24 hours (so one member cannot use up the household's day), 60 per household per rolling 24 hours.
-- Only claims that had at least one recipient count. Called only by notify_begin, after it holds the household lock.
create or replace function private.notify_wait(p_actor uuid, p_household uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_n int;
  v_at timestamptz;
  v_wait int := 0;
  v_hit boolean := false;
begin
  for r in select * from (values ('actor', 20, interval '1 hour'), ('actor', 30, interval '1 day'), ('household', 60, interval '1 day'))
             as t (scope, lim, win)
  loop
    select count(*) into v_n from private.notify_sends s
     where cardinality(s.recipients) > 0 and s.claimed_at > now() - r.win
       and case r.scope when 'actor' then s.actor_id = p_actor else s.household_id = p_household end;
    if v_n >= r.lim then
      -- the (n - limit + 1)th oldest row must age out before there is room again
      select s.claimed_at into v_at from private.notify_sends s
       where cardinality(s.recipients) > 0 and s.claimed_at > now() - r.win
         and case r.scope when 'actor' then s.actor_id = p_actor else s.household_id = p_household end
       order by s.claimed_at offset (v_n - r.lim) limit 1;
      v_hit := true;
      v_wait := greatest(v_wait, ceil(extract(epoch from (v_at + r.win - now())))::int);
    end if;
  end loop;
  return case when v_hit then greatest(v_wait, 1) else 0 end;
end
$$;

-- Of these recipients: the ones who have not already had 10 alerts from this household in the last rolling hour
-- (NT-SEC-4 (c)). Applied silently by notify_begin: a person over the cap is dropped, never named in an error.
create or replace function private.notify_under_recipient_cap(p_users uuid[], p_household uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(u order by u), '{}'::uuid[])
    from unnest(p_users) as u
   where (select count(*) from private.notify_sends s
           where s.household_id = p_household and u = any (s.recipients) and s.claimed_at > now() - interval '1 hour') < 10;
$$;

-- ---------------------------------------------------------------------------------------------
-- set_notification_prefs: upsert of the CALLER's own row. Both values required (null is bad_input). Any signed-in account:
-- the switches belong to the account, not to a household.
-- ---------------------------------------------------------------------------------------------
create or replace function public.set_notification_prefs(p_push_assigned boolean, p_push_done boolean) returns public.notification_prefs
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  r public.notification_prefs;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_push_assigned is null or p_push_done is null then raise exception 'bad_input' using errcode = '22023'; end if;
  insert into public.notification_prefs (user_id, push_assigned, push_done, updated_at)
  values (v_uid, p_push_assigned, p_push_done, now())
  on conflict (user_id) do update
    set push_assigned = excluded.push_assigned, push_done = excluded.push_done, updated_at = excluded.updated_at
  returning * into r;
  return r;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- notify_begin: the Netlify function calls it BEFORE it talks to OneSignal, as the caller. The browser names only a job and
-- an event kind; the recipients, the text inputs and the idempotency key all come from here.
--   {ok:true, recipients:[uuid,...], idempotency_key, title, actor_name}
--   {ok:true, recipients:[],         skip: self | stale | no_recipients | recipient_limit | already_sent}
--   (an opted-out recipient is folded into no_recipients on purpose: security review NT-SEC-4 (b))
--   {ok:false, error: not_found | no_event | rate_limited (+retry_after_seconds)}
-- bad_input (unknown p_event) and not_authenticated are RAISED; everything else is returned so the claim row commits.
--
-- Event mapping: "assigned" = the newest `assigned` event, or `created` WITH an assignee (create_chore for someone);
-- "done" = the newest `done` event. A `claimed` event never maps (claiming is not an alert, D33 item 1).
-- Recurring jobs: complete_chore logs the next occurrence's `created` event with assignee = the person who just finished
-- (see complete_chore, coalesce(assignee_id, v_uid)), i.e. the actor, so it always settles as skip "self".
-- The event must be the CALLER's own and younger than 10 minutes, so nobody can notify about someone else's action or an old one.
-- Lock order: the household row first (ADR 0005/0006), so both counts are exact under concurrency.
-- ---------------------------------------------------------------------------------------------
create or replace function public.notify_begin(p_chore_id uuid, p_event text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_h uuid;
  c public.chores;
  e public.chore_events;
  s private.notify_sends;
  v_name text;
  v_cands uuid[];
  v_recips uuid[];
  v_capped uuid[];
  v_skip text;
  v_wait int;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if p_event is null or p_event not in ('assigned', 'done') then raise exception 'bad_input' using errcode = '22023'; end if;

  -- 1. the cheap checks, BEFORE any lock (NT-SEC-4 (e)): the job and the caller's membership ("missing" and "not yours" are one
  -- answer), then the event: the newest of its kind, by the caller, in the last 10 minutes. A member with no event takes no lock.
  select ch.household_id into v_h from public.chores ch where ch.id = p_chore_id;
  if v_h is null or not private.is_member(v_h) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select x.* into e from public.chore_events x
   where x.chore_id = p_chore_id
     and ( (p_event = 'assigned' and (x.event = 'assigned' or (x.event = 'created' and x.assignee_id is not null)))
        or (p_event = 'done' and x.event = 'done') )
   order by x.id desc limit 1;
  if not found or e.actor_id is distinct from v_uid or e.created_at <= now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'error', 'no_event');
  end if;

  -- 2. the household lock (ADR 0005/0006 lock order), then read everything again: the job and the membership may have
  -- changed while we waited. The event itself cannot change (chore_events is append-only and clients cannot write it).
  perform 1 from public.households h where h.id = v_h for no key update;
  if not found or not private.is_member(v_h) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into c from public.chores ch where ch.id = p_chore_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select m.display_name into v_name from public.household_members m where m.household_id = v_h and m.user_id = v_uid;

  -- 3. idempotency: an event is claimed once. A repeat gets the same key and the same (still eligible) recipients, at most 3 times.
  select * into s from private.notify_sends n where n.event_id = e.id;
  if found then
    if s.attempts < 3 and s.claimed_at > now() - interval '10 minutes' and cardinality(s.recipients) > 0 then
      v_recips := private.notify_eligible(s.recipients, v_h, p_event);
      if cardinality(v_recips) = 0 then
        return jsonb_build_object('ok', true, 'recipients', '[]'::jsonb, 'skip', 'no_recipients');
      end if;
      update private.notify_sends n set attempts = n.attempts + 1 where n.event_id = e.id returning * into s;
      return jsonb_build_object('ok', true, 'recipients', to_jsonb(v_recips), 'idempotency_key', s.idempotency_key,
                                'title', c.title, 'actor_name', v_name);
    end if;
    return jsonb_build_object('ok', true, 'recipients', '[]'::jsonb, 'skip', 'already_sent');
  end if;

  delete from private.notify_sends n where n.household_id = v_h and n.claimed_at < now() - interval '2 days';

  -- 4. recipients, from the tables as they are now (ADR 0007 section 1)
  if p_event = 'assigned' then
    if e.assignee_id = v_uid then
      v_skip := 'self'; v_cands := '{}';
    elsif e.assignee_id is distinct from c.assignee_id or not private.chore_is_active(c.status)
          or not exists (select 1 from public.household_members m where m.household_id = v_h and m.user_id = e.assignee_id) then
      v_skip := 'stale'; v_cands := '{}';      -- unassigned or reassigned since, finished, or the assignee left
    else
      v_cands := array[e.assignee_id];
    end if;
  else
    if c.status <> 'done' then
      v_skip := 'stale'; v_cands := '{}';      -- already checked or sent back
    elsif c.created_by is not null and c.created_by <> v_uid
          and exists (select 1 from public.household_members m where m.household_id = v_h and m.user_id = c.created_by) then
      v_cands := array[c.created_by];
    else
      -- the creator finished it, or has left (D33 item 7, Q1): every other current member; never the actor
      select coalesce(array_agg(m.user_id), '{}'::uuid[]) into v_cands
        from public.household_members m where m.household_id = v_h and m.user_id <> v_uid;
    end if;
  end if;
  v_recips := private.notify_eligible(v_cands, v_h, p_event);
  -- a person who already had 10 alerts from this household this hour is dropped silently (NT-SEC-4 (c))
  v_capped := private.notify_under_recipient_cap(v_recips, v_h);

  -- 5. nobody to tell: settle the event (so it is not re-examined) without spending any limit.
  -- "Everyone switched it off" and "nobody else is here" are ONE answer, no_recipients (NT-SEC-4 (b)): the caller must not
  -- be able to tell from this call whether another member has the alert off.
  if cardinality(v_capped) = 0 then
    if v_skip is null then
      v_skip := case when cardinality(v_recips) > 0 then 'recipient_limit' else 'no_recipients' end;
    end if;
    insert into private.notify_sends (event_id, household_id, actor_id, kind, recipients)
    values (e.id, v_h, v_uid, p_event, '{}');
    return jsonb_build_object('ok', true, 'recipients', '[]'::jsonb, 'skip', v_skip);
  end if;
  v_recips := v_capped;

  -- 6. limits, then the claim
  v_wait := private.notify_wait(v_uid, v_h);
  if v_wait > 0 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited', 'retry_after_seconds', v_wait);
  end if;
  insert into private.notify_sends (event_id, household_id, actor_id, kind, recipients)
  values (e.id, v_h, v_uid, p_event, v_recips)
  returning * into s;
  return jsonb_build_object('ok', true, 'recipients', to_jsonb(v_recips), 'idempotency_key', s.idempotency_key,
                            'title', c.title, 'actor_name', v_name);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Function privileges. Supabase grants execute to anon by default, so revoke it by name.
-- ---------------------------------------------------------------------------------------------
revoke all on function private.notify_eligible(uuid[], uuid, text) from public, anon, authenticated;
revoke all on function private.notify_wait(uuid, uuid) from public, anon, authenticated;
revoke all on function private.notify_under_recipient_cap(uuid[], uuid) from public, anon, authenticated;
revoke all on function public.set_notification_prefs(boolean, boolean) from public, anon;
revoke all on function public.notify_begin(uuid, text) from public, anon;
grant execute on function public.set_notification_prefs(boolean, boolean) to authenticated;
grant execute on function public.notify_begin(uuid, text) to authenticated;

do $done$
begin
  raise notice 'Hearthlist v2.3 notify migration applied: notification_prefs, private.notify_sends, 3 private helpers and 2 RPCs (set_notification_prefs, notify_begin).';
  raise notice 'Next (owner): add ONESIGNAL_REST_API_KEY and the other variables in Netlify (docs/adr/0007-job-notifications.md section 6), then ship the front end.';
end
$done$;
