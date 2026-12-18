const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";

// Keep member-memory processing in the same region as the Swayphics database.
export const INNERME_MEMORY_FUNCTION_REGION = "eu-west-1";


const MEMORY_ACTIONS = new Set([
  "innerme_memory_state",
  "innerme_memory_read_entries",
  "innerme_memory_revoke_and_delete"
]);

const MEMORY_KEY_LABELS = Object.freeze({
  communication_style: "Communication style",
  preferred_format: "Preferred answer format",
  response_length: "Preferred answer length",
  preferred_language: "Preferred language",
  preferred_currency: "Preferred currency",
  business_stage: "Business stage",
  business_industry: "Business industry",
  business_goal: "Business goal",
  primary_market: "Primary market"
});

const BUSINESS_CONTEXT_VALUE_LABELS = Object.freeze({
  business_industry: Object.freeze({
    agriculture: "Agriculture",
    beauty_wellness: "Beauty and wellness",
    construction_property: "Construction and property",
    education_training: "Education and training",
    financial_services: "Financial services",
    food_hospitality: "Food and hospitality",
    healthcare: "Healthcare",
    manufacturing: "Manufacturing",
    professional_services: "Professional services",
    retail_ecommerce: "Retail and e-commerce",
    technology: "Technology",
    transport_logistics: "Transport and logistics",
    creative_media: "Creative and media",
    other: "Other"
  }),
  business_goal: Object.freeze({
    launch_business: "Launch a business",
    increase_sales: "Increase sales",
    find_customers: "Find customers",
    improve_digital_presence: "Improve digital presence",
    improve_operations: "Improve operations",
    secure_funding: "Secure funding",
    manage_cash_flow: "Manage cash flow",
    hire_staff: "Hire staff",
    expand_market: "Expand into a new market",
    other: "Other"
  }),
  primary_market: Object.freeze({
    local_area: "Local area",
    city_or_metro: "City or metro",
    province: "Province",
    south_africa: "South Africa",
    southern_africa: "Southern Africa",
    africa: "Africa",
    international: "International"
  })
});

export function normalizeMemoryPagePath(value) {
  const raw = typeof value === "string" ? value.trim() : "/";
  if (!raw || raw.length > 512 || !raw.startsWith("/") || raw.startsWith("//")) {
    throw new TypeError("A safe relative page path is required.");
  }
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) {
    throw new TypeError("The page path contains unsupported characters.");
  }

  const parsed = new URL(raw, "https://innerme.invalid");
  if (parsed.origin !== "https://innerme.invalid") {
    throw new TypeError("Only same-site relative page paths are allowed.");
  }
  return parsed.pathname || "/";
}

export function buildInnerMeMemoryInvokeOptions(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || !MEMORY_ACTIONS.has(body.action)) {
    throw new TypeError("A valid member memory request is required.");
  }

  return {
    body,
    headers: { "x-region": INNERME_MEMORY_FUNCTION_REGION }
  };
}

export function buildInnerMeMemoryRequest(action, options = {}) {
  if (!MEMORY_ACTIONS.has(action)) {
    throw new TypeError("The requested InnerMe memory action is not supported.");
  }

  const surface = typeof options.surface === "string" ? options.surface.trim().toLowerCase() : "website";
  if (!["website", "insights", "booking"].includes(surface)) {
    throw new TypeError("Memory settings require a supported member surface.");
  }

  const body = {
    action,
    context: {
      version: 1,
      surface,
      task: "memory_management",
      page: {
        type: "other",
        path: normalizeMemoryPagePath(options.path)
      },
      resource: null
    }
  };

  if (action === "innerme_memory_revoke_and_delete") {
    body.explicit_user_confirmation = options.explicitUserConfirmation === true;
  }

  return body;
}

export function getInnerMeMemoryViewModel(snapshot) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  const memory = source.persistent_memory && typeof source.persistent_memory === "object"
    ? source.persistent_memory
    : {};
  const consent = source.consent && typeof source.consent === "object"
    ? source.consent
    : null;
  const count = Number.isSafeInteger(source.active_entry_count) && source.active_entry_count >= 0
    ? source.active_entry_count
    : 0;
  const enabled = memory.enabled === true;

  return {
    enabled,
    mode: enabled ? "persistent_user" : "session_only",
    activeEntryCount: count,
    consent,
    consentStatus: consent && typeof consent.status === "string" ? consent.status : "none",
    canRevokeAndDelete: enabled || count > 0 || Boolean(consent && consent.status === "granted")
  };
}

export function normalizeInnerMeMemoryEntry(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;

  const key = typeof entry.memory_key === "string" ? entry.memory_key : "";
  const value = typeof entry.memory_value === "string" ? entry.memory_value : "";
  const valueMap = Object.hasOwn(BUSINESS_CONTEXT_VALUE_LABELS, key)
    ? BUSINESS_CONTEXT_VALUE_LABELS[key]
    : null;
  const valueLabel = valueMap && Object.hasOwn(valueMap, value)
    ? valueMap[value]
    : value.replace(/_/g, " ");
  const category = typeof entry.category === "string" ? entry.category : "";
  if (!key || !value || !["response_preference", "business_context"].includes(category)) {
    return null;
  }

  return {
    id: typeof entry.entry_id === "string" ? entry.entry_id : "",
    category,
    categoryLabel: category === "response_preference" ? "Response preference" : "Business context",
    key,
    label: MEMORY_KEY_LABELS[key] || "Saved information",
    value: valueLabel,
    sourceSurface: typeof entry.source_surface === "string" ? entry.source_surface : "",
    createdAt: typeof entry.created_at === "string" ? entry.created_at : null,
    expiresAt: typeof entry.expires_at === "string" ? entry.expires_at : null
  };
}

function element(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined && text !== null) item.textContent = String(text);
  return item;
}

function makeButton(label, className, action, disabled = false) {
  const button = element("button", "im-button " + className, label);
  button.type = "button";
  button.disabled = disabled;
  if (typeof action === "function") button.addEventListener("click", action);
  return button;
}

function formatDate(value) {
  if (typeof value !== "string") return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric"
  }).format(date);
}

function displayConsentStatus(status) {
  const labels = {
    granted: "Consent previously granted",
    revoked: "Consent revoked",
    expired: "Consent expired",
    none: "No consent recorded"
  };
  return labels[status] || "Consent status unavailable";
}

function startMemorySettings() {
  const authPanel = document.querySelector("[data-auth-panel]");
  const authRoot = document.querySelector("[data-auth-root]");
  const memoryPanel = document.querySelector("[data-memory-panel]");
  const memoryContent = document.querySelector("[data-memory-content]");
  const memberEmail = document.querySelector("[data-member-email]");
  const signOutButton = document.querySelector("[data-sign-out]");
  const feedback = document.querySelector("[data-feedback]");
  const announcement = document.querySelector("[data-announcement]");
  const authTitle = document.getElementById("im-auth-title");

  if (!authPanel || !authRoot || !memoryPanel || !memoryContent || !memberEmail || !feedback || !announcement || !authTitle) {
    return;
  }

  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    announcement.textContent = "Account sign-in is temporarily unavailable.";
    authRoot.setAttribute("aria-busy", "false");
    authRoot.replaceChildren(element("p", "im-muted", "Account sign-in is temporarily unavailable. Please refresh this page and try again."));
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });

  const state = {
    user: null,
    userId: undefined,
    snapshot: null,
    entries: [],
    busy: false,
    requestVersion: 0
  };

  let authEventVersion = 0;

  function announce(message) {
    announcement.textContent = message || "";
  }

  announce("Checking your sign-in status…");

  function setFeedback(message, isError = false) {
    feedback.textContent = message || "";
    feedback.classList.toggle("is-error", Boolean(isError));
    feedback.setAttribute("role", isError ? "alert" : "status");
    feedback.setAttribute("aria-live", isError ? "assertive" : "polite");
  }

  function setMemoryLoading(message) {
    memoryContent.setAttribute("aria-busy", "true");
    announce(message);
    const status = element("p", "im-muted", message);
    memoryContent.replaceChildren(status);
  }

  function renderSignedOut() {
    authRoot.setAttribute("aria-busy", "false");
    authPanel.hidden = false;
    memoryPanel.hidden = true;
    authRoot.replaceChildren();

    const copy = element("p", "im-muted", "Sign in or create an account to manage your InnerMe memory settings.");
    authRoot.appendChild(copy);
    announce(copy.textContent);

    const socialActions = element("div", "im-auth-actions");
    const googleButton = makeButton("Continue with Google", "im-button-secondary", async function () {
      await beginSocialSignIn("google", googleButton);
    });
    const facebookButton = makeButton("Continue with Facebook", "im-button-secondary", async function () {
      await beginSocialSignIn("facebook", facebookButton);
    });
    socialActions.append(googleButton, facebookButton);

    const divider = element("div", "im-auth-divider", "Or continue with email");

    const form = element("form", "im-email-form");
    const field = element("div", "im-field");
    const label = element("label", "", "Email address");
    label.htmlFor = "im-member-email-input";
    const email = element("input");
    email.type = "email";
    email.id = "im-member-email-input";
    email.name = "email";
    email.required = true;
    email.autocomplete = "email";
    email.placeholder = "you@example.com";
    field.append(label, email);

    const submit = makeButton("Email me a sign-in link", "im-button-primary", null);
    submit.type = "submit";
    form.append(field, submit);
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      const address = email.value.trim();
      if (!address) return;

      submit.disabled = true;
      submit.textContent = "Sending link…";
      try {
        const result = await client.auth.signInWithOtp({
          email: address,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: window.location.href.split("#")[0]
          }
        });
        if (result.error) {
          setFeedback("We couldn't send the sign-in link. Check the email address and try again.", true);
        } else {
          setFeedback("Check your inbox for a secure sign-in link. Return to this page after confirming it.");
        }
      } catch {
        setFeedback("Email sign-in is temporarily unavailable. Please try again.", true);
      } finally {
        submit.disabled = false;
        submit.textContent = "Email me a sign-in link";
      }
    });

    const note = element("p", "im-auth-note", "The same Swayphics account can be used across the ecosystem. For security, you may need to sign in separately on each Swayphics website.");
    authRoot.append(socialActions, divider, form, note);
  }

  async function beginSocialSignIn(provider, button) {
    const originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = "Connecting…";
    try {
      const result = await client.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: window.location.href.split("#")[0]
        }
      });
      if (result.error) {
        setFeedback("We couldn't start " + (provider === "google" ? "Google" : "Facebook") + " sign-in. Please try email sign-in instead.", true);
      }
    } catch {
      setFeedback("Social sign-in is temporarily unavailable. Please try email sign-in instead.", true);
    } finally {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }

  async function invokeMemoryAction(action, extra = {}) {
    const body = buildInnerMeMemoryRequest(action, {
      surface: "website",
      path: window.location.pathname,
      explicitUserConfirmation: extra.explicit_user_confirmation === true
    });

    const payload = { action: body.action, context: body.context };
    if (action === "innerme_memory_revoke_and_delete") {
      payload.explicit_user_confirmation = body.explicit_user_confirmation;
    }

    const result = await client.functions.invoke("swayphics-ai", buildInnerMeMemoryInvokeOptions(payload));
    if (result.error) {
      throw new Error("The memory-management service is not available on this site yet.");
    }
    if (!result.data || result.data.ok !== true) {
      const message = result.data && result.data.error && typeof result.data.error.message === "string"
        ? result.data.error.message
        : "InnerMe could not complete this request.";
      throw new Error(message);
    }
    return result.data;
  }

  function renderEntry(entry) {
    const card = element("article", "im-entry");
    card.appendChild(element("h4", "", entry.label));
    card.appendChild(element("p", "", entry.value));

    const details = [];
    if (entry.createdAt) details.push("Saved " + formatDate(entry.createdAt));
    if (entry.expiresAt) details.push("Expires " + formatDate(entry.expiresAt));
    if (entry.sourceSurface) details.push("Added through " + entry.sourceSurface);
    if (details.length) card.appendChild(element("small", "", details.join(" · ")));
    return card;
  }

  function downloadExport(entries) {
    const payload = {
      product: "InnerMe",
      exported_at: new Date().toISOString(),
      entries: entries.map(function (entry) {
        return {
          category: entry.category,
          key: entry.key,
          label: entry.label,
          value: entry.value,
          source_surface: entry.sourceSurface,
          created_at: entry.createdAt,
          expires_at: entry.expiresAt
        };
      })
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = element("a");
    link.href = url;
    link.download = "innerme-memory-export-" + new Date().toISOString().slice(0, 10) + ".json";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function renderMemory(snapshot, entries) {
    memoryContent.replaceChildren();

    const view = getInnerMeMemoryViewModel(snapshot);
    const stateCard = element("section", "im-state-card");
    const stateTop = element("div", "im-state-top");
    stateTop.appendChild(element("h2", "", "Memory status"));
    stateTop.appendChild(element("span", "im-state-label", view.enabled ? "Persistent memory enabled" : "Session-only"));
    stateCard.append(stateTop);

    if (view.enabled) {
      stateCard.appendChild(element("p", "", "Persistent memory is enabled for this account. InnerMe can use the structured items shown below, subject to the consent and expiry controls."));
    } else {
      stateCard.appendChild(element("p", "", "Persistent memory is currently unavailable. InnerMe is not saving information for use in future visits through this memory feature."));
      stateCard.appendChild(element("p", "", "The feature will remain off until Swayphics publishes the memory notice, approves a retention period and releases the required controls."));
    }
    memoryContent.appendChild(stateCard);

    const consentSection = element("section", "im-section");
    consentSection.appendChild(element("h3", "", "Consent and retention"));
    consentSection.appendChild(element("p", "", displayConsentStatus(view.consentStatus)));

    if (view.consent && typeof view.consent.expires_at === "string") {
      consentSection.appendChild(element("p", "", "Recorded consent expiry: " + formatDate(view.consent.expires_at) + "."));
    }
    if (!view.enabled) {
      const unavailable = element("p", "", "You cannot grant new persistent-memory consent while this feature is locked. No consent action will be submitted from this page.");
      consentSection.appendChild(unavailable);
      const lockedButton = makeButton("Persistent memory not yet available", "im-button-secondary", null, true);
      lockedButton.setAttribute("aria-describedby", "im-consent-lock-reason");
      unavailable.id = "im-consent-lock-reason";
      consentSection.appendChild(lockedButton);
    } else {
      consentSection.appendChild(element("p", "", "Your memory settings are governed by the current notice and the expiry date shown for each saved item."));
    }
    memoryContent.appendChild(consentSection);

    const entriesSection = element("section", "im-section");
    entriesSection.appendChild(element("h3", "", "Saved information"));
    if (!view.enabled) {
      entriesSection.appendChild(element("p", "", "Saved-memory access is unavailable while the feature is locked. This page will only display saved items after the service is formally released."));
    } else if (!entries.length) {
      entriesSection.appendChild(element("p", "", "No active InnerMe memory items are stored for this account."));
    } else {
      entriesSection.appendChild(element("p", "", "These are the structured items InnerMe is permitted to use for your account."));
      const list = element("div", "im-entry-list");
      entries.forEach(function (entry) { list.appendChild(renderEntry(entry)); });
      entriesSection.appendChild(list);

      const exportButton = makeButton("Download a copy", "im-button-secondary", function () {
        downloadExport(entries);
      });
      const actionRow = element("div", "im-memory-actions");
      actionRow.appendChild(exportButton);
      entriesSection.appendChild(actionRow);
    }
    memoryContent.appendChild(entriesSection);

    const danger = element("section", "im-danger-zone");
    danger.appendChild(element("h3", "", "Delete saved memory"));
    danger.appendChild(element("p", "", "This action revokes your persistent-memory consent and permanently deletes every InnerMe memory item linked to this account. It does not delete your Swayphics account or content you have posted elsewhere in the ecosystem."));
    const deleteButton = makeButton(
      "Revoke consent and delete my memory",
      "im-button-danger",
      async function () {
        const confirmed = window.confirm("Delete all saved InnerMe memory and revoke consent for this account? This cannot be undone.");
        if (!confirmed || state.busy) return;

        state.busy = true;
        deleteButton.disabled = true;
        setFeedback("Deleting saved memory and revoking consent…");
        try {
          const result = await invokeMemoryAction("innerme_memory_revoke_and_delete", {
            explicit_user_confirmation: true
          });
          const deleted = Number.isSafeInteger(result.deleted_entries) ? result.deleted_entries : 0;
          const revoked = Number.isSafeInteger(result.revoked_consents) ? result.revoked_consents : 0;
          setFeedback("Deletion completed. " + deleted + " saved item(s) deleted and " + revoked + " consent record(s) revoked.");
          await loadMemory(state.requestVersion, { announceReady: false });
          memoryContent.focus();
        } catch (error) {
          setFeedback(error && error.message ? error.message : "InnerMe could not delete your saved memory. Please try again.", true);
          deleteButton.disabled = false;
        } finally {
          state.busy = false;
        }
      },
      !view.canRevokeAndDelete || state.busy
    );
    danger.appendChild(deleteButton);
    if (!view.canRevokeAndDelete) {
      danger.appendChild(element("p", "im-auth-note", "There is currently no active consent or saved memory to delete."));
    }
    memoryContent.appendChild(danger);
    memoryContent.setAttribute("aria-busy", "false");
  }

  async function loadMemory(requestVersion, { announceReady = true } = {}) {
    if (!state.user || requestVersion !== state.requestVersion) return;

    setMemoryLoading("Loading your memory settings…");
    try {
      const snapshot = await invokeMemoryAction("innerme_memory_state");
      if (requestVersion !== state.requestVersion || !state.user) return;

      let entries = [];
      if (snapshot.persistent_memory && snapshot.persistent_memory.enabled === true) {
        const readResult = await invokeMemoryAction("innerme_memory_read_entries");
        entries = Array.isArray(readResult.entries)
          ? readResult.entries.map(normalizeInnerMeMemoryEntry).filter(Boolean)
          : [];
      }

      if (requestVersion !== state.requestVersion || !state.user) return;
      state.snapshot = snapshot;
      state.entries = entries;
      renderMemory(snapshot, entries);
      if (announceReady) announce("Memory settings loaded.");
    } catch (error) {
      if (requestVersion !== state.requestVersion || !state.user) return;
      memoryContent.replaceChildren();
      memoryContent.setAttribute("aria-busy", "false");
      const unavailable = element("div", "im-state-card");
      unavailable.appendChild(element("h2", "", "Memory settings are not available yet"));
      unavailable.appendChild(element("p", "", error && error.message
        ? error.message
        : "The memory service could not be reached. Your account has not been changed."));
      memoryContent.appendChild(unavailable);
      memoryContent.appendChild(element("p", "im-auth-note", "No consent, memory or deletion request has been submitted."));
      announce("Memory settings could not be loaded.");
    }
  }

  async function applySession(user) {
    const isSessionTransition = state.userId !== undefined;
    const nextUserId = user && typeof user.id === "string" ? user.id : "";
    if (state.userId === nextUserId) {
      state.user = user || null;
      if (user && user.email) memberEmail.textContent = user.email;
      return;
    }

    state.userId = nextUserId;
    state.user = user || null;
    state.snapshot = null;
    state.entries = [];
    state.requestVersion += 1;

    if (!state.user) {
      renderSignedOut();
      setFeedback("");
      if (isSessionTransition) authTitle.focus();
      return;
    }

    authPanel.hidden = true;
    memoryPanel.hidden = false;
    memberEmail.textContent = state.user.email || "Signed-in Swayphics member";
    setMemoryLoading("Loading your memory settings…");
    setFeedback("");
    await loadMemory(state.requestVersion, { announceReady: !isSessionTransition });
    if (isSessionTransition) memoryContent.focus();
  }

  if (signOutButton) {
    signOutButton.addEventListener("click", async function () {
      signOutButton.disabled = true;
      try {
        const result = await client.auth.signOut();
        if (result.error) setFeedback("We couldn't sign you out. Please try again.", true);
      } catch {
        setFeedback("We couldn't sign you out. Please try again.", true);
      } finally {
        signOutButton.disabled = false;
      }
    });
  }

  client.auth.onAuthStateChange(function (_event, session) {
    authEventVersion += 1;
    const user = session && session.user ? session.user : null;
    window.setTimeout(function () {
      applySession(user);
    }, 0);
  });

  client.auth.getSession().then(async function (result) {
    if (authEventVersion > 0) return;
    if (result.error) {
      renderSignedOut();
      setFeedback("We couldn't verify your sign-in status. Please refresh this page.", true);
      return;
    }
    await applySession(result.data && result.data.session ? result.data.session.user : null);
  }).catch(function () {
    renderSignedOut();
    setFeedback("We couldn't verify your sign-in status. Please refresh this page.", true);
  });
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  startMemorySettings();
}
