"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFProviderApproval = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  // Deliberately immutable in this release. Runtime input cannot enable providers.
  const PROVIDER_EXECUTION_ENABLED = false;
  const BLOCKED_STATE = "not_approved";

  function evaluateProviderReadiness() {
    if (!PROVIDER_EXECUTION_ENABLED) {
      return Object.freeze({
        ok: false,
        state: BLOCKED_STATE,
        provider_execution_enabled: false,
        reason: "External discovery processing is disabled pending explicit privacy and security approval."
      });
    }

    // This branch is intentionally unreachable until a separately reviewed change.
    return Object.freeze({
      ok: false,
      state: BLOCKED_STATE,
      provider_execution_enabled: false,
      reason: "No provider execution adapter is configured."
    });
  }

  return Object.freeze({
    PROVIDER_EXECUTION_ENABLED,
    evaluateProviderReadiness
  });
});
