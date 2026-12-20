import type {Metadata} from "next";
import Link from "next/link";
import {redirect} from "next/navigation";
import {ArrowDown,Sparkles} from "lucide-react";
import {AppShell} from "@/components/app-shell";
import {ClubCrest} from "@/components/club-crest";
import {SeasonMarketCard,type SeasonMarket} from "@/components/season-market-card";
import { HOME_SPECIAL_SLUGS } from "@/lib/home-specials";
import {createClient} from "@/lib/supabase/server";
import {SpecialBetsGrid,loadSpecialBets,type SpecialBetRow} from "@/components/special-bets-grid";

export const metadata:Metadata={title:"Season competitions"};
export const dynamic="force-dynamic";

type MarketRow={
  id:string;slug:string;title:string;description:string;selection_help:string;
  min_selections:number;max_selections:number;payout_label:string;lock_at:string;status:string;final_option_ids:string[];current_option_ids:string[];
  points_per_correct:number;wrong_points:number;stake_points:number;scoring_type:string;
  season_market_options:{id:string;label:string;sort_order:number;odds:number|string|null}[];
};
type EntryRow={market_id:string;user_id:string;option_ids:string[];profiles:{display_name:string;crest_url:string|null}|null};
type ProfileRow={id:string;display_name:string;crest_url:string|null};
type LeagueTableRow={captured_at:string;position:number;team_name:string;played:number;points:number};
type RevealedMarket={
  id:string;slug:string;title:string;options:string[];settled:boolean;winningOptions:string[];
  entries:{userId:string;name:string;crestUrl:string|null;selections:string[]}[];
};

export default async function CompetitionsPage(){
  const supabase=await createClient();
  if(!supabase)redirect("/auth/sign-in");
  const {data:{user}}=await supabase.auth.getUser();
  if(!user)redirect("/auth/sign-in");
  const [{data:marketData,error},{data:entryData},{data:profileData},{data:tableData}]=await Promise.all([
    supabase.from("season_markets").select("id,slug,title,description,selection_help,min_selections,max_selections,payout_label,lock_at,status,final_option_ids,current_option_ids,points_per_correct,wrong_points,stake_points,scoring_type,season_market_options(id,label,sort_order,odds)").not("slug","in",`(${HOME_SPECIAL_SLUGS.join(",")})`).order("display_order"),
    supabase.from("season_market_entries").select("market_id,user_id,option_ids,profiles(display_name,crest_url)"),
    supabase.from("profiles").select("id,display_name,crest_url").order("display_name"),
    supabase.from("league_table_snapshots").select("captured_at,position,team_name,played,points").order("captured_at",{ascending:false}).order("position").limit(20),
  ]);
  if(error)return <AppShell><main className="content"><div className="page-head"><div><p className="eyebrow">Season-long</p><h1>Competitions</h1></div></div><div className="notice">Season competitions are ready in the app, but the database update still needs to be applied.</div></main></AppShell>;
  const allEntries=(entryData??[]) as unknown as EntryRow[];
  const players=(profileData??[]) as ProfileRow[];
  const leagueTable=(tableData??[]) as LeagueTableRow[];
  const specialBets=await loadSpecialBets(supabase,players);
  const entries=new Map(allEntries.filter(entry=>entry.user_id===user.id).map(entry=>[entry.market_id,entry.option_ids]));
  const now=Date.now();
  const markets=((marketData??[]) as unknown as MarketRow[]).map(row=>({
    id:row.id,slug:row.slug,title:row.title,description:row.description,
    selectionHelp:row.selection_help,minSelections:row.min_selections,maxSelections:row.max_selections,
    payoutLabel:row.payout_label,
    lockLabel:`${new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(row.lock_at))} ET`,
    status:row.status==="open"&&new Date(row.lock_at).getTime()<=now?"locked":row.status,
    selected:entries.get(row.id)??[],completed:entries.has(row.id),
    options:[...(row.season_market_options??[])].sort((a,b)=>a.sort_order-b.sort_order).map(option=>({...option,odds:option.odds===null?null:Number(option.odds)})),
  })) satisfies SeasonMarket[];
  const open=markets.filter(market=>market.status==="open");
  const entryMarkets=markets.filter(market=>market.status==="open"||market.status==="draft");
  const revealed=((marketData??[]) as unknown as MarketRow[])
    .filter(market=>market.status==="locked"||market.status==="settled"||(market.status==="open"&&new Date(market.lock_at).getTime()<=now))
    .map(market=>{
      const labels=new Map((market.season_market_options??[]).map(option=>[option.id,option.label]));
      return {
        id:market.id,slug:market.slug,title:market.title,settled:market.status==="settled",
        winningOptions:(market.final_option_ids??[]).map(id=>labels.get(id)).filter((label):label is string=>Boolean(label)),
        options:(market.season_market_options??[]).map(option=>option.label),
        entries:allEntries.filter(entry=>entry.market_id===market.id).map(entry=>({
          userId:entry.user_id,name:entry.profiles?.display_name??"Player",crestUrl:entry.profiles?.crest_url??null,
          selections:entry.option_ids.map(id=>labels.get(id)??"Selection"),
        })).sort((a,b)=>a.name.localeCompare(b.name)),
      };
    });
  return <AppShell><main className="content content-wide competitions-page">
    <div className="page-head"><div><p className="eyebrow">The long game</p><h1>Season competitions</h1><p className="subtle">{open.length?"Make the big calls now.":"The league has made its calls. Track every prediction below."}</p></div>{open.length>0&&<span className="pill live"><Sparkles size={13}/>{open.length} open</span>}</div>
    <CompetitionSummary markets={(marketData??[]) as unknown as MarketRow[]} entries={allEntries} players={players} leagueTable={leagueTable} specialBets={specialBets}/>
    {revealed.length>0&&<PredictionWall markets={revealed} profiles={players} leagueTable={leagueTable}/>}
    <SpecialBetsGrid players={players} {...specialBets}/>
    {entryMarkets.length>0&&<>
      <div className="section-label competition-picks-heading"><div><p className="eyebrow">{open.length?"Your entry card":"Coming later"}</p><h2>{open.length?"Make your picks":"Future competitions"}</h2><p className="subtle">{open.length?"Open competitions can be saved or updated until their deadline.":"These markets will open closer to the action."}</p></div><ArrowDown size={19}/></div>
      <div className="market-grid">{entryMarkets.map(market=><SeasonMarketCard key={market.id} market={market}/>)}</div>
    </>}
  </main></AppShell>;
}

const TEAM_MARKERS:Record<string,{symbol:string;label:string;className:string}>={
  champion:{symbol:"W",label:"Winner",className:"winner"},
  "top-four":{symbol:"T4",label:"Top four",className:"top-four"},
  "fifth-to-seventh":{symbol:"T7",label:"Fifth–seventh",className:"top-seven"},
  relegation:{symbol:"R",label:"Relegated",className:"relegated"},
  "manager-exit":{symbol:"S",label:"Manager sacked",className:"sacked"},
};

const CUP_MARKETS:Record<string,{eyebrow:string;title:string;symbol:string;label:string;className:string}>={
  "carabao-cup-winner":{eyebrow:"Carabao Cup",title:"Carabao Cup winner picks",symbol:"LC",label:"Carabao Cup winner",className:"cup-winner"},
  "fa-cup-winner":{eyebrow:"FA Cup",title:"FA Cup winner picks",symbol:"FA",label:"FA Cup winner",className:"fa-cup-winner"},
};

type PickResult="won"|"lost"|"provisional-won"|"provisional-lost";
type PredictionMarker={symbol:string;label:string;className:string;result?:PickResult};

// EFL semi-final draw, 17 December 2026:
// https://www.efl.com/news/2026/december/17/carabao-cup-semi-final-draw--man-city-v-everton--liverpool-v-palace/
const carabaoSurvivors=new Set(["Manchester City","Everton","Liverpool","Crystal Palace"]);

const confirmedSackings=[
  {club:"Manchester United",manager:"Michael Carrick",date:"Nov 12",source:"https://www.manutd.com/en/news/club-statement-on-michael-carrick-departure"},
  {club:"Crystal Palace",manager:"Pierre Sage",date:"Nov 12",source:"https://www.cpfc.co.uk/news/announcement/statement-pierre-sage/"},
];
const sackedClubs=new Set(confirmedSackings.map(item=>item.club));

function pickResult(market:RevealedMarket,selection:string):PickResult|undefined{
  if(market.settled)return market.winningOptions.includes(selection)?"won":"lost";
  if(market.slug==="manager-exit"&&sackedClubs.has(selection))return "won";
  if(market.slug==="carabao-cup-winner"&&!carabaoSurvivors.has(selection))return "lost";
  // Reported appointment only: no ledger changes or final result until confirmed.
  if(market.slug==="next-usmnt-manager")return selection.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()==="roberto martinez"?"provisional-won":"provisional-lost";
}

function resultLabel(result:PickResult|undefined){
  return result==="lost"?" · No payout":result==="won"?" · Correct":result==="provisional-lost"?" · Reported outcome, not confirmed":result==="provisional-won"?" · Reported favorite, not confirmed":"";
}

function PredictionWall({markets,profiles,leagueTable}:{markets:RevealedMarket[];profiles:ProfileRow[];leagueTable:LeagueTableRow[]}){
  const teamMarkets=markets.filter(market=>TEAM_MARKERS[market.slug]);
  const cupMarkets=markets.filter(market=>CUP_MARKETS[market.slug]);
  const goldenBoot=markets.find(market=>market.slug==="golden-boot");
  const usmntManager=markets.find(market=>market.slug==="next-usmnt-manager");
  const entrants=profiles.length?profiles:uniqueEntrants(markets);
  const teams=[...new Set(teamMarkets.flatMap(market=>market.options))].sort((a,b)=>a.localeCompare(b));
  const goldenBootPlayers=[...new Set(goldenBoot?.entries.flatMap(entry=>entry.selections)??[])].sort((a,b)=>a.localeCompare(b));
  const teamPicks=new Map<string,PredictionMarker[]>();
  for(const market of teamMarkets){
    const marker=TEAM_MARKERS[market.slug];
    for(const entry of market.entries){
      for(const team of entry.selections){
        const key=`${entry.userId}:${team}`;
        teamPicks.set(key,[...(teamPicks.get(key)??[]),{...marker,result:pickResult(market,team)}]);
      }
    }
  }
  const goldenBootPicks=new Set(goldenBoot?.entries.flatMap(entry=>entry.selections.map(player=>`${entry.userId}:${player}`))??[]);
  return <section className="prediction-wall">
    <div className="section-label"><div><p className="eyebrow">Cards on the table</p><h2>League prediction grid</h2><p className="prediction-wall-intro">Every club call in one view. Scroll sideways to see the whole league.</p></div></div>
    <div className="prediction-legend">{Object.values(TEAM_MARKERS).map(marker=><span key={marker.symbol}><i className={marker.className}>{marker.symbol}</i>{marker.label}</span>)}<span><i className="prediction-lost">×</i>No payout / eliminated</span><span><i className="prediction-won">✓</i>Correct</span></div>
    <div className="manager-sack-callout"><b>Manager sackings confirmed · +10 per correct club</b>{confirmedSackings.map(item=><a key={item.club} href={item.source} target="_blank" rel="noreferrer"><span>✓</span> {item.club} — {item.manager} ({item.date})</a>)}<small>Other picks remain live; survival penalties are decided at season end.</small></div>
    <PredictionMatrix title="Premier League predictions" rowLabel="Club" rows={teams} entrants={entrants} renderCell={(team,entrant)=><MarkerStack markers={teamPicks.get(`${entrant.id}:${team}`)??[]}/>}/>
    <CurrentTableProjection markets={teamMarkets} entrants={entrants} table={leagueTable}/>
    {cupMarkets.length>0&&<DomesticCupPredictionGrid markets={cupMarkets} entrants={entrants}/>}
    {goldenBoot&&<div className="golden-boot-grid">
      <div className="section-label"><div><p className="eyebrow">Golden Boot</p><h2>Top-scorer picks</h2><p className="prediction-wall-intro">Only selected players are shown.</p></div></div>
      <PredictionMatrix title="Golden Boot predictions" rowLabel="Player" rows={goldenBootPlayers} entrants={entrants} renderCell={(player,entrant)=>goldenBootPicks.has(`${entrant.id}:${player}`)?<MarkerStack markers={[{symbol:"⚽",label:"Golden Boot pick",className:"golden-boot-pick",result:pickResult(goldenBoot,player)}]}/>:null}/>
    </div>}
    {usmntManager&&<SpecialMarketPredictionGrid market={usmntManager} entrants={entrants}/>}
  </section>;
}

function SpecialMarketPredictionGrid({market,entrants}:{market:RevealedMarket;entrants:ProfileRow[]}){
  const selections=[...new Set(market.entries.flatMap(entry=>entry.selections))].sort((a,b)=>a.localeCompare(b));
  const picks=new Set(market.entries.flatMap(entry=>entry.selections.map(selection=>`${entry.userId}:${selection}`)));
  return <div className="golden-boot-grid">
    <div className="section-label"><div><p className="eyebrow">USMNT special</p><h2>Next permanent-manager picks</h2><p className="prediction-wall-intro">{market.settled?"Official result recorded.":"Roberto Martínez is reportedly set to take the job. Amber crosses are provisional; no points awarded until confirmed."}</p></div></div>
    <PredictionMatrix title="Next USMNT manager predictions" rowLabel="Candidate" rows={selections} entrants={entrants} renderCell={(selection,entrant)=>picks.has(`${entrant.id}:${selection}`)?<MarkerStack markers={[{symbol:"🇺🇸",label:"Next USMNT manager pick",className:"golden-boot-pick",result:pickResult(market,selection)}]}/>:null}/>
  </div>;
}

const POSITION_MARKETS:Record<string,{points:number;symbol:string;label:string;className:string}>={
  champion:{points:100,...TEAM_MARKERS.champion},
  "top-four":{points:50,...TEAM_MARKERS["top-four"]},
  "fifth-to-seventh":{points:25,...TEAM_MARKERS["fifth-to-seventh"]},
  relegation:{points:50,...TEAM_MARKERS.relegation},
};

function projectedMarket(position:number){
  if(position===1)return "champion";
  if(position>=2&&position<=4)return "top-four";
  if(position>=5&&position<=7)return "fifth-to-seventh";
  if(position>=18)return "relegation";
  return null;
}

function CompetitionSummary({markets,entries,players,leagueTable,specialBets}:{
  markets:MarketRow[];entries:EntryRow[];players:ProfileRow[];leagueTable:LeagueTableRow[];
  specialBets:{rows:SpecialBetRow[];unavailable:boolean};
}){
  type SummaryRow={id:string;title:string;status:string;values:Map<string,number|null>};
  const rows:SummaryRow[]=[];
  const now=Date.now();
  for(const market of markets.filter(m=>m.slug!=="next-usmnt-manager")){
    const visible=market.status==="settled"||market.status==="locked"||Date.parse(market.lock_at)<=now;
    const options=new Map(market.season_market_options.map(o=>[o.id,o]));
    const position=POSITION_MARKETS[market.slug];
    const manager=market.slug==="manager-exit";
    const settled=market.status==="settled";
    const positionResults=leagueTable.filter(row=>projectedMarket(row.position)===market.slug).map(row=>row.team_name);
    const resultIds=settled?market.final_option_ids:market.current_option_ids;
    const status=!visible?"Opens later":settled?"Final result":position?"Projected · current PL table":manager?"Confirmed sackings · not yet credited":resultIds.length?"Projected · saved result":"Pending";
    const values=new Map<string,number|null>();
    if(visible)for(const entry of entries.filter(e=>e.market_id===market.id)){
      const picks=entry.option_ids;
      const labels=picks.map(id=>options.get(id)?.label??"");
      let value:number|null=null;
      if(!settled&&position&&leagueTable.length)value=labels.filter(label=>positionResults.includes(label)).length*position.points;
      else if(!settled&&manager)value=labels.filter(label=>sackedClubs.has(label)).length*Number(market.points_per_correct);
      else if(settled||resultIds.length){
        const correct=picks.filter(id=>resultIds.includes(id)).length;
        if(market.scoring_type==="fixed_each")value=correct*Number(market.points_per_correct);
        else if(market.scoring_type==="binary_each")value=correct*Number(market.points_per_correct)+(settled?(picks.length-correct)*Number(market.wrong_points):0);
        else if(market.scoring_type==="odds_bet")value=correct?Number(market.stake_points)*Number(options.get(picks[0])?.odds??0):Number(market.wrong_points);
      }else if(market.slug==="carabao-cup-winner"&&labels.length&&labels.every(label=>!carabaoSurvivors.has(label)))value=0;
      values.set(entry.user_id,value);
    }
    rows.push({id:market.id,title:market.title,status,values});
  }
  rows.push({id:"all-specials",title:"Side bets",status:"All credited special returns",values:new Map(players.map(player=>[player.id,specialBets.unavailable?null:specialBets.rows.reduce((sum,row)=>sum+(row.cells.get(player.id)?.points??0),0)]))});
  const fmt=(value:number)=>Number(value.toFixed(2)).toString();
  return <section className="competition-summary"><div className="section-label"><div><p className="eyebrow">The big picture</p><h2>Competition points summary</h2><p className="prediction-wall-intro">Current-table projections, confirmed sackings and actual special-bet returns. Pending outcomes are excluded from the total; this is not the official league score.</p></div></div>
    {specialBets.unavailable&&<p className="notice">Special-bet credits are temporarily unavailable; totals are incomplete.</p>}
    <div className="card prediction-matrix-card"><div className="prediction-matrix-scroll"><table className="prediction-matrix special-bets-matrix competition-summary-matrix" aria-label="Competition points summary by player">
      <thead><tr><th scope="col">Competition</th>{players.map(player=><th scope="col" key={player.id}><Link href={`/players/${player.id}`}><ClubCrest seed={player.id} label={player.display_name} imageUrl={player.crest_url} size="sm"/><span>{player.display_name}</span></Link></th>)}</tr></thead>
      <tbody><tr className="special-total"><th scope="row">Total shown <small>Credited + confirmed + projected</small></th>{players.map(player=><td key={player.id}><b>{fmt(rows.reduce((sum,row)=>sum+(row.values.get(player.id)??0),0))}</b></td>)}</tr>
      {rows.map(row=><tr key={row.id}><th scope="row"><b>{row.title}</b><small>{row.status}</small></th>{players.map(player=>{const value=row.values.get(player.id);return <td key={player.id} className={value!=null&&value>0?"special-won":value!=null&&value<0?"special-lost":""}>{value==null?<span className="special-no-pick" title="No scored outcome yet">—</span>:<b>{fmt(value)}</b>}</td>})}</tr>)}</tbody>
    </table></div></div>
  </section>;
}

function CurrentTableProjection({markets,entrants,table}:{markets:RevealedMarket[];entrants:ProfileRow[];table:LeagueTableRow[]}){
  const marketEntries=new Map(markets.map(market=>[market.slug,new Map(market.entries.map(entry=>[entry.userId,new Set(entry.selections)]))]));
  const totals=new Map(entrants.map(entrant=>[entrant.id,table.reduce((sum,row)=>{
    const slug=projectedMarket(row.position);if(!slug)return sum;
    return sum+(marketEntries.get(slug)?.get(entrant.id)?.has(row.team_name)?POSITION_MARKETS[slug].points:0);
  },0)]));
  const capturedAt=table[0]?.captured_at;
  return <div className="current-table-projection">
    <div className="section-label"><div><p className="eyebrow">If the season ended today</p><h2>Current-table points</h2><p className="prediction-wall-intro">Position markets only. Totals assume the latest saved Premier League table is final; manager sack picks are excluded.</p></div>{capturedAt&&<span className="pill">Updated {new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"}).format(new Date(capturedAt))}</span>}</div>
    <div className="card prediction-matrix-card">
      <div className="prediction-matrix-scroll">
        <table className="prediction-matrix current-table-matrix" aria-label="Projected position-market points if the Premier League table finished today">
          <thead><tr><th scope="col">Current table</th>{entrants.map(entrant=><th scope="col" key={entrant.id}><Link href={`/players/${entrant.id}`}><ClubCrest seed={entrant.id} label={entrant.display_name} imageUrl={entrant.crest_url} size="sm"/><span>{entrant.display_name}</span><b>{totals.get(entrant.id)??0} pts</b></Link></th>)}</tr></thead>
          <tbody>{table.length?table.map(row=>{const slug=projectedMarket(row.position);const marker=slug?POSITION_MARKETS[slug]:null;return <tr className={slug?`position-band ${marker?.className??""}`:""} key={`${row.captured_at}-${row.position}`}><th scope="row"><span className="table-position">{row.position}</span><span><b>{row.team_name}</b><small>{row.played} played · {row.points} pts</small></span>{marker&&<i className={marker.className} title={marker.label}>{marker.symbol}</i>}</th>{entrants.map(entrant=>{const scores=Boolean(slug&&marketEntries.get(slug)?.get(entrant.id)?.has(row.team_name));return <td className={scores?"projected-score-hit":""} key={entrant.id}>{scores&&marker?<span><i className={marker.className}>{marker.symbol}</i><b>+{marker.points}</b></span>:<small>—</small>}</td>})}</tr>}):<tr><td className="prediction-empty" colSpan={entrants.length+1}>The current Premier League table has not been loaded yet.</td></tr>}</tbody>
        </table>
      </div>
    </div>
  </div>;
}

function DomesticCupPredictionGrid({markets,entrants}:{markets:RevealedMarket[];entrants:ProfileRow[]}){
  const clubs=[...new Set(markets.flatMap(market=>market.entries.flatMap(entry=>entry.selections)))].sort((a,b)=>a.localeCompare(b));
  const picks=new Map<string,PredictionMarker[]>();
  for(const market of markets){
    const marker=CUP_MARKETS[market.slug];
    for(const entry of market.entries){
      for(const club of entry.selections){
        const key=`${entry.userId}:${club}`;
        picks.set(key,[...(picks.get(key)??[]),{...marker,result:pickResult(market,club)}]);
      }
    }
  }
  const markers=markets.map(market=>CUP_MARKETS[market.slug]);
  return <div className="domestic-cup-grid">
    <div className="section-label"><div><p className="eyebrow">Domestic cups</p><h2>Cup winner picks</h2><p className="prediction-wall-intro">Both cup selections in one view. Only clubs selected by the league are shown.</p></div></div>
    <div className="prediction-legend domestic-cup-legend">{markers.map(marker=><span key={marker.symbol}><i className={marker.className}>{marker.symbol}</i>{marker.label}</span>)}</div>
    <PredictionMatrix title="FA Cup and Carabao Cup winner predictions" rowLabel="Club" rows={clubs} entrants={entrants} renderCell={(club,entrant)=><MarkerStack markers={picks.get(`${entrant.id}:${club}`)??[]}/>}/>
  </div>;
}

function uniqueEntrants(markets:RevealedMarket[]):ProfileRow[]{
  const people=new Map<string,ProfileRow>();
  for(const entry of markets.flatMap(market=>market.entries))people.set(entry.userId,{id:entry.userId,display_name:entry.name,crest_url:entry.crestUrl});
  return [...people.values()].sort((a,b)=>a.display_name.localeCompare(b.display_name));
}

function MarkerStack({markers}:{markers:PredictionMarker[]}){
  if(!markers.length)return null;
  return <span className="prediction-marker-stack">{markers.map(marker=>{const cupEliminated=marker.result==="lost"&&(marker.className==="cup-winner"||marker.className==="fa-cup-winner");return <i className={`${marker.className} ${cupEliminated?"cup-eliminated":marker.result?`prediction-${marker.result}`:""}`} title={marker.label+resultLabel(marker.result)} aria-label={marker.label+resultLabel(marker.result)} key={marker.symbol}>{marker.symbol}{cupEliminated&&<span className="cup-elimination-cross" aria-hidden="true"/>}</i>})}</span>;
}

function PredictionMatrix({title,rowLabel,rows,entrants,renderCell}:{
  title:string;rowLabel:string;rows:string[];entrants:ProfileRow[];
  renderCell:(row:string,entrant:ProfileRow)=>React.ReactNode;
}){
  return <div className="card prediction-matrix-card">
    <div className="prediction-matrix-scroll">
      <table className="prediction-matrix" aria-label={title}>
        <thead><tr><th scope="col">{rowLabel}</th>{entrants.map(entrant=><th scope="col" key={entrant.id}><Link href={`/players/${entrant.id}`}><ClubCrest seed={entrant.id} label={entrant.display_name} imageUrl={entrant.crest_url} size="sm"/><span>{entrant.display_name}</span></Link></th>)}</tr></thead>
        <tbody>{rows.length?rows.map(row=><tr key={row}><th scope="row">{row}</th>{entrants.map(entrant=><td key={entrant.id}>{renderCell(row,entrant)}</td>)}</tr>):<tr><td className="prediction-empty" colSpan={entrants.length+1}>No picks were submitted.</td></tr>}</tbody>
      </table>
    </div>
  </div>;
}
