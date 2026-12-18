

document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll('a[href^="#"]').forEach((link) => {
        link.addEventListener("click", (event) => {
            const targetId = link.getAttribute("href");

            if (!targetId || targetId === "#") return;

            const target = document.querySelector(targetId);

            if (!target) return;

            event.preventDefault();

            target.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });

            history.replaceState(null, "", window.location.pathname);
        });
    });
});
    
/* =========================================================
   SWAYPHICS - SCROLL REVEAL SYSTEM
   ========================================================= */

const revealSelectors = [
];

const revealSelectorQuery = revealSelectors.join(", ").trim();

const revealElements = revealSelectorQuery
    ? document.querySelectorAll(revealSelectorQuery)
    : [];


/* ---------------------------------------------------------
   PREPARE REVEAL ELEMENTS
   --------------------------------------------------------- */

revealElements.forEach((element) => {
    element.classList.add("reveal");
});


/* ---------------------------------------------------------
   STAGGER GROUP CHILDREN
   --------------------------------------------------------- */

const staggerGroups = [
];

staggerGroups.forEach((selector) => {

    const group = document.querySelector(selector);

    if (!group) return;

    Array.from(group.children).forEach((child, index) => {

        child.classList.add("reveal");

        child.style.transitionDelay =
            `${index * 0.08}s`;

    });

});


/* ---------------------------------------------------------
   INTERSECTION OBSERVER
   --------------------------------------------------------- */

if ("IntersectionObserver" in window) {

    const revealObserver = new IntersectionObserver(
        (entries, observer) => {

            entries.forEach((entry) => {

                if (!entry.isIntersecting) return;

                entry.target.classList.add("visible");

                observer.unobserve(entry.target);

            });

        },
        {
            threshold: 0.12,
            rootMargin: "0px 0px -40px 0px"
        }
    );


    revealElements.forEach((element) => {
        revealObserver.observe(element);
    });

} else {

    /* Fallback for browsers without IntersectionObserver */

    revealElements.forEach((element) => {
        element.classList.add("visible");
    });

}




    