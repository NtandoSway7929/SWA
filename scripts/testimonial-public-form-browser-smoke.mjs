import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePagePath = path.join(repoRoot, "testimonial", "index.html");
const stagingUrl = (process.env.SWAYPHICS_STAGING_SUPABASE_URL || "").replace(/\/+$/, "");
const stagingKey = process.env.SWAYPHICS_STAGING_PUBLISHABLE_KEY || "";

function fail(message) {
  console.error("FAIL: " + message);
  process.exitCode = 1;
}

if (process.platform !== "win32") {
  fail("This no-dependency browser test currently targets Microsoft Edge on Windows.");
} else if (!existsSync(sourcePagePath)) {
  fail("Could not find testimonial/index.html in this working copy.");
} else if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(stagingUrl)) {
  fail("Set SWAYPHICS_STAGING_SUPABASE_URL to the Phase 4 staging project URL.");
} else if (!stagingKey.startsWith("sb_publishable_")) {
  fail("Set SWAYPHICS_STAGING_PUBLISHABLE_KEY to the staging publishable key. A service-role key is not accepted.");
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
    const testName = "STAGING_BROWSER_FORM_TEST_" + new Date().toISOString().replace(/[-:.TZ]/g, "");
    let html = readFileSync(sourcePagePath, "utf8");
    const urlPattern = /(const\s+SUPABASE_URL\s*=\s*)["'][^"']+["']\s*;/;
    const keyPattern = /(const\s+SUPABASE_PUBLISHABLE_KEY\s*=\s*)["'][^"']+["']\s*;/;

    if (!urlPattern.test(html) || !keyPattern.test(html)) {
      fail("The expected Supabase URL and publishable-key constants were not found. No test request was made.");
    } else {
      // Modify only the in-memory page copy. The repository file is never rewritten.
      html = html
        .replace(urlPattern, (_, prefix) => prefix + JSON.stringify("__SWAYPHICS_LOCAL_STAGING_ORIGIN__") + ";")
        .replace(keyPattern, (_, prefix) => prefix + JSON.stringify(stagingKey) + ";");

      const automation = [
        "<script>",
        "(() => {",
        "  const testName = " + JSON.stringify(testName) + ";",
        "  const form = document.getElementById('testimonial-form');",
        "  const status = document.getElementById('form-status');",
        "  const result = document.createElement('pre');",
        "  result.id = 'testimonial-public-form-browser-result';",
        "  result.dataset.result = 'RUNNING';",
        "  result.textContent = 'Running staging form test...';",
        "  document.body.appendChild(result);",
        "  if (!form || !status || !document.getElementById('submit-button')) {",
        "    result.dataset.result = 'FAIL';",
        "    result.textContent = 'FAIL: Required testimonial form elements were not found.';",
        "    return;",
        "  }",
        "  document.getElementById('name').value = testName;",
        "  document.getElementById('business').value = 'Swayphics Staging QA';",
        "  document.getElementById('role').value = 'Automated browser test';",
        "  document.getElementById('quote').value = 'Synthetic browser integration test only. Not a real client testimonial.';",
        "  document.getElementById('rating-5').checked = true;",
        "  document.getElementById('publication-consent').checked = true;",
        "  document.getElementById('website').value = '';",
        "  let attempts = 0;",
        "  const poll = () => {",
        "    attempts += 1;",
        "    if (!status.hidden && status.classList.contains('success') && status.textContent.includes('received and will be reviewed')) {",
        "      const reset = document.getElementById('name').value === '' && document.getElementById('quote').value === '' && !document.getElementById('publication-consent').checked;",
        "      result.dataset.result = reset ? 'PASS' : 'FAIL';",
        "      result.textContent = reset ? 'PASS: The real public testimonial form submitted to staging and displayed its success confirmation.' : 'FAIL: Submission succeeded, but the form did not reset as expected.';",
        "      return;",
        "    }",
        "    if (!status.hidden && status.classList.contains('error')) {",
        "      result.dataset.result = 'FAIL';",
        "      result.textContent = 'FAIL: The public form displayed an error: ' + status.textContent;",
        "      return;",
        "    }",
        "    if (attempts >= 100) {",
        "      result.dataset.result = 'FAIL';",
        "      result.textContent = 'FAIL: The public form did not reach a success or error state within the test window.';",
        "      return;",
        "    }",
        "    window.setTimeout(poll, 100);",
        "  };",
        "  form.requestSubmit();",
        "  window.setTimeout(poll, 100);",
        "})();",
        "</script>"
      ].join("\n");

      html = html.replace(/<\/body>/i, automation + "\n</body>");
      const profilePath = mkdtempSync(path.join(tmpdir(), "swayphics-testimonial-form-edge-"));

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
        if (requestUrl.pathname === "/test") {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          response.end(html);
          return;
        }

        if (requestUrl.pathname === "/functions/v1/submit-testimonial" && request.method === "POST") {
          try {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const body = Buffer.concat(chunks);
            if (body.length > 8192) {
              response.writeHead(413, { "content-type": "application/json" });
              response.end(JSON.stringify({ error: "Local test proxy rejected an oversized body." }));
              return;
            }

            const upstream = await fetch(stagingUrl + "/functions/v1/submit-testimonial", {
              method: "POST",
              headers: {
                "apikey": stagingKey,
                "content-type": request.headers["content-type"] || "application/json",
                "origin": "https://swayphics.co.za",
              },
              body,
            });
            const upstreamBody = Buffer.from(await upstream.arrayBuffer());
            response.writeHead(upstream.status, {
              "content-type": upstream.headers.get("content-type") || "application/json",
              "cache-control": "no-store",
            });
            response.end(upstreamBody);
          } catch (error) {
            response.writeHead(502, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: "Local staging proxy failed: " + error.message }));
          }
          return;
        }

        // Serve only files contained in the local repository working copy.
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
            "cache-control": "no-store",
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
        html = html.replaceAll("__SWAYPHICS_LOCAL_STAGING_ORIGIN__", localOrigin);
        const testUrl = localOrigin + "/test";
        console.log("Staging browser test record name: " + testName);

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
            testUrl,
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
              stderr: Buffer.concat(stderr).toString("utf8"),
            });
          });
        });

        if (browser.timedOut) {
          fail("Edge did not finish within 60 seconds; the browser process was stopped.");
          if (browser.stderr) console.error(browser.stderr.trim());
        } else if (browser.code !== 0) {
          fail("Edge exited with status " + browser.code + (browser.signal ? " (signal " + browser.signal + ")" : ""));
          if (browser.stderr) console.error(browser.stderr.trim());
        } else if (/id="testimonial-public-form-browser-result"[^>]*data-result="PASS"/.test(browser.stdout)) {
          console.log("PASS: the actual testimonial page loaded from the local working copy.");
          console.log("PASS: the browser form POST reached the Phase 4 staging Edge Function.");
          console.log("PASS: the page displayed its success state and reset the submitted fields.");
          console.log("The synthetic staging row is pending review and must be deleted after verification.");
        } else {
          fail("Edge did not report a passing public-form result. Browser output follows:");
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
