(function () {
  "use strict";

  var form = document.getElementById("business-presence-form");
  if (!form) return;

  var result = document.getElementById("presence-result");
  var scoreHeading = document.getElementById("presence-score-heading");
  var scoreText = document.getElementById("presence-score-text");
  var actionList = document.getElementById("presence-actions");
  var copyButton = document.getElementById("presence-copy");
  var resetButton = document.getElementById("presence-reset");
  var status = document.getElementById("presence-status");
  var latestPlan = "";

  function trackCompletion(band, gaps) {
    if (typeof window.swayphicsInsightsTrack !== "function") return;
    window.swayphicsInsightsTrack("business_presence_check_complete", {
      result_band: band,
      improvement_areas: gaps.join(",").slice(0, 100)
    });
  }

  function makeActionItem(message, href, linkText) {
    var item = document.createElement("li");
    var text = document.createElement("span");
    text.textContent = message + " ";
    item.appendChild(text);
    if (href) {
      var link = document.createElement("a");
      link.href = href;
      link.textContent = linkText || "Read the guide";
      item.appendChild(link);
    }
    return item;
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;

    var score = 0;
    var gaps = [];
    var groups = Array.prototype.slice.call(form.querySelectorAll("[data-check-category]"));
    var recommendations = [];

    groups.forEach(function (group) {
      var selected = group.querySelector('input[type="radio"]:checked');
      var value = selected ? Number(selected.value) : 0;
      score += value;
      if (value < 2) {
        var category = group.getAttribute("data-check-category");
        gaps.push(category);
        recommendations.push({
          message: group.getAttribute("data-action") || "Review this part of your customer journey.",
          href: group.getAttribute("data-guide") || ""
        });
      }
    });

    var band;
    var heading;
    var summary;
    if (score <= 6) {
      band = "foundation";
      heading = "Build the foundations first";
      summary = "Your answers suggest that customers may be missing important information or running into friction before they contact you. Start with the highest-priority actions below.";
    } else if (score <= 11) {
      band = "improve";
      heading = "Make the path to choosing you clearer";
      summary = "Several parts of your online presence are in place. The next step is to close the gaps that make it harder for customers to trust, contact or choose the business.";
    } else {
      band = "maintain";
      heading = "A solid base. Keep it consistent.";
      summary = "Your answers suggest that most essentials are covered. Keep information accurate, review the customer journey regularly and improve the areas that change over time.";
    }

    scoreHeading.textContent = heading;
    scoreText.textContent = "Your checklist result: " + score + " out of 16. " + summary;
    actionList.replaceChildren();
    if (!recommendations.length) {
      actionList.appendChild(makeActionItem("Keep checking your details, reviews and contact routes at least once a month.", "/insights/google-business-profile-local-visibility/", "Review the visibility guide"));
      actionList.appendChild(makeActionItem("Ask a new customer to test the experience on a phone and tell you where they hesitate.", "/insights/website-checklist-for-small-business/", "Use the website checklist"));
    } else {
      recommendations.forEach(function (action) {
        actionList.appendChild(makeActionItem(action.message, action.href, "Read the related guide"));
      });
    }

    var lines = [
      "Swayphics Insights | Business Presence Check",
      "Result: " + score + " / 16 - " + heading,
      "",
      "My next actions:"
    ];
    Array.prototype.forEach.call(actionList.children, function (item, index) {
      lines.push((index + 1) + ". " + item.textContent.trim());
    });
    lines.push("", "This is a self-assessment checklist, not an external website audit or a Google ranking score.");
    latestPlan = lines.join("\n");

    result.hidden = false;
    result.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    status.textContent = "Your result is ready. Your answers stay in this browser and are not submitted.";
    trackCompletion(band, gaps);
  });

  if (copyButton) {
    copyButton.addEventListener("click", async function () {
      if (!latestPlan) return;
      try {
        await navigator.clipboard.writeText(latestPlan);
        status.textContent = "Your action plan has been copied.";
      } catch (error) {
        status.textContent = "Copy is unavailable in this browser. You can select the action plan above and copy it.";
      }
    });
  }

  if (resetButton) {
    resetButton.addEventListener("click", function () {
      form.reset();
      result.hidden = true;
      latestPlan = "";
      status.textContent = "Your answers have been cleared.";
      form.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
})();