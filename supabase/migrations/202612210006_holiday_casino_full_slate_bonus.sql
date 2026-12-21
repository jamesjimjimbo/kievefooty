begin;

-- Keep the existing regular-week and individual Casino settlement logic intact.
alter function public.settle_competition_week(uuid) rename to settle_week_before_holiday_bonus;
revoke all on function public.settle_week_before_holiday_bonus(uuid) from public,anon,authenticated,service_role;

create function public.settle_competition_week(p_week_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb; awarded integer:=0;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' and not public.is_admin() then raise exception 'Admin access required'; end if;
  result:=public.settle_week_before_holiday_bonus(p_week_id);
  if not exists(select 1 from public.competition_weeks where id=p_week_id and number=17 and is_casino) then return result; end if;

  -- Only a completed Holiday Casino qualifies. Every eligible fixture must
  -- have a settled selection with a final stake of at least five points.
  with qualifiers as (
    select s.user_id
    from public.weekly_submissions s
    where s.competition_week_id=p_week_id
      and coalesce((result->>'settled')::boolean,false)
      and exists(select 1 from public.fixtures f where f.competition_week_id=p_week_id and f.is_eligible)
      and not exists(
        select 1 from public.fixtures f
        where f.competition_week_id=p_week_id and f.is_eligible
          and not exists(select 1 from public.picks p where p.submission_id=s.id and p.fixture_id=f.id and p.kind='casino' and p.stake>=5 and p.is_correct is not null)
      )
  ), removed as (
    delete from public.points_ledger l
    where l.competition_week_id=p_week_id and l.reference_type='casino_full_slate_bonus'
      and not exists(select 1 from qualifiers q where q.user_id=l.user_id)
  )
  insert into public.points_ledger(user_id,competition_week_id,type,reference_type,reference_id,amount,metadata,description)
  select user_id,p_week_id,'holiday_casino_win','casino_full_slate_bonus',p_week_id,10,
    jsonb_build_object('minimum_stake',5,'fixture_count',(select count(*) from public.fixtures where competition_week_id=p_week_id and is_eligible)),
    'Holiday Casino full-slate bonus — at least 5 points on every match'
  from qualifiers on conflict(user_id,type,reference_type,reference_id) do nothing;
  get diagnostics awarded=row_count;
  return result||jsonb_build_object('full_slate_bonuses_awarded',awarded);
end $$;
revoke all on function public.settle_competition_week(uuid) from public,anon;
grant execute on function public.settle_competition_week(uuid) to authenticated,service_role;

commit;
