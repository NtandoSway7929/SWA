
    /* =========================================================
       MOBILE NAVIGATION
       ========================================================= */

    const mobileToggle =
        document.querySelector(".mobile-menu-toggle");

    const mobileMenu =
        document.querySelector(".mobile-menu");

    const mobileLinks =
        document.querySelectorAll(".mobile-menu a");

    function closeMobileMenu() {

        mobileMenu.classList.remove("open");

        mobileToggle.classList.remove("open");

        mobileToggle.setAttribute(
            "aria-expanded",
            "false"
        );

        mobileToggle.setAttribute(
            "aria-label",
            "Open navigation"
        );
    }


    mobileToggle.addEventListener("click", () => {

        const isOpen =
            mobileMenu.classList.toggle("open");

        mobileToggle.classList.toggle("open", isOpen);

        mobileToggle.setAttribute(
            "aria-expanded",
            String(isOpen)
        );

        mobileToggle.setAttribute(
            "aria-label",
            isOpen
                ? "Close navigation"
                : "Open navigation"
        );

    });


    mobileLinks.forEach((link) => {

        link.addEventListener(
            "click",
            closeMobileMenu
        );

    });


    document.addEventListener("click", (event) => {

        const clickedInsideMenu =
            mobileMenu.contains(event.target);

        const clickedToggle =
            mobileToggle.contains(event.target);

        if (
            mobileMenu.classList.contains("open") &&
            !clickedInsideMenu &&
            !clickedToggle
        ) {
            closeMobileMenu();
        }

    });


    window.addEventListener("resize", () => {

        if (window.innerWidth > 700) {
            closeMobileMenu();
        }

    });
