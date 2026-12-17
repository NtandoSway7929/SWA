const BOOKING_HOST = "booking.swayphics.co.za";
const WEBSITE_ORIGIN = "https://swayphics.co.za";

function resolveWebsitePath(pathname) {
  if (pathname === "/") return "/book/";
  if (pathname === "/booking.js") return "/book/booking.js";
  if (pathname === "/manage" || pathname === "/manage/") return "/book/manage/";
  if (pathname === "/manage.js") return "/book/manage/manage.js";
  return pathname;
}

async function proxyBookingRequest(request) {
  const incomingUrl = new URL(request.url);

  if (incomingUrl.hostname !== BOOKING_HOST) {
    return new Response("Not found.", { status: 404 });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const upstreamUrl = new URL(WEBSITE_ORIGIN);
  upstreamUrl.pathname = resolveWebsitePath(incomingUrl.pathname);
  const isManagementPage = incomingUrl.pathname === "/manage" ||
    incomingUrl.pathname === "/manage/";
  upstreamUrl.search = isManagementPage ? "" : incomingUrl.search;

  const headers = new Headers(request.headers);
  headers.delete("host");

  try {
    const response = await fetch(upstreamUrl.toString(), {
      method: request.method,
      headers,
      redirect: "follow",
    });

    if (isManagementPage) {
      const responseHeaders = new Headers(response.headers);
      responseHeaders.set("Cache-Control", "no-store, max-age=0");
      responseHeaders.set("Referrer-Policy", "no-referrer");
      responseHeaders.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    }

    return response;
  } catch {
    return new Response("Booking is temporarily unavailable. Please try again shortly.", {
      status: 502,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "Retry-After": "60",
      },
    });
  }
}

export default {
  fetch: proxyBookingRequest,
};
