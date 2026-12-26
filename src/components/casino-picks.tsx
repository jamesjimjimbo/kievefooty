"use client";
import {useEffect,useState,useTransition} from "react";
import Image from "next/image";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {AppShell} from "./app-shell";
import {ClubCrest} from "./club-crest";
import {saveCasinoPick} from "@/app/picks/actions";
import type {Outcome} from "@/lib/demo-data";

export type RevealedCasinoBet={playerId:string;name:string;outcome:Outcome;stake:number;odds:number};
export type CasinoFixture={id:string;home:string;away:string;kickoff:string;status:string;featured:boolean;odds:Record<Outcome,number>|null;homeScore:number|null;awayScore:number|null;bettors?:number|null;revealedBets?:RevealedCasinoBet[]|null};
export type CasinoBet={fixtureId:string;outcome:Outcome;stake:number;odds:number;correct:boolean|null};
export type CasinoBalance={earned:number;reserved:number;available:number};
export type CasinoLeaderboard={id:string;name:string;crestUrl:string|null;score:number;paid?:boolean|null;override?:boolean};
const money=(n:number)=>Number(n.toFixed(2)).toLocaleString("en-US",{maximumFractionDigits:2});
const signed=(n:number)=>`${n>0?"+":""}${money(n)}`;
const roundOdds=(n:number)=>Math.round(Math.round(n*1000)/10)/100;
const priceLabel=(n:number)=>roundOdds(n).toFixed(2);
const dayKey=(iso:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(iso));
const dayLabel=(iso:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",month:"short",day:"numeric"}).format(new Date(iso));
const dateLabel=(date:string)=>dayLabel(`${date}T12:00:00Z`);
const calendarDays=(start:string,end:string)=>{const dates:string[]=[];for(let day=Date.parse(`${start}T12:00:00Z`);day<=Date.parse(`${end}T12:00:00Z`);day+=86400000)dates.push(new Date(day).toISOString().slice(0,10));return dates;};
const timeLabel=(iso:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit"}).format(new Date(iso));
const net=(bet:CasinoBet)=>bet.correct===null?0:bet.correct?Math.round(bet.stake*(bet.odds-1)*100)/100:-bet.stake;
const outcomeName=(f:CasinoFixture,outcome:Outcome)=>outcome==="home"?f.home:outcome==="away"?f.away:"Draw";

function CasinoBetReveal({fixture}:{fixture:CasinoFixture}){
  const bets=fixture.revealedBets;
  return <details className="casino-bet-reveal">
    <summary>Who bet what</summary>
    {bets===undefined?<p>League picks reveal at kickoff.</p>:bets===null?<p>Couldn’t load the picks. Try again after the page refreshes.</p>:bets.length===0?<p>No bets were placed on this match.</p>:
      <ul>{bets.map(bet=><li key={bet.playerId}>
        <Link href={`/players/${bet.playerId}`}>{bet.name}</Link>
        <span>{outcomeName(fixture,bet.outcome)}</span>
        <span title={`Locked odds: ${bet.odds}`}>{money(bet.stake)} pts @ {priceLabel(bet.odds)}</span>
      </li>)}</ul>}
  </details>;
}

export function CasinoPicks({weekId,title,startDate,endDate,open,boost,fixtures,bets,balance,leaderboard,me,preview=false,duesPaid=null,accessOverride=false}:{weekId:string;title:string;startDate:string;endDate:string;open:boolean;boost:number;fixtures:CasinoFixture[];bets:CasinoBet[];balance:CasinoBalance|null;leaderboard:CasinoLeaderboard[];me:string;preview?:boolean;duesPaid?:boolean|null;accessOverride?:boolean}){
  const router=useRouter();
  const [saved,setSaved]=useState(bets),[bank,setBank]=useState(balance),[pending,startTransition]=useTransition();
  const [clock,setClock]=useState(()=>Date.now());
  const [day,setDay]=useState(()=>{const first=fixtures.find(f=>Date.parse(f.kickoff)>Date.now())??fixtures[0];return first?dayKey(first.kickoff):startDate;});
  const [slip,setSlip]=useState<{fixture:CasinoFixture;outcome:Outcome;stake:number}|null>(null);
  const [message,setMessage]=useState("");
  useEffect(()=>{setSaved(bets);setBank(balance)},[bets,balance]);
  useEffect(()=>{if(preview)return;const timer=window.setInterval(()=>{setClock(Date.now());router.refresh()},30_000);return()=>window.clearInterval(timer)},[router,preview]);
  const byFixture=new Map(saved.map(b=>[b.fixtureId,b]));
  const days=calendarDays(startDate,endDate).map(key=>({key,label:dateLabel(key),count:fixtures.filter(f=>dayKey(f.kickoff)===key).length}));
  const daily=fixtures.filter(f=>dayKey(f.kickoff)===day);
  const closed=(f:CasinoFixture)=>!open||f.status!=="scheduled"||(!preview&&Date.parse(f.kickoff)<=clock);
  const eligible=preview||duesPaid===true||accessOverride;
  const maxStake=slip&&bank?Math.max(0,Math.round((bank.earned-bank.reserved+(byFixture.get(slip.fixture.id)?.stake??0))*100)/100):0;
  const slipOdds=slip?(byFixture.get(slip.fixture.id)?.outcome===slip.outcome?byFixture.get(slip.fixture.id)!.odds:roundOdds(slip.fixture.odds?.[slip.outcome]??0)):0;
  const setStake=(stake:number)=>setSlip(current=>current?{...current,stake:Math.min(maxStake,Math.max(0,Math.round((Number.isFinite(stake)?stake:0)*100)/100))}:null);
  const choose=(fixture:CasinoFixture,outcome:Outcome)=>{
    if(!eligible||closed(fixture)||!fixture.odds||!bank||pending)return;
    const previous=byFixture.get(fixture.id);
    const cap=Math.max(0,Math.round((bank.earned-bank.reserved+(previous?.stake??0))*100)/100);
    setMessage("");setSlip({fixture,outcome,stake:Math.min(cap,previous?.stake??5)});
  };
  const save=(cancel=false)=>{
    if(!eligible||!slip||pending||closed(slip.fixture))return;
    const request=slip;
    if(preview&&bank){
      const stake=cancel?0:Math.min(maxStake,request.stake);
      const reserved=Math.round((bank.reserved-(byFixture.get(request.fixture.id)?.stake??0)+stake)*100)/100;
      setSaved(old=>[...old.filter(b=>b.fixtureId!==request.fixture.id),...(stake>0?[{fixtureId:request.fixture.id,outcome:request.outcome,stake,odds:slipOdds,correct:null}]:[])]);
      setBank({...bank,reserved,available:Math.max(0,Math.round((bank.earned-reserved)*100)/100)});
      setMessage(stake===0?"Sample bet removed.":`Sample bet saved: ${money(stake)} pts. No live bet placed.`);setSlip(null);return;
    }
    startTransition(async()=>{
      const requested=cancel?0:Math.min(maxStake,request.stake);
      const result=await saveCasinoPick({weekId,fixtureId:request.fixture.id,outcome:request.outcome,stake:requested});
      if(result.error||!result.data){setMessage(result.error??"Could not save; try again.");router.refresh();return;}
      const actual=Number(result.data.stake);
      setSaved(old=>[...old.filter(b=>b.fixtureId!==request.fixture.id),...(actual>0?[{fixtureId:request.fixture.id,outcome:request.outcome,stake:actual,odds:Number(result.data.odds),correct:null}]:[])]);
      setBank(result.data.balance);
      setMessage(actual===0?"Bet removed.":actual<requested?`Stake capped at ${money(actual)} pts and saved.`:`${money(actual)} pts saved at ${priceLabel(Number(result.data.odds))} odds.`);
      setSlip(null);router.refresh();
    });
  };
  const won=saved.filter(b=>b.correct===true),lost=saved.filter(b=>b.correct===false),unsettled=saved.filter(b=>b.correct===null);
  const fullSlate=fixtures.length>0?fixtures.filter(f=>(byFixture.get(f.id)?.stake??0)>=5).length:0;
  const fullSlateMissed=fixtures.some(f=>closed(f)&&(byFixture.get(f.id)?.stake??0)<5);
  const netTotal=saved.reduce((sum,b)=>sum+net(b),0);
  const prices=(fixture:CasinoFixture)=>fixture.odds?<div className="casino-prices">{(["home","draw","away"] as const).map(outcome=>{const bet=byFixture.get(fixture.id);const selected=bet?.outcome===outcome;const price=selected?bet.odds:fixture.odds![outcome];return <button type="button" key={outcome} disabled={!eligible||closed(fixture)||!bank||pending} aria-pressed={selected} className={selected?(bet.correct===true?"won":bet.correct===false?"lost":"chosen"):""} aria-label={selected?`${outcomeName(fixture,outcome)}, odds ${priceLabel(price)}, ${money(bet.stake)} points, ${bet.correct===null?"pending":bet.correct?"won":"lost"}`:undefined} onClick={()=>choose(fixture,outcome)}><small className="casino-outcome-label">{outcomeName(fixture,outcome)}</small><strong title={selected?`Locked price: ${price}`:undefined}>{priceLabel(price)}</strong>{selected&&<small>{money(bet.stake)} pts</small>}</button>})}</div>:<span className="casino-pending">Odds pending</span>;
  return <AppShell theme="casino"><main className="content content-wide casino-page">
    {preview&&<p className="casino-alert" role="status">ADMIN PREVIEW · Illustrative odds, balances and results. Try the betting controls; nothing is saved to the league. <Link href="/picks">Return to live picks</Link></p>}
    <header className="casino-hero"><div><p className="casino-kicker">✦ Festive football · Dec 21 – Jan 2 ✦</p><h1>Holiday<br/><em>Casino</em></h1><p>Festive fixtures. Unlimited picks. Your earned points, your call.</p><span className="casino-boost-badge">✦ {Math.round(boost*100)}% odds boost · every bet ✦</span></div><Image className="casino-hero-art" src="/holiday-dad.jpg" alt="A dad watching festive football, phone in hand" width={850} height={478} priority/></header>
    <section className="casino-bank"><div><small>Available to play</small><b>{bank?money(bank.available):"—"} <span>pts</span></b></div><div><small>Earned balance</small><strong>{bank?money(bank.earned):"—"}</strong></div><div><small>Open stakes</small><strong>{bank?money(bank.reserved):"—"}</strong></div><div><small>Potential return</small><strong>{money(unsettled.reduce((sum,b)=>sum+b.stake*b.odds,0))}</strong></div><p>Actual earned points only. Open stakes are reserved, and settled winnings replenish the balance.</p></section>
    {title==="Holiday Casino"&&<section className="casino-full-slate"><div><p className="casino-kicker">✦ Full-slate bonus</p><h2>Play every match, earn 10 bonus points</h2><p>Stake at least 5 points on each match. The bonus pays when the full holiday slate is settled, regardless of results.</p></div><div><strong>{fullSlate}/{fixtures.length} games</strong><progress max={Math.max(fixtures.length,1)} value={fullSlate} aria-label="Full-slate bonus progress"/><small>{fullSlateMissed?"A locked match is missing the minimum stake":fullSlate===fixtures.length&&fixtures.length>0?"All matches covered — pending settlement":"At least 5 pts per fixture"}</small></div></section>}
    {!eligible&&<p className="casino-alert" role="status">{duesPaid===false?<>🚨 Casino access locked: Venmo <strong>$200 to @james-mckenna</strong> to unlock betting. Access opens once the commissioner confirms your payment.</>:"Casino payment status is temporarily unavailable. Betting is disabled until it is verified."}</p>}
    {!bank&&<p className="casino-alert">Bankroll service is temporarily unavailable. Betting is disabled until it is back.</p>}
    {message&&<p className="casino-alert" role="status">{message}</p>}
    <div className="casino-layout"><section className="casino-fixtures">
      <div className="casino-days" aria-label="Fixture dates">{days.map(({key,label,count})=><button type="button" key={key} aria-pressed={day===key} className={`${day===key?"active":""} ${count===0?"no-games":""}`} onClick={()=>{setDay(key);setSlip(null)}}><span>{label}</span><small>{count} {count===1?"game":"games"}</small></button>)}</div>
      <div className="casino-section-title"><div><p className="casino-kicker">The full card</p><h2>All fixtures</h2></div><small>{daily.length} matches · ET</small></div>
      <div className="casino-match-list">{daily.length?daily.map(fixture=>{const count=preview?(fixture.bettors??0)+Number(byFixture.has(fixture.id)):fixture.bettors;return <article key={fixture.id}><div><small>{fixture.status==="final"?`Final · ${fixture.homeScore}–${fixture.awayScore}`:timeLabel(fixture.kickoff)+" ET"} {closed(fixture)&&fixture.status!=="final"?"· Locked":""}</small><h3>{fixture.home} vs {fixture.away}</h3><span className="casino-bettors" title="Number of distinct players with a saved bet">{count==null?"Bet count unavailable":`${count} ${count===1?"player":"players"} bet`}</span></div>{prices(fixture)}<CasinoBetReveal fixture={fixture}/></article>}):<p className="casino-alert">No games scheduled for {dateLabel(day)}.</p>}</div>
      <p className="casino-footnote">One selection per fixture. Edit or remove before its individual kickoff. {title} has no automatic picks. Bettor counts refresh automatically; selections are private until kickoff. Earlier saved odds retain their original precision.</p>
    </section><aside className="casino-sidebar">
      <section className="casino-panel"><p className="casino-kicker">Your holiday run</p><h2>Casino results</h2><strong className={`casino-net ${netTotal<0?"negative":""}`}>{signed(netTotal)} <small>pts net</small></strong><div className="casino-outcomes"><span>✓ {won.length} won</span><span>× {lost.length} lost</span><span>◷ {unsettled.length} open</span></div><dl><div><dt>Settled stakes</dt><dd>{money([...won,...lost].reduce((sum,b)=>sum+b.stake,0))}</dd></div><div><dt>Gross returned</dt><dd>{money(won.reduce((sum,b)=>sum+b.stake*b.odds,0))}</dd></div></dl>
        <h3>My bets</h3>{saved.length?[...saved].sort((a,b)=>Number(a.correct!==null)-Number(b.correct!==null)).map(b=>{const f=fixtures.find(f=>f.id===b.fixtureId);return <div className="casino-receipt" key={b.fixtureId}><span><b>{f?outcomeName(f,b.outcome):"Selection"}</b>{f&&b.outcome==="draw"&&<small>{f.home} vs {f.away}</small>}<small title={`Locked price: ${b.odds}`}>{money(b.stake)} × {priceLabel(b.odds)}</small></span><strong className={b.correct===false?"negative":b.correct===true?"":"casino-pending"}>{b.correct===null?"Open":signed(net(b))}</strong></div>}):<p className="casino-footnote">Your saved bets will appear here.</p>}
      </section>
      <section className="casino-panel"><p className="casino-kicker">Festive league table</p><h2>Holiday leaderboard</h2><p className="casino-footnote">💸 Paid · can bet &nbsp; 🚨 Unpaid · locked &nbsp; 🔓 Unpaid · access granted</p>{leaderboard.map((player,index)=><Link className={`casino-league-row ${player.id===me?"me":""}`} href={`/players/${player.id}`} key={player.id}><span>{index+1}</span><ClubCrest seed={player.id} label={player.name} imageUrl={player.crestUrl} size="sm"/><span role="img" title={player.paid===true?"Paid · can bet":player.override?"Unpaid · Casino access granted":player.paid===false?"Unpaid · Casino locked":"Payment status unavailable"} aria-label={player.paid===true?"Paid · can bet":player.override?"Unpaid · Casino access granted":player.paid===false?"Unpaid · Casino locked":"Payment status unavailable"}>{player.paid===true?"💸":player.override?"🔓":player.paid===false?"🚨":"—"}</span><b>{player.name}</b><strong className={player.score<0?"negative":""}>{signed(player.score)}</strong></Link>)}<p className="casino-footnote">Casino-only net change, not season totals.</p></section>
    </aside></div>
    {slip&&<section className="casino-slip" aria-label="Stake editor"><div><p className="casino-kicker">Your pick</p><b>{outcomeName(slip.fixture,slip.outcome)}</b><small title={`Actual price: ${slipOdds}`}>{priceLabel(slipOdds)} boosted odds</small></div><div><label>Stake (points)<input type="number" step=".01" min="0" max={maxStake} value={slip.stake} disabled={pending} onChange={e=>setStake(Number(e.target.value))}/></label><div className="casino-chips">{[5,10,25,maxStake].map((amount,index)=><button key={index} type="button" disabled={pending} onClick={()=>setStake(amount)}>{index===3?"MAX":amount}</button>)}</div><small>{money(maxStake)} pts available</small></div><div><small>Potential return</small><b>{money(slip.stake*slipOdds)} pts</b></div><div className="casino-slip-actions"><button type="button" className="casino-save" disabled={pending||closed(slip.fixture)||slip.stake<=0} onClick={()=>save()}>{pending?"Saving…":"Save bet"}</button>{byFixture.has(slip.fixture.id)&&<button type="button" disabled={pending||closed(slip.fixture)} onClick={()=>save(true)}>Remove bet</button>}<button type="button" aria-label="Close bet" disabled={pending} onClick={()=>setSlip(null)}>×</button></div></section>}
  </main></AppShell>;
}
