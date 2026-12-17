/* Safe Swayphics admin testimonial renderer. */
(function (root, factory) {
    "use strict";
    const render = factory();
    if (root) root.renderAdminTestimonialsList = render;
    if (typeof module !== "undefined" && module.exports) {
        module.exports = render;
    }
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    function makeElement(documentRef, tag, className, value) {
        const element = documentRef.createElement(tag);
        if (className) element.className = className;
        if (value !== undefined && value !== null) element.textContent = String(value);
        return element;
    }

    function makeAction(documentRef, action, testimonialId, label, extraClass) {
        const button = makeElement(
            documentRef,
            "button",
            "testimonial-admin-action" + (extraClass ? " " + extraClass : ""),
            label
        );
        button.type = "button";
        button.dataset.testimonialAction = action;
        button.dataset.testimonialId = testimonialId;
        return button;
    }

    function renderAdminTestimonialsList(container, testimonials, documentRef) {
        if (!container) return 0;

        const doc = documentRef || container.ownerDocument ||
            (typeof document !== "undefined" ? document : null);
        if (!doc) throw new Error("A document is required to render testimonials.");

        container.replaceChildren();
        const rows = Array.isArray(testimonials) ? testimonials : [];

        if (rows.length === 0) {
            container.appendChild(makeElement(
                doc,
                "div",
                "testimonials-admin-loading",
                "No testimonials found."
            ));
            return 0;
        }

        rows.forEach(function (testimonial) {
            const id = String(testimonial && testimonial.id || "");
            const name = String(testimonial && testimonial.name || "");
            const business = String(testimonial && testimonial.business || "");
            const role = String(testimonial && testimonial.role || "");
            const quote = String(testimonial && testimonial.quote || "");
            const approved = testimonial && testimonial.approved === true;
            const ratingNumber = Number(testimonial && testimonial.rating);
            const rating = Number.isFinite(ratingNumber)
                ? Math.min(5, Math.max(1, Math.round(ratingNumber)))
                : 5;
            const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
            const initials = (name || "S")
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .map(function (part) { return part.charAt(0); })
                .join("")
                .slice(0, 2)
                .toUpperCase();

            const card = makeElement(doc, "article", "testimonial-admin-card");
            card.dataset.testimonialId = id;

            // Public submissions cannot supply an image URL. Admin cards use initials only.
            card.appendChild(makeElement(doc, "div", "testimonial-admin-avatar", initials));

            const info = makeElement(doc, "div", "testimonial-admin-info");
            const meta = makeElement(doc, "div", "testimonial-admin-meta");
            meta.appendChild(makeElement(
                doc,
                "span",
                "",
                business || "Client testimonial"
            ));
            if (role) {
                meta.appendChild(makeElement(doc, "span", "", " · " + role));
            }
            info.appendChild(meta);
            info.appendChild(makeElement(
                doc,
                "h3",
                "testimonial-admin-name",
                name || "Unnamed client"
            ));
            info.appendChild(makeElement(
                doc,
                "p",
                "testimonial-admin-quote",
                "“" + quote + "”"
            ));

            const ratingElement = makeElement(doc, "div", "testimonial-admin-rating", stars);
            ratingElement.setAttribute("aria-label", rating + " out of 5 stars");
            info.appendChild(ratingElement);

            const status = makeElement(
                doc,
                "span",
                "testimonial-admin-status" + (approved ? "" : " pending"),
                approved ? "Approved" : "Pending review"
            );
            info.appendChild(status);
            card.appendChild(info);

            const actions = makeElement(doc, "div", "testimonial-admin-actions");
            actions.appendChild(makeAction(doc, "edit", id, "Edit", ""));
            actions.appendChild(makeAction(
                doc,
                "toggle-approval",
                id,
                approved ? "Unapprove" : "Approve",
                approved ? "" : "approve"
            ));
            actions.appendChild(makeAction(doc, "delete", id, "Delete", "delete"));
            card.appendChild(actions);
            container.appendChild(card);
        });

        return rows.length;
    }

    return renderAdminTestimonialsList;
});
