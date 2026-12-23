const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");

const BASE_URL = process.env.INNERME_MEMORY_PREVIEW_URL || "http://127.0.0.1:4173/innerme/memory/";
const ARTIFACT_DIR = path.resolve("artifacts/innerme-memory-browser");

function mockSupabaseInit({ mode = "locked", delayState = false } = {}) {
  return `
    (() => {
      const mode = ${JSON.stringify(mode)};
      const delayState = ${JSON.stringify(delayState)};
      const qa = {
        mode,
        calls: [],
        authCallback: null,
        releaseState: null,
        deleted: false,
        signIn() {
          if (qa.authCallback) qa.authCallback("SIGNED_IN", { user: signedInUser });
        },
      };
      window.__innerMeMemoryQA = qa;

      const signedInUser = {
        id: "00000000-0000-4000-8000-000000000001",
        email: "innerme-browser-qa@example.invalid",
      };

      function memoryState() {
        const enabled = mode === "enabled" && !qa.deleted;
        return {
          ok: true,
          persistent_memory: {
            enabled,
            mode: enabled ? "persistent_user" : "session_only",
          },
          consent: enabled
            ? { status: "granted", expires_at: "2027-01-17T20:00:00.000Z" }
            : { status: "none" },
          active_entry_count: enabled ? 1 : 0,
        };
      }

      window.supabase = {
        createClient() {
          return {
            auth: {
              onAuthStateChange(callback) {
                qa.authCallback = callback;
                return { data: { subscription: { unsubscribe() {} } } };
              },
              async getSession() {
                if (mode === "signed_out") {
                  return { data: { session: null }, error: null };
                }
                return { data: { session: { user: signedInUser } }, error: null };
              },
              async signInWithOtp() {
                return { data: {}, error: null };
              },
              async signInWithOAuth() {
                return { data: {}, error: null };
              },
              async signOut() {
                if (mode === "signout_error") {
                  return { error: new Error("Mock sign-out failure") };
                }
                if (qa.authCallback) qa.authCallback("SIGNED_OUT", null);
                return { error: null };
              },
            },
            functions: {
              async invoke(functionName, options) {
                qa.calls.push({
                  functionName,
                  action: options && options.body && options.body.action,
                  body: options && options.body,
                  headers: options && options.headers,
                });

                const action = options && options.body && options.body.action;
                if (functionName !== "swayphics-ai") {
                  return { data: null, error: new Error("Unexpected function name") };
                }

                if (action === "innerme_memory_state") {
                  if (delayState && !qa.releaseState) {
                    return await new Promise(resolve => {
                      qa.releaseState = () => resolve({ data: memoryState(), error: null });
                    });
                  }
                  return { data: memoryState(), error: null };
                }

                if (action === "innerme_memory_read_entries") {
                  if (mode !== "enabled" || qa.deleted) {
                    return { data: null, error: new Error("Entry read was not permitted in this mock state") };
                  }
                  return {
                    data: {
                      ok: true,
                      entries: [{
                        entry_id: "qa-entry-1",
                        category: "response_preference",
                        memory_key: "communication_style",
                        memory_value: "concise",
                        source_surface: "website",
                        created_at: "2026-12-17T20:00:00.000Z",
                        expires_at: "2027-01-17T20:00:00.000Z",
                      }],
                    },
                    error: null,
                  };
                }

                if (action === "innerme_memory_revoke_and_delete") {
                  if (!options.body.explicit_user_confirmation) {
                    return { data: null, error: new Error("Explicit confirmation flag missing") };
                  }
                  qa.deleted = true;
                  return {
                    data: { ok: true, deleted_entries: 1, revoked_consents: 1 },
                    error: null,
                  };
                }

                return { data: null, error: new Error("Unexpected memory action: " + String(action)) };
              },
            },
          };
        },
      };
    })();
  `;
}

async function createPage(browser, options = {}) {
  const context = await browser.newContext({
    viewport: options.viewport || { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  const page = await context.newPage();

  // Prevent every external service request. Auth and memory are fully mocked.
  await page.route(/^https:\/\//, route => route.abort());
  await page.addInitScript(mockSupabaseInit(options));
  return { context, page };
}

async function assertNoHorizontalOverflow(page, label) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  assert.ok(
    dimensions.scroll <= dimensions.viewport,
    label + " layout overflows horizontally: " + JSON.stringify(dimensions),
  );
}

async function main() {
  await fs.mkdir(ARTIFACT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const results = [];

  try {
    // Locked state: status only, no entry reads, and no consent/save controls.
    {
      const { context, page } = await createPage(browser, { mode: "locked" });
      const pageErrors = [];
      page.on("pageerror", error => pageErrors.push(error.message));

      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Memory & privacy" }).waitFor();
      await page.getByRole("region", { name: "Signed-in InnerMe memory settings" }).waitFor();
      await page.getByText("Session-only", { exact: true }).waitFor();
      await page.locator('[data-memory-content]').waitFor();
      assert.equal(await page.locator('[data-memory-content]').getAttribute("aria-busy"), "false");

      const calls = await page.evaluate(() => window.__innerMeMemoryQA.calls);
      assert.deepEqual(calls.map(call => call.action), ["innerme_memory_state"]);
      assert.equal(calls[0].headers["x-region"], "eu-west-1");
      assert.equal(await page.getByRole("button", { name: /Persistent memory not yet available/ }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: "Revoke consent and delete my memory" }).isDisabled(), true);

      // First Tab must reveal and focus the skip link.
      await page.keyboard.press("Tab");
      assert.equal(
        await page.evaluate(() => document.activeElement.classList.contains("im-skip-link")),
        true,
        "The first keyboard stop should be the skip link",
      );
      const skipBox = await page.locator(".im-skip-link").boundingBox();
      assert.ok(skipBox && skipBox.y >= 0, "The skip link should become visible on keyboard focus");
      await page.keyboard.press("Enter");
      assert.equal(
        await page.evaluate(() => document.activeElement.id),
        "main-content",
        "Activating the skip link should focus the main landmark",
      );
      const mainFocusOutline = await page.locator("#main-content").evaluate(element => getComputedStyle(element).outlineColor);
      assert.equal(mainFocusOutline, "rgb(0, 95, 204)", "The main landmark should use the brand-aligned visible focus colour");

      await page.setViewportSize({ width: 375, height: 812 });
      await assertNoHorizontalOverflow(page, "375px mobile");
      await page.screenshot({ path: path.join(ARTIFACT_DIR, "locked-mobile-375x812.png"), fullPage: true });

      await page.setViewportSize({ width: 1440, height: 900 });
      await assertNoHorizontalOverflow(page, "1440px desktop");
      assert.deepEqual(pageErrors, [], "Locked state should not raise uncaught page errors");
      results.push("PASS locked state, no entry reads, regional header, disabled controls, keyboard skip link, mobile/desktop overflow");
      await context.close();
    }

    // Delayed load: the live status and aria-busy must be observable before resolution.
    {
      const { context, page } = await createPage(browser, { mode: "locked", delayState: true });
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.locator('[data-memory-content] .im-muted').filter({ hasText: "Loading your memory settings…" }).waitFor();
      const region = page.locator('[data-memory-content]');
      const announcement = page.locator("[data-announcement]");
      assert.equal(await region.getAttribute("aria-busy"), "true");
      assert.equal(await announcement.getAttribute("role"), "status");
      assert.equal(await announcement.getAttribute("aria-live"), "polite");
      assert.equal(await announcement.textContent(), "Loading your memory settings…");
      assert.equal(await announcement.evaluate(element => element.closest('[aria-busy="true"]') === null), true);
      await page.evaluate(() => window.__innerMeMemoryQA.releaseState());
      await page.getByText("Session-only", { exact: true }).waitFor();
      assert.equal(await region.getAttribute("aria-busy"), "false");
      await page.waitForFunction(() => document.querySelector("[data-announcement]")?.textContent === "Memory settings loaded.");
      results.push("PASS independent loading/ready announcements and aria-busy transition");
      await context.close();
    }

    // Sign-in form: no member memory call should run without an authenticated session.
    {
      const { context, page } = await createPage(browser, { mode: "signed_out" });
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Sign in to your account" }).waitFor();
      await page.getByLabel("Email address").waitFor();
      assert.equal(await page.locator('[data-auth-root]').getAttribute("aria-busy"), "false");
      assert.equal(await page.evaluate(() => window.__innerMeMemoryQA.calls.length), 0);
      results.push("PASS signed-out state exposes sign-in but does not call memory actions");
      await page.evaluate(() => window.__innerMeMemoryQA.signIn());
      await page.getByRole("heading", { name: "Memory status" }).waitFor();
      await page.waitForFunction(() => document.activeElement.matches("[data-memory-content]"));
      assert.equal(await page.evaluate(() => document.activeElement.matches("[data-memory-content]")), true);
      results.push("PASS successful sign-in moves focus to the memory settings region");
      await context.close();
    }

    // Sign-out error: error is announced and the control is restored.
    {
      const { context, page } = await createPage(browser, { mode: "signout_error" });
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      const signOut = page.getByRole("button", { name: "Sign out" });
      await signOut.waitFor();
      await signOut.click();
      const alert = page.getByRole("alert").filter({ hasText: "We couldn't sign you out" });
      await alert.waitFor();
      assert.equal(await signOut.isDisabled(), false);
      results.push("PASS sign-out failure announcement and button recovery");
      await context.close();
    }

    // Successful sign-out should move focus to the newly exposed sign-in heading.
    {
      const { context, page } = await createPage(browser, { mode: "locked" });
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Sign out" }).click();
      await page.getByRole("heading", { name: "Sign in to your account" }).waitFor();
      await page.waitForFunction(() => document.activeElement.id === "im-auth-title");
      assert.equal(await page.evaluate(() => document.activeElement.id), "im-auth-title");
      results.push("PASS successful sign-out moves focus to the sign-in heading");
      await context.close();
    }

    // Dismissing the destructive confirmation must not call the delete action.
    {
      const { context, page } = await createPage(browser, { mode: "enabled" });
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.getByText("Persistent memory enabled", { exact: true }).waitFor();
      await page.getByText("concise", { exact: true }).waitFor();

      let confirmationType = "";
      const dismissed = page.waitForEvent("dialog").then(async dialog => {
        confirmationType = dialog.type();
        await dialog.dismiss();
      });
      await page.getByRole("button", { name: "Revoke consent and delete my memory" }).click();
      await dismissed;

      const calls = await page.evaluate(() => window.__innerMeMemoryQA.calls);
      assert.equal(confirmationType, "confirm");
      assert.deepEqual(
        calls.map(call => call.action),
        ["innerme_memory_state", "innerme_memory_read_entries"],
        "Dismissing deletion must not send a revoke/delete request",
      );
      assert.equal(await page.getByText("concise", { exact: true }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "Revoke consent and delete my memory" }).isEnabled(), true);
      results.push("PASS dismissing deletion confirmation leaves saved memory untouched");
      await context.close();
    }

    // Enabled test state: read/export, confirmation and revoke/delete with fake data only.
    {
      const { context, page } = await createPage(browser, { mode: "enabled" });
      await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
      await page.getByText("Persistent memory enabled", { exact: true }).waitFor();
      await page.getByText("concise", { exact: true }).waitFor();

      const callsBeforeExport = await page.evaluate(() => window.__innerMeMemoryQA.calls.length);
      assert.deepEqual(
        await page.evaluate(() => window.__innerMeMemoryQA.calls.map(call => call.action)),
        ["innerme_memory_state", "innerme_memory_read_entries"],
      );
      assert.equal(await page.getByRole("button", { name: "Download a copy" }).isVisible(), true);
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download a copy" }).click();
      const download = await downloadPromise;
      const exportPath = path.join(os.tmpdir(), download.suggestedFilename());
      await download.saveAs(exportPath);
      const exported = JSON.parse(await fs.readFile(exportPath, "utf8"));
      assert.equal(exported.product, "InnerMe");
      assert.equal(exported.entries.length, 1);
      assert.equal(exported.entries[0].value, "concise");
      await fs.rm(exportPath, { force: true });

      let confirmationSeen = false;
      const confirmationHandled = page.waitForEvent("dialog").then(async dialog => {
        confirmationSeen = dialog.type() === "confirm";
        await dialog.accept();
      });
      await page.getByRole("button", { name: "Revoke consent and delete my memory" }).click();
      await confirmationHandled;
      await page.getByText(/Deletion completed\. 1 saved item/).waitFor();
      await page.waitForFunction(() => {
        const region = document.querySelector("[data-memory-content]");
        return region?.getAttribute("aria-busy") === "false"
          && document.activeElement.matches("[data-memory-content]");
      });
      assert.equal(confirmationSeen, true);

      const finalState = await page.evaluate(() => window.__innerMeMemoryQA);
      const deleteCall = finalState.calls.find(call => call.action === "innerme_memory_revoke_and_delete");
      assert.ok(deleteCall, "Expected revoke/delete gateway action");
      assert.equal(deleteCall.body.explicit_user_confirmation, true);
      assert.equal(deleteCall.headers["x-region"], "eu-west-1");
      assert.equal(finalState.deleted, true);
      assert.equal(await page.evaluate(() => document.activeElement.matches("[data-memory-content]")), true);
      assert.deepEqual(
        finalState.calls.map(call => call.action),
        [
          "innerme_memory_state",
          "innerme_memory_read_entries",
          "innerme_memory_revoke_and_delete",
          "innerme_memory_state",
        ],
      );
      assert.ok(finalState.calls.length > callsBeforeExport);

      await page.setViewportSize({ width: 375, height: 812 });
      await assertNoHorizontalOverflow(page, "enabled 375px mobile");
      await page.screenshot({ path: path.join(ARTIFACT_DIR, "enabled-mobile-after-delete-375x812.png"), fullPage: true });
      results.push("PASS enabled state read/export, JSON export contents, explicit delete confirmation and post-delete refresh");
      await context.close();
    }

    console.log(results.join("\n"));
    console.log("InnerMe Memory & Privacy browser smoke checks passed: " + results.length);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
