begin;
create table public.casino_access_overrides (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
alter table public.casino_access_overrides enable row level security;
revoke all on public.casino_access_overrides from public,anon,authenticated;

create function public.get_casino_access_overrides()
returns table(user_id uuid) language sql stable security definer set search_path=public as $$
  select o.user_id from public.casino_access_overrides o where auth.uid() is not null;
$$;
revoke all on function public.get_casino_access_overrides() from public,anon;
grant execute on function public.get_casino_access_overrides() to authenticated;

create or replace function public.save_casino_pick(p_week_id uuid,p_fixture_id uuid,p_outcome public.outcome,p_stake numeric)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not public.casino_dues_paid() and not exists(
    select 1 from public.casino_access_overrides where user_id=auth.uid()
  ) then raise exception 'League dues must be paid before making Casino picks'; end if;
  return public.save_casino_pick_earned(p_week_id,p_fixture_id,p_outcome,p_stake);
end $$;

create or replace function public.enforce_casino_dues()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.kind='casino' and not exists(
    select 1 from public.weekly_submissions s where s.id=new.submission_id
    and (exists(select 1 from public.league_dues_2026_27 d where d.user_id=s.user_id)
      or exists(select 1 from public.casino_access_overrides o where o.user_id=s.user_id))
  ) then raise exception 'League dues must be paid before making Casino picks'; end if;
  return new;
end $$;

do $$ begin
  if (select count(*) from public.profiles where display_name='Harper')<>1 then raise exception 'Harper profile not unique'; end if;
  insert into public.casino_access_overrides(user_id) select id from public.profiles where display_name='Harper';
end $$;
commit;
