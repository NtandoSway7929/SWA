(function () {
    "use strict";

    const stagingHost = "swayphics-phase4-staging-preview-swayphics.vercel.app";
    if (window.location.hostname.toLowerCase() !== stagingHost) return;

    window.SWAYPHICS_SUPABASE_CONFIG = Object.freeze({
        url: "https://rmulofpvoxsezydqvfoq.supabase.co",
        publishableKey: ""sb_publishable_tfO7QLHInSFvhPTG1i1zHg_CnkAqIif""
    });
}());
