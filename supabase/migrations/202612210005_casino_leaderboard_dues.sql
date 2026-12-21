begin;

-- Expose only the league's already-public paid/unpaid badge, not payment data.
create function public.get_casino_dues_status()
returns table(user_id uuid,paid boolean) language sql stable security definer set search_path=public as $$
  select p.id,d.user_id is not null
  from public.profiles p left join public.league_dues_2026_27 d on d.user_id=p.id
  where auth.uid() is not null;
$$;
revoke all on function public.get_casino_dues_status() from public,anon;
grant execute on function public.get_casino_dues_status() to authenticated;

commit;
