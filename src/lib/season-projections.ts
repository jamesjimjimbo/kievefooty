import {HOME_SPECIAL_SLUGS} from "./home-specials";

export type ProjectionMarket={id:string;slug:string;title:string;status:string;lock_at:string;final_option_ids:string[];current_option_ids:string[];points_per_correct:number;wrong_points:number;stake_points:number;scoring_type:string;season_market_options:{id:string;label:string;odds:number|string|null}[]};
export type ProjectionEntry={market_id:string;user_id:string;option_ids:string[]};
export type ProjectionTableRow={position:number;team_name:string};
export type ProjectionRow={id:string;title:string;status:string;settled:boolean;values:Map<string,number|null>};
export const confirmedSackings=[
  {club:"Manchester United",manager:"Michael Carrick",date:"Nov 12",source:"https://www.manutd.com/en/news/club-statement-on-michael-carrick-departure"},
  {club:"Crystal Palace",manager:"Pierre Sage",date:"Nov 12",source:"https://www.cpfc.co.uk/news/announcement/statement-pierre-sage/"},
];
export const sackedClubs=new Set(confirmedSackings.map(item=>item.club));
export const carabaoSurvivors=new Set(["Manchester City","Everton","Liverpool","Crystal Palace"]);
const positionPoints:Record<string,number>={champion:100,"top-four":50,"fifth-to-seventh":25,relegation:50};

export function projectedMarket(position:number){
  if(position===1)return "champion";
  if(position>=2&&position<=4)return "top-four";
  if(position>=5&&position<=7)return "fifth-to-seventh";
  if(position>=18)return "relegation";
  return null;
}

export function seasonProjectionRows(markets:ProjectionMarket[],entries:ProjectionEntry[],leagueTable:ProjectionTableRow[],now=Date.now()):ProjectionRow[]{
  const rows:ProjectionRow[]=[];
  for(const market of markets.filter(m=>m.slug!=="next-usmnt-manager"&&!HOME_SPECIAL_SLUGS.includes(m.slug))){
    const settled=market.status==="settled";
    const visible=settled||market.status==="locked"||Date.parse(market.lock_at)<=now;
    const options=new Map(market.season_market_options.map(o=>[o.id,o]));
    const position=positionPoints[market.slug];
    const manager=market.slug==="manager-exit";
    const positionResults=leagueTable.filter(row=>projectedMarket(row.position)===market.slug).map(row=>row.team_name);
    const resultIds=settled?market.final_option_ids:market.current_option_ids;
    const status=!visible?"Opens later":settled?"Final result":position?"Projected · current PL table":manager?"Confirmed sackings · provisional":resultIds.length?market.slug==="golden-boot"?"Projected · current top scorers":"Projected · saved result":"Pending";
    const values=new Map<string,number|null>();
    if(visible)for(const entry of entries.filter(e=>e.market_id===market.id)){
      const picks=entry.option_ids;
      const labels=picks.map(id=>options.get(id)?.label??"");
      let value:number|null=null;
      if(!settled&&position&&leagueTable.length)value=labels.filter(label=>positionResults.includes(label)).length*position;
      else if(!settled&&manager)value=labels.filter(label=>sackedClubs.has(label)).length*Number(market.points_per_correct);
      else if(settled||resultIds.length){
        const correct=picks.filter(id=>resultIds.includes(id)).length;
        if(market.scoring_type==="fixed_each")value=correct*Number(market.points_per_correct);
        else if(market.scoring_type==="binary_each")value=correct*Number(market.points_per_correct)+(settled?(picks.length-correct)*Number(market.wrong_points):0);
        else if(market.scoring_type==="odds_bet")value=correct?Number(market.stake_points)*Number(options.get(picks[0])?.odds??0):Number(market.wrong_points);
      }else if(market.slug==="carabao-cup-winner"&&labels.length&&labels.every(label=>!carabaoSurvivors.has(label)))value=0;
      values.set(entry.user_id,value);
    }
    rows.push({id:market.id,title:market.title,status,settled,values});
  }
  return rows;
}
