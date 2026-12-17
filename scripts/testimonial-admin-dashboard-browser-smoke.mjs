import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePagePath = path.join(repoRoot, "admin-dashboard", "index.html");
const payload = '<img src=x onerror="window.__testimonialXssExecuted=true"><svg onload="window.__testimonialXssExecuted=true"></svg>';
const fixtureId = "00000000-0000-4000-8000-000000000001";
const fixture = [{
  id: fixtureId,
  name: payload,
  business: payload,
  role: payload,
  quote: payload,
  rating: 5,
  image_url: "javascript:window.__testimonialXssExecuted=true",
  approved: false,
  created_at: "2026-12-17T00:00:00.000Z"
}];

function fail(message) {
  console.error("FAIL: " + message);
  process.exitCode = 1;
}

if (process.platform !== "win32") {
  fail("This no-dependency dashboard browser test currently targets Microsoft Edge on Windows.");
} else if (!existsSync(sourcePagePath)) {
  fail("Could not find admin-dashboard/index.html in this working copy.");
} else {
  const edgeCandidates = [
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Microsoft", "Edge", "Application", "msedge.exe"),
  ].filter(Boolean);

  let edgePath = edgeCandidates.find((candidate) => existsSync(candidate));
  if (!edgePath) {
    const where = spawnSync("where.exe", ["msedge.exe"], { encoding: "utf8", windowsHide: true });
    edgePath = where.status === 0
      ? where.stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => line && existsSync(line))
      : null;
  }

  if (!edgePath) {
    fail("Microsoft Edge executable was not found.");
  } else {
    let html = readFileSync(sourcePagePath, "utf8");
    const urlPattern = /(const\s+SUPABASE_URL\s*=\s*)["'][^"']+["']\s*;/;
    const keyPattern = /(const\s+SUPABASE_PUBLISHABLE_KEY\s*=\s*)["'][^"']+["']\s*;/;

    if (!urlPattern.test(html) || !keyPattern.test(html)) {
      fail("Could not identify the dashboard Supabase constants. No browser was started.");
    } else {
      // The page runs locally. Its API origin is replaced in memory; no repository file is changed.
      html = html
        .replace(urlPattern, (_, prefix) => prefix + JSON.stringify("__SWAYPHICS_LOCAL_ORIGIN__") + ";")
        .replace(keyPattern, (_, prefix) => prefix + JSON.stringify("sb_publishable_local_dashboard_browser_test") + ";");

      const testAccessToken = "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0." +
        Buffer.from(JSON.stringify({
          sub: fixtureId,
          aal: "aal2",
          exp: 4102444800
        })).toString("base64url") + ".";
      const preload = [
        "<script>",
        "localStorage.setItem('swayphics_admin_access_token', " + JSON.stringify(testAccessToken) + ");",
        "localStorage.removeItem('swayphics_admin_refresh_token');",
        "window.__testimonialXssExecuted = false;",
        "</script>"
      ].join("\n");
      html = html.replace(/<head([^>]*)>/i, (match) => match + "\n" + preload);

      const automation = [
        "<script>",
        "(() => {",
        "  const result = document.createElement('pre');",
        "  result.id = 'testimonial-admin-browser-result';",
        "  result.dataset.result = 'RUNNING';",
        "  result.textContent = 'Waiting for dashboard testimonials...';",
        "  document.body.appendChild(result);",
        "  let attempts = 0;",
        "  const poll = () => {",
        "    attempts += 1;",
        "    const list = document.getElementById('testimonials-admin-list');",
        "    const card = list && list.querySelector('.testimonial-admin-card');",
        "    if (card) {",
        "      const failures = [];",
        "      const name = card.querySelector('h3.testimonial-admin-name');",
        "      const quote = card.querySelector('p.testimonial-admin-quote');",
        "      const meta = Array.from(card.querySelectorAll('.testimonial-admin-meta span')).map(node => node.textContent);",
        "      const buttons = Array.from(card.querySelectorAll('button[data-testimonial-action]'));",
        "      if (!name || name.textContent !== " + JSON.stringify(payload) + ") failures.push('name was not rendered as literal text');",
        "      if (!quote || quote.textContent !== '“' + " + JSON.stringify(payload) + " + '”') failures.push('quote was not rendered as literal text');",
        "      if (meta[0] !== " + JSON.stringify(payload) + " || meta[1] !== ' · ' + " + JSON.stringify(payload) + ") failures.push('business or role was not rendered as literal text');",
        "      if (card.querySelector('img, svg, script[onerror], script[onload]')) failures.push('untrusted content created image or SVG elements');",
        "      if (buttons.map(button => button.dataset.testimonialAction).join(',') !== 'edit,toggle-approval,delete') failures.push('expected admin actions were not preserved');",
        "      if (buttons.some(button => button.dataset.testimonialId !== " + JSON.stringify(fixtureId) + ")) failures.push('action IDs were not preserved');",
        "      if (window.__testimonialXssExecuted) failures.push('an injected event handler executed');",
        "      result.dataset.result = failures.length === 0 ? 'PASS' : 'FAIL';",
        "      result.textContent = failures.length === 0 ? 'PASS: The actual dashboard loaded a mocked testimonial and rendered every untrusted field as inert text.' : 'FAIL: ' + failures.join('; ');",
        "      return;",
        "    }",
        "    const state = list && list.textContent || '';",
        "    if (state.includes('Supabase returned')) {",
        "      result.dataset.result = 'FAIL';",
        "      result.textContent = 'FAIL: Dashboard testimonial request failed: ' + state;",
        "      return;",
        "    }",
        "    if (attempts >= 100) {",
        "      result.dataset.result = 'FAIL';",
        "      result.textContent = 'FAIL: Dashboard testimonial card did not appear. Current state: ' + state;",
        "      return;",
        "    }",
        "    window.setTimeout(poll, 100);",
        "  };",
        "  window.setTimeout(poll, 100);",
        "})();",
        "</script>"
      ].join("\n");
      html = html.replace(/<\/body>/i, automation + "\n</body>");

      const profilePath = mkdtempSync(path.join(tmpdir(), "swayphics-admin-dashboard-edge-"));
      const mimeTypes = {
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".png": "image/png",
        ".webp": "image/webp",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".svg": "image/svg+xml",
        ".woff": "font/woff",
        ".woff2": "font/woff2",
      };

      const server = createServer(async (request, response) => {
        const requestUrl = new URL(request.url || "/", "http://127.0.0.1");
        console.log("[dashboard browser test server]", request.method, requestUrl.pathname);

        if (
          requestUrl.pathname === "/admin-dashboard/index.html" ||
          requestUrl.pathname === "/admin-dashboard/" ||
          requestUrl.pathname === "/admin-dashboard"
        ) {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          response.end(html);
          return;
        }

        if (requestUrl.pathname === "/rest/v1/testimonials" && request.method === "GET") {
          response.writeHead(200, {
            "content-type": "application/json",
            "cache-control": "no-store",
            "content-range": "0-0/1"
          });
          response.end(JSON.stringify(fixture));
          return;
        }

        if (requestUrl.pathname.startsWith("/rest/v1/")) {
          response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
          response.end("[]");
          return;
        }

        if (requestUrl.pathname === "/auth/v1/user" && request.method === "GET") {
          response.writeHead(200, {
            "content-type": "application/json",
            "cache-control": "no-store"
          });
          response.end(JSON.stringify({
            id: fixtureId,
            aud: "authenticated",
            role: "authenticated",
            email: "dashboard-browser-test@example.invalid",
            app_metadata: {},
            user_metadata: {}
          }));
          return;
        }

        if (requestUrl.pathname.startsWith("/auth/v1/")) {
          response.writeHead(401, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "Mock dashboard test has no real authentication." }));
          return;
        }

        const decodedPath = decodeURIComponent(requestUrl.pathname);
        const candidate = path.resolve(repoRoot, "." + decodedPath);
        if (candidate !== repoRoot && !candidate.startsWith(repoRoot + path.sep)) {
          response.writeHead(403);
          response.end("Forbidden");
          return;
        }

        try {
          if (!statSync(candidate).isFile()) throw new Error("Not a file");
          response.writeHead(200, {
            "content-type": mimeTypes[path.extname(candidate).toLowerCase()] || "application/octet-stream",
            "cache-control": "no-store"
          });
          response.end(readFileSync(candidate));
        } catch {
          response.writeHead(404);
          response.end("Not found");
        }
      });

      try {
        await new Promise((resolve, reject) => {
          server.once("error", reject);
          server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();
        const localOrigin = "http://127.0.0.1:" + address.port;
        html = html.replaceAll("__SWAYPHICS_LOCAL_ORIGIN__", localOrigin);
        const dashboardUrl = localOrigin + "/admin-dashboard/index.html";

        const probe = await fetch(dashboardUrl, { redirect: "manual" });
        const probeHtml = await probe.text();
        if (!probe.ok || !probeHtml.includes('id="testimonials-admin-list"')) {
          throw new Error(
            "Local dashboard route self-check failed: HTTP " + probe.status +
            "; expected the dashboard testimonial list markup. Preview: " +
            probeHtml.slice(0, 240)
          );
        }
        console.log("PASS: local dashboard route self-check returned the expected page.");

        const browser = await new Promise((resolve, reject) => {
          const child = spawn(edgePath, [
            "--headless=new",
            "--disable-gpu",
            "--disable-background-networking",
            "--disable-extensions",
            "--no-first-run",
            "--no-default-browser-check",
            "--user-data-dir=" + profilePath,
            "--virtual-time-budget=12000",
            "--dump-dom",
            dashboardUrl
          ], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });

          const stdout = [];
          const stderr = [];
          let timedOut = false;
          const timeout = setTimeout(() => {
            timedOut = true;
            child.kill();
          }, 60000);

          child.stdout.on("data", (chunk) => stdout.push(chunk));
          child.stderr.on("data", (chunk) => stderr.push(chunk));
          child.once("error", (error) => {
            clearTimeout(timeout);
            reject(error);
          });
          child.once("close", (code, signal) => {
            clearTimeout(timeout);
            resolve({
              code,
              signal,
              timedOut,
              stdout: Buffer.concat(stdout).toString("utf8"),
              stderr: Buffer.concat(stderr).toString("utf8")
            });
          });
        });

        if (browser.timedOut) {
          fail("Edge did not finish within 60 seconds; the browser process was stopped.");
          if (browser.stderr) console.error(browser.stderr.trim());
        } else if (browser.code !== 0) {
          fail("Edge exited with status " + browser.code + (browser.signal ? " (signal " + browser.signal + ")" : ""));
          if (browser.stderr) console.error(browser.stderr.trim());
        } else if (/id="testimonial-admin-browser-result"[^>]*data-result="PASS"/.test(browser.stdout)) {
          console.log("PASS: the actual admin dashboard page and its inline testimonial-loading code ran in Edge.");
          console.log("PASS: the dashboard received a mocked testimonial fixture without contacting Supabase.");
          console.log("PASS: hostile text stayed inert and edit, approval and delete controls were retained.");
          console.log("NOTE: authentication and database authorization were mocked, not tested.");
        } else {
          fail("Edge did not report a passing dashboard result. Browser output follows:");
          console.error(browser.stdout.slice(-12000));
          if (browser.stderr) console.error(browser.stderr.trim());
        }
      } finally {
        await new Promise((resolve) => server.close(resolve));
        rmSync(profilePath, { recursive: true, force: true });
      }
    }
  }
}
