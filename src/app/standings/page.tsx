import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StandingsBoard,type ChallengeHistory,type StandingPlayer } from "@/components/standings-board";
import { createClient } from "@/lib/supabase/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {featuredStreakMap,type FeaturedStreakSubmission} from "@/lib/featured-streaks";
import {loadSpecialBets} from "@/components/special-bets-grid";
import {seasonProjectionRows,type ProjectionMarket,type ProjectionEntry,type ProjectionTableRow} from "@/lib/season-projections";
export const metadata:Metadata={title:"Standings"};export const dynamic="force-dynamic";
type HistoryRow={
  week_number:number;week_label:string;week_end:string;user_id:string;display_name:string;
  first_score:number|string;second_score:number|string;full_score:number|string;accuracy_rate:number|string;
};
type ChallengeRow={
  id:string;challenger_id:string;opponent_id:string;challenger_weekly_net:number|string|null;opponent_weekly_net:number|string|null;settled_at:string|null;
  week:{number:number;label:string;lock_at:string}|null;
  challenger:{display_name:string;crest_url:string|null}|null;opponent:{display_name:string;crest_url:string|null}|null;
};
type BonusLedgerRow={user_id:string;type:string;amount:number|string};
async function loadScoreBuckets(){
  try{
    const admin=createAdminClient();
    const buckets=new Map<string,{streaksChallenges:number;firstCasino:number;secondCasino:number}>();
    for(let offset=0;;offset+=500){
      const {data,error}=await admin.from("points_ledger").select("user_id,type,amount").in("type",["challenge_win","challenge_loss","streak_bonus","holiday_casino_win","holiday_casino_loss","final_casino_win","final_casino_loss"]).order("id").range(offset,offset+499);
      if(error)return null;
      for(const entry of (data??[]) as BonusLedgerRow[]){
        const bucket=buckets.get(entry.user_id)??{streaksChallenges:0,firstCasino:0,secondCasino:0};
        const amount=Number(entry.amount);
        if(entry.type.startsWith("holiday_casino"))bucket.firstCasino+=amount;
        else if(entry.type.startsWith("final_casino"))bucket.secondCasino+=amount;
        else bucket.streaksChallenges+=amount;
        buckets.set(entry.user_id,bucket);
      }
      if((data??[]).length<500)return buckets;
    }
  }catch{return null;}
}
export default async function Page(){
  const supabase=await createClient();if(!supabase)redirect("/auth/sign-in");
  const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/auth/sign-in");
  const [{data:first},{data:second},{data:overall},{data:projected},{data:accuracyData},{data:historyData},{data:profiles},{data:challengeData},scoreBuckets,marketResult,entryResult,tableResult]=await Promise.all([
    supabase.rpc("get_standings",{p_half:"first"}),supabase.rpc("get_standings",{p_half:"second"}),supabase.rpc("get_standings",{p_half:null}),supabase.rpc("get_projected_standings"),
    supabase.from("weekly_submissions").select("user_id,week:competition_weeks(number,start_date),picks(kind,is_correct)"),
    supabase.rpc("get_standings_history"),
    supabase.from("profiles").select("id,display_name,crest_url"),
    supabase.from("challenges").select("id,challenger_id,opponent_id,challenger_weekly_net,opponent_weekly_net,settled_at,week:competition_weeks(number,label,lock_at),challenger:profiles!challenges_challenger_id_fkey(display_name,crest_url),opponent:profiles!challenges_opponent_id_fkey(display_name,crest_url)").order("created_at",{ascending:false}),
    loadScoreBuckets(),
    supabase.from("season_markets").select("id,slug,title,status,lock_at,final_option_ids,current_option_ids,points_per_correct,wrong_points,stake_points,scoring_type,season_market_options(id,label,odds)").order("display_order"),
    supabase.from("season_market_entries").select("market_id,user_id,option_ids"),
    supabase.from("league_table_snapshots").select("position,team_name").order("captured_at",{ascending:false}).order("position").limit(20),
  ]);
  const sideBets=await loadSpecialBets(supabase,profiles??[]);
  const forecastReady=!marketResult.error&&!entryResult.error&&!tableResult.error&&!sideBets.unavailable;
  const forecasts=forecastReady?seasonProjectionRows((marketResult.data??[]) as unknown as ProjectionMarket[],(entryResult.data??[]) as ProjectionEntry[],(tableResult.data??[]) as ProjectionTableRow[]):[];
  const streaks=featuredStreakMap((accuracyData??[]) as unknown as FeaturedStreakSubmission[]);
  const crestMap=new Map((profiles??[]).map(profile=>[profile.id,profile.crest_url as string|null]));
  const map=new Map<string,StandingPlayer>();
  for(const row of overall??[])map.set(row.user_id,{id:row.user_id,name:row.display_name,crestUrl:crestMap.get(row.user_id)??null,initials:row.display_name.split(/\s+/).map((x:string)=>x[0]).join("").slice(0,2).toUpperCase(),first:0,second:0,overall:Number(row.score),projected:Number(row.score),seasonProjection:0,accuracyCorrect:0,accuracyTotal:0,featuredStreak:streaks.get(row.user_id)??0,me:row.user_id===user.id});
  for(const row of first??[]){const p=map.get(row.user_id);if(p)p.first=Number(row.score)}
  for(const row of second??[]){const p=map.get(row.user_id);if(p)p.second=Number(row.score)}
  if(scoreBuckets)for(const player of map.values()){
    const bucket=scoreBuckets.get(player.id)??{streaksChallenges:0,firstCasino:0,secondCasino:0};
    const round=(value:number)=>Math.round(value*100)/100;
    // Reclassify already-credited side bets into the competition column, so the
    // full table and Competitions summary have the same grouping without double counting.
    const specialInHalf=(half:string)=>sideBets.unavailable?0:sideBets.rows.filter(row=>row.half===half).reduce((sum,row)=>sum+(row.cells.get(player.id)?.points??0),0);
    const firstNormal=round(player.first-specialInHalf("first")),secondNormal=round(player.second-specialInHalf("second"));
    const competition=round(player.overall-firstNormal-secondNormal-bucket.streaksChallenges-bucket.firstCasino-bucket.secondCasino);
    const extra=forecastReady?round(forecasts.filter(row=>!row.settled).reduce((sum,row)=>sum+(row.values.get(player.id)??0),0)):undefined;
    player.breakdown={...bucket,firstNormal,secondNormal,competition,forecast:extra===undefined?undefined:round(competition+extra)};
  }
  for(const row of projected??[]){const p=map.get(row.user_id);if(p){p.projected=Number(row.score);p.seasonProjection=Number(row.season_projection)}}
  for(const submission of (accuracyData??[]) as unknown as FeaturedStreakSubmission[]){
    const player=map.get(submission.user_id);if(!player)continue;
    for(const pick of submission.picks??[]){if(pick.is_correct===null)continue;player.accuracyTotal+=1;if(pick.is_correct)player.accuracyCorrect+=1}
  }
  const historyRows=((historyData??[]) as HistoryRow[]).map(row=>({
    ...row,
    first_score:Number(row.first_score),second_score:Number(row.second_score),
    full_score:Number(row.full_score),accuracy_rate:Number(row.accuracy_rate),
  }));
  const challengeHistory=((challengeData??[]) as unknown as ChallengeRow[])
    .filter(row=>Boolean(row.week&&Date.now()>=Date.parse(row.week.lock_at)))
    .map((row):ChallengeHistory=>({id:row.id,weekNumber:row.week?.number??0,weekLabel:row.week?.label??"Competition week",challengerId:row.challenger_id,challenger:row.challenger?.display_name??"Player",challengerCrestUrl:row.challenger?.crest_url??null,opponentId:row.opponent_id,opponent:row.opponent?.display_name??"Player",opponentCrestUrl:row.opponent?.crest_url??null,challengerNet:row.challenger_weekly_net===null?null:Number(row.challenger_weekly_net),opponentNet:row.opponent_weekly_net===null?null:Number(row.opponent_weekly_net),settled:Boolean(row.settled_at)}));
  return <StandingsBoard players={[...map.values()]} history={historyRows} challenges={challengeHistory}/>;
}
