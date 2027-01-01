// Deterministic 6-category Business Opportunity Intelligence & Swayphics
// Service Catalogue Rules Engine (shared by Edge Function and test suites).
// Covers live Swayphics packages (Starter R3,499, Launch R9,499, Growth R15,499)
// and individual services. Never invents vanity scores or ROI percentages.

export const ASSESSMENT_VERSION = "bof-v2";
export const LEGACY_ASSESSMENT_VERSION = "bof-v1";
export const CONTACT_NOTICE_VERSION = "bof-contact-v1";
export const INSPECTION_CONSENT_VERSION = "bof-public-presence-manual-v2";

export const OPPORTUNITY_CATEGORIES = Object.freeze({
    customer_acquisition: {
        id: "customer_acquisition",
        label: "Customer acquisition",
        summary: "How clearly prospective customers find and evaluate the business online."
    },
    conversion_architecture: {
        id: "conversion_architecture",
        label: "Conversion architecture",
        summary: "How easily an interested visitor moves from interest to an enquiry, booking or order."
    },
    operations_and_response: {
        id: "operations_and_response",
        label: "Operations and response",
        summary: "How reliably enquiries, bookings and recurring questions are handled without manual bottlenecks."
    },
    brand_and_credibility: {
        id: "brand_and_credibility",
        label: "Brand and credibility",
        summary: "How consistently the business communicates professionalism, trust and formal readiness."
    },
    retention_and_reputation: {
        id: "retention_and_reputation",
        label: "Retention and reputation",
        summary: "How systematically happy customers leave public proof and return or refer others."
    },
    competitive_advantage: {
        id: "competitive_advantage",
        label: "Competitive advantage",
        summary: "Existing strengths and working channels that should be preserved and amplified."
    }
});

export const SWAYPHICS_SERVICES = Object.freeze({
    starter_package: {
        key: "starter_package",
        title: "Starter Package",
        investment: "R3,499",
        type: "package",
        href: "/#services",
        description: "Brand identity foundations, logo suite, business card, letterhead and administrative company-registration assistance (CIPC statutory fees separate)."
    },
    launch_package: {
        key: "launch_package",
        title: "Launch Package",
        investment: "R9,499",
        type: "package",
        href: "/#services",
        description: "Starter foundations plus a focused Launch Page website, Google Business Profile setup and professional email setup."
    },
    growth_package: {
        key: "growth_package",
        title: "Growth Package",
        investment: "R15,499",
        type: "package",
        href: "/#services",
        description: "Launch foundations plus WhatsApp Business setup, AI customer reply workflow, review collection system, digital business card and 1 month of Basic Website Care."
    },
    website: {
        key: "website",
        title: "Website Design & Development",
        investment: "From R4,500 (or Launch R9,499)",
        type: "service",
        href: "/services/website-design/",
        description: "Bring services, proof and clear enquiry paths into one fast, mobile-first online destination."
    },
    google: {
        key: "google",
        title: "Google Business Profile Setup",
        investment: "R850",
        type: "service",
        href: "/services/google-business-profile/",
        description: "Configure and verify the local business profile customers see on Google Search and Google Maps."
    },
    booking: {
        key: "booking",
        title: "Booking / Appointment Systems",
        investment: "R1,500 to R3,000",
        type: "service",
        href: "/services/booking-systems/",
        description: "Give customers a structured self-service route to request or confirm appointments."
    },
    replies: {
        key: "replies",
        title: "AI Customer Reply Setup",
        investment: "R2,500 to R4,500",
        type: "service",
        href: "/services/ai-customer-replies/",
        description: "Handle common WhatsApp and enquiry questions consistently with clear human handover."
    },
    reviews: {
        key: "reviews",
        title: "Review Collection System",
        investment: "R850 to R1,500",
        type: "service",
        href: "/services/review-collection/",
        description: "Create a repeatable post-service process for inviting genuine customer reviews."
    },
    brand_identity: {
        key: "brand_identity",
        title: "Brand Identity Design",
        investment: "From R2,200 (or Starter R3,499)",
        type: "service",
        href: "/services/brand-identity/",
        description: "Establish a cohesive visual identity across digital profiles, proposals and stationery."
    },
    professional_email: {
        key: "professional_email",
        title: "Professional Email Setup",
        investment: "R450 to R850",
        type: "service",
        href: "/services/professional-email-setup/",
        description: "Move business communication onto a custom domain mailbox that strengthens client trust."
    },
    digital_card: {
        key: "digital_card",
        title: "Digital Business Card / Link-in-Bio",
        investment: "R450 to R850",
        type: "service",
        href: "/services/digital-business-card/",
        description: "Give networking contacts and social visitors one shareable hub for calls, WhatsApp and services."
    },
    company_registration: {
        key: "company_registration",
        title: "Company Registration Assistance",
        investment: "R650 service fee (CIPC statutory fees separate)",
        type: "service",
        href: "/services/company-registration/",
        description: "Administrative preparation and submission support for formal South African business registration."
    },
    website_maintenance: {
        key: "website_maintenance",
        title: "Website Maintenance & Care",
        investment: "R650 to R1,000 / month",
        type: "service",
        href: "/services/website-maintenance/",
        description: "Ongoing updates, uptime monitoring and iterative conversion refinements for an active site."
    }
});

export const INDUSTRIES = Object.freeze({
    salon_beauty: "Salon, beauty or wellness",
    trades_home: "Trades, maintenance or home services",
    hospitality_food: "Food, cafe or hospitality",
    retail_ecommerce: "Retail, fashion or online store",
    professional_services: "Consulting, legal, finance or professional services",
    health_clinic: "Clinic, dental or private healthcare",
    automotive_logistics: "Automotive, transport or logistics",
    construction_engineering: "Construction, engineering or corporate tenders",
    education_training: "Education, coaching or training",
    events_creative: "Events, photography or creative studio",
    other: "Other business sector"
});

export const DISCOVERY_CHANNELS = Object.freeze({
    word_of_mouth: "Word of mouth and referrals",
    instagram: "Instagram",
    facebook: "Facebook",
    tiktok: "TikTok",
    google_business: "Google Search / Google Maps",
    website: "Own website",
    no_website: "No website yet",
    directories: "Local directories or marketplaces",
    walk_in: "Foot traffic or signage"
});

export const CONTACT_METHODS = Object.freeze({
    whatsapp: "WhatsApp",
    phone: "Phone calls",
    social_dm: "Instagram or Facebook messages",
    website_form: "Website enquiry form",
    booking_tool: "Online booking or appointment tool",
    online_checkout: "Online store or checkout",
    email: "Email",
    marketplace: "Marketplace or delivery platform",
    in_person: "In person or walk-in",
    other: "Another way"
});

export const FRICTION_AREAS = Object.freeze({
    missed_followups: "Keeping up with enquiries and follow-ups",
    booking_admin: "Managing bookings, appointments or orders",
    repeated_questions: "Answering the same customer questions",
    hard_to_find: "Getting discovered by new customers",
    offer_clarity: "Explaining services, products or pricing clearly",
    trust: "Building confidence before a customer commits",
    repeat_business: "Encouraging customers to return",
    brand_consistency: "Looking consistent and professional across channels",
    not_sure: "I am not sure yet"
});

export const PRIORITIES = Object.freeze({
    visibility: "Help more of the right people find the business",
    enquiries: "Generate more relevant enquiries",
    booking: "Make booking or ordering easier",
    responses: "Handle customer messages more consistently",
    credibility: "Present the business more clearly and professionally",
    retention: "Improve the experience for existing customers",
    exploring: "Exploring and want a clearer picture"
});

const EXPECTED_QUESTIONS = ["industry", "discovery", "contactMethods", "friction", "priority"];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value, fieldName, maxLength) {
    if (value === undefined || value === null) return "";
    if (typeof value !== "string") throw new Error(`${fieldName} must be text.`);
    const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned.length > maxLength) throw new Error(`${fieldName} is too long.`);
    return cleaned;
}

export function normaliseOptionalPublicUrl(value, fieldName) {
    const cleaned = cleanText(value, fieldName, 2048);
    if (!cleaned) return "";
    let parsed;
    try {
        parsed = new URL(cleaned);
    } catch {
        throw new Error(`${fieldName} must be a valid public HTTP or HTTPS URL.`);
    }
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
        throw new Error(`${fieldName} must be a valid public HTTP or HTTPS URL.`);
    }
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".localhost") ||
        /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":") || !host.includes(".")) {
        throw new Error(`${fieldName} must point to a public domain name.`);
    }
    parsed.hash = "";
    return parsed.toString();
}

function validateChoice(value, allowed, fieldName) {
    if (typeof value !== "string" || !Object.hasOwn(allowed, value)) {
        throw new Error(`Choose a valid ${fieldName}.`);
    }
    return value;
}

function validateChoiceArray(value, allowed, fieldName, maxItems) {
    if (!Array.isArray(value) || value.length < 1 || value.length > maxItems) {
        throw new Error(`Choose between 1 and ${maxItems} ${fieldName}.`);
    }
    const unique = [...new Set(value)];
    if (unique.length !== value.length || unique.some((item) => typeof item !== "string" || !Object.hasOwn(allowed, item))) {
        throw new Error(`One or more ${fieldName} are invalid.`);
    }
    return unique;
}

export function normalizeAssessmentPayload(payload) {
    if (!isObject(payload)) throw new Error("Assessment data is missing.");
    const version = payload.assessment_version;
    if (version !== ASSESSMENT_VERSION && version !== LEGACY_ASSESSMENT_VERSION) {
        throw new Error("This assessment version is not supported.");
    }
    if (typeof payload.submission_key !== "string" || !UUID_PATTERN.test(payload.submission_key)) {
        throw new Error("A valid submission reference is required.");
    }
    if (!isObject(payload.business_profile)) throw new Error("Business profile must be an object.");
    if (!Array.isArray(payload.responses) || payload.responses.length !== EXPECTED_QUESTIONS.length) {
        throw new Error("The completed assessment responses are incomplete.");
    }

    const responseMap = new Map();
    for (const entry of payload.responses) {
        if (!isObject(entry) || typeof entry.question_id !== "string" || responseMap.has(entry.question_id)) {
            throw new Error("Assessment responses contain invalid or duplicate question entries.");
        }
        responseMap.set(entry.question_id, entry.answer);
    }
    for (const qId of EXPECTED_QUESTIONS) {
        if (!responseMap.has(qId)) throw new Error(`Missing answer for ${qId}.`);
    }

    const industry = validateChoice(responseMap.get("industry"), INDUSTRIES, "industry");
    const discovery = validateChoiceArray(responseMap.get("discovery"), DISCOVERY_CHANNELS, "discovery channels", 9);
    const contactMethods = validateChoiceArray(responseMap.get("contactMethods"), CONTACT_METHODS, "contact methods", 10);
    const friction = validateChoiceArray(responseMap.get("friction"), FRICTION_AREAS, "friction areas", 4);
    const priority = validateChoice(responseMap.get("priority"), PRIORITIES, "priority");

    const businessName = cleanText(payload.business_profile.business_name, "Business name", 160);
    const location = cleanText(payload.business_profile.location, "Business location", 160);
    const registeredName = cleanText(payload.business_profile.registered_name, "Registered name", 160);
    const businessModel = cleanText(payload.business_profile.business_model, "Business model", 80);
    const hasCustomEmail = Boolean(payload.business_profile.has_custom_email);

    const urls = isObject(payload.public_presence_urls) ? payload.public_presence_urls : {};
    const publicPresenceUrls = {
        website_url: normaliseOptionalPublicUrl(urls.website_url, "Website URL"),
        google_business_url: normaliseOptionalPublicUrl(urls.google_business_url, "Google Business Profile URL"),
        social_url: normaliseOptionalPublicUrl(urls.social_url, "Public social profile URL")
    };

    const inspectionConsentGranted = Boolean(payload.inspection_consent_granted);
    const inspectionConsentVersion = inspectionConsentGranted
        ? (cleanText(payload.inspection_consent_version, "Inspection consent version", 64) || INSPECTION_CONSENT_VERSION)
        : null;

    return {
        assessmentVersion: version,
        submissionKey: payload.submission_key,
        businessName,
        industry,
        businessProfile: {
            business_name: businessName,
            registered_name: registeredName,
            location,
            business_model: businessModel,
            has_custom_email: hasCustomEmail
        },
        publicPresenceUrls,
        inspectionConsentGranted,
        inspectionConsentVersion,
        answers: { industry, discovery, contactMethods, friction, priority },
        responses: [
            { question_id: "industry", answer: industry },
            { question_id: "discovery", answer: discovery },
            { question_id: "contactMethods", answer: contactMethods },
            { question_id: "friction", answer: friction },
            { question_id: "priority", answer: priority }
        ]
    };
}

export function buildBusinessOpportunityReport(normalized) {
    const { answers, businessName, businessProfile, publicPresenceUrls } = normalized;
    const findings = [];
    const strengths = [];
    const serviceKeys = new Set();

    const hasWebsite = answers.discovery.includes("website") || Boolean(publicPresenceUrls?.website_url);
    const explicitlyNoWebsite = answers.discovery.includes("no_website") && !hasWebsite;
    const hasGoogleProfile = answers.discovery.includes("google_business") || Boolean(publicPresenceUrls?.google_business_url);
    const usesSocial = answers.discovery.some((c) => ["instagram", "facebook", "tiktok"].includes(c));
    const usesWhatsappOrDm = answers.contactMethods.some((c) => ["whatsapp", "social_dm"].includes(c));
    const hasBookingTool = answers.contactMethods.includes("booking_tool");

    // 1. Competitive advantages / verified strengths (never invent problems where channels work)
    if (answers.discovery.includes("word_of_mouth")) {
        strengths.push({
            id: "str-word-of-mouth",
            category: "competitive_advantage",
            title: "Existing referral trust from customers",
            evidence_classification: "self_reported",
            source_ref: "question:discovery",
            confidence: "Medium",
            confidence_basis: "Reported directly by the business as an active discovery channel.",
            detail: "Referrals indicate real service delivery value. Any digital upgrade should reinforce that reputation rather than replace personal trust."
        });
    }
    if (hasWebsite) {
        strengths.push({
            id: "str-active-website",
            category: "competitive_advantage",
            title: "Owned web destination already exists",
            evidence_classification: "self_reported",
            source_ref: "question:discovery",
            confidence: "Medium",
            confidence_basis: "Website reported as an active discovery channel (not yet independently inspected).",
            detail: "Having an owned domain gives the business a central place to direct search and social traffic."
        });
    }
    if (hasGoogleProfile) {
        strengths.push({
            id: "str-google-presence",
            category: "competitive_advantage",
            title: "Local Google discovery channel is active",
            evidence_classification: "self_reported",
            source_ref: "question:discovery",
            confidence: "Medium",
            confidence_basis: "Google Search / Maps reported as an active channel.",
            detail: "Local search visibility is already contributing; focus on review consistency and clearer booking/enquiry actions."
        });
    }
    if (usesSocial) {
        strengths.push({
            id: "str-social-reach",
            category: "competitive_advantage",
            title: "Active social audience channels",
            evidence_classification: "self_reported",
            source_ref: "question:discovery",
            confidence: "Medium",
            confidence_basis: "Social media channels reported in discovery answers.",
            detail: "Active social presence creates top-of-funnel awareness that converts better when paired with a structured offer and enquiry path."
        });
    }

    // 2. Customer acquisition opportunities
    if (!hasGoogleProfile && (answers.friction.includes("hard_to_find") || answers.priority === "visibility" ||
        ["salon_beauty", "trades_home", "hospitality_food", "health_clinic", "automotive_logistics"].includes(answers.industry))) {
        findings.push({
            id: "opp-local-google-visibility",
            category: "customer_acquisition",
            priority_rank: 1,
            title: "Capture high-intent local search on Google Maps",
            evidence_classification: "self_reported",
            source_ref: "question:discovery,priority",
            confidence: "Medium",
            confidence_basis: "Google Search / Maps was not selected among active discovery channels.",
            implication: "Local buyers searching by service and area cannot compare hours, location, services or reviews directly on Google.",
            recommended_action: "Set up or claim a complete Google Business Profile with verified categories, service areas, hours and direct contact links.",
            service_key: "google"
        });
        serviceKeys.add("google");
    }

    // 3. Conversion architecture opportunities
    if (explicitlyNoWebsite || (!hasWebsite && (answers.friction.includes("offer_clarity") || answers.priority === "credibility" || answers.priority === "enquiries"))) {
        findings.push({
            id: "opp-owned-conversion-hub",
            category: "conversion_architecture",
            priority_rank: 1,
            title: "Give prospective customers one clear destination to evaluate services",
            evidence_classification: "self_reported",
            source_ref: "question:discovery,friction",
            confidence: "Medium",
            confidence_basis: "Respondent reported no active website alongside clarity, credibility or enquiry goals.",
            implication: "Relying only on social feeds or verbal referrals forces prospects to ask basic questions about services, coverage and next steps before committing.",
            recommended_action: "Launch a focused, mobile-first business website (or Launch Package) presenting core services, proof and a single enquiry or booking action.",
            service_key: "website"
        });
        serviceKeys.add("website");
        if (!hasGoogleProfile) serviceKeys.add("launch_package");
    } else if (hasWebsite && (answers.friction.includes("offer_clarity") || answers.priority === "enquiries")) {
        findings.push({
            id: "opp-website-conversion-clarity",
            category: "conversion_architecture",
            priority_rank: 2,
            title: "Clarify service positioning and enquiry routes on the existing website",
            evidence_classification: "inferred",
            source_ref: "question:discovery,friction",
            confidence: "Exploratory",
            confidence_basis: "Inferred from reported offer-clarity friction despite having a website; direct page review is needed to confirm specific layout gaps.",
            implication: "Visitors who cannot quickly confirm what is offered, who it is for and how to enquire often leave without making contact.",
            recommended_action: "Audit key landing pages, tighten above-the-fold service messaging and simplify the primary WhatsApp, call or enquiry CTA.",
            service_key: "website_maintenance"
        });
        serviceKeys.add("website_maintenance");
    }

    // 4. Operations and response opportunities
    if (answers.friction.includes("booking_admin") || answers.priority === "booking" || (!hasBookingTool && ["salon_beauty", "health_clinic", "professional_services"].includes(answers.industry))) {
        findings.push({
            id: "opp-structured-booking-flow",
            category: "operations_and_response",
            priority_rank: 2,
            title: "Reduce manual back-and-forth on bookings and appointments",
            evidence_classification: "self_reported",
            source_ref: "question:contactMethods,friction",
            confidence: "Medium",
            confidence_basis: "Booking friction or appointment-led sector reported without an online booking tool.",
            implication: "Manual scheduling over messages creates delays, double-bookings and drop-offs outside working hours.",
            recommended_action: "Introduce a structured booking or appointment request flow with clear lead times and automated confirmation.",
            service_key: "booking"
        });
        serviceKeys.add("booking");
    }

    if (usesWhatsappOrDm && (answers.friction.includes("missed_followups") || answers.friction.includes("repeated_questions") || answers.priority === "responses")) {
        findings.push({
            id: "opp-consistent-enquiry-replies",
            category: "operations_and_response",
            priority_rank: 1,
            title: "Standardise fast first responses for WhatsApp and social enquiries",
            evidence_classification: "self_reported",
            source_ref: "question:contactMethods,friction",
            confidence: "Medium",
            confidence_basis: "Respondent reported WhatsApp/DM enquiries alongside missed follow-ups or repeated questions.",
            implication: "Slow or inconsistent replies to repetitive pricing and availability questions cost warm enquiries before a human can follow up.",
            recommended_action: "Set up an assisted customer-reply workflow covering FAQs, qualification questions and clean human handover.",
            service_key: "replies"
        });
        serviceKeys.add("replies");
    }

    // 5. Brand and credibility opportunities
    if (answers.friction.includes("trust") || answers.friction.includes("brand_consistency") || answers.priority === "credibility") {
        findings.push({
            id: "opp-brand-credibility-alignment",
            category: "brand_and_credibility",
            priority_rank: 2,
            title: "Strengthen visual consistency and professional business touchpoints",
            evidence_classification: "self_reported",
            source_ref: "question:friction,priority",
            confidence: "Medium",
            confidence_basis: "Trust, credibility or brand consistency selected as a key challenge or priority.",
            implication: "Inconsistent visuals, generic free email addresses or missing company details create hesitation for first-time customers and corporate buyers.",
            recommended_action: "Align logo, typography, domain email and shareable contact touchpoints so every proposal, profile and message looks cohesive.",
            service_key: businessProfile.has_custom_email ? "brand_identity" : "professional_email"
        });
        serviceKeys.add("brand_identity");
        if (!businessProfile.has_custom_email) serviceKeys.add("professional_email");
        serviceKeys.add("digital_card");
    }

    // 6. Retention and reputation opportunities
    if (answers.friction.includes("repeat_business") || answers.friction.includes("trust") || answers.priority === "retention") {
        findings.push({
            id: "opp-systematic-review-collection",
            category: "retention_and_reputation",
            priority_rank: 3,
            title: "Turn satisfied customers into visible, verifiable public proof",
            evidence_classification: "inferred",
            source_ref: "question:friction,priority",
            confidence: "Medium",
            confidence_basis: "Inferred from trust and repeat-business priorities.",
            implication: "Without a simple post-delivery review habit, strong offline work stays invisible to new customers comparing options.",
            recommended_action: "Implement a lightweight post-service review invitation link and follow-up sequence.",
            service_key: "reviews"
        });
        serviceKeys.add("reviews");
    }

    // Recommend Growth Package if 3+ Growth-aligned needs appear together
    if (serviceKeys.has("website") && serviceKeys.has("google") && (serviceKeys.has("replies") || serviceKeys.has("reviews"))) {
        serviceKeys.add("growth_package");
    } else if (serviceKeys.has("brand_identity") && explicitlyNoWebsite && !serviceKeys.has("launch_package")) {
        serviceKeys.add("starter_package");
    }

    // Ensure at least one exploratory finding if respondent selected "not_sure" / "exploring"
    if (findings.length === 0) {
        findings.push({
            id: "opp-exploratory-presence-review",
            category: "conversion_architecture",
            priority_rank: 2,
            title: "Establish a baseline review of your customer enquiry journey",
            evidence_classification: "inferred",
            source_ref: "question:priority",
            confidence: "Exploratory",
            confidence_basis: "Respondent indicated they are exploring priorities without naming a specific bottleneck.",
            implication: "Walking through how a new customer finds, evaluates and contacts the business usually surfaces quick, practical wins.",
            recommended_action: "Review your primary discovery channel, contact response speed and offer clarity with a structured checklist.",
            service_key: "digital_card"
        });
        serviceKeys.add("digital_card");
    }

    findings.sort((a, b) => a.priority_rank - b.priority_rank);

    const recommendedServices = [...serviceKeys]
        .filter((key) => Object.hasOwn(SWAYPHICS_SERVICES, key))
        .slice(0, 5)
        .map((key) => SWAYPHICS_SERVICES[key]);

    return {
        findings,
        report: {
            report_version: "bof-report-v2",
            generated_at: new Date().toISOString(),
            business_name: businessName || "Your business",
            industry_label: INDUSTRIES[answers.industry] || answers.industry,
            location: businessProfile.location || "",
            evidence_disclosure: {
                summary: "This report is generated deterministically from your submitted answers. No independent automated website, Google Business Profile or social-media scan was performed during this submission.",
                verified_external_checks: 0,
                self_reported_inputs: 5
            },
            strengths,
            opportunities: findings,
            recommended_services: recommendedServices,
            categories_evaluated: Object.keys(OPPORTUNITY_CATEGORIES),
            limitations: [
                "Self-reported answers describe the business owner's perspective; independent public-page verification is a separate step.",
                "No search ranking, website traffic, revenue loss or ROI percentages are estimated without verified analytics."
            ]
        }
    };
}
