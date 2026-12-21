"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { weeklyPickSchema } from "@/lib/validation/picks";
import {z} from "zod";

export async function saveCasinoPick(input:unknown){
  const parsed=z.object({weekId:z.string().uuid(),fixtureId:z.string().uuid(),outcome:z.enum(["home","draw","away"]),stake:z.number().finite().min(0).max(99999999)}).safeParse(input);
  if(!parsed.success)return {error:"Invalid Casino stake"};
  const supabase=await createClient();if(!supabase)return {error:"Supabase is not configured"};
  const {data:{user}}=await supabase.auth.getUser();if(!user)return {error:"Please sign in again"};
  const v=parsed.data;
  const {data,error}=await supabase.rpc("save_casino_pick",{p_week_id:v.weekId,p_fixture_id:v.fixtureId,p_outcome:v.outcome,p_stake:v.stake});
  if(error)return {error:error.message};
  revalidatePath("/picks");revalidatePath("/standings");
  return {success:true,data:data as {stake:number;odds?:number;balance:{earned:number;reserved:number;available:number}}};
}

export async function saveWeeklyPicks(input:unknown){
  const parsed=weeklyPickSchema.safeParse(input);
  if(!parsed.success)return {error:parsed.error.issues[0]?.message??"Invalid picks"};
  const supabase=await createClient();if(!supabase)return {error:"Supabase is not configured"};
  const {data:{user}}=await supabase.auth.getUser();if(!user)return {error:"Please sign in again"};
  const v=parsed.data;
  const {error}=await supabase.rpc("submit_weekly_picks_v2",{
    p_week_id:v.weekId,p_gotw_fixture_id:v.gotwFixtureId,p_gotw_outcome:v.gotwOutcome,p_gotw_stake:v.gotwStake,
    p_own_fixture_id:v.ownFixtureId,p_own_outcome:v.ownOutcome,p_own_stake:v.ownStake,
    p_special_picks:v.specialPicks,
  });
  if(error)return {error:error.message};
  revalidatePath("/picks");return {success:true};
}

export async function saveWeeklySpecialPick(input:{weekId:string;fixtureId:string;outcome:"home"|"draw"|"away"}){
  const supabase=await createClient();if(!supabase)return {error:"Supabase is not configured"};
  const {data:{user}}=await supabase.auth.getUser();if(!user)return {error:"Please sign in again"};
  const {error}=await supabase.rpc("save_weekly_special_pick",{
    p_week_id:input.weekId,p_fixture_id:input.fixtureId,p_outcome:input.outcome,
  });
  if(error)return {error:error.message};
  revalidatePath("/picks");return {success:true};
}

export async function createChallenge(input:{weekId:string;opponentId:string}){
  const supabase=await createClient();if(!supabase)return {error:"Supabase is not configured"};
  const {data:{user}}=await supabase.auth.getUser();if(!user)return {error:"Please sign in again"};
  const {data:existing,error:lookupError}=await supabase.from("challenges").select("id").eq("challenger_id",user.id).eq("opponent_id",input.opponentId).limit(1).maybeSingle();
  if(lookupError)return {error:lookupError.message};
  if(existing)return {error:"You have already challenged this player this season."};
  const {error}=await supabase.from("challenges").insert({competition_week_id:input.weekId,challenger_id:user.id,opponent_id:input.opponentId});
  if(error)return {error:error.message};
  revalidatePath("/picks");return {success:true};
}

export async function saveWeeklyComment(input:{weekId:string;comment:string}){
  const comment=input.comment.trim();if(comment.length>180)return {error:"Keep it to 180 characters or fewer"};
  const supabase=await createClient();if(!supabase)return {error:"Supabase is not configured"};
  const {data:{user}}=await supabase.auth.getUser();if(!user)return {error:"Please sign in again"};
  const {error}=await supabase.rpc("set_weekly_comment",{p_week_id:input.weekId,p_comment:comment});
  if(error)return {error:error.message};
  revalidatePath("/picks");revalidatePath("/clubhouse");return {success:true};
}
