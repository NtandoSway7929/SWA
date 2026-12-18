import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.toml"
      },
      miniflare: {
        bindings: {
          // Synthetic test-only project configuration. It deliberately differs
          // from the production Supabase project configured in wrangler.toml.
          ADMIN_ORIGIN: "https://admin.swayphics.co.za",
          BFF_ENVIRONMENT: "test",
          SUPABASE_URL: "https://bof-runtime-test.supabase.co",
          SUPABASE_PUBLISHABLE_KEY: "sb_publishable_runtime_test_key_0001",
          // Synthetic keys; test-only and never used by a deployed Worker.
          SESSION_ENCRYPTION_KEYRING: "{\"activeKeyId\":\"runtime-test-v1\",\"keys\":{\"runtime-test-v1\":\"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\"}}",
          LOGIN_RATE_LIMIT_HMAC_KEY: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE="
        }
      }
    })
  ],
  test: {
    include: ["test/**/*.test.mjs"],
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false
  }
});
