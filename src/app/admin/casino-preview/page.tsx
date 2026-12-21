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
].map(([kickoff, home, away, h, d, a], i) => ({
  id: `preview-${i}`, kickoff: String(kickoff), home: String(home), away: String(away),
  odds: { home: Number(h), draw: Number(d), away: Number(a) },
  featured: i === 0 || i === 6, status: "scheduled", homeScore: null, awayScore: null,
}));

export default async function CasinoPreview() {
  const supabase = await createClient();
  if (!supabase) redirect("/auth/sign-in");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/sign-in");
  const { data: profile } = await supabase.from("profiles").select("is_admin").eq("id", user.id).single();
  if (!profile?.is_admin) redirect("/picks");
  return <CasinoPicks preview weekId="preview" title="Holiday Casino" open boost={0.05}
    fixtures={fixtures} bets={[]} balance={{ earned: 250, reserved: 0, available: 250 }}
    leaderboard={["Sample player A", "Sample player B", "Sample player C"].map((name, i) => ({id: `sample-${i}`, name, crestUrl: null, score: 0}))} me="sample-0" />;
}
