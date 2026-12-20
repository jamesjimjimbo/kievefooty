import type {SupabaseClient} from "@supabase/supabase-js";

const TEAM_ALIASES:Record<string,string>={
  "AFC Bournemouth":"Bournemouth",
  "Brighton & Hove Albion FC":"Brighton & Hove Albion",
  "Coventry City FC":"Coventry City",
  "Sunderland AFC":"Sunderland",
  "Tottenham Hotspur FC":"Tottenham Hotspur",
  "Manchester City FC":"Manchester City",
  "Manchester United FC":"Manchester United",
  "Newcastle United FC":"Newcastle United",
  "Nottingham Forest FC":"Nottingham Forest",
  "Ipswich Town FC":"Ipswich Town",
  "Leeds United FC":"Leeds United",
  "Hull City AFC":"Hull City",
};

function displayTeamName(name:string){
  return TEAM_ALIASES[name]??name.replace(/ FC$/,'');
}

export type LeagueTableSyncSummary={capturedAt:string;clubs:number;goldenBootUpdated:boolean};

const normalizePlayer=(name:string)=>name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const scorerAliases:Record<string,string>={erlingbrauthaaland:"erlinghaaland",erlingbrauthaland:"erlinghaaland",nicholasjackson:"nicolasjackson"};
function normalizedPlayer(name:string){const key=normalizePlayer(name);return scorerAliases[key]??key;}

async function syncGoldenBoot(supabase:SupabaseClient,apiKey:string){
  const response=await fetch("https://api.football-data.org/v4/competitions/PL/scorers?season=2026&limit=10",{headers:{"X-Auth-Token":apiKey},cache:"no-store"});
  if(!response.ok)throw new Error(`Scorers provider returned ${response.status}`);
  const payload=await response.json() as {scorers?:{player:{name:string};goals:number|null}[]};
  const scorers=(payload.scorers??[]).filter(row=>row.goals!==null&&row.player?.name).sort((a,b)=>Number(b.goals)-Number(a.goals)).slice(0,3);
  if(scorers.length!==3)throw new Error("No complete Golden Boot top three was returned");
  const {data:market,error}=await supabase.from("season_markets").select("id,status,season_market_options(id,label)").eq("slug","golden-boot").single();
  if(error||!market)throw new Error("Golden Boot market unavailable");
  if(market.status==="settled")return false;
  const names=new Set(scorers.map(row=>normalizedPlayer(row.player.name)));
  const ids=(market.season_market_options??[]).filter(option=>names.has(normalizedPlayer(option.label))).map(option=>option.id);
  // Never replace the last verified snapshot on an unrecognized feed.
  if(!ids.length)throw new Error("No top scorers matched the original Golden Boot ballot");
  const {error:updateError}=await supabase.from("season_markets").update({current_option_ids:ids}).eq("id",market.id).neq("status","settled");
  if(updateError)throw new Error(updateError.message);
  return true;
}

export async function syncLeagueTable(supabase:SupabaseClient,apiKey:string):Promise<LeagueTableSyncSummary>{
  const response=await fetch("https://api.football-data.org/v4/competitions/PL/standings",{
    headers:{"X-Auth-Token":apiKey},
    cache:"no-store",
  });
  if(!response.ok)throw new Error(`Standings provider returned ${response.status}`);
  const payload=await response.json() as {season?:{startDate?:string};standings?:{type:string;table:{position:number;playedGames:number;points:number;team:{name:string}}[]}[]};
  const table=payload.standings?.find(standing=>standing.type==="TOTAL")?.table;
  if(!table?.length)throw new Error("No Premier League table was returned");
  const capturedAt=new Date().toISOString();
  const {error}=await supabase.from("league_table_snapshots").insert(table.map(row=>({
    season:payload.season?.startDate?.slice(0,4)??String(new Date().getUTCFullYear()),
    captured_at:capturedAt,
    provider:"football-data.org",
    position:row.position,
    team_name:displayTeamName(row.team.name),
    played:row.playedGames,
    points:row.points,
  })));
  if(error)throw new Error(error.message);
  let goldenBootUpdated=false;
  try{goldenBootUpdated=await syncGoldenBoot(supabase,apiKey);}catch(error){console.warn("Golden Boot refresh unavailable; retaining last verified snapshot",error instanceof Error?error.message:"Unknown error");}
  return {capturedAt,clubs:table.length,goldenBootUpdated};
}
