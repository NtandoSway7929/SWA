import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rendererPath = path.join(repoRoot, "admin-dashboard", "testimonial-renderer.js");

if (process.platform !== "win32") {
  console.error("BLOCKED: This no-dependency smoke test currently targets Microsoft Edge on Windows.");
  process.exit(1);
}

if (!existsSync(rendererPath)) {
  console.error("FAIL: Could not find admin-dashboard/testimonial-renderer.js.");
  process.exit(1);
}

const edgeCandidates = [
  process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Microsoft", "Edge", "Application", "msedge.exe"),
].filter(Boolean);

let edgePath = edgeCandidates.find((candidate) => existsSync(candidate));
if (!edgePath) {
  const where = spawnSync("where.exe", ["msedge.exe"], { encoding: "utf8", windowsHide: true });
  edgePath = where.status === 0 ? where.stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => line && existsSync(line)) : null;
}

if (!edgePath) {
  console.error("BLOCKED: Microsoft Edge executable was not found. No browser package was installed.");
  process.exit(1);
}

const rendererSource = readFileSync(rendererPath, "utf8");
const profilePath = mkdtempSync(path.join(tmpdir(), "swayphics-testimonial-edge-"));
const page = [
  "<!doctype html>",
  "<html lang=\"en\"><head><meta charset=\"utf-8\"><title>Swayphics testimonial DOM security test</title></head><body>",
  "<div id=\"testimonials\"></div>",
  "<script>window.__testimonialXssExecuted = false;</script>",
  "<script src=\"/testimonial-renderer.js\"></script>",
  "<script>",
  "(() => {",
  "  const payload = '<img src=x onerror=\"window.__testimonialXssExecuted=true\"><svg onload=\"window.__testimonialXssExecuted=true\"></svg>';",
  "  const container = document.getElementById(\"testimonials\");",
  "  const id = \"00000000-0000-4000-8000-000000000001\";",
  "  const count = window.renderAdminTestimonialsList(container, [{ id, name: payload, business: payload, role: payload, quote: payload, rating: 5, image_url: \"javascript:window.__testimonialXssExecuted=true\", approved: false }]);",
  "  const failures = [];",
  "  const name = container.querySelector(\"h3\");",
  "  const quote = container.querySelector(\"p.testimonial-admin-quote\");",
  "  const meta = Array.from(container.querySelectorAll(\".testimonial-admin-meta span\")).map((node) => node.textContent);",
  "  const buttons = Array.from(container.querySelectorAll(\"button\"));",
  "  if (count !== 1) failures.push(\"one testimonial should be rendered\");",
  "  if (!name || name.textContent !== payload) failures.push(\"untrusted name should remain literal text\");",
  "  if (!quote || quote.textContent !== \"“\" + payload + \"”\") failures.push(\"untrusted quote should remain literal text\");",
  "  if (meta[0] !== payload || meta[1] !== \" · \" + payload) failures.push(\"business and role should remain literal text\");",
  "  if (container.querySelector(\"img, svg, script[onerror], script[onload]\")) failures.push(\"untrusted content created executable or image elements\");",
  "  if (buttons.map((button) => button.dataset.testimonialAction).join(\",\") !== \"edit,toggle-approval,delete\") failures.push(\"admin action buttons were not preserved\");",
  "  if (buttons.some((button) => button.dataset.testimonialId !== id)) failures.push(\"admin action buttons lost the testimonial ID\");",
  "  window.setTimeout(() => {",
  "    if (window.__testimonialXssExecuted) failures.push(\"an injected event handler executed\");",
  "    const result = document.createElement(\"pre\");",
  "    result.id = \"testimonial-browser-result\";",
  "    result.dataset.result = failures.length === 0 ? \"PASS\" : \"FAIL\";",
  "    result.textContent = failures.length === 0 ? \"PASS: real Edge DOM rendering kept untrusted testimonial fields inert and preserved admin actions.\" : \"FAIL: \" + failures.join(\"; \");",
  "    document.body.appendChild(result);",
  "  }, 500);",
  "})();",
  "</script></body></html>"
].join("\n");

const server = createServer((request, response) => {
  const requestPath = new URL(request.url || "/", "http://127.0.0.1").pathname;
  if (requestPath === "/testimonial-renderer.js") {
    response.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
    response.end(rendererSource);
    return;
  }
  if (requestPath === "/" || requestPath === "/test") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    response.end(page);
    return;
  }
  response.writeHead(404);
  response.end("Not found");
});

try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  const testUrl = "http://127.0.0.1:" + address.port + "/test";
  // Use asynchronous spawn: spawnSync would block this process's event loop,
  // preventing the local HTTP server above from answering Edge's requests.
  const browser = await new Promise((resolve, reject) => {
    const child = spawn(edgePath, [
      "--headless=new",
      "--disable-gpu",
      "--disable-background-networking",
      "--disable-extensions",
      "--no-first-run",
      "--no-default-browser-check",
      "--user-data-dir=" + profilePath,
      "--virtual-time-budget=1800",
      "--dump-dom",
      testUrl,
    ], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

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
    console.error("FAIL: Edge did not finish within 60 seconds; the browser process was stopped.");
    if (browser.stderr) console.error(browser.stderr.trim());
    process.exitCode = 1;
  } else if (browser.code !== 0) {
    console.error("FAIL: Edge exited with status " + browser.code + (browser.signal ? " (signal " + browser.signal + ")" : ""));
    if (browser.stderr) console.error(browser.stderr.trim());
    process.exitCode = 1;
  } else if (/id="testimonial-browser-result"[^>]*data-result="PASS"/.test(browser.stdout)) {
    console.log("PASS: Microsoft Edge executed the testimonial renderer in a real browser DOM.");
    console.log("PASS: untrusted text remained inert; no attacker-controlled image or SVG elements were created.");
    console.log("PASS: no injected event handler executed; edit, approval and delete controls were preserved.");
  } else {
    console.error("FAIL: Edge did not report a passing DOM test. Browser output follows:");
    console.error(browser.stdout.slice(-12000));
    if (browser.stderr) console.error(browser.stderr.trim());
    process.exitCode = 1;
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
  rmSync(profilePath, { recursive: true, force: true });
}
