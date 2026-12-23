"use strict";

(() => {
  const identifier = document.getElementById("business-identifier");
  const location = document.getElementById("business-location");
  const previewButton = document.getElementById("preview-discovery");
  const clearButton = document.getElementById("clear-discovery");
  const status = document.getElementById("discovery-status");

  if (!identifier || !location || !previewButton || !clearButton || !status) return;

  function renderMessage(title, messages) {
    const heading = document.createElement("h3");
    heading.textContent = title;
    status.replaceChildren(heading);

    for (const message of messages) {
      const paragraph = document.createElement("p");
      paragraph.textContent = message;
      status.append(paragraph);
    }

    status.hidden = false;
  }

  const discoveryCore = window.BOFDiscoveryCore;
  if (!discoveryCore || typeof discoveryCore.validateIntake !== "function") {
    previewButton.disabled = true;
    renderMessage("Preview unavailable", [
      "The local validation component could not be loaded. Refresh the page or try again later.",
      "No search has been performed and no details have been sent."
    ]);
    return;
  }

  previewButton.addEventListener("click", () => {
    const validation = discoveryCore.validateIntake({
      identifier: identifier.value,
      location: location.value
    });

    if (!validation.ok) {
      renderMessage("Check the business details", [
        ...validation.errors,
        "Nothing has been searched or sent."
      ]);
      if (!identifier.value.trim() || identifier.value.trim().length > 500) {
        identifier.focus();
      } else {
        location.focus();
      }
      return;
    }

    const business = validation.value.identifier;
    const area = validation.value.location;
    const identifierType = validation.value.identifier_type === "public_url"
      ? "Public URL"
      : "Business name";

    renderMessage("Discovery preview only", [
      identifierType + " supplied: " + business,
      "Location supplied: " + area,
      "Your details passed local input validation.",
      "No candidate search or public-source inspection has taken place.",
      "The finished BOF will ask you to confirm the correct business before reporting findings. This preview does not transmit or retain these details."
    ]);
  });

  clearButton.addEventListener("click", () => {
    identifier.value = "";
    location.value = "";
    status.replaceChildren();
    status.hidden = true;
    identifier.focus();
  });
})();
