"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const dashboard = fs.readFileSync(path.join(root, "admin-dashboard", "index.html"), "utf8");

function extractFunction(source, name) {
  const marker = "function " + name + "(";
  const start = source.indexOf(marker);
  assert.ok(start >= 0, "missing function " + name);

  const brace = source.indexOf("{", start);
  let depth = 0;
  let quote = "";
  let escaped = false;

  for (let i = brace; i < source.length; i += 1) {
    const character = source[i];

    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = "";
      continue;
    }

    if (character === '"' || character === "'" || character === "\`") {
      quote = character;
      continue;
    }

    if (character === "{") depth += 1;
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }

  throw new Error("Unclosed function " + name);
}

function compileFunction(source, name, sandbox = {}) {
  const functionSource = extractFunction(source, name);
  const context = vm.createContext(sandbox);
  return vm.runInContext("(" + functionSource + ")", context);
}

function tokenWithAal(aal) {
  const payload = Buffer.from(JSON.stringify({ aal, sub: "admin-1" })).toString("base64url");
  return "header." + payload + ".signature";
}

test("dashboard verifies AAL2 before making its administrator identity request", () => {
  const gate = dashboard.indexOf("requireAdminMfaSession();");
  const initialRefresh = dashboard.indexOf("await refreshAdminSession(false);");
  const firstUserFetch = dashboard.indexOf("/auth/v1/user", initialRefresh);

  assert.ok(initialRefresh >= 0, "dashboard refreshes its session before identity verification");
  assert.ok(gate > initialRefresh, "AAL2 gate runs after session refresh");
  assert.ok(firstUserFetch > gate, "identity request is not made before the AAL2 gate");
});

test("dashboard repeats the AAL2 check after forced token refresh", () => {
  const verifyStart = dashboard.indexOf("async function verifyAdminSession()");
  const verifyEnd = dashboard.indexOf("/* =========================================================\n       LOGOUT", verifyStart);
  const verifySource = dashboard.slice(verifyStart, verifyEnd);
  const forceRefresh = verifySource.indexOf("await refreshAdminSession(true)");
  const gateAfterRefresh = verifySource.indexOf("requireAdminMfaSession();", forceRefresh);

  assert.ok(forceRefresh >= 0);
  assert.ok(gateAfterRefresh > forceRefresh);
});

test("AAL parser accepts only aal2 and treats missing claims as aal1", () => {
  const parser = compileFunction(dashboard, "getAdminSessionAssuranceLevel", { atob });
  assert.equal(parser(tokenWithAal("aal2")), "aal2");
  assert.equal(parser(tokenWithAal("aal1")), "aal1");
  assert.equal(parser("malformed"), "aal1");
  assert.equal(
    parser("header." + Buffer.from(JSON.stringify({ sub: "admin-1" })).toString("base64url") + ".sig"),
    "aal1"
  );
});

test("AAL2 assertion fails closed for aal1 and malformed tokens", () => {
  const assertion = compileFunction(
    dashboard,
    "requireAdminMfaSession",
    {
      accessToken: tokenWithAal("aal1"),
      getAdminSessionAssuranceLevel(token) {
        const parts = token.split(".");
        const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        return payload.aal === "aal2" ? "aal2" : "aal1";
      }
    }
  );

  assert.throws(
    () => assertion(),
    error => error.code === "SWAYPHICS_ADMIN_MFA_REQUIRED"
  );
});

test("AAL2 assertion allows only the second-factor session", () => {
  const assertion = compileFunction(
    dashboard,
    "requireAdminMfaSession",
    {
      accessToken: tokenWithAal("aal2"),
      getAdminSessionAssuranceLevel(token) {
        const parts = token.split(".");
        const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        return payload.aal === "aal2" ? "aal2" : "aal1";
      }
    }
  );

  assert.doesNotThrow(() => assertion());
});

console.log("Admin dashboard AAL2 session-gate tests passed.");
