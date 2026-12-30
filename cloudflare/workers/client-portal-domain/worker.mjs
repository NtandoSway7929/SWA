const CLIENT_HOST = "clients.swayphics.co.za";
const WEBSITE_ORIGIN = "https://swayphics.co.za";
const PORTAL_ASSETS = new Set(["/client-portal/handshake-hero.css", "/client-portal/handshake-hero.webp", "/client-portal/portal-gradient.css", "/client-portal/request-section-layout.css", "/client-portal/footer.css"]);
const SHARED_ASSETS = new Set(["/FIST.webp", "/swayphics-logo.png", "/background%20branded%20wallpaper.webp", "/swayphics-motion.css", "/swayphics-motion.js"]);
function securityHeaders(headers, html = false) {
  headers.set("Strict-Transport-Security", "max-age=2592000");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (html) {
    headers.set("Cache-Control", "private, no-store, no-cache, max-age=0, must-revalidate");
    headers.set("Pragma", "no-cache");
    headers.set("Expires", "0");
  }
  return headers;
}
function response(status, body, options = {}) {
  const headers = securityHeaders(new Headers(options.headers || {}), options.html === true);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(body, { status, headers });
}
function redirectToPortal(search = "") {
  return response(302, null, { headers: { Location: "/" + search }, html: true });
}
function notFound() { return response(404, "Not found.", { html: true }); }
function resolveUpstreamPath(pathname) {
  if (pathname === "/") return { path: "/client-portal/index.html", html: true };
  if (PORTAL_ASSETS.has(pathname) || SHARED_ASSETS.has(pathname)) return { path: pathname, html: false };
  return null;
}
async function fetchOrigin(request, path, html) {
  const upstreamUrl = new URL(path, WEBSITE_ORIGIN);
  // Never forward capability tokens or payment-return parameters to GitHub Pages.
  upstreamUrl.search = "";
  const headers = new Headers(request.headers);
  for (const name of ["host", "cookie", "authorization", "referer", "origin"]) headers.delete(name);
  try {
    const upstream = await fetch(new Request(upstreamUrl, { method: request.method, headers, redirect: "manual" }));
    const responseHeaders = securityHeaders(new Headers(upstream.headers), html);
    responseHeaders.delete("Set-Cookie");
    responseHeaders.delete("Access-Control-Allow-Credentials");
    if (html) {
      responseHeaders.set("Cache-Control", "private, no-store, no-cache, max-age=0, must-revalidate");
      responseHeaders.set("Pragma", "no-cache");
      responseHeaders.set("Expires", "0");
    } else {
      responseHeaders.set("Cache-Control", "public, max-age=3600");
    }
    return new Response(request.method === "HEAD" ? null : upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: responseHeaders });
  } catch {
    return response(502, "Swayphics Client Portal is temporarily unavailable. Please try again.", { headers: { "Retry-After": "60" }, html: true });
  }
}
export default {
  async fetch(request) {
    const incoming = new URL(request.url);
    if (incoming.hostname !== CLIENT_HOST) return notFound();
    if (request.method !== "GET" && request.method !== "HEAD") return response(405, "Method not allowed.", { headers: { Allow: "GET, HEAD" }, html: true });
    if (incoming.pathname === "/client-portal" || incoming.pathname === "/client-portal/" || incoming.pathname === "/client-portal/index.html") return redirectToPortal(incoming.search);
    const target = resolveUpstreamPath(incoming.pathname);
    if (!target) return notFound();
    return fetchOrigin(request, target.path, target.html);
  },
};
