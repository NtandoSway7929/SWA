// Supabase Edge Function entrypoint. Keep Deno.serve unconditional so the
// Edge Runtime registers the handler when loading this module.
import { createHandler } from "./handler.ts";

Deno.serve(createHandler({
  env: (name) => Deno.env.get(name) ?? "",
  fetcher: fetch,
}));
