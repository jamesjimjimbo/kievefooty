begin;

-- Official festive schedule: https://www.premierleague.com/en/news/4713230
-- Market prices, before the Casino boost: https://www.oddalerts.com/leagues/england/premier-league/odds
-- Three Jan 2 games have no quoted market yet; leave them unpriced.
create temporary table holiday_card(kickoff timestamptz,home_name text,away_name text,h numeric,d numeric,a numeric) on commit drop;
insert into holiday_card values
 ('2026-12-26 12:30+00','Aston Villa','Leeds United',2.44,3.58,3.25),
 ('2026-12-26 15:00+00','Everton','Sunderland',1.92,3.68,4.8),
 ('2026-12-26 15:00+00','Fulham','Brighton & Hove Albion',4.3,3.8,1.97),
 ('2026-12-26 15:00+00','Tottenham Hotspur','Bournemouth',2.29,3.75,3.4),
 ('2026-12-26 15:00+00','Ipswich Town','Brentford',4.8,4.3,1.81),
 ('2026-12-26 17:30+00','Hull City','Liverpool',6.4,4.73,1.61),
 ('2026-12-26 20:00+00','Newcastle United','Manchester City',4,4.2,1.92),
 ('2026-12-27 14:00+00','Coventry City','Chelsea',5.1,4.6,1.72),
 ('2026-12-27 16:30+00','Manchester United','Nottingham Forest',2.23,3.9,3.5),
 ('2026-12-27 19:00+00','Crystal Palace','Arsenal',7.4,5,1.48),
 ('2026-12-29 19:30+00','Hull City','Leeds United',5.3,3.85,1.77),
 ('2026-12-29 19:30+00','Tottenham Hotspur','Brighton & Hove Albion',2.73,3.75,2.67),
 ('2026-12-29 20:15+00','Everton','Manchester City',5.08,4.36,1.7),
 ('2026-12-30 19:30+00','Fulham','Arsenal',5.6,4.21,1.67),
 ('2026-12-30 19:30+00','Manchester United','Sunderland',1.72,4.1,5.5),
 ('2026-12-30 19:30+00','Coventry City','Brentford',4.26,4.16,1.88),
 ('2026-12-30 19:30+00','Crystal Palace','Bournemouth',3.78,3.96,2),
 ('2026-12-30 19:30+00','Newcastle United','Nottingham Forest',2.24,3.8,3.45),
 ('2026-12-30 20:15+00','Ipswich Town','Chelsea',4.61,4.31,1.76),
 ('2026-12-30 20:15+00','Aston Villa','Liverpool',2.75,4.2,2.46),
 ('2027-01-01 20:00+00','Leeds United','Everton',1.86,3.71,4.84),
 ('2027-01-02 12:30+00','Brighton & Hove Albion','Manchester United',1.8,4.15,4.51),
 ('2027-01-02 15:00+00','Arsenal','Ipswich Town',null,null,null),
 ('2027-01-02 15:00+00','Brentford','Crystal Palace',null,null,null),
 ('2027-01-02 15:00+00','Liverpool','Coventry City',1.32,5.3,9.75),
 ('2027-01-02 15:00+00','Nottingham Forest','Fulham',null,null,null),
 ('2027-01-02 15:00+00','Sunderland','Hull City',2.05,3.57,4.09),
 ('2027-01-02 17:30+00','Bournemouth','Aston Villa',2.39,3.7,3.05);

-- Finalize the preceding regular week only if the final score is not already saved.
-- Source: https://www.skysports.com/football/chelsea-vs-aston-villa/559598
select set_config('request.jwt.claims','{"role":"service_role"}',true);
update public.fixtures f set status='final',home_score=0,away_score=2,result_source='manual: Sky Sports',result_updated_at=now()
from public.competition_weeks w,public.teams h,public.teams a
where f.competition_week_id=w.id and w.number=16 and f.home_team_id=h.id and h.name='Chelsea'
and f.away_team_id=a.id and a.name='Aston Villa' and f.status<>'final';
select public.settle_competition_week(id) from public.competition_weeks where number=16 and status<>'settled';
do $$ begin
 if not exists(select 1 from public.competition_weeks where number=16 and status='settled') then raise exception 'First-half finale is not settled'; end if;
 if exists(select 1 from public.competition_weeks where number=17 or is_casino) then raise exception 'Casino already exists; inspect before changing'; end if;
end $$;

insert into public.competition_weeks(number,label,start_date,end_date,lock_at,half,status,is_active_betting_week,notes,is_casino,competition_code,casino_odds_boost)
values(17,'Holiday Casino','2026-12-21','2027-01-02','2026-12-26 12:30+00','first','open',true,'Earned balance only; 5% odds boost. Official PL festive fixtures; prices captured Dec 21 from OddAlerts.','true','PL',0.05);

insert into public.fixtures(competition_week_id,home_team_id,away_team_id,kickoff_at,status,is_eligible,is_gotw,provider_competition_code)
select w.id,h.id,a.id,c.kickoff,'scheduled',true,c.home_name='Newcastle United' and c.away_name='Manchester City','PL'
from holiday_card c join public.teams h on h.name=c.home_name join public.teams a on a.name=c.away_name
cross join public.competition_weeks w where w.number=17;

insert into public.fixture_odds(fixture_id,home,draw,away,captured_at,is_closing)
select f.id,c.h,c.d,c.a,now(),false from holiday_card c join public.teams h on h.name=c.home_name join public.teams a on a.name=c.away_name
join public.fixtures f on f.home_team_id=h.id and f.away_team_id=a.id and f.kickoff_at=c.kickoff
join public.competition_weeks w on w.id=f.competition_week_id and w.number=17 where c.h is not null;

do $$ begin
 if (select count(*) from public.fixtures f join public.competition_weeks w on w.id=f.competition_week_id where w.number=17)<>28 then raise exception 'Missing Casino fixtures'; end if;
 if (select count(*) from public.fixture_odds o join public.fixtures f on f.id=o.fixture_id join public.competition_weeks w on w.id=f.competition_week_id where w.number=17)<>25 then raise exception 'Missing Casino prices'; end if;
end $$;
commit;
