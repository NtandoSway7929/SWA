(function () {
    "use strict";

    // QA-only public client configuration. This file is deployed only to the
    // dedicated Phase 4 staging Vercel project and never to production.
    const stagingHosts = new Set([
        "swayphics-phase4-staging-preview-swayphics.vercel.app"
    ]);

    if (!stagingHosts.has(window.location.hostname.toLowerCase())) return;

    window.SWAYPHICS_SUPABASE_CONFIG = Object.freeze({
        url: "https://rmulofpvoxsezydqvfoq.supabase.co",
        publishableKey: "sb_publishable_tfO7QLHInSFvhPTG1i1zHg_CnkAqIif",
        anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJtdWxvZnB2b3hzZXp5ZHF2Zm9xIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMDc1ODcsImV4cCI6MjExMTc4MzU4N30.oX_EPk_k6xeUVw49G3TK_AcTR_SWt1chHIiwroGdrBw"
    });
}());
