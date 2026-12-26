import "server-only";
import type {SupabaseClient} from "@supabase/supabase-js";
import {CasinoPicks,type CasinoFixture,type CasinoBet,type CasinoBalance,type RevealedCasinoBet} from "./casino-picks";
import type {Outcome} from "@/lib/demo-data";

type CasinoWeek={id:string;label:string;status:string;start_date:string;end_date:string;casino_odds_boost?:number|string};
type FixtureRow={id:string;kickoff_at:string;status:string;is_gotw:boolean;home_score:number|null;away_score:number|null;home:{name:string}|null;away:{name:string}|null;fixture_odds:{captured_at:string;home:number|string;draw:number|string;away:number|string}[]};
type PickRow={fixture_id:string;selected_outcome:Outcome;stake:number|string;odds:number|string;is_correct:boolean|null;kind:string};
export async function CasinoPage({supabase,week,userId}:{supabase:SupabaseClient;week:CasinoWeek;userId:string}){
  const now=Date.now();
  const [fixturesResult,submissionResult,balanceResult,scoresResult,profileResult,duesResult,countResult,revealsResult,overridesResult]=await Promise.all([
    supabase.from("fixtures").select("id,kickoff_at,status,is_gotw,home_score,away_score,home:teams!fixtures_home_team_id_fkey(name),away:teams!fixtures_away_team_id_fkey(name),fixture_odds(captured_at,home,draw,away)").eq("competition_week_id",week.id).eq("is_eligible",true).order("kickoff_at"),
    supabase.from("weekly_submissions").select("picks(fixture_id,kind,selected_outcome,stake,odds,is_correct)").eq("competition_week_id",week.id).eq("user_id",userId).maybeSingle(),
    supabase.rpc("get_casino_balance"),
    supabase.rpc("get_weekly_scores",{p_week_id:week.id}),
    supabase.from("profiles").select("id,display_name,crest_url"),
    supabase.rpc("get_casino_dues_status"),
    supabase.rpc("get_casino_fixture_counts",{p_week_id:week.id}),
    supabase.from("weekly_submissions").select("user_id,picks(fixture_id,kind,selected_outcome,stake,odds,is_correct)").eq("competition_week_id",week.id).eq("picks.kind","casino"),
    supabase.rpc("get_casino_access_overrides"),
  ]);
  const boost=Number(week.casino_odds_boost??.05);
  const boostPrice=(price:number|string)=>Math.round(Math.round(Number(price)*1000)*(10000+Math.round(boost*10000))/100000)/100;
  const counts=new Map(((countResult.data??[]) as {fixture_id:string;bettors:number|string}[]).map(row=>[row.fixture_id,Number(row.bettors)]));
  const fixtures:CasinoFixture[]=(fixturesResult.data??[] as unknown[]).map(raw=>{
    const row=raw as unknown as FixtureRow;
    const latest=[...(row.fixture_odds??[])].filter(o=>Date.parse(o.captured_at)<=Date.now()).sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at))[0];
    return {id:row.id,home:row.home?.name??"Home",away:row.away?.name??"Away",kickoff:row.kickoff_at,status:row.status,featured:row.is_gotw,bettors:countResult.error?null:counts.get(row.id)??0,homeScore:row.home_score,awayScore:row.away_score,odds:latest?{home:boostPrice(latest.home),draw:boostPrice(latest.draw),away:boostPrice(latest.away)}:null};
  });
  const bets:CasinoBet[]=((submissionResult.data?.picks??[]) as PickRow[]).filter(p=>p.kind==="casino").map(p=>({fixtureId:p.fixture_id,outcome:p.selected_outcome,stake:Number(p.stake),odds:Number(p.odds),correct:p.is_correct}));
  const value=balanceResult.data as CasinoBalance|null;
  const balance=balanceResult.error||fixturesResult.error||submissionResult.error||!value?null:{earned:Number(value.earned),reserved:Number(value.reserved),available:Number(value.available)};
  const profileMap=new Map((profileResult.data??[]).map(p=>[p.id,p]));
  // RLS limits picks to kicked-off games for other players. Also enforce
  // kickoff here so the same public reveal applies to owners and admins.
  const kickedOff=new Set(fixtures.filter(f=>Date.parse(f.kickoff)<=now).map(f=>f.id));
  const reveals=new Map<string,RevealedCasinoBet[]>();
  for(const submission of revealsResult.data??[]){
    for(const pick of submission.picks as PickRow[]){
      if(!kickedOff.has(pick.fixture_id)||pick.kind!=="casino")continue;
      const rows=reveals.get(pick.fixture_id)??[];
      rows.push({playerId:submission.user_id,name:profileMap.get(submission.user_id)?.display_name??"Player",outcome:pick.selected_outcome,stake:Number(pick.stake),odds:Number(pick.odds)});
      reveals.set(pick.fixture_id,rows);
    }
  }
  for(const fixture of fixtures){
    if(kickedOff.has(fixture.id))fixture.revealedBets=revealsResult.error?null:(reveals.get(fixture.id)??[]).sort((a,b)=>a.name.localeCompare(b.name));
  }
  const dues=new Map(((duesResult.data??[]) as {user_id:string;paid:boolean}[]).map(row=>[row.user_id,row.paid]));
  const overrides=new Set((overridesResult.data??[]).map((row:{user_id:string})=>row.user_id));
  const leaderboard=((scoresResult.data??[]) as {user_id:string;display_name:string;weekly_score:number|string}[]).map(row=>({id:row.user_id,name:row.display_name,crestUrl:profileMap.get(row.user_id)?.crest_url??null,score:Number(row.weekly_score),paid:dues.get(row.user_id)??null,override:overrides.has(row.user_id)})).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
  return <CasinoPicks weekId={week.id} title={week.label} startDate={week.start_date} endDate={week.end_date} open={week.status==="open"} accessOverride={overrides.has(userId)} duesPaid={dues.get(userId)??null} boost={boost} fixtures={fixtures} bets={bets} balance={balance} leaderboard={leaderboard} me={userId}/>;
}
