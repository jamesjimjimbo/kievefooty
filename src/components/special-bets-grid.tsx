import "server-only";
import Link from "next/link";
import type {SupabaseClient} from "@supabase/supabase-js";
import {ClubCrest} from "./club-crest";
import {HOME_SPECIAL_SLUGS} from "@/lib/home-specials";
import {createAdminClient} from "@/lib/supabase/admin";

type Player={id:string;display_name:string;crest_url:string|null};
type Fixture={id:string;kickoff_at:string;status:string;home_score:number|null;away_score:number|null;home:{name:string}|null;away:{name:string}|null;week:{number:number;half:"first"|"second"|null}|null};
type Pick={id:string;fixture_id:string;selected_outcome:string;stake:number;odds:number;submission:{user_id:string}|null};
type Market={id:string;title:string;slug:string;lock_at:string;status:string;stake_points:number;final_option_ids:string[];season_market_options:{id:string;label:string;odds:number|null}[]};
type Entry={id:string;market_id:string;user_id:string;option_ids:string[]};
type Ledger={user_id:string;reference_type:string;reference_id:string;type:string;amount:number|string};
type Cell={selection:string;price?:string;points:number|null};
export type SpecialBetRow={id:string;title:string;detail:string;date:string;half?:"first"|"second"|null;cells:Map<string,Cell>};

const number=(value:number)=>Number(value.toFixed(2)).toString();
const specials=[...HOME_SPECIAL_SLUGS,"next-usmnt-manager"];

export async function loadSpecialBets(supabase:SupabaseClient,players:Player[]){
  const now=new Date().toISOString();
  const [{data:fixtureData,error:fixtureError},{data:marketData,error:marketError}]=await Promise.all([
    supabase.from("fixtures").select("id,kickoff_at,status,home_score,away_score,home:teams!fixtures_home_team_id_fkey(name),away:teams!fixtures_away_team_id_fkey(name),week:competition_weeks(number,half)").eq("is_manager_special",true).lte("kickoff_at",now).order("kickoff_at"),
    supabase.from("season_markets").select("id,title,slug,lock_at,status,stake_points,final_option_ids,season_market_options(id,label,odds)").in("slug",specials).lte("lock_at",now),
  ]);
  const fixtures=(fixtureData??[]) as unknown as Fixture[];
  const markets=(marketData??[]) as unknown as Market[];
  const [{data:pickData,error:pickError},{data:entryData,error:entryError}]=await Promise.all([
    fixtures.length?supabase.from("picks").select("id,fixture_id,selected_outcome,stake,odds,submission:weekly_submissions!inner(user_id)").eq("kind","special").in("fixture_id",fixtures.map(f=>f.id)):Promise.resolve({data:[],error:null}),
    markets.length?supabase.from("season_market_entries").select("id,market_id,user_id,option_ids").in("market_id",markets.map(m=>m.id)):Promise.resolve({data:[],error:null}),
  ]);
  const picks=(pickData??[]) as unknown as Pick[];
  const entries=(entryData??[]) as Entry[];
  let ledger:Ledger[]=[];
  let unavailable=Boolean(fixtureError||marketError||pickError||entryError);
  const references=[...fixtures.map(f=>f.id),...picks.map(p=>p.id),...markets.map(m=>m.id),...entries.map(e=>e.id)];
  // The ordinary ledger RLS is private per player. Use the server-only client
  // for just the already-revealed special references, never any other ledger.
  if(references.length&&!unavailable){
    try{
      const {data,error}=await createAdminClient().from("points_ledger").select("user_id,reference_type,reference_id,type,amount").in("reference_id",references).in("type",["weekly_bet_win","weekly_bet_loss","season_prediction","admin_adjustment"]);
      if(error)unavailable=true;else ledger=(data??[]) as Ledger[];
    }catch{unavailable=true;}
  }
  const credit=(userId:string,ids:string[],types:string[],referenceTypes?:string[])=>{
    const matched=ledger.filter(l=>l.user_id===userId&&ids.includes(l.reference_id)&&types.includes(l.type)&&(!referenceTypes||referenceTypes.includes(l.reference_type)));
    return matched.length?matched.reduce((sum,l)=>sum+Number(l.amount),0):null;
  };
  const rows:SpecialBetRow[]=[];
  for(const fixture of fixtures){
    const home=fixture.home?.name??"Home",away=fixture.away?.name??"Away";
    const title=home==="Under 3:55"?"Marathon over/under":`${home} vs ${away}`;
    const cells=new Map<string,Cell>();
    for(const pick of picks.filter(p=>p.fixture_id===fixture.id)){
      const userId=pick.submission?.user_id;if(!userId)continue;
      cells.set(userId,{selection:pick.selected_outcome==="draw"?"Draw":pick.selected_outcome==="home"?home:away,price:`${number(Number(pick.stake))} × ${Number(pick.odds).toFixed(2)}`,points:credit(userId,[pick.id],["weekly_bet_win","weekly_bet_loss"],["pick"])});
    }
    if(home==="Colby"&&away==="Bates")for(const player of players){
      const points=credit(player.id,[fixture.id],["admin_adjustment"],["fixture"]);
      if(points!==null&&!cells.has(player.id))cells.set(player.id,{selection:"Mental health",points});
    }
    rows.push({id:fixture.id,title,date:fixture.kickoff_at,half:fixture.week?.half,detail:`W${fixture.week?.number??"—"} · ${fixture.status==="final"?`${fixture.home_score}–${fixture.away_score}`:"Awaiting result"}`,cells});
  }
  for(const market of markets){
    const cells=new Map<string,Cell>();
    const options=new Map(market.season_market_options.map(o=>[o.id,o]));
    const winners=market.final_option_ids.map(id=>options.get(id)?.label).filter(Boolean);
    for(const entry of entries.filter(e=>e.market_id===market.id)){
      const selected=entry.option_ids.map(id=>options.get(id)).filter(Boolean);
      const odds=selected[0]?.odds;
      const recorded=credit(entry.user_id,[entry.id,market.id],["season_prediction","admin_adjustment"]);
      cells.set(entry.user_id,{selection:selected.map(o=>o?.label).join(", ")||"Selection",price:odds==null?undefined:`${number(Number(market.stake_points))} × ${Number(odds).toFixed(2)}`,points:recorded??(market.status==="settled"&&winners.length&&!entry.option_ids.some(id=>market.final_option_ids.includes(id))?0:null)});
    }
    rows.push({id:market.id,title:market.title,date:market.lock_at,detail:market.status==="settled"?(winners.join(", ")||"Settled"):"Awaiting settlement",cells});
  }
  rows.sort((a,b)=>a.date.localeCompare(b.date));
  return {rows,unavailable};
}

export function SpecialBetsGrid({players,rows,unavailable}:{players:Player[];rows:SpecialBetRow[];unavailable:boolean}){
  return <section className="special-bets-grid">
    <div className="section-label"><div><p className="eyebrow">The side quests</p><h2>Special bets</h2><p className="prediction-wall-intro">Every revealed one-off bet, locked odds and credited returns. Pending settlements are not included in totals.</p></div></div>
    {unavailable?<div className="notice">The special-bet ledger could not be fully loaded. Try again later.</div>:<div className="card prediction-matrix-card"><div className="prediction-matrix-scroll">
      <table className="prediction-matrix special-bets-matrix" aria-label="Special bet returns by player">
        <thead><tr><th scope="col">Special bet</th>{players.map(player=><th scope="col" key={player.id}><Link href={`/players/${player.id}`}><ClubCrest seed={player.id} label={player.display_name} imageUrl={player.crest_url} size="sm"/><span>{player.display_name}</span></Link></th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.id}><th scope="row"><b>{row.title}</b><small>{row.detail}</small></th>{players.map(player=>{const cell=row.cells.get(player.id);return <td key={player.id} className={cell?.points===null?"special-pending":cell?.points===0?"special-lost":cell&&cell.points!>0?"special-won":""}>{cell?<div title={cell.selection}><span>{cell.selection}</span>{cell.price&&<small>{cell.price}</small>}<b>{cell.points===null?"Pending":cell.points===0?"× 0":number(cell.points)}</b></div>:<span className="special-no-pick" title="No recorded pick">—</span>}</td>})}</tr>)}
        <tr className="special-total"><th scope="row">Total credited points</th>{players.map(player=><td key={player.id}><b>{number(rows.reduce((sum,row)=>sum+(row.cells.get(player.id)?.points??0),0))}</b></td>)}</tr></tbody>
      </table>
    </div></div>}
  </section>;
}
