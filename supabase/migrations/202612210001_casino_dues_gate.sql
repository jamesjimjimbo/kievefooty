begin;

-- Only the commissioner/database administrator can record a payment.
create table public.league_dues_2026_27 (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  recorded_at timestamptz not null default now()
);
alter table public.league_dues_2026_27 enable row level security;
revoke all on public.league_dues_2026_27 from public,anon,authenticated;
insert into public.league_dues_2026_27(user_id) values
 ('523c0040-6605-4a48-ac4c-85e6a4cf82b0'), -- Ames
 ('a39150ae-cde6-4fae-8a27-ba4c13d33842'), -- Chicken Banana
 ('6d562c95-a96d-4bfd-8c65-0e4ea29d77c9'), -- FC Nate
 ('0212e15d-1a8a-445f-aaf2-05f93e87f3d8'), -- Geoff
 ('d0225edf-5783-4023-abe7-173d8b3332bd'), -- Jesse
 ('c6dc6f75-f821-4576-ba54-ed985e4eee6e'), -- Kellogg
 ('4899f74e-9e19-42a6-aff7-c5faafcc87d8'), -- Mac
 ('00a04e21-b3e0-404a-891c-3642076dcf76'), -- Maselli FC
 ('30cb7ded-70ba-43e8-9aea-6730754febe8'); -- Pistol

create function public.casino_dues_paid()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.league_dues_2026_27 where user_id=auth.uid());
$$;
revoke all on function public.casino_dues_paid() from public,anon;
grant execute on function public.casino_dues_paid() to authenticated;

alter function public.save_casino_pick(uuid,uuid,public.outcome,numeric) rename to save_casino_pick_earned;
revoke all on function public.save_casino_pick_earned(uuid,uuid,public.outcome,numeric) from public,anon,authenticated,service_role;

create function public.save_casino_pick(p_week_id uuid,p_fixture_id uuid,p_outcome public.outcome,p_stake numeric)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
  if not public.casino_dues_paid() then raise exception 'League dues must be paid before making Casino picks'; end if;
  return public.save_casino_pick_earned(p_week_id,p_fixture_id,p_outcome,p_stake);
end $$;
revoke all on function public.save_casino_pick(uuid,uuid,public.outcome,numeric) from public,anon;
grant execute on function public.save_casino_pick(uuid,uuid,public.outcome,numeric) to authenticated;

-- Defense in depth: guard any alternate insertion or alteration of a Casino stake.
-- Settlement only changes is_correct and so is unaffected by this trigger.
create function public.enforce_casino_dues()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.kind='casino' and not exists(
    select 1 from public.weekly_submissions s join public.league_dues_2026_27 d on d.user_id=s.user_id
    where s.id=new.submission_id
  ) then raise exception 'League dues must be paid before making Casino picks'; end if;
  return new;
end $$;
revoke all on function public.enforce_casino_dues() from public,anon,authenticated;
create trigger enforce_casino_dues before insert or update of kind,submission_id,fixture_id,selected_outcome,stake,odds
on public.picks for each row execute function public.enforce_casino_dues();

commit;
