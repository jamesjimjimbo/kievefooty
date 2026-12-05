begin;

-- Future default cards favor the longest available prices.
create or replace function public.auto_submit_missing_weekly_picks(p_week_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  wk public.competition_weeks;
  gotw_fixture public.fixtures;
  own_fixture public.fixtures;
  special_fixture public.fixtures;
  gotw_odds public.fixture_odds;
  gotw_outcome public.outcome := 'draw';
  own_outcome public.outcome := 'home';
  gotw_price numeric;
  own_price numeric;
  gotw_stake integer := 5;
  own_odds public.fixture_odds;
  special_odds public.fixture_odds;
  member record;
  submission uuid;
  created_count integer := 0;
  special_count integer := 0;
  odds_multiplier numeric := 1;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'Service role required'; end if;
  select * into wk from public.competition_weeks where id=p_week_id for update;
  if wk.id is null then raise exception 'Competition week not found'; end if;
  if not wk.is_active_betting_week or wk.status='settled' or now()<wk.lock_at then
    return jsonb_build_object('created',0,'special_created',0,'skipped',true);
  end if;

  select * into gotw_fixture from public.fixtures
  where competition_week_id=p_week_id and is_eligible and is_gotw order by kickoff_at,id limit 1;
  select * into own_fixture from public.fixtures
  where competition_week_id=p_week_id and is_eligible and not is_gotw and not is_manager_special order by kickoff_at,id limit 1;
  select * into special_fixture from public.fixtures
  where competition_week_id=p_week_id and is_eligible and is_manager_special order by kickoff_at,id limit 1;
  if gotw_fixture.id is null or own_fixture.id is null then raise exception 'Auto-pick fixtures are not configured'; end if;

  select * into gotw_odds from public.fixture_odds where fixture_id=gotw_fixture.id and (wk.lock_at<=timestamptz '2026-12-05 12:30:00+00' or captured_at<=wk.lock_at) order by captured_at desc,id limit 1;
  if wk.lock_at > timestamptz '2026-12-05 12:30:00+00' then
    gotw_stake:=1;
    select price.outcome,price.odds into gotw_outcome,gotw_price
    from (values ('home'::public.outcome,gotw_odds.home,1),('draw',gotw_odds.draw,2),('away',gotw_odds.away,3)) price(outcome,odds,priority)
    order by price.odds desc,price.priority limit 1;

    select f,p.outcome,p.odds into member
    from public.fixtures f
    cross join lateral (
      select o.home,o.draw,o.away from public.fixture_odds o
      where o.fixture_id=f.id and o.captured_at<=wk.lock_at order by o.captured_at desc,o.id limit 1
    ) o
    cross join lateral (values ('home'::public.outcome,o.home,1),('draw',o.draw,2),('away',o.away,3)) p(outcome,odds,priority)
    where f.competition_week_id=p_week_id and f.is_eligible and not f.is_gotw and not f.is_manager_special
    order by p.odds desc,f.kickoff_at,f.id,p.priority limit 1;
    own_fixture:=member.f;
    own_outcome:=member.outcome;
    own_price:=member.odds;
  else
    select * into own_odds from public.fixture_odds where fixture_id=own_fixture.id order by captured_at desc limit 1;
    gotw_price:=gotw_odds.draw;
    own_price:=own_odds.home;
  end if;
  if special_fixture.id is not null then
    select * into special_odds from public.fixture_odds where fixture_id=special_fixture.id order by captured_at desc limit 1;
  end if;
  if gotw_price is null or own_price is null or (special_fixture.id is not null and special_odds.id is null) then
    raise exception 'Auto-pick odds are not configured';
  end if;
  odds_multiplier:=case when wk.is_casino then 1+wk.casino_odds_boost else 1 end;

  for member in
    select p.id from public.profiles p
    where p.created_at<wk.lock_at and not exists(
      select 1 from public.weekly_submissions s where s.user_id=p.id and s.competition_week_id=p_week_id
    ) order by p.created_at,p.id
  loop
    submission:=null;
    insert into public.weekly_submissions(user_id,competition_week_id,source,submitted_at)
    values(member.id,p_week_id,'auto',wk.lock_at)
    on conflict(user_id,competition_week_id) do nothing returning id into submission;
    if submission is not null then
      insert into public.picks(submission_id,fixture_id,kind,selected_outcome,stake,odds) values
        (submission,gotw_fixture.id,'gotw',gotw_outcome,gotw_stake,odds_multiplier*gotw_price),
        (submission,own_fixture.id,'own',own_outcome,10-gotw_stake,odds_multiplier*own_price);
      created_count:=created_count+1;
    end if;
  end loop;

  if special_fixture.id is not null then
    insert into public.picks(submission_id,fixture_id,kind,selected_outcome,stake,odds)
    select s.id,special_fixture.id,'special','draw',5,special_odds.draw
    from public.weekly_submissions s
    where s.competition_week_id=p_week_id
      and s.source='manual'
      and not exists(
        select 1 from public.picks p where p.submission_id=s.id and p.kind='special'
      )
    on conflict do nothing;
    get diagnostics special_count=row_count;
  end if;

  return jsonb_build_object(
    'created',created_count,'special_created',special_count,
    'gotw_fixture_id',gotw_fixture.id,'own_fixture_id',own_fixture.id,'special_fixture_id',special_fixture.id
  );
end
$$;

revoke all on function public.auto_submit_missing_weekly_picks(uuid) from public,anon,authenticated;
grant execute on function public.auto_submit_missing_weekly_picks(uuid) to service_role;

commit;
