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

  previewButton.addEventListener("click", () => {
    const business = identifier.value.trim();
    const area = location.value.trim();

    if (!business || !area) {
      renderMessage("Two details are needed", [
        "Enter a business name or public URL and its town, city or area.",
        "Nothing has been searched or sent."
      ]);
      if (!business) identifier.focus();
      else location.focus();
      return;
    }

    renderMessage("Discovery preview only", [
      "Business identifier supplied: " + business,
      "Location supplied: " + area,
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
