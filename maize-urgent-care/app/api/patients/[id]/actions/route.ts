import { prisma } from "@/lib/db";
import { appendEvent } from "@/lib/events";
import { MessageError, sendPatientMessage } from "@/lib/messages";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req:Request, context:{params:Promise<{id:string}>}) {
  const {id}=await context.params;
  let body:Record<string,unknown>;
  try { const parsed=await req.json(); if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw Error(); body=parsed; } catch {return Response.json({error:"Invalid request."},{status:400});}
  const patient=await prisma.patient.findUnique({where:{id}});
  if(!patient||body.code!==patient.checkInCode)return Response.json({error:"Visit not found."},{status:404});
  const active=["checked_in","triaging","waiting","escalated"].includes(patient.status);
  if(body.action==="worsening"){
    if(!active)return Response.json({error:"Please speak directly with your care team."},{status:409});
    const note=typeof body.note==="string"?body.note.trim().slice(0,500):"";
    const key="patient.worsening:"+id;
    // A repeated submission does not create duplicate flags or tasks.
    await prisma.$transaction(async tx=>{
      const changed=await tx.patient.updateMany({where:{id,status:{in:["checked_in","triaging","waiting","escalated"]}},data:{escalate:true,escalateAcknowledgedAt:null,escalateAcknowledgedBy:null}});
      if(!changed.count)throw Error("Visit changed");
      await tx.redFlagAcknowledgement.upsert({where:{patientId_flag:{patientId:id,flag:"Patient reports worsening symptoms"}},create:{patientId:id,flag:"Patient reports worsening symptoms"},update:{acknowledgedAt:null,acknowledgedBy:null}});
      await tx.event.upsert({where:{idempotencyKey:key},create:{type:"patient.worsening_reported",actor:"patient",patientId:id,idempotencyKey:key,payload:{note}},update:{}});
      const existing=await tx.task.findFirst({where:{patientId:id,type:"escalate_beyond_notify",status:"pending",title:"Review reported worsening symptoms"}});
      if(!existing)await tx.task.create({data:{patientId:id,type:"escalate_beyond_notify",status:"pending",requiresApproval:true,title:"Review reported worsening symptoms",rationale:"Patient requested reassessment while waiting.",recommendedAction:"Assess patient promptly; do not rely on automated triage.",expectedBenefit:"Earlier staff reassessment",payload:{note},createdBy:"patient"}});
    }).catch(()=>null);
    const flag=await prisma.redFlagAcknowledgement.findUnique({where:{patientId_flag:{patientId:id,flag:"Patient reports worsening symptoms"}}});
    if(!flag)return Response.json({error:"Report could not be recorded. Tell staff directly."},{status:409});
    return Response.json({ok:true});
  }
  if(body.action==="cancel"){
    // Only unassigned, non-escalated patients may cancel themselves.
    const result=await prisma.$transaction(async tx=>{
      const changed=await tx.patient.updateMany({where:{id,status:{in:["checked_in","triaging","waiting"]},escalate:false,roomId:null,providerId:null},data:{status:"left",leftReason:"cancelled",statusPageText:"Visit cancelled by patient."}});
      if(!changed.count)return false;
      await tx.event.create({data:{type:"patient.left",actor:"patient",patientId:id,idempotencyKey:"patient.self_cancel:"+id,payload:{left_reason:"cancelled"}}});
      return true;
    });
    return result?Response.json({ok:true}):Response.json({error:"Please speak to staff before leaving."},{status:409});
  }
  if(body.action==="feedback"){
    if(patient.status!=="completed")return Response.json({error:"Feedback is available after the visit."},{status:409});
    const values=[body.overall,body.wait,body.communication];
    if(!values.every(v=>typeof v==="number"&&Number.isInteger(v)&&v>=1&&v<=5))return Response.json({error:"Choose ratings from 1 to 5."},{status:400});
    await appendEvent({type:"patient.feedback",actor:"patient",patientId:id,idempotencyKey:"patient.feedback:"+id,payload:{overall:body.overall as number,wait:body.wait as number,communication:body.communication as number}});
    return Response.json({ok:true});
  }
  if(body.action==="message"){
    try { return Response.json(await sendPatientMessage(id, body.body)); }
    catch(error){ if(error instanceof MessageError)return Response.json({error:error.message,code:error.code},{status:error.status}); throw error; }
  }
  return Response.json({error:"Unknown action."},{status:400});
}
