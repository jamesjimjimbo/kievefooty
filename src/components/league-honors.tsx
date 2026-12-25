import Link from "next/link";

// Season 2026/27 dues, confirmed by the league commissioner.
const paidMembers = new Set([
  "523c0040-6605-4a48-ac4c-85e6a4cf82b0", // Ames
  "a39150ae-cde6-4fae-8a27-ba4c13d33842", // Chicken Banana (Matty)
  "959587c0-2683-431e-9b42-5d5652de235f", // DURK
  "6d562c95-a96d-4bfd-8c65-0e4ea29d77c9", // FC Nate
  "0212e15d-1a8a-445f-aaf2-05f93e87f3d8", // Geoff
  "d0225edf-5783-4023-abe7-173d8b3332bd", // Jesse (Bardo)
  "c6dc6f75-f821-4576-ba54-ed985e4eee6e", // Kellogg
  "4899f74e-9e19-42a6-aff7-c5faafcc87d8", // Mac
  "00a04e21-b3e0-404a-891c-3642076dcf76", // Maselli FC
  "e65800a8-ae8a-4dae-a879-88a1686284ba", // Misbin
  "e8030032-295c-4bd3-9cba-cb3478d88574", // PetiePatter
  "30cb7ded-70ba-43e8-9aea-6730754febe8", // Pistol
  "2b54963a-4cfd-4e97-8574-f609d22ed50d", // Sammy K
  "9d467a76-4595-4cf7-b24f-8b1e989ff762", // Walka Juniors
]);

// Clinched in week 16: Manchester City defeated Hull, eliminating Harper.
export const firstHalfChampionId = "30cb7ded-70ba-43e8-9aea-6730754febe8";

export function LeagueBadges({id}:{id:string}) {
  const paid = paidMembers.has(id);
  return <span className="league-badges">
    <span role="img" title={paid?"League dues paid":"League dues outstanding"} aria-label={paid?"League dues paid":"League dues outstanding"}>{paid?"💸":"🚨"}</span>
    {id===firstHalfChampionId&&<span role="img" title="2026/27 First Half Champion" aria-label="2026/27 First Half Champion">🏆</span>}
  </span>;
}

export function PaymentLegend(){
  return <p className="payment-legend">💸 Paid <span aria-hidden="true">·</span> 🚨 Unpaid <span aria-hidden="true">·</span> 🏆 First Half Champion</p>;
}

export function FirstHalfChampionBanner({name}:{name:string}){
  return <Link className="first-half-champion card" href={`/players/${firstHalfChampionId}`}>
    <span className="champion-trophy" aria-hidden="true">🏆</span>
    <div><p className="eyebrow">2026 / 27 · Title clinched</p><h2>{name} — First Half Champion</h2><p>Winner of the first-half competition · 15% of the pot</p></div>
  </Link>;
}

export function FirstHalfChampionMedal(){
  return <span className="champion-medal">🏆 2026/27 First Half Champion</span>;
}
