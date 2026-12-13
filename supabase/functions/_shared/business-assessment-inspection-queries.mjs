/**
 * Keep the outbound search-query contract deliberately narrow.
 * Only a public business name and business location may be used.
 * Respondent contact details and assessment answers are not accepted.
 */
function cleanQueryPart(value) {
    return String(value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * @param {{ businessName?: string | null, location?: string | null }} identity
 */
export function buildInspectionSearchQueries({ businessName, location } = {}) {
    const subject = [cleanQueryPart(businessName), cleanQueryPart(location)]
        .filter(Boolean)
        .join(" ");

    return Object.freeze({
        website: [subject, "official website"].filter(Boolean).join(" "),
        googleBusinessProfile: [subject, "Google Maps business profile"].filter(Boolean).join(" "),
        socialProfile: [subject, "official business social profile"].filter(Boolean).join(" ")
    });
}
