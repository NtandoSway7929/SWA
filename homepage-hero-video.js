
/* Defer the decorative hero video; small screens keep the responsive still image. */
(() => {
    const heroVideo = document.querySelector(".hero-video");
    const heroSource = heroVideo?.querySelector("source[data-src]");

    if (!heroVideo || !heroSource) return;

    heroVideo.addEventListener("playing", () => {
        heroVideo.classList.add("is-ready");
    }, { once: true });

    heroVideo.addEventListener("error", () => {
        heroVideo.classList.remove("is-ready");
    });

    const startHeroVideo = () => {
        const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const isSmallScreen = window.matchMedia("(max-width: 700px)").matches;

        if (prefersReducedMotion || isSmallScreen) {
            return;
        }

        const loadVideo = () => {
            if (!heroSource.dataset.src) return;

            heroSource.src = heroSource.dataset.src;
            heroSource.removeAttribute("data-src");
            heroVideo.load();
        };

        if ("requestIdleCallback" in window) {
            window.requestIdleCallback(loadVideo, { timeout: 2000 });
        } else {
            window.setTimeout(loadVideo, 1200);
        }
    };

    if (document.readyState === "complete") {
        startHeroVideo();
    } else {
        window.addEventListener("load", startHeroVideo, { once: true });
    }
})();
