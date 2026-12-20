
/* =========================================================
   SWAYPHICS - CONTACT FORM / SUPABASE
   ========================================================= */

const projectForm =
    document.querySelector(".project-form");

 const formStatus =
    document.getElementById("form-status");

  /* =========================================================
   SUPABASE - PUBLIC CLIENT
   ========================================================= */

const SUPABASE_URL =
    "https://sqifhribgsqfaxgtobsa.supabase.co";

const SUPABASE_PUBLISHABLE_KEY =
    "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";

/* =========================================================
   PUBLIC SITE ANNOUNCEMENTS
   ========================================================= */

function renderPublicAnnouncements() {
    const slots = {
        "top-bar": document.getElementById("site-announcement-top"),
        hero: document.getElementById("site-announcement-hero"),
        bottom: document.getElementById("site-announcement-bottom")
    };

    Object.keys(slots).forEach(function (placement) {
        const slot = slots[placement];
        if (slot) {
            slot.replaceChildren();
            slot.hidden = true;
        }
    });

    return slots;
}

function appendAnnouncement(slot, announcement) {
    if (!slot) return;

    const card = document.createElement("article");
    card.className = "site-announcement";

    const icon = document.createElement("span");
    icon.className = "site-announcement-icon";
    icon.setAttribute("aria-hidden", "true");

    const copy = document.createElement("div");
    copy.className = "site-announcement-copy";

    const title = document.createElement("h2");
    title.className = "site-announcement-title";
    title.textContent = announcement.title || "Swayphics announcement";

    copy.appendChild(title);

    if (announcement.message) {
        const message = document.createElement("p");
        message.className = "site-announcement-message";
        message.textContent = announcement.message;
        copy.appendChild(message);
    }

    card.appendChild(icon);
    card.appendChild(copy);
    slot.appendChild(card);
    slot.hidden = false;

    window.setTimeout(function () {
        card.classList.add("is-dismissing");
        card.setAttribute("aria-hidden", "true");

        window.setTimeout(function () {
            card.remove();

            if (!slot.querySelector(".site-announcement")) {
                slot.hidden = true;
            }
        }, 450);
    }, 8000);
}

async function loadPublicAnnouncements() {
    const slots = renderPublicAnnouncements();

    try {
        const response = await fetch(
            SUPABASE_URL +
            "/rest/v1/site_announcements?select=id,title,message,placement,created_at&published=eq.true&order=created_at.desc",
            {
                method: "GET",
                headers: {
                    "apikey": SUPABASE_PUBLISHABLE_KEY,
                    "Authorization": "Bearer " + SUPABASE_PUBLISHABLE_KEY
                }
            }
        );

        if (!response.ok) {
            throw new Error("Published announcements request failed.");
        }

        const announcements = await response.json();

        if (!Array.isArray(announcements)) {
            return;
        }

        announcements.forEach(function (announcement) {
            const placement =
                slots[announcement.placement || "top-bar"]
                    ? (announcement.placement || "top-bar")
                    : "top-bar";

            appendAnnouncement(
                slots[placement],
                announcement
            );
        });
    } catch (error) {
        console.warn(
            "Public announcements could not be loaded.",
            error
        );
    }
}

loadPublicAnnouncements();

        /* =========================================================
   TESTIMONIALS
   ========================================================= */

function escapeTestimonialsHTML(value) {
    return String(value ?? "").replace(
        /[&<>"']/g,
        (character) => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[character]
    );
}

function getSafeTestimonialImageURL(value) {
    if (typeof value !== "string" || !value.trim()) {
        return "";
    }

    try {
        const url = new URL(value.trim(), window.location.origin);

        if (url.protocol !== "https:" && url.origin !== window.location.origin) {
            return "";
        }

        return url.href;
    } catch {
        return "";
    }
}

function getTestimonialInitials(name) {
    const parts = String(name || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (!parts.length) {
        return "SC";
    }

    return parts
        .slice(0, 2)
        .map((part) => Array.from(part)[0] || "")
        .join("")
        .toUpperCase();
}

async function loadTestimonials() {
    const testimonialSection = document.querySelector("#testimonials");
    const testimonialGrid = document.querySelector(".testimonial-grid");

    if (!testimonialSection || !testimonialGrid) {
        return;
    }

    try {
        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/testimonials?select=id,name,business,role,quote,rating,image_url&approved=eq.true&publication_consent=eq.true&order=created_at.desc`,
            {
                method: "GET",
                headers: {
                    "apikey": SUPABASE_PUBLISHABLE_KEY,
                    "Authorization": `Bearer ${SUPABASE_PUBLISHABLE_KEY}`
                }
            }
        );

        if (!response.ok) {
            const errorText = await response.text();
            console.error("Testimonials request failed:", errorText);
            testimonialSection.hidden = false;
            return;
        }

        const testimonials = await response.json();

        if (!Array.isArray(testimonials) || testimonials.length === 0) {
            testimonialSection.hidden = false;
            testimonialGrid.innerHTML = `
                <article class="testimonials-empty">
                    <div class="testimonials-empty-content">
                        <span class="testimonials-empty-label">THE WALL IS JUST GETTING STARTED</span>
                        <h3>The next story<br>could be yours.</h3>
                        <p>
                            We would rather show what working with Swayphics feels like
                            through real client experiences than fill this space with
                            generic praise. If we have worked together, tell us what
                            stood out.
                        </p>
                    </div>
                    <a class="testimonials-empty-action" href="testimonial/">
                        Share your experience
                    </a>
                </article>
            `;
            return;
        }

        testimonialSection.hidden = false;
        testimonialGrid.classList.toggle(
            "testimonial-grid--single",
            testimonials.length === 1
        );

        testimonialGrid.innerHTML = testimonials.map((testimonial) => {
            const name = String(testimonial.name || "Client").trim();
            const business = String(testimonial.business || "").trim();
            const role = String(testimonial.role || "").trim();
            const identity = [role, business].filter(Boolean).join(" · ") || "Swayphics client";
            const quote = escapeTestimonialsHTML(testimonial.quote || "");
            const imageURL = getSafeTestimonialImageURL(testimonial.image_url);
            const initials = getTestimonialInitials(name);
            const rating = Number(testimonial.rating || 0);
            const ratingText = rating + "/5";
            const ratingIsValid = Number.isInteger(rating) && rating >= 1 && rating <= 5;
            const accessibleRating = `aria-label="${rating} out of 5 rating"`;

            const ratingMarkup = ratingIsValid
                ? `
                    <div class="testimonial-rating" role="img" ${accessibleRating}>
                        <span class="testimonial-rating-stars" aria-hidden="true">
                            ${Array.from({ length: 5 }, (_, index) => (
                                `<span class="testimonial-rating-star ${index < rating ? "is-filled" : "is-empty"}"></span>`
                            )).join("")}
                        </span>
                        <span class="testimonial-rating-value">${ratingText}</span>
                    </div>
                `
                : "";

            const avatarMarkup = imageURL
                ? `
                    <img
                        class="testimonial-avatar-image"
                        data-testimonial-avatar
                        src="${escapeTestimonialsHTML(imageURL)}"
                        alt=""
                        loading="lazy"
                        decoding="async"
                    >
                    <span class="testimonial-avatar-fallback" hidden aria-hidden="true">${escapeTestimonialsHTML(initials)}</span>
                `
                : `
                    <span class="testimonial-avatar-fallback" aria-hidden="true">${escapeTestimonialsHTML(initials)}</span>
                `;

            return `
                <article class="testimonial-card">
                    <div class="testimonial-profile">
                        <div class="testimonial-avatar">
                            ${avatarMarkup}
                        </div>
                        <div class="testimonial-author-details">
                            <h3 class="testimonial-author-name">${escapeTestimonialsHTML(name)}</h3>
                            <span class="testimonial-author-identity">${escapeTestimonialsHTML(identity)}</span>
                        </div>
                    </div>

                    <div class="testimonial-content">
                        <span class="testimonial-content-kicker">CLIENT EXPERIENCE</span>
                        ${ratingMarkup}
                        <blockquote class="testimonial-quote">“${quote}”</blockquote>
                    </div>
                </article>
            `;
        }).join("");

        testimonialGrid.querySelectorAll("[data-testimonial-avatar]").forEach((image) => {
            image.addEventListener("error", () => {
                image.hidden = true;
                const fallback = image.parentElement?.querySelector(".testimonial-avatar-fallback");
                if (fallback) {
                    fallback.hidden = false;
                }
            }, { once: true });
        });
    } catch (error) {
        console.error("Unable to load testimonials:", error);
        testimonialSection.hidden = false;
    }
}

/* =========================================================
   SWAYPHICS - CSS PORTFOLIO CAROUSEL DATA LOADER
   ========================================================= */

const portfolioCarouselState = {
    projects: []
};


/* =========================================================
   SAFELY ESCAPE PROJECT DATA
   ========================================================= */

function escapePortfolioHTML(value) {

    if (
        value === null ||
        value === undefined
    ) {
        return "";
    }

    return String(value).replace(
        /[&<>"']/g,
        (character) => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[character]
    );
}


/* =========================================================
   SAFE PROJECT URL
   ========================================================= */

function getSafePortfolioURL(value) {

    if (!value) {
        return "";
    }

    try {

        const url =
            new URL(
                String(value),
                window.location.origin
            );

        if (
            url.protocol !== "https:" &&
            url.protocol !== "http:"
        ) {
            return "";
        }

        return url.href;

    } catch (error) {

        return "";

    }
}

/* Render a visible, recoverable state when the portfolio cannot be loaded. */
function renderSelectedWorkError(carousel) {

    portfolioCarouselState.projects = [];

    carousel.classList.remove(
        "portfolio-fallback",
        "single",
        "double",
        "triple"
    );

    carousel.style.removeProperty("--n");

    carousel.innerHTML = `
        <div
            class="portfolio-empty portfolio-empty--error"
            style="grid-area: 1 / 1;"
            aria-live="polite"
            aria-atomic="true"
        >
            <div class="portfolio-empty-accent" aria-hidden="true"></div>

            <div class="portfolio-empty-content">
                <span class="portfolio-empty-label">
                    TEMPORARILY UNAVAILABLE
                </span>

                <h3>
                    Our selected work couldn't load just now.
                </h3>

                <p>
                    The portfolio preview is temporarily unavailable.
                    Please try again in a moment.
                </p>

                <button
                    class="portfolio-empty-retry"
                    type="button"
                    data-portfolio-retry
                >
                    Try again
                </button>
            </div>
        </div>
    `;

    const retryButton = carousel.querySelector("[data-portfolio-retry]");

    if (retryButton) {
        retryButton.addEventListener("click", () => {
            retryButton.disabled = true;
            retryButton.textContent = "Retrying...";
            loadSelectedWorkPortfolio();
        }, { once: true });
    }
}


/* =========================================================
   PORTFOLIO MEDIA HELPERS
   ========================================================= */

function isVideoPortfolioMedia(url) {

    return /.(mp4|webm|mov|m4v)(?:[?#].*)?$/i.test(
        String(url || "")
    );

}


/* =========================================================
   LOAD SELECTED WORK
   ========================================================= */

async function loadSelectedWorkPortfolio() {

    const carousel =
        document.querySelector(
            "#selected-work-carousel"
        );

    if (!carousel) {
        return;
    }

    const SUPABASE_URL =
        "https://sqifhribgsqfaxgtobsa.supabase.co";

    const SUPABASE_ANON_KEY =
        "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";

    try {

        const response =
            await fetch(
                `${SUPABASE_URL}/rest/v1/portfolio_projects?select=id,title,category,description,image_url,project_url,year&published=eq.true&order=created_at.desc`,
                {
                    method:
                        "GET",

                    headers: {
                        "apikey":
                            SUPABASE_ANON_KEY,

                        "Authorization":
                            `Bearer ${SUPABASE_ANON_KEY}`
                    }
                }
            );

        if (!response.ok) {

            console.error(
                "Portfolio request failed:",
                response.status
            );

            renderSelectedWorkError(carousel);
            setupContactFormBackgroundVideo();
            return;
        }

        const projects =
            await response.json();

        if (!Array.isArray(projects)) {
            throw new TypeError("Portfolio response was not an array.");
        }

        portfolioCarouselState.projects = projects;

        const count =
            portfolioCarouselState.projects.length;

        if (count === 0) {

            carousel.classList.remove(
                "portfolio-fallback",
                "single",
                "double",
                "triple"
            );

            carousel.style.removeProperty(
                "--n"
            );

            carousel.innerHTML = `
                <div
                    class="portfolio-empty"
                    style="grid-area: 1 / 1;"
                >
                    <div class="portfolio-empty-accent"></div>

                    <div class="portfolio-empty-content">

                        <span class="portfolio-empty-label">
                            THE WORK IS GROWING
                        </span>

                        <h3>
                            Something worth seeing is coming.
                        </h3>

                        <p>
                            We're building a collection of work
                            that reflects what Swayphics does best,
                            turning ideas into distinctive brands,
                            digital experiences and meaningful
                            visual identities.
                        </p>

                    </div>
                </div>
            `;

            setupContactFormBackgroundVideo();

            return;
        }


        /*
         * 1-3 real projects:
         * Keep the actual project media readable instead of
         * forcing too few cards into the inward cylinder.
         */
        if (count < 4) {

            const fallbackMode =
                count === 1
                    ? "single"
                    : count === 2
                        ? "double"
                        : "triple";

            carousel.classList.remove(
                "portfolio-fallback",
                "single",
                "double",
                "triple"
            );

            carousel.classList.add(
                "portfolio-fallback",
                fallbackMode
            );

            carousel.style.removeProperty(
                "--n"
            );

            carousel.innerHTML =
                portfolioCarouselState.projects
                    .map(
                        (project, index) => {

                            return buildSelectedWorkCard(
                                project,
                                index
                            );

                        }
                    )
                    .join("");

            bindSelectedWorkCards();

            setupContactFormBackgroundVideo();

            return;
        }


        /*
         * 4+ real projects:
         *
         * .scene
         *   .a3d
         *      .card
         *      .card
         *      ...
         *
         * JavaScript supplies only --n and --i.
         * The Gemini 3D geometry is entirely in CSS.
         */
        carousel.classList.remove(
            "portfolio-fallback",
            "single",
            "double",
            "triple"
        );

        carousel.style.setProperty(
            "--n",
            String(count)
        );

        carousel.innerHTML =
            portfolioCarouselState.projects
                .map(
                    (project, index) => {

                        return buildSelectedWorkCard(
                            project,
                            index
                        );

                    }
                )
                .join("");

        bindSelectedWorkCards();

        startSelectedWork3DRotation();

        setupContactFormBackgroundVideo();

    } catch (error) {

        console.error(
            "Portfolio loading error:",
            error
        );

        renderSelectedWorkError(carousel);
        setupContactFormBackgroundVideo();
    }

}


/* =========================================================
   BUILD GEMINI-COMPATIBLE PORTFOLIO CARD
   ========================================================= */

function buildSelectedWorkCard(project, index) {

    const title =
        escapePortfolioHTML(
            project.title ||
            "Swayphics project"
        );

    const mediaURL =
        escapePortfolioHTML(
            getSafePortfolioURL(
                project.image_url
            )
        );

    if (
        isVideoPortfolioMedia(
            project.image_url
        )
    ) {

        return `
            <video
                class="card"
                data-src="${mediaURL}"
                style="--i: ${index};"
                muted
                playsinline
                webkit-playsinline
                loop
                preload="none"
                tabindex="0"
                aria-label="${title}"
            ></video>
        `;
    }

    return `
        <img
            class="card"
            src="${mediaURL}"
            alt="${title}"
            style="--i: ${index};"
            loading="lazy"
            decoding="async"
            fetchpriority="low"
            tabindex="0"
        >
    `;
}


/* =========================================================
   SELECTED WORK CARD BINDINGS
   ========================================================= */

function bindSelectedWorkCards() {

    const carousel =
        document.querySelector(
            "#selected-work-carousel"
        );

    if (!carousel) {
        return;
    }

    const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
    );

    const loadVideoSource = (card) => {
        if (card.dataset.sourceLoaded === "true") {
            return;
        }

        const source = card.dataset.src;

        if (!source) {
            return;
        }

        card.preload = reducedMotion.matches
            ? "metadata"
            : "none";

        card.src = source;
        card.dataset.sourceLoaded = "true";
        card.removeAttribute("data-src");
        card.load();
    };

    const playVisibleVideo = (card) => {
        if (
            reducedMotion.matches ||
            card.dataset.inViewport !== "true"
        ) {
            return;
        }

        loadVideoSource(card);

        const playPromise = card.play();

        if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch(() => {});
        }
    };

    const videoObserver =
        "IntersectionObserver" in window
            ? new IntersectionObserver(
                (entries) => {
                    entries.forEach((entry) => {
                        const card = entry.target;

                        card.dataset.inViewport =
                            entry.isIntersecting
                                ? "true"
                                : "false";

                        if (entry.isIntersecting) {
                            loadVideoSource(card);

                            if (reducedMotion.matches) {
                                card.pause();
                            } else {
                                playVisibleVideo(card);
                            }
                        } else {
                            card.pause();
                        }
                    });
                },
                {
                    root: null,
                    rootMargin: "0px 0px 160px 0px",
                    threshold: 0.2
                }
            )
            : null;

    carousel
        .querySelectorAll(
            ".card"
        )
        .forEach(
            (card, index) => {

                const project =
                    portfolioCarouselState
                        .projects[index];

                if (!project) {
                    return;
                }

                const openCard =
                    () => {

                        openPortfolioLightbox(
                            project,
                            card
                        );

                    };

                card.addEventListener(
                    "click",
                    openCard
                );

                card.addEventListener(
                    "keydown",
                    (event) => {

                        if (
                            event.key === "Enter" ||
                            event.key === " "
                        ) {

                            event.preventDefault();

                            openCard();
                        }

                    }
                );

                if (
                    card.tagName ===
                    "VIDEO"
                ) {

                    card.muted = true;
                    card.defaultMuted = true;
                    card.volume = 0;
                    card.autoplay = false;
                    card.playsInline = true;
                    card.preload = "none";

                    if (videoObserver) {
                        videoObserver.observe(card);
                    } else {
                        loadVideoSource(card);
                        card.dataset.inViewport = "true";
                        playVisibleVideo(card);
                    }

                    const handleMotionPreferenceChange = () => {
                        if (reducedMotion.matches) {
                            card.pause();
                        } else {
                            playVisibleVideo(card);
                        }
                    };

                    if (typeof reducedMotion.addEventListener === "function") {
                        reducedMotion.addEventListener(
                            "change",
                            handleMotionPreferenceChange
                        );
                    } else if (typeof reducedMotion.addListener === "function") {
                        reducedMotion.addListener(
                            handleMotionPreferenceChange
                        );
                    }
                }

            }
        );
}



/* =========================================================
   SELECTED WORK 3D ROTATION ENGINE
   ========================================================= */

function startSelectedWork3DRotation() {

    const carousel =
        document.querySelector(
            "#selected-work-carousel"
        );

    if (!carousel) {
        return;
    }

    if (carousel.dataset.rotationStarted === "true") {
        return;
    }

    carousel.dataset.rotationStarted =
        "true";

    const reduceMotion =
        window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        );

    let angle =
        0;

    let lastTime =
        performance.now();

    const normalDuration =
        32000;

    const reducedDuration =
        120000;

    function rotate(now) {

        const elapsed =
            now - lastTime;

        lastTime =
            now;

        const duration =
            reduceMotion.matches
                ? reducedDuration
                : normalDuration;

        angle =
            (
                angle +
                elapsed * 360 / duration
            ) % 360;

        carousel.style.transform =
            `rotateY(${angle}deg)`;

        window.requestAnimationFrame(
            rotate
        );
    }

    window.requestAnimationFrame(
        rotate
    );

    reduceMotion.addEventListener(
        "change",
        () => {
            lastTime =
                performance.now();
        }
    );
}



/* =========================================================
   CONTACT FORM BACKGROUND VIDEO
   ========================================================= */

const CONTACT_SECTION_VIDEO_URL =
    "contact-section-video.mp4";

const CONTACT_SECTION_VIDEO_MOBILE_URL =
    "contact-section-video-mobile.mp4";

function setupContactFormBackgroundVideo() {

    const video =
        document.querySelector(
            "#contact-section-background-video"
        );

    const section =
        document.querySelector(
            "#contact"
        );

    if (
        !video ||
        !section ||
        video.dataset.lazyVideoReady === "true"
    ) {
        return;
    }

    const desktopURL =
        getSafePortfolioURL(
            CONTACT_SECTION_VIDEO_URL
        );

    const mobileURL =
        getSafePortfolioURL(
            CONTACT_SECTION_VIDEO_MOBILE_URL
        );

    if (!desktopURL) {
        return;
    }

    video.dataset.lazyVideoReady = "true";

    const mobileMediaQuery =
        window.matchMedia(
            "(max-width: 700px)"
        );

    const reducedMotion =
        window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        );

    let usingMobileVideo = false;
    let isNearViewport = false;

    function getPreferredVideoURL() {
        const shouldUseMobile =
            mobileMediaQuery.matches &&
            Boolean(mobileURL);

        usingMobileVideo = shouldUseMobile;

        return shouldUseMobile
            ? mobileURL
            : desktopURL;
    }

    function applyVideoSource() {
        const preferredURL = getPreferredVideoURL();

        if (
            !preferredURL ||
            video.dataset.sourceUrl === preferredURL
        ) {
            return false;
        }

        video.pause();
        video.src = preferredURL;
        video.dataset.sourceUrl = preferredURL;
        video.load();

        return true;
    }

    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.autoplay = false;
    video.loop = true;
    video.preload = "none";

    const playVideo = () => {
        if (
            !isNearViewport ||
            reducedMotion.matches ||
            document.visibilityState !== "visible"
        ) {
            return;
        }

        applyVideoSource();

        const playPromise = video.play();

        if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch(() => {});
        }
    };

    const pauseVideo = () => {
        if (!video.paused) {
            video.pause();
        }
    };

    video.onerror = () => {
        if (
            usingMobileVideo &&
            video.dataset.sourceUrl !== desktopURL
        ) {
            usingMobileVideo = false;
            video.src = desktopURL;
            video.dataset.sourceUrl = desktopURL;
            video.load();

            if (isNearViewport && !reducedMotion.matches) {
                playVideo();
            }
        }
    };

    const handleVideoSourceChange = () => {
        if (!isNearViewport) {
            return;
        }

        const previousTime = video.currentTime || 0;
        const sourceChanged = applyVideoSource();

        if (!sourceChanged) {
            return;
        }

        const resumePlayback = () => {
            if (
                previousTime > 0 &&
                Number.isFinite(video.duration) &&
                video.duration > 0
            ) {
                video.currentTime = Math.min(
                    previousTime,
                    Math.max(0, video.duration - 0.1)
                );
            }

            playVideo();
        };

        video.addEventListener(
            "loadedmetadata",
            resumePlayback,
            { once: true }
        );
    };

    if (typeof mobileMediaQuery.addEventListener === "function") {
        mobileMediaQuery.addEventListener(
            "change",
            handleVideoSourceChange
        );
    } else if (typeof mobileMediaQuery.addListener === "function") {
        mobileMediaQuery.addListener(
            handleVideoSourceChange
        );
    }

    const handleReducedMotionChange = () => {
        if (reducedMotion.matches) {
            pauseVideo();
        } else if (isNearViewport) {
            playVideo();
        }
    };

    if (typeof reducedMotion.addEventListener === "function") {
        reducedMotion.addEventListener(
            "change",
            handleReducedMotionChange
        );
    } else if (typeof reducedMotion.addListener === "function") {
        reducedMotion.addListener(
            handleReducedMotionChange
        );
    }

    const updateViewportState = (isIntersecting) => {
        isNearViewport = isIntersecting;

        if (isNearViewport) {
            playVideo();
        } else {
            pauseVideo();
        }
    };

    if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(
            (entries) => {
                const entry = entries[0];
                updateViewportState(
                    Boolean(entry && entry.isIntersecting)
                );
            },
            {
                root: null,
                rootMargin: "180px 0px",
                threshold: 0.01
            }
        );

        observer.observe(section);
    } else {
        const checkViewport = () => {
            const rect = section.getBoundingClientRect();
            updateViewportState(
                rect.top < window.innerHeight + 180 &&
                rect.bottom > -180
            );
        };

        window.addEventListener("scroll", checkViewport, { passive: true });
        window.addEventListener("resize", checkViewport);
        checkViewport();
    }

    document.addEventListener(
        "visibilitychange",
        () => {
            if (
                document.visibilityState === "visible" &&
                isNearViewport
            ) {
                playVideo();
            } else {
                pauseVideo();
            }
        }
    );
}


/* Load testimonials */

loadTestimonials();
loadSelectedWorkPortfolio();  


        /* =========================================================
   SWAYPHICS PORTFOLIO LIGHTBOX
   ========================================================= */

const portfolioLightbox =
    document.querySelector("#portfolio-lightbox");

const portfolioLightboxImage =
    document.querySelector("#portfolio-lightbox-image");

const portfolioLightboxVideo =
    document.querySelector("#portfolio-lightbox-video");

const portfolioLightboxTitle =
    document.querySelector("#portfolio-lightbox-title");

const portfolioLightboxCategory =
    document.querySelector("#portfolio-lightbox-category");

const portfolioLightboxDescription =
    document.querySelector("#portfolio-lightbox-description");

const portfolioLightboxYear =
    document.querySelector("#portfolio-lightbox-year");

const portfolioLightboxClose =
    document.querySelector("#portfolio-lightbox-close");


let activeLightboxCard = null;

function openPortfolioLightbox(project, cardElement = null) {
    if (
        !portfolioLightbox ||
        !portfolioLightboxImage ||
        !portfolioLightboxVideo
    ) {
        return;
    }

    activeLightboxCard = cardElement;

    const mediaURL =
        getSafePortfolioURL(project.image_url);

    const isVideo =
        isVideoPortfolioMedia(mediaURL);

    portfolioLightboxImage.hidden =
        isVideo;

    portfolioLightboxVideo.hidden =
        !isVideo;

    if (isVideo || !mediaURL) {
        portfolioLightboxImage.removeAttribute("src");
    } else {
        portfolioLightboxImage.src = mediaURL;
    }

    portfolioLightboxImage.alt =
        project.title || "Swayphics project";

    portfolioLightboxVideo.pause();
    portfolioLightboxVideo.removeAttribute("src");

    if (isVideo) {
        portfolioLightboxVideo.src =
            mediaURL;

        portfolioLightboxVideo.muted =
            true;

        portfolioLightboxVideo.playsInline =
            true;

        portfolioLightboxVideo.loop =
            true;

        portfolioLightboxVideo.currentTime =
            0;
    }

    if (portfolioLightboxTitle) {
        portfolioLightboxTitle.textContent = project.title || "";
    }

    if (portfolioLightboxCategory) {
        portfolioLightboxCategory.textContent = project.category || "";
    }

    if (portfolioLightboxDescription) {
        const description = String(project.description || "").trim();
        portfolioLightboxDescription.textContent = description;
        portfolioLightboxDescription.hidden = !description;
    }

    if (portfolioLightboxYear) {
        const year = project.year ? String(project.year) : "";
        portfolioLightboxYear.textContent = year;
        portfolioLightboxYear.hidden = !year;
    }

    portfolioLightbox.classList.add("is-open");
    portfolioLightbox.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";

    if (isVideo) {
        const playPromise =
            portfolioLightboxVideo.play();

        if (
            playPromise &&
            typeof playPromise.catch === "function"
        ) {
            playPromise.catch(() => {});
        }
    }

    // Transfer focus safely to the close button
    setTimeout(() => {
        if (portfolioLightboxClose) {
            portfolioLightboxClose.focus();
        }
    }, 100);
}

function closePortfolioLightbox() {
    if (!portfolioLightbox) {
        return;
    }

    portfolioLightbox.classList.remove("is-open");
    portfolioLightbox.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";

    setTimeout(() => {
        if (portfolioLightboxImage) {
            portfolioLightboxImage.removeAttribute("src");
        }

        if (portfolioLightboxVideo) {
            portfolioLightboxVideo.pause();
            portfolioLightboxVideo.removeAttribute("src");
            portfolioLightboxVideo.load();
            portfolioLightboxVideo.hidden = true;
        }

        if (portfolioLightboxImage) {
            portfolioLightboxImage.hidden = false;
        }
        
        // Return focus directly to the card
        if (activeLightboxCard) {
            activeLightboxCard.focus();
            activeLightboxCard = null;
        }
    }, 350);
}

/* =========================================================
   CARD CLICK
   ========================================================= */

const portfolioGrid =
    document.querySelector(
        ".portfolio-grid"
    );


if (portfolioGrid) {

    portfolioGrid.addEventListener(
        "click",
        (event) => {

            const card =
                event.target.closest(
                    ".portfolio-card"
                );


            if (!card) return;


openPortfolioLightbox({
    image_url:
        card.dataset.imageUrl,
    title:
        card.dataset.title,
    category:
        card.dataset.category
           });
        }

    );

}


/* =========================================================
   CLOSE BUTTON
   ========================================================= */

if (portfolioLightboxClose) {

    portfolioLightboxClose.addEventListener(
        "click",
        closePortfolioLightbox
    );
}


/* =========================================================
   CLICK OUTSIDE
   ========================================================= */

if (portfolioLightbox) {

    portfolioLightbox.addEventListener(
        "click",
        (event) => {

            if (
                event.target ===
                portfolioLightbox
            ) {

                closePortfolioLightbox();
            }

        }
    );
}


/* =========================================================
   ESCAPE KEY
   ========================================================= */

document.addEventListener(
    "keydown",
    (event) => {

        if (
            event.key === "Escape" &&
            portfolioLightbox?.classList.contains(
                "is-open"
            )
        ) {

            closePortfolioLightbox();
        }

    }
);

        
if (projectForm) {

    projectForm.addEventListener(
    "submit",
    async (event) => {

        event.preventDefault();


        /* -------------------------------------------------
           Get form fields
           ------------------------------------------------- */

        const name =
            document.querySelector("#name");

        const email =
            document.querySelector("#email");

        const service =
            document.querySelector("#service");

        const message =
            document.querySelector("#message");

        const consent =
            document.querySelector("#form-consent");

        const website =
            document.querySelector("#website");

        const formStatus =
            document.querySelector("#form-status");


        /* -------------------------------------------------
           Clear previous validation states
           ------------------------------------------------- */

        [
            name,
            email,
            service,
            message
        ].forEach((field) => {

            field.removeAttribute(
                "aria-invalid"
            );

        });


        /* -------------------------------------------------
           Clear previous status message
           ------------------------------------------------- */

        if (formStatus) {

            formStatus.hidden = true;

            formStatus.textContent = "";

            formStatus.className =
                "form-status";

        }


        /* -------------------------------------------------
           Browser validation
           ------------------------------------------------- */

        if (!consent.checked) {
            consent.focus();
            return;
        }
        
        if (!name.checkValidity()) {

            name.setAttribute(
                "aria-invalid",
                "true"
            );

            name.focus();

            return;
        }


        if (!email.checkValidity()) {

            email.setAttribute(
                "aria-invalid",
                "true"
            );

            email.focus();

            return;
        }


        if (!service.checkValidity()) {

            service.setAttribute(
                "aria-invalid",
                "true"
            );

            service.focus();

            return;
        }


        if (!message.checkValidity()) {

            message.setAttribute(
                "aria-invalid",
                "true"
            );

            message.focus();

            return;
        }


        /* -------------------------------------------------
           Get submit button
           ------------------------------------------------- */

        const submitButton =
            projectForm.querySelector(
                'button[type="submit"]'
            );


        const originalButtonText =
            submitButton.textContent;


        submitButton.disabled = true;

        submitButton.textContent =
            "Sending…";


        try {

            /* ---------------------------------------------
               Send enquiry to Supabase
               --------------------------------------------- */

            const response =
                await fetch(
                    "https://sqifhribgsqfaxgtobsa.supabase.co/functions/v1/submit-enquiry",
                    {
                        method: "POST",

                        headers: {
                            "Content-Type":
                                "application/json"
                        },

                        body: JSON.stringify({
                            name:
                                name.value.trim(),

                            email:
                                email.value.trim(),

                            service:
                                service.value,

                            message:
                                message.value.trim(),

                            website:
                                website.value.trim()
                        })
                    }
                );


            const result =
                await response.json();


            /* ---------------------------------------------
               Handle failed submission
               --------------------------------------------- */

            if (!response.ok) {

                throw new Error(
                    result.error ||
                    "Unable to submit enquiry."
                );

            }


            /* ---------------------------------------------
               Successful submission
               --------------------------------------------- */

            if (
                typeof window.swayphicsTrack ===
                "function"
            ) {
                window.swayphicsTrack(
                    "generate_lead",
                    {
                        service:
                            service.value
                    }
                );
            }

            projectForm.reset();

submitButton.textContent =
    "Enquiry Sent";


if (formStatus) {

    formStatus.className =
        "form-status success";

    formStatus.innerHTML = `
        <span class="form-status-content">
            Your enquiry has been received. We'll be in touch soon.
        </span>
    `;

    formStatus.hidden = false;

}

            if (formStatus) {

                formStatus.hidden = true;

                formStatus.textContent = "";

                formStatus.className =
                    "form-status";

            }


            /* ---------------------------------------------
               Reset button after a short delay
               --------------------------------------------- */

            setTimeout(() => {

                submitButton.disabled =
                    false;

                submitButton.textContent =
                    originalButtonText;

            }, 3000);


        } catch (error) {

            console.error(
                "Enquiry submission error:",
                error
            );


            submitButton.disabled =
                false;

            submitButton.textContent =
                originalButtonText;


            /* ---------------------------------------------
               Show branded error message
               --------------------------------------------- */

           if (formStatus) {

    const errorMessage =
        error instanceof Error
            ? error.message
            : "We couldn't send your enquiry right now. Please try again.";

    const isRateLimit =
        errorMessage.toLowerCase().includes(
            "too many enquiries"
        );

    formStatus.className =
        isRateLimit
            ? "form-status warning"
            : "form-status error";

    formStatus.innerHTML = `
        <span class="form-status-content">
            ${errorMessage}
        </span>
    `;

    formStatus.hidden = false;

}
        }

    }
);
    
}
    