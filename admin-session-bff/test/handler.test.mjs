import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../src/handler.mjs";

const ORIGIN="https://swayphics.co.za";
const ACCESS="server-only-access-token-sentinel";
const REFRESH="server-only-refresh-token-sentinel";
const CSRF="test-csrf-token-value-that-is-at-least-forty-characters-long";

function environment(overrides={}) {
  const calls=[];
  const stub={
    record:null,
    async createSession(input){this.record={...input};},
    async getValidSession(){
      return this.record ? {status:"ok",userId:this.record.userId,accessToken:this.record.accessToken} : {status:"missing"};
    },
    async issueCsrfToken(){return CSRF;},
    async validateCsrfToken(token){return token===CSRF;},
    async deleteSession(){this.record=null;return {ok:true};}
  };
  const env={
    SUPABASE_URL:"https://test-project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY:"test-publishable-key",
    SESSION_ENCRYPTION_KEY:"test-only-placeholder",
    ADMIN_ALLOWED_ORIGINS:ORIGIN,
    LOGIN_RATE_LIMIT_HMAC_KEY:Buffer.from("synthetic-test-rate-limit-hmac-key-32bytes!!").subarray(0,32).toString("base64"),
    LOGIN_ACCOUNT_LIMITER:{
      async limit({key}) {
        calls.push({kind:"rate-limit",key});
        return {success:true};
      }
    },
    SESSIONS:{idFromName(name){return {name};},get(id){calls.push({kind:"stub",name:id.name});return stub;}},
    AUTH_FETCH:async (input,init={})=>{
      const url=String(input); calls.push({kind:"fetch",url,init});
      if(url.endsWith("/auth/v1/token?grant_type=password")) return Response.json({
        access_token:ACCESS,refresh_token:REFRESH,expires_in:3600,
        expires_at:Math.floor((Date.now()+3600000)/1000),user:{id:"11111111-1111-4111-8111-111111111111"}
      });
      if(url.endsWith("/auth/v1/user")) return Response.json({
        id:"11111111-1111-4111-8111-111111111111",
        email:"admin@example.test",
        user_metadata:{full_name:"Must not reach the browser"},
        app_metadata:{role:"must-not-reach-the-browser"}
      });
      if(url.includes("/rest/v1/admin_users?")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.endsWith("/auth/v1/logout")) return new Response(null,{status:204});
      throw new Error("Unexpected upstream request");
    },
    ...overrides
  };
  return {env,calls,stub};
}
function req(path,{method="GET",body,headers={}}={}) {
  return new Request("https://admin-api.invalid"+path,{
    method,
    headers:{origin:ORIGIN,...(body===undefined?{}:{"content-type":"application/json"}),...headers},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
}
const COOKIE="__Host-swayphics_admin_session=abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";

test("login rejects before Supabase when the account rate limit is exceeded",async()=>{
  let rateKey="";
  let upstreamCalls=0;
  const {env}=environment({
    LOGIN_ACCOUNT_LIMITER:{
      async limit({key}){rateKey=key;return {success:false};}
    },
    AUTH_FETCH:async()=>{upstreamCalls+=1;throw new Error("Supabase must not be called");}
  });
  const response=await handleRequest(req("/v1/session/login",{
    method:"POST",body:{email:"Sway.Admin@example.test",password:"synthetic-password"}
  }),env);
  assert.equal(response.status,429);
  assert.equal(response.headers.get("retry-after"),"60");
  assert.equal((await response.json()).error,"authentication_temporarily_limited");
  assert.ok(rateKey.length >= 40);
  assert.equal(rateKey.includes("Sway.Admin@example.test"),false);
  assert.equal(upstreamCalls,0);
});

test("login fails closed when the account rate-limit binding or HMAC key is missing",async()=>{
  for (const override of [
    {LOGIN_ACCOUNT_LIMITER:undefined},
    {LOGIN_RATE_LIMIT_HMAC_KEY:"not-a-32-byte-key"}
  ]) {
    let upstreamCalls=0;
    const {env}=environment({
      ...override,
      AUTH_FETCH:async()=>{upstreamCalls+=1;throw new Error("Supabase must not be called");}
    });
    const response=await handleRequest(req("/v1/session/login",{
      method:"POST",body:{email:"admin@example.test",password:"synthetic-password"}
    }),env);
    assert.equal(response.status,503);
    assert.equal(upstreamCalls,0);
  }
});

test("login verifies identity, issues an HttpOnly host cookie and never returns Supabase tokens",async()=>{
  const {env,calls,stub}=environment();
  const response=await handleRequest(req("/v1/session/login",{method:"POST",body:{email:"admin@example.test",password:"synthetic-password"}}),env);
  assert.equal(response.status,201);
  const cookie=response.headers.get("set-cookie")||"";
  assert.match(cookie,/^__Host-swayphics_admin_session=/);
  for(const part of ["Path=/","Secure","HttpOnly","SameSite=Lax"]) assert.ok(cookie.includes(part));
  assert.equal(/Domain=/i.test(cookie),false);
  const body=await response.json();
  assert.deepEqual(body.user,{
    id:"11111111-1111-4111-8111-111111111111",
    email:"admin@example.test"
  });
  assert.equal(body.csrf_token,CSRF);
  assert.equal("user_metadata" in body.user,false);
  assert.equal("app_metadata" in body.user,false);
  assert.equal(JSON.stringify(body).includes(ACCESS),false);
  assert.equal(JSON.stringify(body).includes(REFRESH),false);
  assert.equal(stub.record.accessToken,ACCESS);
  assert.equal(stub.record.refreshToken,REFRESH);
  assert.equal(calls.filter(x=>x.kind==="fetch").length,3);
  const rateLimitCall=calls.find(x=>x.kind==="rate-limit");
  assert.ok(rateLimitCall && rateLimitCall.key);
  assert.equal(rateLimitCall.key.includes("admin@example.test"),false);
  assert.equal(response.headers.get("cache-control"),"no-store");
});

test("session bootstrap returns metadata and CSRF, never tokens",async()=>{
  const {env,stub}=environment();
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/session",{headers:{cookie:COOKIE}}),env);
  assert.equal(response.status,200);
  const body=await response.json();
  assert.deepEqual(body.user,{
    id:"11111111-1111-4111-8111-111111111111",
    email:"admin@example.test"
  });
  assert.equal(body.csrf_token,CSRF);
  assert.equal(JSON.stringify(body).includes(ACCESS),false);
  assert.equal(JSON.stringify(body).includes("user_metadata"),false);
  assert.equal(JSON.stringify(body).includes("app_metadata"),false);
});

test("session bootstrap fails closed when the verified identity service is unavailable",async()=>{
  const {env,stub}=environment();
  const originalFetch=env.AUTH_FETCH;
  env.AUTH_FETCH=async(input,init={})=>{
    if(String(input).endsWith("/auth/v1/user")) return new Response("unavailable",{status:503});
    return originalFetch(input,init);
  };
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/session",{headers:{cookie:COOKIE}}),env);
  assert.equal(response.status,503);
  assert.equal((await response.json()).error,"session_unavailable");
  assert.notEqual(stub.record,null);
  assert.equal(response.headers.get("set-cookie"),null);
});

test("session bootstrap invalidates a session when the verified identity does not match",async()=>{
  const {env,stub}=environment();
  const originalFetch=env.AUTH_FETCH;
  env.AUTH_FETCH=async(input,init={})=>{
    if(String(input).endsWith("/auth/v1/user")) {
      return Response.json({id:"22222222-2222-4222-8222-222222222222",email:"other@example.test"});
    }
    return originalFetch(input,init);
  };
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/session",{headers:{cookie:COOKIE}}),env);
  assert.equal(response.status,401);
  assert.equal((await response.json()).error,"session_expired");
  assert.equal(stub.record,null);
  assert.match(response.headers.get("set-cookie")||"",/Max-Age=0/);
});

test("CSRF protects state-changing session routes",async()=>{
  const {env,stub}=environment();
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/session/refresh",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":"wrong"},body:{}
  }),env);
  assert.equal(response.status,403);
});

test("logout revokes upstream session and clears local session and cookie",async()=>{
  const {env,stub,calls}=environment();
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/session/logout",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{}
  }),env);
  assert.equal(response.status,204);
  assert.equal(stub.record,null);
  assert.match(response.headers.get("set-cookie")||"",/Max-Age=0/);
  const call=calls.find(x=>x.kind==="fetch"&&x.url.endsWith("/auth/v1/logout"));
  assert.ok(call);
  assert.equal(call.init.headers.authorization,"Bearer "+ACCESS);
});

test("logout reports unavailable instead of claiming success if session storage fails",async()=>{
  const {env}=environment({SESSIONS:{idFromName(){return {};},get(){throw new Error("offline");}}});
  const response=await handleRequest(req("/v1/session/logout",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{}
  }),env);
  assert.equal(response.status,503);
  assert.equal(response.headers.get("set-cookie"),null);
});

test("unapproved Origin is rejected before any Supabase call",async()=>{
  const {env,calls}=environment();
  const response=await handleRequest(req("/v1/session/login",{
    method:"POST",headers:{origin:"https://attacker.invalid"},body:{email:"a@b.test",password:"secret"}
  }),env);
  assert.equal(response.status,403);
  assert.equal(calls.filter(x=>x.kind==="fetch").length,0);
  assert.equal(response.headers.get("access-control-allow-origin"),null);
});

test("CORS preflight allows only the declared headers",async()=>{
  const {env}=environment();
  const okay=await handleRequest(new Request("https://admin-api.invalid/v1/session",{
    method:"OPTIONS",headers:{origin:ORIGIN,"access-control-request-method":"POST","access-control-request-headers":"content-type,x-csrf-token"}
  }),env);
  assert.equal(okay.status,204);
  assert.equal(okay.headers.get("access-control-allow-credentials"),"true");
  const writeOptions=await handleRequest(new Request("https://admin-api.invalid/v1/rest/v1/activity_log",{
    method:"OPTIONS",headers:{origin:ORIGIN,"access-control-request-method":"DELETE","access-control-request-headers":"content-type,x-csrf-token"}
  }),env);
  assert.equal(writeOptions.status,204);
  const denied=await handleRequest(new Request("https://admin-api.invalid/v1/session",{
    method:"OPTIONS",headers:{origin:ORIGIN,"access-control-request-method":"POST","access-control-request-headers":"authorization"}
  }),env);
  assert.equal(denied.status,403);
});

test("unknown routes are not exposed as a generic Supabase proxy",async()=>{
  const {env,calls}=environment();
  const response=await handleRequest(req("/v1/rest/v1/arbitrary_table?select=*"),env);
  assert.equal(response.status,404);
  assert.equal(calls.filter(x=>x.kind==="fetch").length,0);
});

test("upstream credential errors are generic and do not leak response details",async()=>{
  const {env}=environment({AUTH_FETCH:async()=>new Response(JSON.stringify({message:"sensitive upstream error"}),{status:400})});
  const response=await handleRequest(req("/v1/session/login",{
    method:"POST",body:{email:"admin@example.test",password:"secret-password"}
  }),env);
  assert.equal(response.status,401);
  const body=await response.text();
  assert.equal(body.includes("sensitive upstream error"),false);
  assert.equal(body.includes("secret-password"),false);
});

test("login rejects a valid Supabase user who is not an active Swayphics admin",async()=>{
  const {env,stub,calls}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.endsWith("/auth/v1/token?grant_type=password")) return Response.json({
        access_token:ACCESS,refresh_token:REFRESH,expires_in:3600,
        expires_at:Math.floor((Date.now()+3600000)/1000),
        user:{id:"11111111-1111-4111-8111-111111111111"}
      });
      if(url.endsWith("/auth/v1/user")) return Response.json({id:"11111111-1111-4111-8111-111111111111"});
      if(url.includes("/rest/v1/admin_users?")) return Response.json([]);
      throw new Error("Unexpected upstream request");
    }
  });
  const response=await handleRequest(req("/v1/session/login",{
    method:"POST",body:{email:"user@example.test",password:"synthetic-password"}
  }),env);
  assert.equal(response.status,403);
  assert.equal(stub.record,null);
  assert.equal((await response.json()).error,"active_swayphics_admin_required");
  assert.equal(stub.record,null);
});

test("session bootstrap deletes a session when active-admin access is revoked",async()=>{
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?")) return Response.json([]);
      throw new Error("Unexpected upstream request");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/session",{headers:{cookie:COOKIE}}),env);
  assert.equal(response.status,403);
  assert.equal((await response.json()).error,"active_swayphics_admin_required");
  assert.equal(stub.record,null);
  assert.match(response.headers.get("set-cookie")||"",/Max-Age=0/);
});

test("active-admin lookup outage fails closed without destroying the session",async()=>{
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?")) return new Response("temporary failure",{status:503});
      throw new Error("Unexpected upstream request");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/session",{headers:{cookie:COOKIE}}),env);
  assert.equal(response.status,503);
  assert.equal(stub.record.userId,"11111111-1111-4111-8111-111111111111");
});

test("missing cookie is rejected and cleared",async()=>{
  const {env}=environment();
  const response=await handleRequest(req("/v1/session"),env);
  assert.equal(response.status,401);
  assert.match(response.headers.get("set-cookie")||"",/Max-Age=0/);
});


test("allowlisted workspace GET proxies with server-held user JWT and bounded query",async()=>{
  const {env,stub,calls}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      calls.push({kind:"fetch",url,init});
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      if(url.includes("/rest/v1/admin_users?") && url.includes("select=user_id%2Cfull_name%2Cemail%2Crole%2Cactive%2Ccreated_at")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",full_name:"Synthetic Admin",email:"admin@example.test",role:"owner",active:true,created_at:"2026-01-01T00:00:00Z"}]);
      }
      throw new Error("Unexpected upstream request");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/rest/v1/admin_users?select=user_id%2Cfull_name%2Cemail%2Crole%2Cactive%2Ccreated_at&order=created_at.asc",{
    headers:{cookie:COOKIE}
  }),env);
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  const rows=await response.json();
  assert.equal(rows[0].full_name,"Synthetic Admin");
  const proxied=calls.find(x=>x.kind==="fetch" && x.url.includes("select=user_id%2Cfull_name"));
  assert.ok(proxied);
  assert.equal(proxied.init.headers.authorization,"Bearer "+ACCESS);
  assert.equal(proxied.init.headers.apikey,"test-publishable-key");
  assert.equal(proxied.init.headers.cookie,undefined);
  assert.equal(proxied.init.headers.origin,undefined);
  assert.match(proxied.url,/limit=100/);
});

test("workspace reads are restricted to exact resources, selections, filters and sort expressions",async()=>{
  const {env,stub,calls}=environment();
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const cases=[
    ["/v1/rest/v1/arbitrary_table?select=*",404],
    ["/v1/rest/v1/leads?select=id%2Ccontact_name",403],
    ["/v1/rest/v1/leads?select=*&order=created_at.asc",400],
    ["/v1/rest/v1/leads?select=*&limit=501",400],
    ["/v1/rest/v1/leads?select=id%2Cstatus%2Ccreated_at%2Cupdated_at&limit=1000",400],
    ["/v1/rest/v1/admin_user_preferences?select=user_id%2Cgreeting_name&user_id=eq.22222222-2222-4222-8222-222222222222&limit=1",403],
    ["/v1/rest/v1/invoice_settings?select=*&id=eq.2",403],
    ["/v1/rest/v1/invoice_settings?select=*",400],
    ["/v1/rest/v1/leads?select=*&unknown=eq.value",400]
  ];
  for(const [path,status] of cases){
    const response=await handleRequest(req(path,{headers:{cookie:COOKIE}}),env);
    assert.equal(response.status,status,path);
  }
  assert.equal(calls.filter(x=>x.kind==="fetch" && !x.url.includes("/rest/v1/admin_users?select=user_id%2Cactive")).length,0);
});

test("secondary workspace reads expose stage history and only non-secret portal token metadata",async()=>{
  const {env,stub}=environment();
  const upstreamCalls=[];
  env.AUTH_FETCH=async(input,init={})=>{
    const url=String(input);
    upstreamCalls.push({url,init});
    if(url.includes("/rest/v1/admin_users?")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
    if(url.includes("/rest/v1/lead_stage_history?")) return Response.json([{
      id:"22222222-2222-4222-8222-222222222222",
      lead_id:"33333333-3333-4333-8333-333333333333",
      from_status:"new",
      to_status:"contacted",
      changed_at:"2026-12-17T10:00:00Z",
      changed_by:"11111111-1111-4111-8111-111111111111"
    }]);
    if(url.includes("/rest/v1/client_portal_tokens?")) return Response.json([{
      id:"44444444-4444-4444-8444-444444444444",
      client_id:"55555555-5555-4555-8555-555555555555",
      active:true,
      expires_at:"2027-03-17T10:00:00Z",
      last_used_at:null,
      created_at:"2026-12-17T10:00:00Z"
    }]);
    throw new Error("Unexpected upstream request");
  };
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};

  const history=await handleRequest(req("/v1/rest/v1/lead_stage_history?select=*&order=changed_at.asc",{
    headers:{cookie:COOKIE}
  }),env);
  assert.equal(history.status,200);
  assert.equal((await history.json())[0].to_status,"contacted");

  const tokens=await handleRequest(req("/v1/rest/v1/client_portal_tokens?select=id%2Cclient_id%2Cactive%2Cexpires_at%2Clast_used_at%2Ccreated_at&order=created_at.desc",{
    headers:{cookie:COOKIE}
  }),env);
  assert.equal(tokens.status,200);
  const tokenRows=await tokens.json();
  assert.equal(tokenRows[0].active,true);
  assert.equal(Object.hasOwn(tokenRows[0],"token_hash"),false);

  const historyCall=upstreamCalls.find(x=>x.url.includes("/rest/v1/lead_stage_history?"));
  assert.ok(historyCall);
  const historyUrl=new URL(historyCall.url);
  assert.equal(historyUrl.searchParams.get("select"),"*");
  assert.equal(historyUrl.searchParams.get("order"),"changed_at.asc");
  assert.equal(historyUrl.searchParams.get("limit"),"500");
  assert.equal(historyCall.init.headers.authorization,"Bearer "+ACCESS);

  const tokenCall=upstreamCalls.find(x=>x.url.includes("/rest/v1/client_portal_tokens?"));
  assert.ok(tokenCall);
  const tokenUrl=new URL(tokenCall.url);
  assert.equal(tokenUrl.searchParams.get("select"),"id,client_id,active,expires_at,last_used_at,created_at");
  assert.equal(tokenUrl.searchParams.get("order"),"created_at.desc");
  assert.equal(tokenUrl.searchParams.get("limit"),"200");
  assert.equal(tokenUrl.searchParams.get("select").includes("token_hash"),false);

  const beforeDenied=upstreamCalls.filter(x=>x.url.includes("/rest/v1/client_portal_tokens?")).length;
  const denied=await handleRequest(req("/v1/rest/v1/client_portal_tokens?select=*",{
    headers:{cookie:COOKIE}
  }),env);
  assert.equal(denied.status,403);
  assert.equal((await denied.json()).error,"select_not_allowed");
  assert.equal(upstreamCalls.filter(x=>x.url.includes("/rest/v1/client_portal_tokens?")).length,beforeDenied);
});





test("main workspace follow-up create and edit require a linked lead or client and valid schedule",async()=>{
  const writes=[];
  const followupId="22222222-2222-4222-8222-222222222222";
  const leadId="33333333-3333-4333-8333-333333333333";
  const clientId="44444444-4444-4444-8444-444444444444";
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      writes.push({url,init});
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      assert.equal(init.headers.prefer,"return=representation");
      if(init.method==="POST"){
        assert.equal(url,"https://test-project.supabase.co/rest/v1/follow_ups");
        assert.deepEqual(JSON.parse(init.body),{
          lead_id:leadId,client_id:null,assigned_to:"11111111-1111-4111-8111-111111111111",
          scheduled_for:"2026-12-22",channel:"WhatsApp",status:"pending",note:"Call to confirm requirements."
        });
        return Response.json([{id:followupId,lead_id:leadId,status:"pending"}],{status:201});
      }
      assert.equal(url,"https://test-project.supabase.co/rest/v1/follow_ups?id=eq."+followupId);
      assert.deepEqual(JSON.parse(init.body),{
        lead_id:null,client_id:clientId,assigned_to:null,
        scheduled_for:"2026-12-23",channel:"Phone",status:"pending",note:"Call the client."
      });
      return Response.json([{id:followupId,client_id:clientId,status:"pending"}]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const created=await handleRequest(req("/v1/rest/v1/follow_ups",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{
      lead_id:leadId,client_id:null,assigned_to:"11111111-1111-4111-8111-111111111111",
      scheduled_for:"2026-12-22",channel:"WhatsApp",status:"pending",note:"Call to confirm requirements."
    }
  }),env);
  assert.equal(created.status,201);
  assert.equal((await created.json())[0].id,followupId);

  const edited=await handleRequest(req("/v1/rest/v1/follow_ups?id=eq."+followupId,{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{
      lead_id:null,client_id:clientId,assigned_to:null,
      scheduled_for:"2026-12-23",channel:"Phone",status:"pending",note:"Call the client."
    }
  }),env);
  assert.equal(edited.status,200);
  assert.equal(writes.length,2);
});

test("follow-up create and edit reject missing relationships, invalid dates, channel, status and extra fields",async()=>{
  let writes=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      writes++;
      throw new Error("Invalid follow-up payload must not reach Supabase.");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const id="22222222-2222-4222-8222-222222222222";
  const base={
    lead_id:"33333333-3333-4333-8333-333333333333",client_id:null,assigned_to:null,
    scheduled_for:"2026-12-22",channel:"WhatsApp",status:"pending",note:""
  };
  const cases=[
    [{...base,lead_id:null},400],
    [{...base,scheduled_for:"2027-02-30"},400],
    [{...base,channel:"SMS"},400],
    [{...base,status:"in_progress"},400],
    [{...base,status:"completed"},400],
    [{...base,system_role:"owner"},400],
  ];
  for(const [body,status] of cases){
    const response=await handleRequest(req("/v1/rest/v1/follow_ups",{
      method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body
    }),env);
    assert.equal(response.status,status);
  }
  const badTarget=await handleRequest(req("/v1/rest/v1/follow_ups?id=eq."+id+"&limit=1",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:base
  }),env);
  assert.equal(badTarget.status,400);
  assert.equal(writes,0);
});

test("main workspace task create and edit use a strict bounded schema",async()=>{
  const writes=[];
  const taskId="22222222-2222-4222-8222-222222222222";
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      writes.push({url,init});
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      assert.equal(init.headers.prefer,"return=representation");
      if(init.method==="POST"){
        assert.equal(url,"https://test-project.supabase.co/rest/v1/tasks");
        const body=JSON.parse(init.body);
        assert.deepEqual(body,{
          title:"Prepare proposal",description:"Draft and review the first proposal.",
          assigned_to:"11111111-1111-4111-8111-111111111111",priority:"high",
          status:"todo",due_date:null,
          client_id:null,project_id:null,lead_id:null
        });
        return Response.json([{id:taskId,title:"Prepare proposal"}],{status:201});
      }
      assert.equal(url,"https://test-project.supabase.co/rest/v1/tasks?id=eq."+taskId);
      assert.deepEqual(JSON.parse(init.body),{
        title:"Prepare proposal",description:"Updated task description",
        assigned_to:"11111111-1111-4111-8111-111111111111",priority:"medium",
        status:"in progress",due_date:"2026-12-22",
        client_id:null,project_id:null,lead_id:null
      });
      return Response.json([{id:taskId,status:"in progress"}]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};

  const created=await handleRequest(req("/v1/rest/v1/tasks",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{
      title:"Prepare proposal",description:"Draft and review the first proposal.",
      assigned_to:"11111111-1111-4111-8111-111111111111",priority:"high",
      status:"todo",due_date:"",
      client_id:null,project_id:null,lead_id:null
    }
  }),env);
  assert.equal(created.status,201);
  assert.equal((await created.json())[0].id,taskId);

  const edited=await handleRequest(req("/v1/rest/v1/tasks?id=eq."+taskId,{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{
      title:"Prepare proposal",description:"Updated task description",
      assigned_to:"11111111-1111-4111-8111-111111111111",priority:"medium",
      status:"in progress",due_date:"2026-12-22",
      client_id:null,project_id:null,lead_id:null
    }
  }),env);
  assert.equal(edited.status,200);
  assert.equal(writes.length,2);
});

test("task create and edit reject unknown fields, invalid dates, IDs and status values",async()=>{
  let writes=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      writes++;
      throw new Error("Invalid task payload must not reach Supabase.");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const id="22222222-2222-4222-8222-222222222222";
  const cases=[
    ["/v1/rest/v1/tasks","POST",{title:"Task",priority:"high",status:"todo",role:"owner"},400],
    ["/v1/rest/v1/tasks","POST",{title:"Task",priority:"invalid",status:"todo"},400],
    ["/v1/rest/v1/tasks","POST",{title:"Task",priority:"high",status:"todo",due_date:"2027-02-30"},400],
    ["/v1/rest/v1/tasks","POST",{title:"Task",priority:"high",status:"todo",assigned_to:"not-a-uuid"},400],
    ["/v1/rest/v1/tasks?id=eq."+id,"PATCH",{status:"completed",completed_at:"2026-12-18T10:00:00.000Z",extra:true},400],
    ["/v1/rest/v1/tasks?id=eq."+id+"&limit=1","PATCH",{title:"Task"},400]
  ];
  for(const [path,method,body,status] of cases){
    const response=await handleRequest(req(path,{method,headers:{cookie:COOKIE,"x-csrf-token":CSRF},body}),env);
    assert.equal(response.status,status,path);
  }
  assert.equal(writes,0);
});

test("main workspace task and follow-up completion writes use fixed IDs and schemas",async()=>{
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      writes.push({url,init});
      assert.equal(init.method,"PATCH");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      assert.equal(init.headers.prefer,"return=minimal");
      return new Response(null,{status:204});
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const task=await handleRequest(req("/v1/rest/v1/tasks?id=eq.22222222-2222-4222-8222-222222222222",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{status:"completed",completed_at:"2026-12-18T10:00:00.000Z"}
  }),env);
  const followup=await handleRequest(req("/v1/rest/v1/follow_ups?id=eq.33333333-3333-4333-8333-333333333333",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{status:"completed",completed_at:"2026-12-18T10:01:00.000Z"}
  }),env);
  assert.equal(task.status,204);
  assert.equal(followup.status,204);
  assert.equal(writes.length,2);
  assert.deepEqual(JSON.parse(writes[0].init.body),{status:"completed",completed_at:"2026-12-18T10:00:00.000Z"});
  assert.equal(writes[0].url,"https://test-project.supabase.co/rest/v1/tasks?id=eq.22222222-2222-4222-8222-222222222222");
  assert.equal(writes[1].url,"https://test-project.supabase.co/rest/v1/follow_ups?id=eq.33333333-3333-4333-8333-333333333333");
});

test("lead PATCH routes allow only the documented bin, restore, reactivate and follow-up clock transitions",async()=>{
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      writes.push({url,init});
      assert.equal(init.method,"PATCH");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.prefer,"return=minimal");
      return new Response(null,{status:204});
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const id="22222222-2222-4222-8222-222222222222";
  const payloads=[
    {status:"dormant",updated_at:"2026-12-18T10:00:00.000Z"},
    {status:"lost",updated_at:"2026-12-18T10:00:00.000Z"},
    {status:"new",updated_at:"2026-12-18T10:00:00.000Z"},
    {status:"contacted",next_follow_up:null,updated_at:"2026-12-18T10:00:00.000Z"},
    {last_contacted_at:"2026-12-18T10:00:00.000Z",next_follow_up:null}
  ];
  for(const body of payloads){
    const response=await handleRequest(req("/v1/rest/v1/leads?id=eq."+id,{
      method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body
    }),env);
    assert.equal(response.status,204);
  }
  assert.equal(writes.length,payloads.length);
  for(const write of writes){
    assert.equal(write.url,"https://test-project.supabase.co/rest/v1/leads?id=eq."+id);
  }
});

test("task and lead mutations reject unapproved states, fields, filters and missing CSRF",async()=>{
  let writes=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      writes++;
      throw new Error("Rejected workspace mutations must not reach Supabase.");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const id="22222222-2222-4222-8222-222222222222";
  const cases=[
    ["/v1/rest/v1/tasks?id=eq."+id,"PATCH",{status:"in_progress",completed_at:"2026-12-18T10:00:00.000Z"},CSRF,400],
    ["/v1/rest/v1/tasks?id=eq."+id,"PATCH",{status:"completed",completed_at:"not-a-date"},CSRF,400],
    ["/v1/rest/v1/leads?id=eq."+id,"PATCH",{status:"won",updated_at:"2026-12-18T10:00:00.000Z"},CSRF,400],
    ["/v1/rest/v1/leads?id=eq."+id,"PATCH",{status:"lost",updated_at:"2026-12-18T10:00:00.000Z",owner:true},CSRF,400],
    ["/v1/rest/v1/leads?id=eq."+id+"&limit=1","PATCH",{status:"lost",updated_at:"2026-12-18T10:00:00.000Z"},CSRF,400],
    ["/v1/rest/v1/follow_ups?id=eq."+id,"PATCH",{status:"completed",completed_at:"2026-12-18T10:00:00.000Z"},null,403]
  ];
  for(const [path,method,body,csrf,status] of cases){
    const headers={cookie:COOKIE};
    if(csrf)headers["x-csrf-token"]=csrf;
    const response=await handleRequest(req(path,{method,headers,body}),env);
    assert.equal(response.status,status,path);
  }
  assert.equal(writes,0);
});

test("owner-only workspace writes verify role, protect self-membership and preserve caller JWT",async()=>{
  let ownerRole="team_member";
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("select=user_id%2Crole%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true,role:ownerRole}]);
      writes.push({url,init});
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      return new Response(null,{status:204});
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};

  const nonOwner=await handleRequest(req("/v1/rest/v1/admin_users?user_id=eq.22222222-2222-4222-8222-222222222222",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{active:false}
  }),env);
  assert.equal(nonOwner.status,403);
  assert.equal((await nonOwner.json()).error,"owner_access_required");
  assert.equal(writes.length,0);

  ownerRole="owner";
  const selfChange=await handleRequest(req("/v1/rest/v1/admin_users?user_id=eq.11111111-1111-4111-8111-111111111111",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{active:false,role:"team_member"}
  }),env);
  assert.equal(selfChange.status,403);
  assert.equal(writes.length,0);

  const teamUpdate=await handleRequest(req("/v1/rest/v1/admin_users?user_id=eq.22222222-2222-4222-8222-222222222222",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{user_id:"22222222-2222-4222-8222-222222222222",active:false,role:"team_member"}
  }),env);
  assert.equal(teamUpdate.status,204);
  assert.equal(writes[0].url,"https://test-project.supabase.co/rest/v1/admin_users?user_id=eq.22222222-2222-4222-8222-222222222222");
  assert.deepEqual(JSON.parse(writes[0].init.body),{active:false,role:"team_member"});
  assert.equal(writes[0].init.headers.prefer,"return=minimal");
});








test("manual lead contact RPC returns only the minimal updated lead clock fields",async()=>{
  const leadId="22222222-2222-4222-8222-222222222222";
  const actorId="11111111-1111-4111-8111-111111111111";
  let call=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:actorId,active:true}]);
      }
      assert.equal(url,"https://test-project.supabase.co/rest/v1/rpc/set_swayphics_lead_manual_contact");
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.deepEqual(JSON.parse(init.body),{p_lead_id:leadId,p_contacted:true});
      call++;
      return Response.json([{
        id:leadId,contacted_manually:true,
        contacted_manually_at:"2026-12-18T10:00:00.000Z",
        contacted_manually_by:actorId,
        last_contacted_at:"2026-12-18T10:00:00.000Z",
        next_follow_up:"2026-12-22",
        status:"contacted",updated_at:"2026-12-18T10:00:00.000Z",
        business_name:"Private lead name",email:"private@example.test",
        phone:"+27000000000",notes:"Sensitive notes"
      }]);
    }
  });
  stub.record={userId:actorId,accessToken:ACCESS};
  const response=await handleRequest(req("/v1/rest/v1/rpc/set_swayphics_lead_manual_contact",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:leadId,p_contacted:true}
  }),env);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.deepEqual(result,{
    id:leadId,contacted_manually:true,
    contacted_manually_at:"2026-12-18T10:00:00.000Z",
    contacted_manually_by:actorId,
    last_contacted_at:"2026-12-18T10:00:00.000Z",
    next_follow_up:"2026-12-22",
    status:"contacted",updated_at:"2026-12-18T10:00:00.000Z"
  });
  assert.equal(Object.hasOwn(result,"business_name"),false);
  assert.equal(Object.hasOwn(result,"email"),false);
  assert.equal(call,1);
});

test("manual lead contact RPC rejects malformed identity, contact state, extras and missing CSRF",async()=>{
  let calls=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      calls++;
      return Response.json({
        id:"22222222-2222-4222-8222-222222222222",
        contacted_manually:true,
        contacted_manually_at:"2026-12-18T10:00:00.000Z",
        contacted_manually_by:"33333333-3333-4333-8333-333333333333",
        last_contacted_at:"2026-12-18T10:00:00.000Z",
        next_follow_up:"2026-12-22",
        status:"contacted",updated_at:"2026-12-18T10:00:00.000Z"
      });
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const badInput=await handleRequest(req("/v1/rest/v1/rpc/set_swayphics_lead_manual_contact",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:"not-a-uuid",p_contacted:true}
  }),env);
  const extra=await handleRequest(req("/v1/rest/v1/rpc/set_swayphics_lead_manual_contact",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:"22222222-2222-4222-8222-222222222222",p_contacted:true,extra:true}
  }),env);
  const noCsrf=await handleRequest(req("/v1/rest/v1/rpc/set_swayphics_lead_manual_contact",{
    method:"POST",headers:{cookie:COOKIE},
    body:{p_lead_id:"22222222-2222-4222-8222-222222222222",p_contacted:true}
  }),env);
  assert.equal(badInput.status,400);
  assert.equal(extra.status,400);
  assert.equal(noCsrf.status,403);
  assert.equal(calls,0);

  const badResponse=await handleRequest(req("/v1/rest/v1/rpc/set_swayphics_lead_manual_contact",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:"22222222-2222-4222-8222-222222222222",p_contacted:true}
  }),env);
  assert.equal(badResponse.status,502);
  assert.equal(calls,1);
});

test("enquiry-to-lead and lead-to-client RPCs accept only one UUID and return UUID scalars",async()=>{
  const calls=[];
  const enquiryId="22222222-2222-4222-8222-222222222222";
  const leadId="33333333-3333-4333-8333-333333333333";
  const clientId="44444444-4444-4444-8444-444444444444";
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      calls.push({url,init});
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      if(url.endsWith("/rpc/convert_swayphics_enquiry_to_lead")){
        assert.deepEqual(JSON.parse(init.body),{p_enquiry_id:enquiryId});
        return Response.json(leadId);
      }
      if(url.endsWith("/rpc/convert_swayphics_lead_to_client")){
        assert.deepEqual(JSON.parse(init.body),{p_lead_id:leadId});
        return Response.json(clientId);
      }
      throw new Error("Unexpected conversion RPC: "+url);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};

  const enquiry=await handleRequest(req("/v1/rest/v1/rpc/convert_swayphics_enquiry_to_lead",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{p_enquiry_id:enquiryId}
  }),env);
  assert.equal(enquiry.status,200);
  assert.equal(await enquiry.json(),leadId);

  const lead=await handleRequest(req("/v1/rest/v1/rpc/convert_swayphics_lead_to_client",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{p_lead_id:leadId}
  }),env);
  assert.equal(lead.status,200);
  assert.equal(await lead.json(),clientId);
  assert.equal(calls.length,2);
});

test("conversion RPCs reject missing or extra UUID arguments and invalid scalar responses",async()=>{
  let calls=0,mode="bad";
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      calls++;
      return Response.json(mode==="bad"?"not-a-uuid":"44444444-4444-4444-8444-444444444444");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const noArg=await handleRequest(req("/v1/rest/v1/rpc/convert_swayphics_lead_to_client",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{}
  }),env);
  const extra=await handleRequest(req("/v1/rest/v1/rpc/convert_swayphics_enquiry_to_lead",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_enquiry_id:"22222222-2222-4222-8222-222222222222",extra:true}
  }),env);
  assert.equal(noArg.status,400);
  assert.equal(extra.status,400);
  assert.equal(calls,0);

  const invalid=await handleRequest(req("/v1/rest/v1/rpc/convert_swayphics_lead_to_client",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:"33333333-3333-4333-8333-333333333333"}
  }),env);
  assert.equal(invalid.status,502);
  assert.equal(calls,1);
});

test("Not Interested RPC requires one lead UUID, active session and CSRF and returns a date",async()=>{
  const calls=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      calls.push({url,init});
      assert.equal(url,"https://test-project.supabase.co/rest/v1/rpc/mark_swayphics_lead_not_interested");
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.deepEqual(JSON.parse(init.body),{p_lead_id:"22222222-2222-4222-8222-222222222222"});
      return Response.json("2027-06-18");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/rest/v1/rpc/mark_swayphics_lead_not_interested",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:"22222222-2222-4222-8222-222222222222"}
  }),env);
  assert.equal(response.status,200);
  assert.equal(await response.json(),"2027-06-18");
  assert.equal(calls.length,1);
});

test("Not Interested RPC rejects invalid UUIDs, extra arguments, missing CSRF and malformed dates",async()=>{
  let mode="bad-date",calls=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      calls++;
      return Response.json(mode==="bad-date"?"2027-02-30": "not-a-date");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const invalidId=await handleRequest(req("/v1/rest/v1/rpc/mark_swayphics_lead_not_interested",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{p_lead_id:"not-a-uuid"}
  }),env);
  const extra=await handleRequest(req("/v1/rest/v1/rpc/mark_swayphics_lead_not_interested",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:"22222222-2222-4222-8222-222222222222",extra:true}
  }),env);
  const noCsrf=await handleRequest(req("/v1/rest/v1/rpc/mark_swayphics_lead_not_interested",{
    method:"POST",headers:{cookie:COOKIE},body:{p_lead_id:"22222222-2222-4222-8222-222222222222"}
  }),env);
  assert.equal(invalidId.status,400);
  assert.equal(extra.status,400);
  assert.equal(noCsrf.status,403);
  assert.equal(calls,0);

  const invalidDate=await handleRequest(req("/v1/rest/v1/rpc/mark_swayphics_lead_not_interested",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{p_lead_id:"22222222-2222-4222-8222-222222222222"}
  }),env);
  assert.equal(invalidDate.status,502);
  assert.equal(calls,1);
});

test("stale-lead automation RPC requires active session and CSRF and returns a bounded integer",async()=>{
  const calls=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      calls.push({url,init});
      assert.equal(url,"https://test-project.supabase.co/rest/v1/rpc/process_swayphics_stale_leads");
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      assert.deepEqual(JSON.parse(init.body),{});
      return Response.json(3);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/rest/v1/rpc/process_swayphics_stale_leads",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{}
  }),env);
  assert.equal(response.status,200);
  assert.equal(await response.json(),3);
  assert.equal(calls.length,1);
});

test("stale-lead automation RPC rejects missing CSRF and non-integer results",async()=>{
  let callCount=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      callCount++;
      return Response.json({created:1});
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const noCsrf=await handleRequest(req("/v1/rest/v1/rpc/process_swayphics_stale_leads",{
    method:"POST",headers:{cookie:COOKIE},body:{}
  }),env);
  assert.equal(noCsrf.status,403);
  assert.equal(callCount,0);
  const invalid=await handleRequest(req("/v1/rest/v1/rpc/process_swayphics_stale_leads",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{}
  }),env);
  assert.equal(invalid.status,502);
  assert.equal(callCount,1);
});

test("governance RPC routes expose only two bounded read-only functions",async()=>{
  const rpcCalls=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) {
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      }
      rpcCalls.push({url,init});
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      if(url.endsWith("/rpc/get_swayphics_automation_status")) {
        assert.deepEqual(JSON.parse(init.body),{});
        return Response.json([{
          job_name:"swayphics-stale-lead-followups",schedule:"*/15 * * * *",active:true,
          last_run:"2026-12-18T10:15:00.000Z",last_status:"succeeded",
          last_message:"SENSITIVE_CRON_OUTPUT_MUST_NOT_REACH_BROWSER"
        }]);
      }
      if(url.endsWith("/rpc/get_swayphics_automation_run_history")) {
        assert.deepEqual(JSON.parse(init.body),{p_limit:10});
        return Response.json([{
          run_id:123,job_name:"swayphics-stale-lead-followups",
          started_at:"2026-12-18T10:15:00.000Z",finished_at:"2026-12-18T10:15:01.000Z",
          duration_ms:1000,run_status:"succeeded",result_summary:"Completed successfully."
        }]);
      }
      throw new Error("Unexpected RPC path: "+url);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const status=await handleRequest(req("/v1/rest/v1/rpc/get_swayphics_automation_status",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{}
  }),env);
  assert.equal(status.status,200);
  const statusRows=await status.json();
  assert.deepEqual(statusRows,[{
    job_name:"swayphics-stale-lead-followups",schedule:"*/15 * * * *",active:true,
    last_run:"2026-12-18T10:15:00.000Z",last_status:"succeeded"
  }]);
  assert.equal(JSON.stringify(statusRows).includes("SENSITIVE_CRON_OUTPUT_MUST_NOT_REACH_BROWSER"),false);
  assert.equal(Object.hasOwn(statusRows[0],"last_message"),false);
  const history=await handleRequest(req("/v1/rest/v1/rpc/get_swayphics_automation_run_history",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:{p_limit:10}
  }),env);
  assert.equal(history.status,200);
  assert.deepEqual(await history.json(),[{
    run_id:123,job_name:"swayphics-stale-lead-followups",
    started_at:"2026-12-18T10:15:00.000Z",finished_at:"2026-12-18T10:15:01.000Z",
    duration_ms:1000,run_status:"succeeded",result_summary:"Completed successfully."
  }]);
  assert.equal(rpcCalls.length,2);
});

test("governance RPC routes reject unknown names, arguments and missing CSRF",async()=>{
  const {env,stub,calls}=environment();
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const bad=[
    ["/v1/rest/v1/rpc/unknown_function",{},CSRF,404],
    ["/v1/rest/v1/rpc/get_swayphics_automation_status",{p_limit:10},CSRF,400],
    ["/v1/rest/v1/rpc/get_swayphics_automation_run_history",{p_limit:21},CSRF,400],
    ["/v1/rest/v1/rpc/get_swayphics_automation_run_history",{p_limit:10,other:true},CSRF,400],
    ["/v1/rest/v1/rpc/get_swayphics_automation_run_history",{p_limit:10},null,403]
  ];
  for(const [path,body,csrf,status] of bad){
    const headers={cookie:COOKIE};
    if(csrf) headers["x-csrf-token"]=csrf;
    const response=await handleRequest(req(path,{method:"POST",headers,body}),env);
    assert.equal(response.status,status,path);
  }
  assert.equal(calls.filter(x=>x.kind==="fetch" && !x.url.endsWith("/rest/v1/admin_users?select=user_id%2Cactive&user_id=eq.11111111-1111-4111-8111-111111111111&active=eq.true&limit=1")).length,0);
});

test("workflow settings reads and writes are limited to the owner and one configured row",async()=>{
  let role="team_member";
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("select=user_id%2Crole%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true,role}]);
      writes.push({url,init});
      assert.equal(url,"https://test-project.supabase.co/rest/v1/workflow_settings?id=eq.1");
      assert.equal(init.method,"PATCH");
      assert.equal(init.headers.prefer,"return=representation");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      const body=JSON.parse(init.body);
      assert.equal(body.quote_validity_days,30);
      assert.deepEqual(body.default_project_task_template,[{title:"Kick-off",due_offset_days:0,priority:"high"}]);
      return Response.json([{id:1,quote_validity_days:30}]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const payload={
    quote_validity_days:30,
    default_project_task_template:[{title:"Kick-off",due_offset_days:0,priority:"high"}],
    updated_at:"2026-12-18T10:00:00.000Z"
  };
  const denied=await handleRequest(req("/v1/rest/v1/workflow_settings?id=eq.1",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:payload
  }),env);
  assert.equal(denied.status,403);
  assert.equal(writes.length,0);
  role="owner";
  const saved=await handleRequest(req("/v1/rest/v1/workflow_settings?id=eq.1",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:payload
  }),env);
  assert.equal(saved.status,200);
  assert.equal(writes.length,1);
});

test("workflow settings reject unapproved fields and malformed task templates",async()=>{
  let writes=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("select=user_id%2Crole%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true,role:"owner"}]);
      writes++;
      throw new Error("Invalid workflow settings must not reach Supabase.");
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const cases=[
    [{quote_validity_days:30,lead_no_response_days:1},400],
    [{default_project_task_template:[{title:"",due_offset_days:0,priority:"high"}]},400],
    [{default_project_task_template:[{title:"Valid",due_offset_days:0,priority:"invalid"}]},400],
    [{review_link:"javascript:alert(1)"},400],
    [{target_conversion_rate:101},400]
  ];
  for(const [body,status] of cases){
    const response=await handleRequest(req("/v1/rest/v1/workflow_settings?id=eq.1",{
      method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body
    }),env);
    assert.equal(response.status,status);
  }
  assert.equal(writes,0);
});
test("per-user settings preference upserts are identity-pinned and schema-limited",async()=>{
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      writes.push({url,init});
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.prefer,"resolution=merge-duplicates,return=representation");
      if(url.includes("admin_notification_preferences")){
        assert.equal(url,"https://test-project.supabase.co/rest/v1/admin_notification_preferences?on_conflict=user_id");
        assert.deepEqual(JSON.parse(init.body),{
          user_id:"11111111-1111-4111-8111-111111111111",
          in_app_notifications_enabled:true,notify_sales:true,notify_finance:false,
          notify_delivery:true,notify_innerme:true,browser_push_enabled:false
        });
      }else{
        assert.equal(url,"https://test-project.supabase.co/rest/v1/admin_dashboard_preferences?on_conflict=user_id");
        assert.equal(JSON.parse(init.body).welcome_animation_enabled,false);
      }
      return Response.json([{user_id:"11111111-1111-4111-8111-111111111111"}]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const notification=await handleRequest(req("/v1/rest/v1/admin_notification_preferences?on_conflict=user_id",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{
      user_id:"11111111-1111-4111-8111-111111111111",
      in_app_notifications_enabled:true,notify_sales:true,notify_finance:false,
      notify_delivery:true,notify_innerme:true,browser_push_enabled:false
    }
  }),env);
  assert.equal(notification.status,200);
  const preferences=await handleRequest(req("/v1/rest/v1/admin_dashboard_preferences?on_conflict=user_id",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{
      user_id:"11111111-1111-4111-8111-111111111111",
      default_landing_view:"settings",table_density:"compact",date_format:"en-ZA",
      currency_display:"symbol",reduced_motion:false,welcome_animation_enabled:false
    }
  }),env);
  assert.equal(preferences.status,200);
  assert.equal(writes.length,2);
});

test("per-user settings preference writes reject cross-user and invalid enum values",async()=>{
  const {env,stub,calls}=environment();
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const badNotification={
    user_id:"22222222-2222-4222-8222-222222222222",
    in_app_notifications_enabled:true,notify_sales:true,notify_finance:true,
    notify_delivery:true,notify_innerme:true,browser_push_enabled:true
  };
  const badDashboard={
    user_id:"11111111-1111-4111-8111-111111111111",
    default_landing_view:"root",table_density:"compact",date_format:"en-ZA",
    currency_display:"symbol",reduced_motion:false,welcome_animation_enabled:true
  };
  const a=await handleRequest(req("/v1/rest/v1/admin_notification_preferences?on_conflict=user_id",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:badNotification
  }),env);
  const b=await handleRequest(req("/v1/rest/v1/admin_dashboard_preferences?on_conflict=user_id",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:badDashboard
  }),env);
  assert.equal(a.status,400);
  assert.equal(b.status,400);
  assert.equal(calls.filter(x=>x.kind==="fetch" && !x.url.includes("/rest/v1/admin_users?select=user_id%2Cactive")).length,0);
});

test("communication template upserts require owner identity and a fixed template key/name pair",async()=>{
  let role="owner";
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("select=user_id%2Crole%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true,role}]);
      writes.push({url,init});
      assert.equal(url,"https://test-project.supabase.co/rest/v1/communication_templates?on_conflict=template_key");
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.deepEqual(JSON.parse(init.body),{
        template_key:"initial_outreach",name:"Initial prospect outreach",
        subject:"A suitable website for {{business_name}}",
        body:"Hello {{contact_name}},\\n\\nWe can help {{business_name}} present its services clearly.",
        enabled:true,updated_by:"11111111-1111-4111-8111-111111111111",
        updated_at:"2026-12-18T10:00:00.000Z"
      });
      return Response.json([{template_key:"initial_outreach"}]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const payload={
    template_key:"initial_outreach",name:"Initial prospect outreach",
    subject:"A suitable website for {{business_name}}",
    body:"Hello {{contact_name}},\\n\\nWe can help {{business_name}} present its services clearly.",
    enabled:true,updated_by:"11111111-1111-4111-8111-111111111111",
    updated_at:"2026-12-18T10:00:00.000Z"
  };
  const saved=await handleRequest(req("/v1/rest/v1/communication_templates?on_conflict=template_key",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:payload
  }),env);
  assert.equal(saved.status,200);
  assert.equal(writes.length,1);
  const invalid=await handleRequest(req("/v1/rest/v1/communication_templates?on_conflict=template_key",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{...payload,template_key:"injected_template",name:"Injected"}
  }),env);
  assert.equal(invalid.status,400);
  assert.equal(writes.length,1);
});


test("Settings governance and scorecard reads permit only the exact required projections and filters",async()=>{
  const upstream=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      upstream.push(new URL(url));
      return Response.json([]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const allowed=[
    "/v1/rest/v1/admin_users?select=user_id%2Cfull_name%2Cemail%2Crole%2Cactive&limit=100",
    "/v1/rest/v1/admin_users?select=user_id%2Cemail%2Cfull_name%2Crole%2Cactive&user_id=eq.11111111-1111-4111-8111-111111111111&limit=1",
    "/v1/rest/v1/leads?select=id%2Cstatus%2Ccreated_at%2Cupdated_at&created_at=gte.2026-12-01T00%3A00%3A00.000Z&limit=1000",
    "/v1/rest/v1/quotes?select=id%2Cstatus%2Ccreated_at%2Camount&created_at=gte.2026-12-01T00%3A00%3A00.000Z&limit=1000",
    "/v1/rest/v1/invoices?select=id%2Cstatus%2Cissue_date%2Ctotal%2Carchived&issue_date=gte.2026-12-01&archived=eq.false&limit=1000"
  ];
  for(const path of allowed){
    const response=await handleRequest(req(path,{headers:{cookie:COOKIE}}),env);
    assert.equal(response.status,200,path);
  }
  assert.equal(upstream.length,allowed.length);
  const denied=[
    "/v1/rest/v1/admin_users?select=user_id%2Crole%2Cactive&limit=100",
    "/v1/rest/v1/leads?select=id%2Cstatus%2Ccreated_at%2Cupdated_at&created_at=gt.2026-12-01T00%3A00%3A00.000Z&limit=1000",
    "/v1/rest/v1/invoices?select=id%2Cstatus%2Cissue_date%2Ctotal%2Carchived&issue_date=gte.2026-12-01&archived=eq.true&limit=1000",
    "/v1/rest/v1/leads?select=id%2Cstatus%2Ccreated_at%2Cupdated_at&created_at=gte.not-a-date&limit=1000"
  ];
  for(const path of denied){
    const response=await handleRequest(req(path,{headers:{cookie:COOKIE}}),env);
    assert.ok([400,403].includes(response.status),path);
  }
  assert.equal(upstream.length,allowed.length);
});

test("settings read routes are restricted to explicit selections and session-owned preferences",async()=>{
  const reads=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      reads.push(url);
      return Response.json([]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const requests=[
    "/v1/rest/v1/workflow_settings?id=eq.1&limit=1",
    "/v1/rest/v1/invoice_settings?select=id%2Cbusiness_name%2Cslogan%2Cemail%2Cphone%2Cwebsite%2Caddress%2Cbank_name%2Caccount_name%2Caccount_number%2Caccount_type%2Cbranch_code%2Cswift_bic%2Cpayment_instructions%2Cvat_registered%2Cvat_number&id=eq.1&limit=1",
    "/v1/rest/v1/admin_notification_preferences?user_id=eq.11111111-1111-4111-8111-111111111111&limit=1",
    "/v1/rest/v1/admin_dashboard_preferences?user_id=eq.11111111-1111-4111-8111-111111111111&limit=1",
    "/v1/rest/v1/communication_templates?order=name.asc",
    "/v1/rest/v1/admin_settings_audit_log?select=id,actor_id,setting_area,changed_fields,created_at&order=created_at.desc&limit=30"
  ];
  for(const path of requests){
    const response=await handleRequest(req(path,{method:"GET",headers:{cookie:COOKIE}}),env);
    assert.equal(response.status,200,path);
  }
  assert.equal(reads.length,6);
  assert.ok(reads.some(url=>url.includes("/rest/v1/workflow_settings?")&&url.includes("id=eq.1")));
  assert.ok(reads.some(url=>url.includes("/rest/v1/admin_notification_preferences?")&&url.includes("user_id=eq.11111111-1111-4111-8111-111111111111")));
  const bad=await handleRequest(req("/v1/rest/v1/admin_notification_preferences?user_id=eq.22222222-2222-4222-8222-222222222222",{
    method:"GET",headers:{cookie:COOKIE}
  }),env);
  assert.equal(bad.status,403);
});

test("invoice settings writes are owner-only and pinned to the single business row",async()=>{
  let ownerRole="team_member";
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("select=user_id%2Crole%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true,role:ownerRole}]);
      writes.push({url,init});
      assert.equal(url,"https://test-project.supabase.co/rest/v1/invoice_settings?id=eq.1");
      assert.equal(init.method,"PATCH");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.apikey,"test-publishable-key");
      assert.equal(init.headers.cookie,undefined);
      assert.equal(init.headers.origin,undefined);
      assert.equal(init.headers.prefer,"return=representation");
      assert.equal(JSON.parse(init.body).account_number,"000123456789");
      return Response.json([{id:1,business_name:"Swayphics"}]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const payload={
    business_name:"Swayphics",
    slogan:"Empowering through design.",
    email:"info@swayphics.co.za",
    phone:"",
    website:"https://swayphics.co.za",
    address:"Pretoria, South Africa",
    bank_name:"Synthetic Bank",
    account_name:"Swayphics (Pty) Ltd",
    account_number:"000123456789",
    account_type:"Business Current",
    branch_code:"123456",
    swift_bic:"",
    payment_instructions:"Use the invoice number as reference.",
    vat_registered:false,
    vat_number:"",
    updated_at:"2026-12-18T10:00:00.000Z"
  };

  const denied=await handleRequest(req("/v1/rest/v1/invoice_settings?id=eq.1",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body:payload
  }),env);
  assert.equal(denied.status,403);
  assert.equal((await denied.json()).error,"owner_access_required");
  assert.equal(writes.length,0);

  ownerRole="owner";
  const saved=await handleRequest(req("/v1/rest/v1/invoice_settings?id=eq.1",{
    method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF,authorization:"Bearer attacker",apikey:"attacker"},
    body:payload
  }),env);
  assert.equal(saved.status,200);
  assert.deepEqual(await saved.json(),[{id:1,business_name:"Swayphics"}]);
  assert.equal(writes.length,1);
});

test("invoice settings writes reject alternate rows, extra fields and invalid VAT or URLs",async()=>{
  let writes=0;
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("select=user_id%2Crole%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true,role:"owner"}]);
      writes++;
      return Response.json([{id:1}]);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const base={business_name:"Swayphics",vat_registered:false};
  const cases=[
    ["/v1/rest/v1/invoice_settings?id=eq.2",{...base},400],
    ["/v1/rest/v1/invoice_settings?id=eq.1",{...base,service_role_key:"not-allowed"},400],
    ["/v1/rest/v1/invoice_settings?id=eq.1",{...base,vat_registered:true,vat_number:""},400],
    ["/v1/rest/v1/invoice_settings?id=eq.1",{...base,website:"javascript:alert(1)"},400],
    ["/v1/rest/v1/invoice_settings?id=eq.1&limit=1",{...base},400]
  ];
  for(const [path,body,status] of cases){
    const response=await handleRequest(req(path,{
      method:"PATCH",headers:{cookie:COOKIE,"x-csrf-token":CSRF},body
    }),env);
    assert.equal(response.status,status,path);
  }
  assert.equal(writes,0);
});

test("service catalogue writes enforce owner role, exact fields, array limits and fixed URLs",async()=>{
  let ownerRole="owner";
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("select=user_id%2Crole%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true,role:ownerRole}]);
      writes.push({url,init});
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.prefer,"return=minimal");
      return new Response(null,{status:init.method === "DELETE" ? 204 : 201});
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};

  const seed=await handleRequest(req("/v1/rest/v1/services",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:[
      {name:"Logo Design",pricing_type:"range",default_price:2150,minimum_price:1800,maximum_price:2500,active:true},
      {name:"Website Care",pricing_type:"fixed",default_price:650,active:true}
    ]
  }),env);
  assert.equal(seed.status,201);
  assert.equal(writes[0].url,"https://test-project.supabase.co/rest/v1/services");
  assert.equal(JSON.parse(writes[0].init.body).length,2);

  const invalid=await handleRequest(req("/v1/rest/v1/services",{
    method:"POST",headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{name:"Injected",pricing_type:"fixed",admin_only:true}
  }),env);
  assert.equal(invalid.status,400);
  assert.equal(writes.length,1);

  const removed=await handleRequest(req("/v1/rest/v1/services?id=eq.22222222-2222-4222-8222-222222222222",{
    method:"DELETE",headers:{cookie:COOKIE,"x-csrf-token":CSRF}
  }),env);
  assert.equal(removed.status,204);
  assert.equal(writes[1].url,"https://test-project.supabase.co/rest/v1/services?id=eq.22222222-2222-4222-8222-222222222222");
  assert.equal(writes[1].init.method,"DELETE");
});

test("workspace writes allow only own greeting preference upsert and delete with CSRF",async()=>{
  const upstreamCalls=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      upstreamCalls.push({url,init});
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      if(url.includes("/rest/v1/admin_user_preferences?on_conflict=user_id")) {
        assert.equal(init.method,"POST");
        assert.equal(init.headers.authorization,"Bearer "+ACCESS);
        assert.equal(init.headers.apikey,"test-publishable-key");
        assert.equal(init.headers.cookie,undefined);
        assert.equal(init.headers.origin,undefined);
        assert.equal(init.headers.prefer,"resolution=merge-duplicates,return=representation");
        assert.deepEqual(JSON.parse(init.body),{
          user_id:"11111111-1111-4111-8111-111111111111",
          greeting_name:"Sway",
          updated_at:"2026-12-18T10:00:00.000Z"
        });
        return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",greeting_name:"Sway"}],{status:201});
      }
      if(url.includes("/rest/v1/admin_user_preferences?user_id=eq.")) {
        assert.equal(init.method,"DELETE");
        assert.equal(init.headers.prefer,"return=minimal");
        return new Response(null,{status:204});
      }
      throw new Error("Unexpected upstream request: "+url);
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};

  const saved=await handleRequest(req("/v1/rest/v1/admin_user_preferences?on_conflict=user_id",{
    method:"POST",
    headers:{cookie:COOKIE,"x-csrf-token":CSRF,authorization:"Bearer attacker",apikey:"attacker"},
    body:{user_id:"11111111-1111-4111-8111-111111111111",greeting_name:"Sway",updated_at:"2026-12-18T10:00:00.000Z"}
  }),env);
  assert.equal(saved.status,201);
  assert.deepEqual(await saved.json(),[{user_id:"11111111-1111-4111-8111-111111111111",greeting_name:"Sway"}]);

  const cleared=await handleRequest(req("/v1/rest/v1/admin_user_preferences?user_id=eq.11111111-1111-4111-8111-111111111111",{
    method:"DELETE",
    headers:{cookie:COOKIE,"x-csrf-token":CSRF}
  }),env);
  assert.equal(cleared.status,204);
  assert.equal(upstreamCalls.filter(x=>x.url.includes("/rest/v1/admin_user_preferences?")).length,2);
});

test("workspace write policies reject cross-user, forged actor, unknown fields and missing CSRF before upstream writes",async()=>{
  const {env,stub,calls}=environment();
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const cases=[
    ["/v1/rest/v1/admin_user_preferences?user_id=eq.22222222-2222-4222-8222-222222222222","DELETE",undefined,CSRF,403],
    ["/v1/rest/v1/admin_user_preferences?on_conflict=user_id","POST",{user_id:"22222222-2222-4222-8222-222222222222",greeting_name:"Sway"},CSRF,400],
    ["/v1/rest/v1/admin_user_preferences?on_conflict=user_id","POST",{user_id:"11111111-1111-4111-8111-111111111111",greeting_name:"Sway",role:"owner"},CSRF,400],
    ["/v1/rest/v1/activity_log","POST",{actor_id:"22222222-2222-4222-8222-222222222222",action:"Forged",entity_type:"leads",entity_id:null},CSRF,400],
    ["/v1/rest/v1/activity_log","POST",{actor_id:"11111111-1111-4111-8111-111111111111",action:"Valid",entity_type:"leads",entity_id:null,metadata:{token:"x"}},CSRF,400],
    ["/v1/rest/v1/activity_log","POST",{actor_id:"11111111-1111-4111-8111-111111111111",action:"Valid",entity_type:"leads",entity_id:null},null,403]
  ];
  for(const [path,method,body,csrf,status] of cases){
    const headers={cookie:COOKIE};
    if(csrf) headers["x-csrf-token"]=csrf;
    const response=await handleRequest(req(path,{method,body,headers}),env);
    assert.equal(response.status,status,path);
  }
  assert.equal(calls.filter(x=>x.kind==="fetch" && !x.url.includes("/rest/v1/admin_users?select=user_id%2Cactive")).length,0);
});

test("activity log writes pin actor identity and expose no generic table write proxy",async()=>{
  const writes=[];
  const {env,stub}=environment({
    AUTH_FETCH:async(input,init={})=>{
      const url=String(input);
      if(url.includes("/rest/v1/admin_users?select=user_id%2Cactive")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      writes.push({url,init});
      assert.equal(url,"https://test-project.supabase.co/rest/v1/activity_log");
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer "+ACCESS);
      assert.equal(init.headers.prefer,"return=minimal");
      assert.deepEqual(JSON.parse(init.body),{
        actor_id:"11111111-1111-4111-8111-111111111111",
        action:"Updated lead",
        entity_type:"leads",
        entity_id:"22222222-2222-4222-8222-222222222222"
      });
      return new Response(null,{status:201});
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/rest/v1/activity_log",{
    method:"POST",
    headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{actor_id:"11111111-1111-4111-8111-111111111111",action:"Updated lead",entity_type:"leads",entity_id:"22222222-2222-4222-8222-222222222222"}
  }),env);
  assert.equal(response.status,201);
  const denied=await handleRequest(req("/v1/rest/v1/leads",{
    method:"PATCH",
    headers:{cookie:COOKIE,"x-csrf-token":CSRF},
    body:{status:"converted"}
  }),env);
  assert.equal(denied.status,400);
  assert.equal(writes.length,1);
});

test("workspace read routes reject every non-GET method",async()=>{
  const {env,calls}=environment();
  const response=await handleRequest(req("/v1/rest/v1/leads",{method:"POST",headers:{cookie:COOKIE},body:{business_name:"must not write"}}),env);
  assert.equal(response.status,405);
  assert.equal((await response.json()).error,"method_not_allowed");
  assert.equal(calls.filter(x=>x.kind==="fetch" && !x.url.includes("/rest/v1/admin_users?select=user_id%2Cactive")).length,0);
});

test("workspace proxy rejects requests without a valid BFF session",async()=>{
  const {env,calls}=environment();
  const response=await handleRequest(req("/v1/rest/v1/leads?select=*"),env);
  assert.equal(response.status,401);
  assert.equal((await response.json()).error,"session_expired");
  assert.equal(calls.filter(x=>x.kind==="fetch" && !x.url.includes("/rest/v1/admin_users?select=user_id%2Cactive")).length,0);
});

test("workspace proxy invalidates an upstream-rejected access token",async()=>{
  const {env,stub}=environment({
    AUTH_FETCH:async(input)=>{
      if(String(input).includes("/rest/v1/admin_users?")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
      return new Response("unauthorized",{status:401});
    }
  });
  stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
  const response=await handleRequest(req("/v1/rest/v1/leads?select=*",{headers:{cookie:COOKIE}}),env);
  assert.equal(response.status,401);
  assert.equal((await response.json()).error,"session_expired");
  assert.equal(stub.record,null);
  assert.match(response.headers.get("set-cookie")||"",/Max-Age=0/);
});

test("workspace proxy fails closed on oversized and malformed upstream responses",async()=>{
  const oversized=JSON.stringify(Array(1000).fill({value:"x".repeat(3000)}));
  for(const upstreamResponse of [
    new Response(oversized,{status:200,headers:{"content-type":"application/json"}}),
    new Response("not-json",{status:200,headers:{"content-type":"application/json"}}),
    new Response("<html>bad</html>",{status:200,headers:{"content-type":"text/html"}})
  ]){
    const {env,stub}=environment({
      AUTH_FETCH:async(input)=>{
        if(String(input).includes("/rest/v1/admin_users?")) return Response.json([{user_id:"11111111-1111-4111-8111-111111111111",active:true}]);
        return upstreamResponse;
      }
    });
    stub.record={userId:"11111111-1111-4111-8111-111111111111",accessToken:ACCESS};
    const response=await handleRequest(req("/v1/rest/v1/leads?select=*",{headers:{cookie:COOKIE}}),env);
    assert.ok([413,502].includes(response.status));
    assert.notEqual(response.status,200);
  }
});
