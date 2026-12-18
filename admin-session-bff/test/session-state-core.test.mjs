import test from "node:test";
import assert from "node:assert/strict";
import { SessionStateCore, SESSION_STATE_CONSTANTS } from "../src/session-state-core.mjs";

const KEY = Buffer.from(Array.from({length:32},(_,i)=>i+1)).toString("base64");
function fixture() {
  const values = new Map();
  let gate = Promise.resolve();
  const kv = {
    get(k) { return values.get(k); },
    put(k,v) { values.set(k,v); },
    delete(k) { return values.delete(k); }
  };
  const ctx = {
    storage:{kv},
    blockConcurrencyWhile(fn) {
      const result = gate.then(fn,fn);
      gate = result.then(()=>undefined,()=>undefined);
      return result;
    }
  };
  return {ctx,values};
}
function input(now=Date.now(), extra={}) {
  return {
    userId:"synthetic-admin-id",
    accessToken:"test-access-token-sentinel",
    refreshToken:"test-refresh-token-sentinel",
    accessTokenExpiresAt:now+3600000,
    absoluteExpiresAt:now+8*3600000,
    ...extra
  };
}

test("session tokens are AES-GCM encrypted at rest and CSRF secrets are hashed",async()=>{
  const {ctx,values}=fixture();
  const store=new SessionStateCore(ctx,{SESSION_ENCRYPTION_KEY:KEY});
  await store.createSession(input());
  const sealed=values.get(SESSION_STATE_CONSTANTS.storageKey);
  assert.match(sealed,/^v1\./);
  assert.equal(sealed.includes("test-access-token-sentinel"),false);
  assert.equal(sealed.includes("test-refresh-token-sentinel"),false);
  const csrf=await store.issueCsrfToken();
  assert.equal(await store.validateCsrfToken(csrf),true);
  assert.equal(sealed.includes(csrf),false);
  const session=await store.getValidSession();
  assert.equal(session.status,"ok");
  assert.equal(session.accessToken,"test-access-token-sentinel");
});

test("concurrent near-expiry requests perform one serialized refresh",async()=>{
  const {ctx}=fixture();
  const now=Date.now();
  let calls=0;
  const store=new SessionStateCore(ctx,{
    SESSION_ENCRYPTION_KEY:KEY,
    SUPABASE_URL:"https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY:"test-key",
    AUTH_FETCH:async()=>{
      calls++;
      await new Promise(resolve=>setTimeout(resolve,10));
      return Response.json({
        access_token:"rotated-access",
        refresh_token:"rotated-refresh",
        expires_in:3600,
        expires_at:Math.floor((now+3600000)/1000),
        user:{id:"synthetic-admin-id"}
      });
    }
  });
  await store.createSession(input(now,{accessTokenExpiresAt:now+60000}));
  const [a,b]=await Promise.all([store.getValidSession({now}),store.getValidSession({now})]);
  assert.equal(calls,1);
  assert.equal(a.status,"ok");
  assert.equal(b.status,"ok");
  assert.equal(a.accessToken,"rotated-access");
  assert.equal(b.accessToken,"rotated-access");
});

test("expired access tokens are refreshed while the BFF session remains valid",async()=>{
  const {ctx}=fixture();
  const now=Date.now();
  let calls=0;
  const store=new SessionStateCore(ctx,{
    SESSION_ENCRYPTION_KEY:KEY,
    SUPABASE_URL:"https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY:"test-key",
    AUTH_FETCH:async()=>{
      calls++;
      return Response.json({
        access_token:"refreshed-after-expiry-access",
        refresh_token:"refreshed-after-expiry-refresh",
        expires_in:3600,
        expires_at:Math.floor((now+3600000)/1000),
        user:{id:"synthetic-admin-id"}
      });
    }
  });
  await store.createSession(input(now,{accessTokenExpiresAt:now+1000}));
  const result=await store.getValidSession({now:now+2000});
  assert.equal(calls,1);
  assert.equal(result.status,"ok");
  assert.equal(result.accessToken,"refreshed-after-expiry-access");
  assert.equal(result.refreshPending,false);
});

test("temporary refresh failure after access-token expiry preserves the session for retry",async()=>{
  const {ctx,values}=fixture();
  const now=Date.now();
  let calls=0;
  const store=new SessionStateCore(ctx,{
    SESSION_ENCRYPTION_KEY:KEY,
    SUPABASE_URL:"https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY:"test-key",
    AUTH_FETCH:async()=>{
      calls++;
      if(calls===1) return new Response("temporary failure",{status:503});
      return Response.json({
        access_token:"retried-access",
        refresh_token:"retried-refresh",
        expires_in:3600,
        expires_at:Math.floor((now+3600000)/1000),
        user:{id:"synthetic-admin-id"}
      });
    }
  });
  await store.createSession(input(now,{accessTokenExpiresAt:now+1000}));
  const first=await store.getValidSession({now:now+2000});
  assert.equal(first.status,"unavailable");
  assert.equal(values.has(SESSION_STATE_CONSTANTS.storageKey),true);
  const second=await store.getValidSession({now:now+2000});
  assert.equal(calls,2);
  assert.equal(second.status,"ok");
  assert.equal(second.accessToken,"retried-access");
});

test("invalid refresh token invalidates the session",async()=>{
  const {ctx,values}=fixture();
  const now=Date.now();
  const store=new SessionStateCore(ctx,{
    SESSION_ENCRYPTION_KEY:KEY,
    SUPABASE_URL:"https://example.supabase.co",
    SUPABASE_PUBLISHABLE_KEY:"test-key",
    AUTH_FETCH:async()=>new Response("invalid",{status:400})
  });
  await store.createSession(input(now,{accessTokenExpiresAt:now+60000}));
  assert.equal((await store.getValidSession({now})).status,"expired");
  assert.equal(values.has(SESSION_STATE_CONSTANTS.storageKey),false);
});

test("wrong encryption key fails closed without deleting ciphertext",async()=>{
  const {ctx,values}=fixture();
  await new SessionStateCore(ctx,{SESSION_ENCRYPTION_KEY:KEY}).createSession(input());
  const wrong=Buffer.from(Array.from({length:32},(_,i)=>255-i)).toString("base64");
  const result=await new SessionStateCore(ctx,{SESSION_ENCRYPTION_KEY:wrong}).getValidSession();
  assert.equal(result.status,"unavailable");
  assert.equal(values.has(SESSION_STATE_CONSTANTS.storageKey),true);
});

test("idle expiry deletes the session",async()=>{
  const {ctx,values}=fixture();
  const now=Date.now();
  const store=new SessionStateCore(ctx,{SESSION_ENCRYPTION_KEY:KEY});
  await store.createSession(input(now));
  const result=await store.getValidSession({now:now+31*60*1000,idleTimeoutMs:30*60*1000});
  assert.equal(result.status,"expired");
  assert.equal(values.has(SESSION_STATE_CONSTANTS.storageKey),false);
});

test("CSRF history is bounded and old tabs fail closed once evicted",async()=>{
  const {ctx}=fixture();
  const store=new SessionStateCore(ctx,{SESSION_ENCRYPTION_KEY:KEY});
  await store.createSession(input());
  const tokens=[];
  for(let i=0;i<SESSION_STATE_CONSTANTS.maxCsrfHashes+2;i++) tokens.push(await store.issueCsrfToken());
  assert.equal(await store.validateCsrfToken(tokens[0]),false);
  assert.equal(await store.validateCsrfToken(tokens.at(-1)),true);
});
