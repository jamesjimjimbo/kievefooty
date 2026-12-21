begin;

-- Casino bets share the pick history/accuracy but are individually locked,
-- variable-stake selections. Regular weekly cards keep their existing bounds.
alter table public.picks drop constraint if exists picks_kind_check;
alter table public.picks add constraint picks_kind_check check(kind in ('gotw','own','special','casino'));
alter table public.picks drop constraint if exists picks_stake_check;
alter table public.picks add constraint picks_stake_check check(
  (kind='casino' and stake>0) or (kind<>'casino' and stake between 1 and 10)
);

create or replace function public.enforce_submission()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  wk public.competition_weeks;
  service_request boolean := coalesce(auth.jwt()->>'role','')='service_role';
begin
  select * into wk from public.competition_weeks where id=new.competition_week_id;
  if wk.id is null or not wk.is_active_betting_week or
     (case when wk.is_casino then wk.status<>'open' else now()>=wk.lock_at and not service_request end) then
    raise exception 'Picks are locked';
  end if;
  if new.user_id<>auth.uid() and not service_request and not public.is_admin() then raise exception 'Not allowed'; end if;
  return new;
end $$;

create or replace function public.enforce_casino_pick_kind()
returns trigger language plpgsql set search_path=public as $$
declare casino boolean; week_id uuid;
begin
  select w.is_casino,w.id into casino,week_id
  from public.weekly_submissions s join public.competition_weeks w on w.id=s.competition_week_id
  where s.id=new.submission_id;
  if casino is distinct from (new.kind='casino') then raise exception 'Incorrect pick type for this competition period'; end if;
  if casino and not exists(select 1 from public.fixtures f where f.id=new.fixture_id and f.competition_week_id=week_id) then raise exception 'Invalid casino fixture'; end if;
  return new;
end $$;
drop trigger if exists enforce_casino_pick_kind on public.picks;
create trigger enforce_casino_pick_kind before insert or update of kind,submission_id,fixture_id on public.picks
for each row execute function public.enforce_casino_pick_kind();

-- Keep other players' casino selections private until that fixture kicks off.
drop policy if exists "pick visibility" on public.picks;
create policy "pick visibility" on public.picks for select using(exists(
  select 1 from public.weekly_submissions s join public.competition_weeks w on w.id=s.competition_week_id
  where s.id=submission_id and (s.user_id=auth.uid() or public.is_admin() or
    (case when w.is_casino then exists(select 1 from public.fixtures f where f.id=fixture_id and now()>=f.kickoff_at) else now()>=w.lock_at end))
));

-- Earned points only. No weekly-credit grants or hypothetical season projections.
-- Existing casino winnings/losses change the earned balance; unsettled stakes are reserved.
create or replace function public.get_casino_balance()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare earned numeric; reserved numeric;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select coalesce(sum(l.amount),0) into earned from public.points_ledger l
  where l.user_id=auth.uid() and l.type in (
    'weekly_bet_win','weekly_bet_loss','challenge_win','challenge_loss','streak_bonus','admin_adjustment',
    'holiday_casino_win','holiday_casino_loss','final_casino_win','final_casino_loss','manager_sack','manager_survival',
    'season_prediction','golden_boot','january_mover','ucl_final'
  );
  select coalesce(sum(p.stake),0) into reserved from public.picks p join public.weekly_submissions s on s.id=p.submission_id
  where s.user_id=auth.uid() and p.kind='casino' and p.is_correct is null;
  return jsonb_build_object('earned',earned,'reserved',reserved,'available',greatest(0,earned-reserved));
end $$;
revoke all on function public.get_casino_balance() from public,anon;
grant execute on function public.get_casino_balance() to authenticated;

create or replace function public.save_casino_pick(p_week_id uuid,p_fixture_id uuid,p_outcome public.outcome,p_stake numeric)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  wk public.competition_weeks; fixture public.fixtures; price public.fixture_odds;
  prior public.picks; submission uuid; actual_stake numeric; available numeric; locked_price numeric;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_stake is null or p_stake<0 or p_stake='NaN'::numeric or p_stake>'99999999'::numeric then raise exception 'Invalid stake'; end if;
  select * into wk from public.competition_weeks where id=p_week_id for update;
  if wk.id is null or not wk.is_casino or not wk.is_active_betting_week or wk.status<>'open' then raise exception 'Casino is not open'; end if;
  -- Serialize stake changes across devices/fixtures for the same member.
  perform 1 from public.profiles where id=auth.uid() for update;
  select * into fixture from public.fixtures where id=p_fixture_id and competition_week_id=p_week_id for update;
  if fixture.id is null or not fixture.is_eligible or fixture.status<>'scheduled' or clock_timestamp()>=fixture.kickoff_at then raise exception 'This match is locked'; end if;
  select id into submission from public.weekly_submissions where user_id=auth.uid() and competition_week_id=p_week_id;
  select * into prior from public.picks where submission_id=submission and fixture_id=p_fixture_id and kind='casino';
  -- Compute raw headroom (not clamped) when editing an existing reserved stake.
  select (b->>'earned')::numeric-(b->>'reserved')::numeric into available from (select public.get_casino_balance() b) q;
  actual_stake:=least(round(p_stake,2),greatest(0,available+coalesce(prior.stake,0)));
  if actual_stake=0 then
    if prior.id is not null then delete from public.picks where id=prior.id; end if;
    return jsonb_build_object('stake',0,'balance',public.get_casino_balance());
  end if;
  if prior.id is not null and prior.selected_outcome=p_outcome then locked_price:=prior.odds;
  else
    select * into price from public.fixture_odds where fixture_id=p_fixture_id and captured_at<=clock_timestamp() order by captured_at desc,id limit 1;
    if price.id is null then raise exception 'Odds are not available yet'; end if;
    locked_price:=round((case p_outcome when 'home' then price.home when 'draw' then price.draw else price.away end)*(1+wk.casino_odds_boost),3);
  end if;
  if submission is null then
    insert into public.weekly_submissions(user_id,competition_week_id,source) values(auth.uid(),p_week_id,'manual') returning id into submission;
  end if;
  insert into public.picks(submission_id,fixture_id,kind,selected_outcome,stake,odds)
  values(submission,p_fixture_id,'casino',p_outcome,actual_stake,locked_price)
  on conflict(submission_id,fixture_id) do update set selected_outcome=excluded.selected_outcome,stake=excluded.stake,odds=excluded.odds;
  return jsonb_build_object('stake',actual_stake,'odds',locked_price,'balance',public.get_casino_balance());
end $$;
revoke all on function public.save_casino_pick(uuid,uuid,public.outcome,numeric) from public,anon;
grant execute on function public.save_casino_pick(uuid,uuid,public.outcome,numeric) to authenticated;

-- Preserve the live regular-week scoring routine verbatim.
alter function public.settle_competition_week(uuid) rename to settle_regular_competition_week;
revoke all on function public.settle_regular_competition_week(uuid) from public,anon,authenticated,service_role;

create or replace function public.settle_competition_week(p_week_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare wk public.competition_weeks; remaining integer; fixture_count integer; pick_count integer;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' and not public.is_admin() then raise exception 'Admin access required'; end if;
  select * into wk from public.competition_weeks where id=p_week_id for update;
  if wk.id is null then raise exception 'Competition week not found'; end if;
  if not wk.is_casino then return public.settle_regular_competition_week(p_week_id); end if;
  if not wk.is_active_betting_week then raise exception 'Week is not a betting week'; end if;
  perform p.id from public.profiles p where exists(select 1 from public.weekly_submissions s where s.user_id=p.id and s.competition_week_id=p_week_id) order by p.id for update;

  update public.picks p set is_correct=case when f.status='final' and f.home_score is not null and f.away_score is not null then
    p.selected_outcome=case when f.home_score>f.away_score then 'home'::public.outcome when f.home_score<f.away_score then 'away'::public.outcome else 'draw'::public.outcome end
    else null end,settled_at=case when f.status='final' and f.home_score is not null and f.away_score is not null then now() else null end
  from public.weekly_submissions s,public.fixtures f where p.submission_id=s.id and p.fixture_id=f.id and s.competition_week_id=p_week_id and p.kind='casino';
  get diagnostics pick_count=row_count;

  delete from public.points_ledger l using public.picks p,public.weekly_submissions s
  where l.reference_type='pick' and l.reference_id=p.id and p.submission_id=s.id and s.competition_week_id=p_week_id and p.kind='casino'
    and l.type in ('holiday_casino_win','holiday_casino_loss','final_casino_win','final_casino_loss');
  insert into public.points_ledger(user_id,competition_week_id,type,reference_type,reference_id,amount,metadata,description)
  select s.user_id,p_week_id,
    (case when wk.half='first' then case when p.is_correct then 'holiday_casino_win' else 'holiday_casino_loss' end
      else case when p.is_correct then 'final_casino_win' else 'final_casino_loss' end end)::public.ledger_type,
    'pick',p.id,case when p.is_correct then round(p.stake*(p.odds-1),2) else -p.stake end,
    jsonb_build_object('fixture_id',p.fixture_id,'stake',p.stake,'odds',p.odds,'outcome',p.selected_outcome),
    case when p.is_correct then 'Casino winning bet (net profit)' else 'Casino lost stake' end
  from public.picks p join public.weekly_submissions s on s.id=p.submission_id
  where s.competition_week_id=p_week_id and p.kind='casino' and p.is_correct is not null;

  select count(*),count(*) filter(where status<>'final' or home_score is null or away_score is null)
  into fixture_count,remaining from public.fixtures where competition_week_id=p_week_id and is_eligible;
  if fixture_count>0 and remaining=0 then update public.competition_weeks set status='settled' where id=p_week_id; end if;
  return jsonb_build_object('settled',fixture_count>0 and remaining=0,'remaining',remaining,'picks',pick_count,'live',remaining>0);
end $$;
revoke all on function public.settle_competition_week(uuid) from public,anon;
grant execute on function public.settle_competition_week(uuid) to authenticated,service_role;

-- Casino players opt in. A missed day must never create automatic wagers.
alter function public.auto_submit_missing_weekly_picks(uuid) rename to auto_submit_regular_weekly_picks;
revoke all on function public.auto_submit_regular_weekly_picks(uuid) from public,anon,authenticated,service_role;
create or replace function public.auto_submit_missing_weekly_picks(p_week_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required'; end if;
  if exists(select 1 from public.competition_weeks where id=p_week_id and is_casino) then return jsonb_build_object('created',0,'skipped',true); end if;
  return public.auto_submit_regular_weekly_picks(p_week_id);
end $$;
revoke all on function public.auto_submit_missing_weekly_picks(uuid) from public,anon,authenticated;
grant execute on function public.auto_submit_missing_weekly_picks(uuid) to service_role;

commit;
