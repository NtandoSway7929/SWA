(function () {
  "use strict";

  function track(name, parameters) {
    if (typeof window.swayphicsInsightsTrack === "function") {
      window.swayphicsInsightsTrack(name, parameters || {});
    }
  }

  var search = document.getElementById("insights-search");
  if (search) {
    var cards = Array.prototype.slice.call(document.querySelectorAll("[data-insights-card]"));
    var resultCount = document.getElementById("insights-search-count");
    var emptyState = document.getElementById("insights-search-empty");

    search.addEventListener("input", function () {
      var query = search.value.trim().toLowerCase();
      var visible = 0;
      cards.forEach(function (card) {
        var text = (card.getAttribute("data-search-text") || card.textContent || "").toLowerCase();
        var matches = !query || text.indexOf(query) !== -1;
        card.hidden = !matches;
        if (matches) visible += 1;
      });
      if (resultCount) resultCount.textContent = query ? visible + (visible === 1 ? " result" : " results") : "All articles";
      if (emptyState) emptyState.hidden = visible !== 0;
    });

    // Record only a general topic category and result count. Never send raw search text.
    var lastTrackedQuery = "";
    function classifySearchTopic(query) {
      if (/google|maps|business profile|local search|visibility|seo|near me/.test(query)) return "google_visibility";
      if (/review|rating|reputation|feedback/.test(query)) return "reviews_reputation";
      if (/brand|branding|logo|identity/.test(query)) return "branding_identity";
      if (/website|web design|mobile|ecommerce|e-commerce|online store|pages/.test(query)) return "websites";
      if (/marketing|advertis|promot|customer|lead|sales/.test(query)) return "marketing_growth";
      if (/whatsapp|facebook|instagram|tiktok|social/.test(query)) return "social_and_messaging";
      return "other";
    }

    function trackSearchDemand() {
      var query = search.value.trim().toLowerCase();
      if (!query || query === lastTrackedQuery) return;
      lastTrackedQuery = query;
      var visible = cards.filter(function (card) { return !card.hidden; }).length;
      track("insights_internal_search", {
        topic_category: classifySearchTopic(query),
        result_count: visible,
        results_found: visible > 0
      });
    }

    search.addEventListener("change", trackSearchDemand);
    search.addEventListener("keydown", function (event) {
      if (event.key === "Enter") trackSearchDemand();
    });
  }

  var articleSlug = document.body.getAttribute("data-article-slug");
  if (articleSlug) {
    var activeSeconds = 0;
    var lastTick = Date.now();
    var engagedSent = false;
    window.setInterval(function () {
      var now = Date.now();
      if (!document.hidden) activeSeconds += Math.max(0, Math.min(5, (now - lastTick) / 1000));
      lastTick = now;
      if (!engagedSent && activeSeconds >= 25) {
        engagedSent = true;
        track("insights_article_engaged", { article_slug: articleSlug, reading_time_band: "25_seconds" });
      }
    }, 5000);

    var scrollMilestones = [50, 90];
    var reached = {};
    var ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        ticking = false;
        var total = document.documentElement.scrollHeight - window.innerHeight;
        if (total <= 0) return;
        var percent = Math.round((window.scrollY / total) * 100);
        scrollMilestones.forEach(function (milestone) {
          if (!reached[milestone] && percent >= milestone) {
            reached[milestone] = true;
            track("insights_read_progress", { article_slug: articleSlug, scroll_percent: milestone });
          }
        });
      });
    }, { passive: true });
  }

  document.querySelectorAll("[data-insights-video]").forEach(function (link) {
    link.addEventListener("click", function () {
      track("insights_video_open", {
        article_slug: articleSlug || "resource_centre",
        video_id: link.getAttribute("data-insights-video") || "unknown"
      });
    });
  });

  document.querySelectorAll("[data-insights-track]").forEach(function (element) {
    element.addEventListener("click", function () {
      track(element.getAttribute("data-insights-track"), {
        source: articleSlug || "insights_home"
      });
    });
  });

  var shareButton = document.querySelector("[data-insights-share]");
  var shareStatus = document.querySelector("[data-insights-share-status]");
  if (shareButton) {
    shareButton.addEventListener("click", async function () {
      var shareData = {
        title: document.title,
        text: document.querySelector('meta[name="description"]')?.content || "Read this Swayphics Insights guide.",
        url: window.location.href.split("#")[0]
      };
      try {
        if (navigator.share) {
          await navigator.share(shareData);
          track("insights_article_share", { article_slug: articleSlug || "unknown", share_method: "native" });
          if (shareStatus) shareStatus.textContent = "Share sheet opened.";
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(shareData.url);
          track("insights_article_share", { article_slug: articleSlug || "unknown", share_method: "copy_link" });
          if (shareStatus) shareStatus.textContent = "Article link copied.";
        } else {
          if (shareStatus) shareStatus.textContent = "Copy this page address from your browser to share it.";
        }
      } catch (error) {
        if (error && error.name !== "AbortError" && shareStatus) {
          shareStatus.textContent = "Sharing was unavailable. You can copy this page address from your browser.";
        }
      }
    });
  }
})();