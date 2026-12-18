
(function () {
    function preselectServiceFromUrl() {
        const params = new URLSearchParams(window.location.search);
        const requestedService = params.get("service");
        const serviceSelect = document.getElementById("service");
        if (!requestedService || !serviceSelect) return;

        const matchingOption = Array.from(serviceSelect.options).find(function (option) {
            return option.value === requestedService;
        });

        if (matchingOption) {
            serviceSelect.value = requestedService;
            serviceSelect.dispatchEvent(new Event("change", { bubbles: true }));
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", preselectServiceFromUrl, { once: true });
    } else {
        preselectServiceFromUrl();
    }
})();
