import { handleAdminBffRequest } from "./admin-session-router.mjs";
export { AdminSessionDO } from "./admin-session-do.mjs";

const ADMIN_HOST = "admin.swayphics.co.za";
const WEBSITE_ORIGIN = "https://swayphics.co.za";
const SENTRY_TUNNEL_PATH = "/18gn2xp";

const PUBLIC_ASSETS = new Set([
  "/FIST.webp",
  "/swayphics-logo.png",
  "/background%20branded%20wallpaper.webp",
  "/swayphics-motion.css",
  "/swayphics-motion.js",
]);

function redirect(path, search = "") {
  return new Response(null, {
    status: 302,
    headers: {
      "Location": path + search,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}

function isAdminPage(pathname) {
  return pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/admin-dashboard" ||
    pathname.startsWith("/admin-dashboard/");
}

function isPublicAsset(pathname) {
  return PUBLIC_ASSETS.has(pathname);
}

function notFound() {
  return new Response("Not found.", {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function proxyRequest(request, upstreamUrl, { noStore = false } = {}) {
  const outgoing = new Request(upstreamUrl, request);
  const headers = new Headers(outgoing.headers);

  // Static admin pages are served from the public site origin. Never forward
  // session cookies or browser Authorization headers to that origin.
  headers.delete("host");
  headers.delete("cookie");
  headers.delete("authorization");

  const upstreamRequest = new Request(outgoing, {
    headers,
    redirect: "manual",
  });

  try {
    const upstreamResponse = await fetch(upstreamRequest);
    const responseHeaders = new Headers(upstreamResponse.headers);
    responseHeaders.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    responseHeaders.set("Referrer-Policy", "no-referrer");

    const contentType = responseHeaders.get("Content-Type") || "";
    if (noStore || /text\/html/i.test(contentType)) {
      responseHeaders.set("Cache-Control", "no-store, max-age=0");
    }

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  } catch {
    return new Response("Swayphics Admin is temporarily unavailable. Please try again.", {
      status: 502,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": "60",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    });
  }
}

export default {
  async fetch(request, env = {}) {
    const incomingUrl = new URL(request.url);
    const localDevelopmentOrigin = env.ADMIN_ORIGIN &&
      incomingUrl.origin === env.ADMIN_ORIGIN &&
      (incomingUrl.hostname === "localhost" || incomingUrl.hostname === "127.0.0.1");

    if (incomingUrl.hostname !== ADMIN_HOST && !localDevelopmentOrigin) {
      return notFound();
    }

    const pathname = incomingUrl.pathname;

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return handleAdminBffRequest(request, env);
    }

    if (pathname === "/") {
      return redirect("/admin/", incomingUrl.search);
    }

    if (pathname === "/admin" || pathname === "/admin-dashboard") {
      return redirect(pathname + "/", incomingUrl.search);
    }

    if (pathname === SENTRY_TUNNEL_PATH) {
      if (request.method !== "POST" && request.method !== "OPTIONS") {
        return new Response("Method not allowed.", {
          status: 405,
          headers: { "Allow": "POST, OPTIONS", "Cache-Control": "no-store" },
        });
      }

      const sentryUrl = new URL(WEBSITE_ORIGIN);
      sentryUrl.pathname = SENTRY_TUNNEL_PATH;
      sentryUrl.search = incomingUrl.search;
      return proxyRequest(request, sentryUrl.toString(), { noStore: true });
    }

    if (!isAdminPage(pathname) && !isPublicAsset(pathname)) {
      return notFound();
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed.", {
        status: 405,
        headers: { "Allow": "GET, HEAD", "Cache-Control": "no-store" },
      });
    }

    const upstreamUrl = new URL(WEBSITE_ORIGIN);
    upstreamUrl.pathname = pathname;
    upstreamUrl.search = incomingUrl.search;

    return proxyRequest(request, upstreamUrl.toString(), {
      noStore: isAdminPage(pathname),
    });
  },
};
