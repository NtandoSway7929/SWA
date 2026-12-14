import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.jsonc"
      },
      remoteBindings: false,
      miniflare: {
        bindings: {
          APP_ORIGIN: "https://admin.example.test",
          SUPABASE_URL: "https://project.example.supabase.co",
          SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only"
        }
      }
    })
  ],
  test: {
    setupFiles: ["./tests/runtime.setup.mjs"],
    include: ["tests/**/*.runtime.spec.mjs"],
    testTimeout: 15000,
    hookTimeout: 15000,
    fileParallelism: false
  }
});
