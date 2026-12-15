import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const GOOGLE_CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const GOOGLE_CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const GOOGLE_REFRESH_TOKEN = Deno.env.get("GOOGLE_REFRESH_TOKEN") ?? "";
const PRIMARY_CALENDAR_ID = Deno.env.get("GOOGLE_PRIMARY_CALENDAR_ID") ?? "primary";
const BOOKING_CALENDAR_ID = Deno.env.get("GOOGLE_BOOKING_CALENDAR_ID") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") ?? "Swayphics <info@swayphics.co.za>";
const ADMIN_EMAIL = Deno.env.get("BOOKING_ADMIN_EMAIL") ?? "info@swayphics.co.za";
const ORIGINS = new Set(["https://swayphics.co.za", "https://www.swayphics.co.za"]);
const TZ = "Africa/Johannesburg";
const TYPES = [
  { name: "Discovery Call", duration: 30 },
  { name: "Project Consultation", duration: 45 },
  { name: "Existing Client Meeting", duration: 30 },
  { name: "Project Review", duration: 30 },
  { name: "Strategic Consultation", duration: 60 },
] as const;

const db = () => createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
function clean(v: unknown, n: number) {
  return String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0,n);
}
function response(body: unknown, status=200, origin="") {
  const headers: Record<string,string> = {
    "Access-Control-Allow-Headers":"authorization, apikey, content-type",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Vary":"Origin",
    "Content-Type":"application/json",
  };
  if (ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"]=origin;
  return new Response(JSON.stringify(body),{status,headers});
}
async function googleAccessToken() {
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) throw new Error("Google Calendar is not configured.");
  const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({
    client_id:GOOGLE_CLIENT_ID,client_secret:GOOGLE_CLIENT_SECRET,refresh_token:GOOGLE_REFRESH_TOKEN,grant_type:"refresh_token"
  })});
  const j=await r.json();
  if(!r.ok || !j.access_token) throw new Error("Google Calendar authorisation failed.");
  return j.access_token as string;
}
async function googleRequest(path:string, token:string, body?:unknown) {
  const r=await fetch("https://www.googleapis.com/calendar/v3"+path,{
    method:body?"POST":"GET",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  const j=await r.json();
  if(!r.ok) throw new Error("Google Calendar request failed ("+r.status+").");
  return j;
}
function validSlot(start:Date,duration:number) {
  const now=Date.now();
  if(start.getTime()<now+24*60*60*1000 || start.getTime()>now+30*24*60*60*1000) return false;
  const parts=new Intl.DateTimeFormat("en-ZA",{timeZone:TZ,weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(start);
  const get=(t:string)=>parts.find(p=>p.type===t)?.value||"";
  const day=get("weekday"), hour=Number(get("hour")), minute=Number(get("minute"));
  const startMinute=hour*60+minute;
  return ["Mon","Tue","Wed","Thu","Fri"].includes(day) && startMinute>=540 &&
    startMinute+duration<=1020 && minute%15===0;
}
async function availability(date:string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Choose a valid date.");
  const token=await googleAccessToken();
  const dayStart=new Date(date+"T00:00:00+02:00");
  const dayEnd=new Date(dayStart.getTime()+24*60*60*1000);
  const free=await googleRequest("/freeBusy",token,{
    timeMin:dayStart.toISOString(),timeMax:dayEnd.toISOString(),timeZone:TZ,
    items:[{id:PRIMARY_CALENDAR_ID},{id:BOOKING_CALENDAR_ID}]
  });
  const busy=[
    ...(free.calendars?.[PRIMARY_CALENDAR_ID]?.busy||[]),
    ...(free.calendars?.[BOOKING_CALENDAR_ID]?.busy||[])
  ].map((x:any)=>({start:new Date(x.start).getTime(),end:new Date(x.end).getTime()}));
  const {data:existing,error}=await db().from("client_appointments").select("starts_at,ends_at")
    .eq("status","confirmed").lt("starts_at",dayEnd.toISOString()).gt("ends_at",dayStart.toISOString());
  if(error) throw new Error("Unable to load appointment availability.");
  for(const a of existing||[]) busy.push({start:new Date(a.starts_at).getTime(),end:new Date(a.ends_at).getTime()});
  const slots:any[]=[];
  for(const type of TYPES){
    const options:any[]=[];
    for(let minute=540;minute+type.duration<=1020;minute+=15){
      const start=new Date(dayStart.getTime()+minute*60000);
      if(!validSlot(start,type.duration)) continue;
      const end=new Date(start.getTime()+(type.duration+15)*60000);
      const conflict=busy.some(b=>start.getTime()<b.end && end.getTime()>b.start);
      if(!conflict) options.push({start:start.toISOString(),label:new Intl.DateTimeFormat("en-ZA",{timeZone:TZ,hour:"2-digit",minute:"2-digit",hour12:false}).format(start)});
    }
    slots.push({type:type.name,duration:type.duration,slots:options});
  }
  return {date,timezone:TZ,types:slots};
}
async function sendEmail(to:string,subject:string,html:string) {
  if(!RESEND_API_KEY) throw new Error("Email delivery is not configured.");
  const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({from:FROM_EMAIL,to:[to],subject,html})});
  if(!r.ok) throw new Error("Email delivery failed.");
  return await r.json();
}
function emailHtml(name:string,type:string,start:Date,duration:number,admin=false) {
  const date=new Intl.DateTimeFormat("en-ZA",{timeZone:TZ,dateStyle:"full"}).format(start);
  const time=new Intl.DateTimeFormat("en-ZA",{timeZone:TZ,timeStyle:"short",hour12:false}).format(start);
  const safe=(s:string)=>s.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]!));
  return '<div style="font-family:Arial,sans-serif;color:#081533;line-height:1.7;max-width:600px;margin:auto"><img src="https://swayphics.co.za/swayphics-logo.png" alt="Swayphics" width="150"><h2 style="color:#002096">'+(admin?"New appointment booked":"Your Swayphics appointment is confirmed")+'</h2><p>Hello '+safe(name)+',</p><p>'+(admin?"A new client appointment has been booked.":"Thank you for booking with Swayphics. Your appointment is confirmed.")+'</p><p><strong>'+safe(type)+'</strong><br>'+date+'<br>'+time+' SAST<br>'+duration+' minutes</p><p>All times are shown in South African Standard Time (UTC+2).</p><p>Kind regards,<br>Swayphics<br><a href="https://swayphics.co.za">swayphics.co.za</a></p></div>';
}
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"";
 if(req.method==="OPTIONS") return response({ok:true},204,origin);
 if(req.method!=="POST") return response({error:"Method not allowed."},405,origin);
 if(origin&&!ORIGINS.has(origin)) return response({error:"Origin not allowed."},403,origin);
 if(!SUPABASE_URL||!SERVICE_KEY||!BOOKING_CALENDAR_ID) return response({error:"The booking service is not configured yet."},503,origin);
 try{
  const body=await req.json();
  const action=clean(body.action,30);
  if(action==="availability") return response(await availability(clean(body.date,10)),200,origin);
  if(action==="book"){
   const name=clean(body.name,100),email=clean(body.email,160).toLowerCase(),whatsapp=clean(body.whatsapp,30),notes=clean(body.notes,1200);
   const type=TYPES.find(t=>t.name===clean(body.type,60));
   const start=new Date(body.start);
   if(name.length<2||!/^\S+@\S+\.\S+$/.test(email)||whatsapp.length<7||!type||!Number.isFinite(start.getTime())||!validSlot(start,type.duration)) return response({error:"Please check the booking details and choose a valid available time."},400,origin);
   const token=crypto.randomUUID()+crypto.randomUUID();
   const tokenHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)))).map(x=>x.toString(16).padStart(2,"0")).join("");
   const end=new Date(start.getTime()+(type.duration+15)*60000);
   const client=db();
   const {data:row,error}=await client.from("client_appointments").insert({
    appointment_type:type.name,duration_minutes:type.duration,client_name:name,client_email:email,client_whatsapp:whatsapp,
    project_notes:notes,starts_at:start.toISOString(),ends_at:end.toISOString(),cancellation_token_hash:tokenHash
   }).select("id").single();
   if(error) return response({error:error.code==="23P01"?"That time was just booked. Please choose another slot.":"We couldn't save your booking. Please try again."},error.code==="23P01"?409:500,origin);
   try{
    const tokenGoogle=await googleAccessToken();
    const event=await googleRequest("/calendars/"+encodeURIComponent(BOOKING_CALENDAR_ID)+"/events",tokenGoogle,{
     summary:"Swayphics | "+type.name+" | "+name,
     description:"Client: "+name+"\nEmail: "+email+"\nWhatsApp: "+whatsapp+"\nProject notes: "+notes+"\nDuration: "+type.duration+" minutes",
     start:{dateTime:start.toISOString(),timeZone:TZ},end:{dateTime:new Date(start.getTime()+type.duration*60000).toISOString(),timeZone:TZ},
     attendees:[{email}],reminders:{useDefault:false,overrides:[{method:"email",minutes:1440}]}
    });
    await client.from("client_appointments").update({google_event_id:event.id}).eq("id",row.id);
   }catch(e){
    await client.from("client_appointments").update({status:"calendar_sync_failed"}).eq("id",row.id);
    console.error("Booking calendar sync failed",e);
    return response({error:"We couldn't complete the calendar confirmation. Please try again or contact Swayphics."},503,origin);
   }
   let emailSent=true;
   try{
    await sendEmail(email,"Your Swayphics appointment is confirmed",emailHtml(name,type.name,start,type.duration));
    await sendEmail(ADMIN_EMAIL,"New Swayphics appointment: "+type.name,emailHtml(name,type.name,start,type.duration,true));
    await client.from("client_appointments").update({confirmation_email_sent_at:new Date().toISOString()}).eq("id",row.id);
   }catch(e){emailSent=false;console.error("Appointment email notification failed",e);}
   return response({ok:true,booking_id:row.id,email_sent:emailSent,message:"Your appointment has been booked."},200,origin);
  }
  const auth=req.headers.get("authorization")||"";
  const userToken=auth.replace(/^Bearer\s+/i,"");
  if(!userToken) return response({error:"Authentication required."},401,origin);
  const publicKey=req.headers.get("apikey")||Deno.env.get("SUPABASE_ANON_KEY")||"";
  const authClient=createClient(SUPABASE_URL,publicKey,{global:{headers:{Authorization:"Bearer "+userToken}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await authClient.auth.getUser(userToken);
  if(userError||!userData.user) return response({error:"Your session has expired."},401,origin);
  const {data:isAdmin,error:adminError}=await authClient.rpc("is_swayphics_admin");
  if(adminError||isAdmin!==true) return response({error:"Administrator access required."},403,origin);
  if(action==="admin_list"){
   const {data,error}=await db().from("client_appointments").select("id,appointment_type,duration_minutes,client_name,client_email,client_whatsapp,project_notes,starts_at,ends_at,status,created_at,google_event_id").order("starts_at",{ascending:false}).limit(250);
   if(error) throw new Error("Unable to load appointments.");
   return response({appointments:data||[]},200,origin);
  }
  if(action==="admin_cancel"){
   const id=clean(body.id,50);
   const client=db();
   const {data:row,error}=await client.from("client_appointments").select("id,google_event_id,status").eq("id",id).maybeSingle();
   if(error||!row) return response({error:"Appointment not found."},404,origin);
   if(row.status==="confirmed"){
    if(row.google_event_id){const gt=await googleAccessToken();const del=await fetch("https://www.googleapis.com/calendar/v3/calendars/"+encodeURIComponent(BOOKING_CALENDAR_ID)+"/events/"+encodeURIComponent(row.google_event_id),{method:"DELETE",headers:{Authorization:"Bearer "+gt}});if(!del.ok&&del.status!==404)throw new Error("Unable to remove the calendar event.");}
    const {error:updateError}=await client.from("client_appointments").update({status:"cancelled"}).eq("id",id);
    if(updateError) throw new Error("Unable to cancel appointment.");
   }
   return response({ok:true},200,origin);
  }
  return response({error:"Unknown action."},400,origin);
 }catch(e){console.error("Booking handler error",e);return response({error:e instanceof Error?e.message:"Booking service error."},500,origin);}
});
