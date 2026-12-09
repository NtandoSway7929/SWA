(function () {
    "use strict";

    const allowedHosts = new Set([
        "swayphics-phase4-staging-preview-swayphics.vercel.app",
        "swayphics-phase4-staging-preview-git-feat-bof-708d52-swayphics.vercel.app"
    ]);

    if (!allowedHosts.has(window.location.hostname.toLowerCase())) return;

    window.SWAYPHICS_SUPABASE_CONFIG = Object.freeze({
        url: "https://rmulofpvoxsezydqvfoq.supabase.co",
        publishableKey: "sb_publishable_tfO7QLHInSFvhPTG1i1zHg_CnkAqIif"
    });
}());
