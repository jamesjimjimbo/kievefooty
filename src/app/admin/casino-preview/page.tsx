import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CasinoPicks, type CasinoFixture } from "@/components/casino-picks";

export const dynamic = "force-dynamic";
export const metadata = { title: "Holiday Casino preview" };

const fixtures: CasinoFixture[] = [
  ["2026-12-26T12:30:00Z", "Aston Villa", "Leeds United", 2.52, 3.78, 3.413],
  ["2026-12-26T15:00:00Z", "Everton", "Sunderland", 1.974, 3.885, 5.46],
  ["2026-12-26T15:00:00Z", "Fulham", "Brighton & Hove Albion", 4.305, 3.938, 2.184],
  ["2026-12-26T15:00:00Z", "Ipswich Town", "Brentford", 4.62, 4.41, 1.953],
  ["2026-12-26T15:00:00Z", "Tottenham Hotspur", "Bournemouth", 2.405, 3.938, 3.518],
  ["2026-12-26T17:30:00Z", "Hull City", "Liverpool", 6.3, 4.83, 1.691],
  ["2026-12-26T20:00:00Z", "Newcastle United", "Manchester City", 4.305, 4.41, 2.016],
  ["2026-12-27T14:00:00Z", "Coventry City", "Chelsea", 4.725, 4.62, 1.922],
  ["2026-12-27T16:30:00Z", "Manchester United", "Nottingham Forest", 2.268, 4.032, 3.885],
  ["2026-12-27T19:00:00Z", "Crystal Palace", "Arsenal", 7.77, 5.145, 1.575],
  ["2026-12-29T19:30:00Z", "Hull City", "Leeds United", 5.229, 3.927, 1.922],
  ["2026-12-29T19:30:00Z", "Tottenham Hotspur", "Brighton & Hove Albion", 2.877, 3.833, 2.804],
  ["2026-12-29T20:15:00Z", "Everton", "Manchester City", 5.334, 4.578, 1.785],
  ["2026-12-30T19:30:00Z", "Coventry City", "Brentford", 4.484, 4.368, 1.964],
  ["2026-12-30T19:30:00Z", "Crystal Palace", "Bournemouth", 3.938, 4.095, 2.195],
  ["2026-12-30T19:30:00Z", "Fulham", "Arsenal", 6.038, 4.421, 1.754],
  ["2026-12-30T19:30:00Z", "Manchester United", "Sunderland", 1.806, 4.316, 5.555],
  ["2026-12-30T19:30:00Z", "Newcastle United", "Nottingham Forest", 2.352, 3.833, 3.560],
  ["2026-12-30T20:15:00Z", "Aston Villa", "Liverpool", 3.014, 4.211, 2.594],
  ["2026-12-30T20:15:00Z", "Ipswich Town", "Chelsea", 4.988, 4.526, 1.859],
  ["2027-01-01T20:00:00Z", "Leeds United", "Everton", 1.953, 3.896, 5.082],
  ["2027-01-02T12:30:00Z", "Brighton & Hove Albion", "Manchester United", 1.901, 4.368, 4.746],
  ["2027-01-02T15:00:00Z", "Arsenal", "Ipswich Town", null, null, null],
  ["2027-01-02T15:00:00Z", "Brentford", "Crystal Palace", null, null, null],
  ["2027-01-02T15:00:00Z", "Liverpool", "Coventry City", 1.386, 5.565, 10.238],
  ["2027-01-02T15:00:00Z", "Nottingham Forest", "Fulham", null, null, null],
  ["2027-01-02T15:00:00Z", "Sunderland", "Hull City", 2.153, 3.759, 4.295],
  ["2027-01-02T17:30:00Z", "Bournemouth", "Aston Villa", 2.52, 3.885, 3.203],
].map(([kickoff, home, away, h, d, a], i) => ({
  id: `preview-${i}`, kickoff: String(kickoff), home: String(home), away: String(away),
  odds: h===null||d===null||a===null?null:{ home: Number(h), draw: Number(d), away: Number(a) },
  featured: i === 0 || i === 6, status: "scheduled", homeScore: null, awayScore: null,
}));

export default async function CasinoPreview() {
  const supabase = await createClient();
  if (!supabase) redirect("/auth/sign-in");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/sign-in");
  const { data: profile } = await supabase.from("profiles").select("is_admin").eq("id", user.id).single();
  if (!profile?.is_admin) redirect("/picks");
  return <CasinoPicks preview weekId="preview" title="Holiday Casino" startDate="2026-12-21" endDate="2027-01-02" open boost={0.05}
    fixtures={fixtures} bets={[]} balance={{ earned: 250, reserved: 0, available: 250 }}
    leaderboard={["Sample player A", "Sample player B", "Sample player C"].map((name, i) => ({id: `sample-${i}`, name, crestUrl: null, score: 0, paid: i!==2}))} me="sample-0" />;
}
