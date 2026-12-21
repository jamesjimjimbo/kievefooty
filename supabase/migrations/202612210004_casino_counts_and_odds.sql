begin;

-- Anonymous aggregate only: never expose pre-kickoff selections or stakes.
create function public.get_casino_fixture_counts(p_week_id uuid)
returns table(fixture_id uuid,bettors bigint) language sql stable security definer set search_path=public as $$
  select f.id,count(distinct s.user_id)
  from public.fixtures f join public.competition_weeks w on w.id=f.competition_week_id
  left join public.picks p on p.fixture_id=f.id and p.kind='casino'
  left join public.weekly_submissions s on s.id=p.submission_id and s.competition_week_id=w.id
  where auth.uid() is not null and w.id=p_week_id and w.is_casino and f.is_eligible
  group by f.id;
$$;
revoke all on function public.get_casino_fixture_counts(uuid) from public,anon;
grant execute on function public.get_casino_fixture_counts(uuid) to authenticated;

-- Preserve the previously tested stake logic and existing saved prices. Only
-- freshly selected outcomes use two-decimal boosted odds from now on.
do $$
declare original text; revised text;
begin
  select pg_get_functiondef('public.save_casino_pick_earned(uuid,uuid,public.outcome,numeric)'::regprocedure) into original;
  revised:=replace(original,'*(1+wk.casino_odds_boost),3);','*(1+wk.casino_odds_boost),2);');
  if original=revised then raise exception 'Expected prior three-decimal pricing expression not found'; end if;
  execute revised;
end $$;

commit;
