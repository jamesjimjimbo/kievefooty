begin;

update public.competition_weeks
set is_active_betting_week=false
where number<>13 and is_active_betting_week;

insert into public.competition_weeks(
  number,label,start_date,end_date,lock_at,half,status,
  is_active_betting_week,notes,is_casino,competition_code
)
values (
  13,'London After Dark','2026-12-01','2026-12-03',
  '2026-12-01 20:00:00+00','first','open',true,
  'Premier League midweek fixtures for 1-3 December 2026',false,'PL'
)
on conflict(number) do update set
  label=excluded.label,start_date=excluded.start_date,end_date=excluded.end_date,
  lock_at=excluded.lock_at,half=excluded.half,
  status=case when public.competition_weeks.status='settled' then 'settled'::public.week_status else excluded.status end,
  is_active_betting_week=excluded.is_active_betting_week,notes=excluded.notes,
  is_casino=excluded.is_casino,competition_code=excluded.competition_code;

with matchweek(home_name,away_name,kickoff_at,is_gotw) as (values
  ('Coventry City','Ipswich Town','2026-12-01 20:00:00+00'::timestamptz,false),
  ('Chelsea','Crystal Palace','2026-12-02 19:30:00+00'::timestamptz,false),
  ('Hull City','Nottingham Forest','2026-12-02 19:30:00+00'::timestamptz,false),
  ('Liverpool','Sunderland','2026-12-02 19:30:00+00'::timestamptz,false),
  ('Manchester City','Leeds United','2026-12-02 19:30:00+00'::timestamptz,false),
  ('Aston Villa','Everton','2026-12-02 20:15:00+00'::timestamptz,false),
  ('Bournemouth','Brighton & Hove Albion','2026-12-02 20:15:00+00'::timestamptz,false),
  ('Brentford','Arsenal','2026-12-02 20:15:00+00'::timestamptz,false),
  ('Newcastle United','Manchester United','2026-12-02 20:15:00+00'::timestamptz,false),
  ('Tottenham Hotspur','Fulham','2026-12-03 20:00:00+00'::timestamptz,true)
)
insert into public.fixtures(competition_week_id,home_team_id,away_team_id,kickoff_at,status,is_eligible,is_gotw)
select w.id,home.id,away.id,m.kickoff_at,'scheduled',true,m.is_gotw
from matchweek m
join public.competition_weeks w on w.number=13
join public.teams home on home.name=m.home_name
join public.teams away on away.name=m.away_name
where not exists(
  select 1 from public.fixtures f
  where f.competition_week_id=w.id and f.home_team_id=home.id and f.away_team_id=away.id
);

update public.fixtures f set is_gotw=false
from public.competition_weeks w
where f.competition_week_id=w.id and w.number=13 and f.is_gotw;

update public.fixtures f set is_gotw=true,is_eligible=true
from public.competition_weeks w,public.teams home,public.teams away
where f.competition_week_id=w.id and w.number=13
  and f.home_team_id=home.id and home.name='Tottenham Hotspur'
  and f.away_team_id=away.id and away.name='Fulham';

-- Best available full-time result prices captured from Oddschecker on 30 Nov.
with prices(home_name,away_name,home_price,draw_price,away_price) as (values
  ('Coventry City','Ipswich Town',2.40::numeric,3.60::numeric,3.00::numeric),
  ('Chelsea','Crystal Palace',1.60,4.60,5.25),
  ('Hull City','Nottingham Forest',4.00,3.60,1.95),
  ('Liverpool','Sunderland',1.333,6.00,10.00),
  ('Manchester City','Leeds United',1.684,4.333,5.20),
  ('Aston Villa','Everton',2.00,3.75,3.75),
  ('Bournemouth','Brighton & Hove Albion',2.20,3.70,3.30),
  ('Brentford','Arsenal',4.30,3.75,1.95),
  ('Newcastle United','Manchester United',2.25,4.00,3.00),
  ('Tottenham Hotspur','Fulham',1.75,3.90,5.00)
)
insert into public.fixture_odds(fixture_id,home,draw,away,captured_at,is_closing)
select f.id,p.home_price,p.draw_price,p.away_price,'2026-11-30 18:00:00+00',false
from prices p
join public.teams home on home.name=p.home_name
join public.teams away on away.name=p.away_name
join public.competition_weeks w on w.number=13
join public.fixtures f
  on f.competition_week_id=w.id and f.home_team_id=home.id and f.away_team_id=away.id
where not exists(
  select 1 from public.fixture_odds o
  where o.fixture_id=f.id and o.captured_at='2026-11-30 18:00:00+00'
);

commit;
