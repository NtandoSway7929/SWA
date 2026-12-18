
(function () {

    const navigation =
        document.querySelector("nav");

    const desktopLinks =
        Array.from(
            document.querySelectorAll(".nav-links a")
        );

    const targets =
        desktopLinks
            .map(function (link) {
                const href =
                    link.getAttribute("href");

                if (!href || href === "#") {
                    return null;
                }

                return document.getElementById(
                    href.substring(1)
                );
            })
            .filter(Boolean);


    function updateNavigation() {

        /* Shrink floating navigation */

        navigation.classList.toggle(
            "scrolled",
            window.scrollY > 40
        );


        /* Find the section nearest the navigation */

        const navHeight =
            navigation.getBoundingClientRect().height;

        const activationLine =
            navHeight + 80;

        let activeTarget = null;

        targets.forEach(function (section) {

            const top =
                section.getBoundingClientRect().top;

            if (top <= activationLine) {
                activeTarget = section;
            }

        });


        /* Clear active states */

        desktopLinks.forEach(function (link) {

            link.classList.remove("active");

        });


        /* Set active state */

        if (activeTarget) {

            const matchingLink =
                desktopLinks.find(function (link) {

                    return (
                        link.getAttribute("href") ===
                        "#" + activeTarget.id
                    );

                });

            if (matchingLink) {
                matchingLink.classList.add("active");
            }

        }

    }


    let ticking = false;

    window.addEventListener(
        "scroll",
        function () {

            if (!ticking) {

                window.requestAnimationFrame(
                    function () {

                        updateNavigation();

                        ticking = false;

                    }
                );

                ticking = true;
            }

        },
        { passive: true }
    );


    window.addEventListener(
        "resize",
        updateNavigation
    );


    updateNavigation();

})();
