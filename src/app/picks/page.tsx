import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PicksFlow,StandingsSnapshot,HomeSpecials,type PicksPageData } from "@/components/picks-flow";
import { HOME_SPECIAL_SLUGS } from "@/lib/home-specials";
import { AppShell } from "@/components/app-shell";
import { SeasonMarketCard,type SeasonMarket } from "@/components/season-market-card";
import { createClient } from "@/lib/supabase/server";
import type { Fixture, Outcome } from "@/lib/demo-data";
import type { WeeklyConversation,WeeklyReaction } from "@/lib/weekly-conversations";
import {featuredStreakMap,type FeaturedStreakSubmission} from "@/lib/featured-streaks";
import {CasinoPage} from "@/components/casino-page";
export const metadata:Metadata={title:"Picks"};export const dynamic="force-dynamic";
type OddsRow={home:number|string;draw:number|string;away:number|string;captured_at:string};
type FixtureRow={id:string;kickoff_at:string;is_gotw:boolean;is_manager_special:boolean;status:string;home_score:number|null;away_score:number|null;home:{name:string}|null;away:{name:string}|null;fixture_odds:OddsRow[]};
type ProfileRow={id:string;display_name:string;crest_url:string|null;created_at:string};
type ChallengeRow={opponent_id:string};
type WeekChallengeRow={
  id:string;challenger_id:string;opponent_id:string;challenger_weekly_net:number|string|null;opponent_weekly_net:number|string|null;
  challenger:{display_name:string;crest_url:string|null}|null;opponent:{display_name:string;crest_url:string|null}|null;
};
type StandingRow={user_id:string;display_name:string;score:number|string};
type ProjectedStandingRow=StandingRow&{season_projection:number|string};
type LeagueSubmissionRow={
  id:string;user_id:string;source:"manual"|"auto";commentary:string|null;profiles:{display_name:string;crest_url:string|null}|null;
  picks:{fixture_id:string;kind:"gotw"|"own"|"special";selected_outcome:Outcome;stake:number|string;odds:number|string;is_correct:boolean|null}[];
};
type ReactionRow={submission_id:string;user_id:string;reaction:WeeklyReaction};
type ReplyRow={id:string;submission_id:string;user_id:string;body:string;created_at:string;profiles:{display_name:string;crest_url:string|null}|null};
type PreviousSubmissionRow={
  user_id:string;profiles:{display_name:string;crest_url:string|null}|null;
  picks:{stake:number|string;odds:number|string;is_correct:boolean|null}[];
};
type PreviousWeekScoreRow={user_id:string;weekly_score:number|string};
type PollRow={
  id:string;slug:string;title:string;description:string;selection_help:string;min_selections:number;max_selections:number;
  payout_label:string;lock_at:string;status:string;
  season_market_options:{id:string;label:string;sort_order:number;odds:number|string|null}[];
  season_market_entries:{option_ids:string[]}[];
};
function hasWeekLocked(lockAt:string){return new Date().getTime()>=Date.parse(lockAt)}

function mapPoll(row:PollRow):SeasonMarket{
  const selected=row.season_market_entries?.[0]?.option_ids??[];
  return {
    id:row.id,slug:row.slug,title:row.title,description:row.description,
    selectionHelp:row.selection_help,minSelections:row.min_selections,maxSelections:row.max_selections,
    payoutLabel:row.payout_label,
    lockLabel:`${new Intl.DateTimeFormat("en-US",{weekday:"long",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(row.lock_at))} ET`,
    status:row.status==="open"&&Date.now()>=Date.parse(row.lock_at)?"locked":row.status,
    selected,completed:selected.length>0,
    options:[...(row.season_market_options??[])].sort((a,b)=>a.sort_order-b.sort_order).map(option=>({...option,odds:option.odds===null?null:Number(option.odds)})),
  };
}

export default async function PicksPage(){
  const supabase=await createClient();if(!supabase)redirect("/auth/sign-in?error=Supabase+is+not+configured");
  const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/auth/sign-in");
  const {data:openWeek}=await supabase.from("competition_weeks").select("*").eq("status","open").eq("is_active_betting_week",true).order("number").limit(1).maybeSingle();
  const {data:lockedWeek}=openWeek?{data:null}:await supabase.from("competition_weeks").select("*").eq("status","locked").eq("is_active_betting_week",true).order("number",{ascending:false}).limit(1).maybeSingle();
  const week=openWeek??lockedWeek;
  if(week?.is_casino)return <CasinoPage supabase={supabase} week={week} userId={user.id}/>;
  const {data:homeSpecialRows}=await supabase.from("season_markets").select("id,slug,title,description,selection_help,min_selections,max_selections,payout_label,lock_at,status,season_market_options(id,label,sort_order,odds),season_market_entries(option_ids)").in("slug",HOME_SPECIAL_SLUGS).eq("season_market_entries.user_id",user.id).order("lock_at");
  const homeSpecials=((homeSpecialRows??[]) as unknown as PollRow[]).map(mapPoll);
  if(!week){
    const [{data:poll},{data:idleProfiles},{data:idleFirst},{data:idleSecond},{data:idleOverall},{data:idleProjected},{data:lastSettled}]=await Promise.all([
      supabase.from("season_markets").select("id,slug,title,description,selection_help,min_selections,max_selections,payout_label,lock_at,status,season_market_options(id,label,sort_order,odds),season_market_entries(option_ids)").eq("slug","next-usmnt-manager").eq("season_market_entries.user_id",user.id).maybeSingle(),
      supabase.from("profiles").select("id,display_name,crest_url"),
      supabase.rpc("get_standings",{p_half:"first"}),
      supabase.rpc("get_standings",{p_half:"second"}),
      supabase.rpc("get_standings",{p_half:null}),
      supabase.rpc("get_projected_standings"),
      supabase.from("competition_weeks").select("id,number").eq("status","settled").order("start_date",{ascending:false}).limit(1).maybeSingle(),
    ]);
    if(!poll&&!homeSpecials.length)return <PicksFlow data={null}/>;
    const {data:lastScores}=lastSettled?await supabase.rpc("get_weekly_scores",{p_week_id:lastSettled.id}):{data:[]};
    const idleCrests=new Map((idleProfiles??[]).map(profile=>[profile.id,profile.crest_url]));
    const idleLastWeek=new Map(((lastScores??[]) as PreviousWeekScoreRow[]).map(entry=>[entry.user_id,Number(entry.weekly_score)]));
    const idleStanding=(row:StandingRow)=>({id:row.user_id,name:row.display_name,crestUrl:idleCrests.get(row.user_id)??null,score:Number(row.score),lastWeek:Math.round((idleLastWeek.get(row.user_id)??0)*100)/100,featuredStreak:0,me:row.user_id===user.id});
    const idleStandings:PicksPageData["standings"]={
      first:((idleFirst??[]) as StandingRow[]).map(idleStanding),
      second:((idleSecond??[]) as StandingRow[]).map(idleStanding),
      overall:((idleOverall??[]) as StandingRow[]).map(idleStanding),
      projected:((idleProjected??idleOverall??[]) as ProjectedStandingRow[]).map(row=>({...idleStanding(row),seasonProjection:Number(row.season_projection??0)})),
    };
    const market=poll?mapPoll(poll as unknown as PollRow):null;
    return <AppShell><main className="content content-wide picks-page">
      <div className="picks-layout"><div><HomeSpecials markets={homeSpecials}/>{market&&<div className="market-grid"><SeasonMarketCard market={market}/></div>}</div><aside className="picks-sidebar"><StandingsSnapshot rows={idleStandings} previousWeekNumber={lastSettled?.number}/></aside></div>
    </main></AppShell>;
  }
  const locked=week.status!=="open"||hasWeekLocked(week.lock_at);
  const [{data:previousWeek},{data:activePoll}]=await Promise.all([
    supabase.from("competition_weeks").select("id,number,label").eq("status","settled").lt("start_date",week.start_date).order("start_date",{ascending:false}).limit(1).maybeSingle(),
    supabase.from("season_markets").select("id,slug,title,description,selection_help,min_selections,max_selections,payout_label,lock_at,status,season_market_options(id,label,sort_order,odds),season_market_entries(option_ids)").eq("slug","next-usmnt-manager").eq("status","open").gt("lock_at",new Date().toISOString()).eq("season_market_entries.user_id",user.id).maybeSingle(),
  ]);
  const [{data:rows},{data:submission},{data:ledger},{data:profiles},{data:challenges},{data:firstStandings},{data:secondStandings},{data:overallStandings},{data:projectedStandings},{data:leagueSubmissions},{data:previousSubmissions},{data:previousLedger},{data:weekChallenges},{data:streakData}]=await Promise.all([
    supabase.from("fixtures").select("id,kickoff_at,is_gotw,is_manager_special,status,home_score,away_score,home:teams!fixtures_home_team_id_fkey(name),away:teams!fixtures_away_team_id_fkey(name),fixture_odds(home,draw,away,captured_at)").eq("competition_week_id",week.id).eq("is_eligible",true).order("kickoff_at"),
    supabase.from("weekly_submissions").select("source,commentary,picks(fixture_id,kind,selected_outcome,stake)").eq("user_id",user.id).eq("competition_week_id",week.id).maybeSingle(),
    supabase.from("points_ledger").select("amount").eq("user_id",user.id),
    supabase.from("profiles").select("id,display_name,crest_url,created_at").order("display_name"),
    // A challenge can be used against each opponent only once for the entire season.
    supabase.from("challenges").select("opponent_id").eq("challenger_id",user.id),
    supabase.rpc("get_standings",{p_half:"first"}),
    supabase.rpc("get_standings",{p_half:"second"}),
    supabase.rpc("get_standings",{p_half:null}),
    supabase.rpc("get_projected_standings"),
    supabase.from("weekly_submissions").select("id,user_id,source,commentary,profiles(display_name,crest_url),picks(fixture_id,kind,selected_outcome,stake,odds,is_correct)").eq("competition_week_id",week.id),
    previousWeek
      ? supabase.from("weekly_submissions").select("user_id,profiles(display_name,crest_url),picks(stake,odds,is_correct)").eq("competition_week_id",previousWeek.id)
      : Promise.resolve({data:[]}),
    previousWeek
      ? supabase.rpc("get_weekly_scores",{p_week_id:previousWeek.id})
      : Promise.resolve({data:[]}),
    supabase.from("challenges").select("id,challenger_id,opponent_id,challenger_weekly_net,opponent_weekly_net,challenger:profiles!challenges_challenger_id_fkey(display_name,crest_url),opponent:profiles!challenges_opponent_id_fkey(display_name,crest_url)").eq("competition_week_id",week.id),
    supabase.from("weekly_submissions").select("user_id,week:competition_weeks(number,start_date),picks(kind,is_correct)"),
  ]);
  const featuredStreaks=featuredStreakMap((streakData??[]) as unknown as FeaturedStreakSubmission[]);
  const fixtureRows=(rows??[]) as unknown as FixtureRow[];
  const leagueRows=(leagueSubmissions??[]) as unknown as LeagueSubmissionRow[];
  let conversationRows:WeeklyConversation[]=[];
  const commented=leagueRows.filter(row=>Boolean(row.commentary?.trim()));
  if(locked&&commented.length){
    const ids=commented.map(row=>row.id);
    const [{data:reactionData},{data:replyData}]=await Promise.all([
      supabase.from("weekly_comment_reactions").select("submission_id,user_id,reaction").in("submission_id",ids),
      supabase.from("weekly_comment_replies").select("id,submission_id,user_id,body,created_at,profiles(display_name,crest_url)").in("submission_id",ids).order("created_at"),
    ]);
    const reactions=(reactionData??[]) as ReactionRow[];const replies=(replyData??[]) as unknown as ReplyRow[];
    conversationRows=commented.map(row=>({submissionId:row.id,userId:row.user_id,name:row.profiles?.display_name??"Player",crestUrl:row.profiles?.crest_url??null,commentary:row.commentary??"",reactions:reactions.filter(item=>item.submission_id===row.id).map(item=>({userId:item.user_id,reaction:item.reaction})),replies:replies.filter(item=>item.submission_id===row.id).map(item=>({id:item.id,userId:item.user_id,name:item.profiles?.display_name??"Player",crestUrl:item.profiles?.crest_url??null,body:item.body,createdAt:item.created_at}))}));
  }
  const latestOddsCapture=fixtureRows.flatMap(row=>row.fixture_odds??[])
    .map(odds=>odds.captured_at)
    .sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
  const oddsMultiplier=week.is_casino?1+Number(week.casino_odds_boost??0.05):1;
  const fixtures:Fixture[]=fixtureRows.map(row=>{
    const latest=[...(row.fixture_odds??[])].sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at))[0];
    return {id:row.id,home:row.home?.name??"Home",away:row.away?.name??"Away",kickoff:new Intl.DateTimeFormat("en-US",{weekday:"short",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(row.kickoff_at)),kickoffAt:row.kickoff_at,gotw:row.is_gotw,special:row.is_manager_special,status:row.status,homeScore:row.home_score,awayScore:row.away_score,odds:{home:oddsMultiplier*Number(latest?.home??1),draw:oddsMultiplier*Number(latest?.draw??1),away:oddsMultiplier*Number(latest?.away??1)}};
  });
  const batesColbyFixture=fixtures.find(fixture=>fixture.home==="Colby"&&fixture.away==="Bates");
  const batesColbyLocked=Boolean(batesColbyFixture?.kickoffAt&&Date.now()>=Date.parse(batesColbyFixture.kickoffAt));
  const batesColbyPicks=batesColbyFixture?leagueRows.flatMap(row=>row.picks.filter(pick=>pick.fixture_id===batesColbyFixture.id).map(pick=>({
    userId:row.user_id,name:row.profiles?.display_name??"Player",crestUrl:row.profiles?.crest_url??null,outcome:pick.selected_outcome,
    odds:Number(pick.odds),stake:Number(pick.stake),isCorrect:pick.is_correct,
  }))):[];
  const batesColbyBackers=new Set(batesColbyPicks.map(pick=>pick.userId));
  const existing=(submission?.picks??[]) as {fixture_id:string;kind:"gotw"|"own"|"special";selected_outcome:Outcome;stake:number}[];
  const standingRows=(overallStandings??[]) as StandingRow[];
  const rank=Math.max(1,standingRows.findIndex(row=>row.user_id===user.id)+1);
  const used=new Set(((challenges??[]) as ChallengeRow[]).map(c=>c.opponent_id));
  const profileRows=(profiles??[]) as ProfileRow[];const crestMap=new Map(profileRows.map(profile=>[profile.id,profile.crest_url]));
  const eligibleProfiles=profileRows.filter(profile=>Date.parse(profile.created_at)<Date.parse(week.lock_at));
  const submissionByPlayer=new Map(leagueRows.map(row=>[row.user_id,row.source]));
  const opponentRows=profileRows.filter(profile=>profile.id!==user.id);
  const fixtureNames=new Map(fixtures.map(f=>[f.id,`${f.home} vs ${f.away}`]));
  const previousResults=((previousSubmissions??[]) as unknown as PreviousSubmissionRow[])
    .map(row=>({
      id:row.user_id,
      name:row.profiles?.display_name??"Player",
      crestUrl:row.profiles?.crest_url??null,
      score:Math.round(row.picks.reduce((sum,pick)=>{
        if(pick.is_correct===null)return sum;
        const stake=Number(pick.stake);
        return sum+(pick.is_correct?stake*Number(pick.odds):0);
      },0)*100)/100,
    }))
    .sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name));
  const lastWeekByPlayer=new Map(((previousLedger??[]) as PreviousWeekScoreRow[]).map(entry=>[entry.user_id,Number(entry.weekly_score)]));
  const standingPlayer=(row:StandingRow)=>({id:row.user_id,name:row.display_name,crestUrl:crestMap.get(row.user_id)??null,score:Number(row.score),lastWeek:Math.round((lastWeekByPlayer.get(row.user_id)??0)*100)/100,featuredStreak:featuredStreaks.get(row.user_id)??0,me:row.user_id===user.id});
  const mappedWeekChallenges=((weekChallenges??[]) as unknown as WeekChallengeRow[]).map(challenge=>({
    id:challenge.id,challengerId:challenge.challenger_id,opponentId:challenge.opponent_id,
    challenger:challenge.challenger?.display_name??"Player",challengerCrestUrl:challenge.challenger?.crest_url??null,
    opponent:challenge.opponent?.display_name??"Player",opponentCrestUrl:challenge.opponent?.crest_url??null,
    challengerNet:challenge.challenger_weekly_net===null?null:Number(challenge.challenger_weekly_net),
    opponentNet:challenge.opponent_weekly_net===null?null:Number(challenge.opponent_weekly_net),
  }));
  const data:PicksPageData={
    week:{id:week.id,number:week.number,label:week.label,lockAt:week.lock_at,lockLabel:`${new Intl.DateTimeFormat("en-US",{weekday:"long",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(week.lock_at))} ET`,competition:week.is_casino?"Casino":week.competition_code==="FAC"?"FA Cup":"Premier League",featuredLabel:week.number===5?"Turd Bowl of the Week":week.number===7?"Cottagers vs Tigers":"Game of the Week",featuredShortLabel:week.number===5?"TBOTW":week.number===7?"CVT":"GOTW",oddsLabel:latestOddsCapture?new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(latestOddsCapture)):undefined},
    bankroll:(ledger??[]).reduce((sum,row)=>sum+Number(row.amount),0),rank,fixtures,
    existing:{gotw:existing.find(p=>p.kind==="gotw"),own:existing.find(p=>p.kind==="own"),specials:existing.filter(p=>p.kind==="special"),source:submission?.source,commentary:submission?.commentary??""},
    currentUserId:user.id,conversations:conversationRows,
    submissionStatus:{
      submitted:eligibleProfiles.filter(profile=>submissionByPlayer.has(profile.id)).map(profile=>({id:profile.id,name:profile.display_name,crestUrl:profile.crest_url,source:submissionByPlayer.get(profile.id)!})),
      outstanding:eligibleProfiles.filter(profile=>!submissionByPlayer.has(profile.id)).map(profile=>({id:profile.id,name:profile.display_name,crestUrl:profile.crest_url})),
    },
    batesColbyBoard:batesColbyFixture&&batesColbyLocked?{
      kickoff:batesColbyFixture.kickoff,
      final:["final","finished"].includes(batesColbyFixture.status?.toLowerCase()??""),
      homeScore:batesColbyFixture.homeScore??null,awayScore:batesColbyFixture.awayScore??null,
      colby:batesColbyPicks.filter(pick=>pick.outcome==="home"),
      draw:batesColbyPicks.filter(pick=>pick.outcome==="draw"),
      bates:batesColbyPicks.filter(pick=>pick.outcome==="away"),
      mentalHealth:profileRows.filter(profile=>!batesColbyBackers.has(profile.id)).map(profile=>({userId:profile.id,name:profile.display_name,crestUrl:profile.crest_url,odds:null,stake:5,isCorrect:true})),
    }:undefined,
    opponents:opponentRows.filter(p=>!used.has(p.id)),challengeTokens:Math.max(0,opponentRows.length-used.size),
    personalChallenges:mappedWeekChallenges.filter(challenge=>challenge.challengerId===user.id||challenge.opponentId===user.id).map(challenge=>({
      id:challenge.id,direction:challenge.opponentId===user.id?"incoming" as const:"outgoing" as const,
      otherId:challenge.opponentId===user.id?challenge.challengerId:challenge.opponentId,
      otherName:challenge.opponentId===user.id?challenge.challenger:challenge.opponent,
      otherCrestUrl:challenge.opponentId===user.id?challenge.challengerCrestUrl:challenge.opponentCrestUrl,
    })),
    locked,
    standings:{
      first:((firstStandings??[]) as StandingRow[]).map(standingPlayer),
      second:((secondStandings??[]) as StandingRow[]).map(standingPlayer),
      overall:standingRows.map(standingPlayer),
      projected:((projectedStandings??overallStandings??[]) as ProjectedStandingRow[]).map(row=>({...standingPlayer(row),seasonProjection:Number(row.season_projection??0)})),
    },
    leaguePicks:leagueRows.map(row=>({
      userId:row.user_id,name:row.profiles?.display_name??"Player",crestUrl:row.profiles?.crest_url??null,source:row.source,
      picks:row.picks.filter(p=>locked||Boolean(fixtures.find(fixture=>fixture.id===p.fixture_id&&fixture.special&&fixture.kickoffAt&&Date.now()>=Date.parse(fixture.kickoffAt)))).map(p=>({
        fixtureId:p.fixture_id,fixture:fixtureNames.get(p.fixture_id)??"Fixture",kind:p.kind,
        outcome:p.selected_outcome,stake:Number(p.stake),odds:Number(p.odds),isCorrect:p.is_correct,
      })),
    })),
    weekChallenges:mappedWeekChallenges,
    previousWeek:previousWeek&&previousResults.length>1?{
      number:previousWeek.number,label:previousWeek.label,
      winner:previousResults[0],
      loser:previousResults[previousResults.length-1],
    }:undefined,
    poll:activePoll?mapPoll(activePoll as unknown as PollRow):undefined,
    homeSpecials,
  };
  return <PicksFlow data={data}/>;
}
