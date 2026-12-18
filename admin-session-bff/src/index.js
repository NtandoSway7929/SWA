import { handleRequest } from "./handler.mjs";

export { AdminSessionState } from "./session-store.js";

export default {
  async fetch(request, env) {
    try {
      return await handleRequest(request, env);
    } catch {
      return new Response(JSON.stringify({ error: "internal_error" }), {
        status: 500,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
          "referrer-policy": "no-referrer",
        },
      });
    }
  },
};
