import { createClient } from "npm:@supabase/supabase-js@2";
const url=Deno.env.get("SUPABASE_URL")??"";
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
const secret=Deno.env.get("APPOINTMENT_CRON_SECRET")??"";
const resend=Deno.env.get("RESEND_API_KEY")??"";
const from=Deno.env.get("RESEND_FROM_EMAIL")??"Swayphics <info@swayphics.co.za>";
function html(name:string,type:string,start:Date,duration:number){
 const safe=(s:string)=>s.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]!));
 const date=new Intl.DateTimeFormat("en-ZA",{timeZone:"Africa/Johannesburg",dateStyle:"full"}).format(start);
 const time=new Intl.DateTimeFormat("en-ZA",{timeZone:"Africa/Johannesburg",timeStyle:"short",hour12:false}).format(start);
 return '<div style="font-family:Arial,sans-serif;color:#081533;line-height:1.7"><img src="https://swayphics.co.za/swayphics-logo.png" width="145" alt="Swayphics"><h2 style="color:#002096">A reminder about your Swayphics appointment</h2><p>Hello '+safe(name)+',</p><p>This is a reminder of your upcoming <strong>'+safe(type)+'</strong>.</p><p>'+date+'<br>'+time+' SAST<br>'+duration+' minutes</p><p>We look forward to speaking with you.</p><p>Kind regards,<br>Swayphics</p></div>';
}
Deno.serve(async(req)=>{
 if(req.method!=="POST")return Response.json({error:"Method not allowed."},{status:405});
 if(!secret||req.headers.get("x-appointment-cron-secret")!==secret)return Response.json({error:"Unauthorised."},{status:401});
 if(!url||!key||!resend)return Response.json({error:"Reminder service is not configured."},{status:503});
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const now=Date.now(),fromAt=new Date(now+23*3600000).toISOString(),toAt=new Date(now+25*3600000).toISOString();
 const {data:items,error}=await db.from("client_appointments").select("id,client_name,client_email,appointment_type,duration_minutes,starts_at").eq("status","confirmed").is("reminder_email_sent_at",null).gte("starts_at",fromAt).lt("starts_at",toAt).limit(100);
 if(error)return Response.json({error:"Unable to load upcoming appointments."},{status:500});
 let sent=0,failed=0;
 for(const item of items||[]){
  try{
   const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+resend,"Content-Type":"application/json"},body:JSON.stringify({from,to:[item.client_email],subject:"Reminder: your Swayphics appointment is tomorrow",html:html(item.client_name,item.appointment_type,new Date(item.starts_at),item.duration_minutes)})});
   if(!r.ok)throw new Error("Resend delivery failed");
   const {error:updateError}=await db.from("client_appointments").update({reminder_email_sent_at:new Date().toISOString()}).eq("id",item.id).is("reminder_email_sent_at",null);
   if(updateError)throw updateError;
   sent++;
  }catch(e){failed++;console.error("Appointment reminder failed for record",item.id,e)}
 }
 return Response.json({ok:true,found:(items||[]).length,sent,failed});
});
