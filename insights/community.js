(function () {
  "use strict";

  var SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  var SUPABASE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  var root = document.querySelector(".insights-community");
  if (!root) return;
  if (!window.supabase || !window.supabase.createClient) {
    var unavailable = root.querySelector("[data-community-status]");
    if (unavailable) unavailable.textContent = "The community is temporarily unavailable. Please try again later.";
    return;
  }

  var articleSlug = root.getAttribute("data-article-slug") || "";
  var client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  var state = { user: null, profile: null, isAdmin: false, comments: [], reviews: [], sort: "newest", replyTo: null };
  var authPanel = root.querySelector("[data-auth-panel]");
  var reviewComposer = root.querySelector("[data-review-composer]");
  var reviewList = root.querySelector("[data-review-list]");
  var commentComposer = root.querySelector("[data-comment-composer]");
  var commentList = root.querySelector("[data-comment-list]");
  var summary = root.querySelector("[data-community-summary]");
  var status = root.querySelector("[data-community-status]");

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function button(label, className, action) {
    var node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }
  var toastTimer = null;
  function message(text, isError) {
    if (!status) return;
    if (toastTimer) window.clearTimeout(toastTimer);
    status.textContent = text || "";
    status.classList.toggle("is-error", !!isError);
    status.classList.toggle("is-visible", !!text);
    status.setAttribute("role", isError ? "alert" : "status");
    status.setAttribute("aria-live", isError ? "assertive" : "polite");
    if (text) {
      toastTimer = window.setTimeout(function () {
        status.classList.remove("is-visible");
      }, isError ? 7000 : 4500);
    }
  }
  function formatDate(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", year: "numeric" }).format(date);
  }
  function initials(name) {
    return String(name || "Member").trim().split(/\s+/).slice(0, 2).map(function (part) {
      return part.charAt(0).toUpperCase();
    }).join("");
  }
  function safeName(profile, user) {
    return profile && profile.display_name ? profile.display_name : (user && user.email ? user.email.split("@")[0] : "Member");
  }
  function signedInPrompt() {
    message("Sign in with your email to take part in the discussion.");
    if (authPanel) authPanel.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function saveDisplayName(displayName) {
    var cleanName = String(displayName || "").trim();
    if (cleanName.length < 2 || cleanName.length > 40) {
      message("Your display name must contain between 2 and 40 characters.", true);
      return false;
    }
    var authUpdate = await client.auth.updateUser({ data: { display_name: cleanName } });
    if (authUpdate.error) {
      message("We couldn't update your account name. " + authUpdate.error.message, true);
      return false;
    }
    state.user = authUpdate.data.user || state.user;
    var profileUpdate = await client.from("insights_profiles")
      .upsert({ user_id: state.user.id, display_name: cleanName }, { onConflict: "user_id" })
      .select("user_id,display_name").single();
    if (profileUpdate.error) {
      message("Your account name was updated, but the community profile could not be saved. Please try again.", true);
      return false;
    }
    state.profile = profileUpdate.data;
    renderAuth();
    await loadCommunity();
    message("Your display name has been updated.");
    return true;
  }

  async function loadProfile() {
    state.profile = null;
    state.isAdmin = false;
    if (!state.user) return;

    var email = state.user.email || "";
    var result = await client.from("insights_profiles")
      .select("user_id,display_name").eq("user_id", state.user.id).maybeSingle();
    if (!result.error) state.profile = result.data;
    if (!state.profile) {
      var metadataName = state.user.user_metadata && state.user.user_metadata.display_name
        ? String(state.user.user_metadata.display_name).trim() : "";
      var fallbackName = metadataName.length >= 2 ? metadataName : (email ? email.split("@")[0] : "Reader");
      var createdProfile = await client.from("insights_profiles")
        .upsert({ user_id: state.user.id, display_name: fallbackName.slice(0, 40) }, { onConflict: "user_id" })
        .select("user_id,display_name").single();
      if (!createdProfile.error) state.profile = createdProfile.data;
    }
    var admin = await client.rpc("is_swayphics_admin");
    state.isAdmin = !admin.error && admin.data === true;
  }

  function renderAuth() {
    if (!authPanel) return;
    authPanel.replaceChildren();
    if (state.user) {
      var signed = el("div", "community-signed-in");
      var identity = el("div", "community-identity");
      identity.appendChild(el("span", "community-avatar", initials(safeName(state.profile, state.user))));
      var who = el("div");
      who.appendChild(el("strong", "", safeName(state.profile, state.user)));
      who.appendChild(el("span", "community-muted", "Signed in"));
      identity.appendChild(who);
      signed.appendChild(identity);
      var actions = el("div", "community-profile-actions");
      actions.appendChild(button("Change display name", "community-text-button", function () {
        var editForm = el("form", "community-auth-form");
        var editName = el("input");
        editName.type = "text";
        editName.name = "display_name";
        editName.maxLength = 40;
        editName.required = true;
        editName.value = safeName(state.profile, state.user);
        editName.setAttribute("aria-label", "New display name");
        var save = el("button", "community-primary-button", "Save display name");
        save.type = "submit";
        editForm.append(editName, save);
        editForm.addEventListener("submit", async function (event) {
          event.preventDefault();
          save.disabled = true;
          await saveDisplayName(editName.value);
          save.disabled = false;
        });
        authPanel.replaceChildren(signed, editForm);
        editName.focus();
      }));
      actions.appendChild(button("Sign out", "community-text-button", async function () {
        var result = await client.auth.signOut();
        if (result.error) message(result.error.message, true);
      }));
      signed.appendChild(actions);
      authPanel.appendChild(signed);
      return;
    }

    var authOptions = el("div", "community-auth-options");
    authOptions.appendChild(el("div", "community-auth-copy", "Sign in or create an account to join the conversation. Your display name and community contributions are saved to your account."));

    async function startSocialSignIn(provider, socialButton) {
      socialButton.disabled = true;
      var originalLabel = socialButton.getAttribute("data-label") || socialButton.textContent;
      socialButton.textContent = "Connecting...";
      try {
        var result = await client.auth.signInWithOAuth({
          provider: provider,
          options: {
            redirectTo: window.location.href.split("#")[0]
          }
        });
        if (result.error) message("We couldn't start " + (provider === "google" ? "Google" : "Facebook") + " sign-in. " + result.error.message, true);
      } catch (error) {
        message(error && error.message ? error.message : "Social sign-in is temporarily unavailable. Please try again.", true);
      } finally {
        socialButton.disabled = false;
        socialButton.textContent = originalLabel;
      }
    }

    var googleButton = el("button", "community-social-button community-social-google", "Continue with Google");
    googleButton.type = "button";
    googleButton.setAttribute("data-label", "Continue with Google");
    googleButton.addEventListener("click", function () { startSocialSignIn("google", googleButton); });
    var facebookButton = el("button", "community-social-button community-social-facebook", "Continue with Facebook");
    facebookButton.type = "button";
    facebookButton.setAttribute("data-label", "Continue with Facebook");
    facebookButton.addEventListener("click", function () { startSocialSignIn("facebook", facebookButton); });
    authOptions.append(googleButton, facebookButton);
    authOptions.appendChild(el("div", "community-auth-divider", "Or continue with email"));

    var form = el("form", "community-auth-form");
    var email = el("input");
    email.type = "email";
    email.name = "email";
    email.required = true;
    email.autocomplete = "email";
    email.placeholder = "Email address";
    email.setAttribute("aria-label", "Email address");
    var submit = el("button", "community-primary-button", "Email me a sign-in link");
    submit.type = "submit";
    form.append(email, submit);
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      var address = email.value.trim();
      if (!address) return;
      submit.disabled = true;
      submit.textContent = "Sending link...";
      try {
        var result = await client.auth.signInWithOtp({
          email: address,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: window.location.href.split("#")[0]
          }
        });
        if (result.error) {
          message(result.error.message, true);
        } else {
          message("Check your inbox for a secure sign-in link. Your saved display name will be restored when you confirm it.");
        }
      } catch (error) {
        message(error && error.message ? error.message : "We couldn't send your sign-in link. Please try again.", true);
      } finally {
        submit.disabled = false;
        submit.textContent = "Email me a sign-in link";
      }
    });
    authPanel.append(authOptions, form);
  }

  function renderSummary() {
    if (!summary) return;
    var count = state.reviews.length;
    var average = count ? state.reviews.reduce(function (sum, item) { return sum + item.rating; }, 0) / count : 0;
    summary.replaceChildren();
    var rating = el("div", "community-rating-score");
    rating.appendChild(el("strong", "", count ? average.toFixed(1) : "New"));
    rating.appendChild(el("span", "community-rating-stars", count ? "★".repeat(Math.round(average)) + "☆".repeat(5 - Math.round(average)) : "Not rated yet"));
    summary.appendChild(rating);
    summary.appendChild(el("p", "community-muted", count + (count === 1 ? " reader review" : " reader reviews")));
  }

  function renderReviewComposer() {
    if (!reviewComposer) return;
    reviewComposer.replaceChildren();
    if (!state.user) {
      reviewComposer.appendChild(el("p", "community-muted", "Sign in to leave a review."));
      reviewComposer.appendChild(button("Sign in to review", "community-outline-button", signedInPrompt));
      return;
    }
    var existing = state.reviews.find(function (review) { return review.author_id === state.user.id; });
    var form = el("form", "community-review-form");
    form.appendChild(el("p", "community-muted", existing ? "Update your review" : "How useful was this article?"));
    var rating = el("input", "community-rating-value");
    rating.type = "hidden";
    rating.name = "rating";
    rating.value = existing ? String(existing.rating) : "0";

    var ratingControl = el("div", "community-star-rating");
    ratingControl.setAttribute("role", "group");
    ratingControl.setAttribute("aria-label", "Choose a rating from one to five stars");
    var ratingButtons = [];
    var ratingFeedback = el("span", "community-rating-feedback", existing ? existing.rating + (existing.rating === 1 ? " star selected" : " stars selected") : "Select a star rating");
    ratingFeedback.setAttribute("aria-live", "polite");

    function paintRating(value) {
      ratingButtons.forEach(function (starButton, index) {
        var active = index < value;
        starButton.classList.toggle("is-filled", active);
        starButton.setAttribute("aria-pressed", String(value === index + 1));
      });
    }
    function previewRating(value) {
      paintRating(value);
      ratingFeedback.textContent = value ? value + (value === 1 ? " star" : " stars") : "Select a star rating";
    }
    for (var i = 1; i <= 5; i++) {
      (function (value) {
        var starButton = el("button", "community-star-button");
        starButton.type = "button";
        starButton.setAttribute("aria-label", value + (value === 1 ? " star" : " stars"));
        starButton.setAttribute("aria-pressed", String(!!existing && existing.rating === value));
        starButton.setAttribute("data-rating", String(value));
        starButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8 14.85 8.58l6.38.93-4.62 4.5 1.09 6.36L12 17.36l-5.7 3.01 1.09-6.36-4.62-4.5 6.38-.93L12 2.8Z"/></svg>';
        starButton.addEventListener("click", function () {
          rating.value = String(value);
          previewRating(value);
          ratingControl.classList.remove("has-selection");
          window.requestAnimationFrame(function () { ratingControl.classList.add("has-selection"); });
        });
        starButton.addEventListener("mouseenter", function () { previewRating(value); });
        starButton.addEventListener("focus", function () { previewRating(value); });
        starButton.addEventListener("keydown", function (event) {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          event.preventDefault();
          var next = Math.max(1, Math.min(5, value + (event.key === "ArrowRight" ? 1 : -1)));
          ratingButtons[next - 1].focus();
        });
        ratingButtons.push(starButton);
        ratingControl.appendChild(starButton);
      })(i);
    }
    ratingControl.addEventListener("mouseleave", function () {
      var selected = Number(rating.value);
      previewRating(selected);
    });
    ratingControl.addEventListener("focusout", function (event) {
      if (!ratingControl.contains(event.relatedTarget)) previewRating(Number(rating.value));
    });
    paintRating(existing ? existing.rating : 0);
    ratingControl.appendChild(ratingFeedback);
    var title = el("input");
    title.name = "title";
    title.maxLength = 100;
    title.placeholder = "Review title (optional)";
    title.value = existing && existing.title ? existing.title : "";
    title.setAttribute("aria-label", "Review title");
    var body = el("textarea");
    body.name = "body";
    body.required = true;
    body.minLength = 10;
    body.maxLength = 1600;
    body.rows = 4;
    body.placeholder = "What did you find useful, unclear or worth discussing?";
    body.value = existing ? existing.body : "";
    body.setAttribute("aria-label", "Your review");
    var submit = el("button", "community-primary-button", existing ? "Update review" : "Publish review");
    submit.type = "submit";
    form.append(ratingControl, rating, title, body, submit);
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      if (Number(rating.value) < 1 || Number(rating.value) > 5) {
        message("Choose a star rating before publishing your review.", true);
        return;
      }
      submit.disabled = true;
      var payload = {
        article_slug: articleSlug,
        author_id: state.user.id,
        rating: Number(rating.value),
        title: title.value.trim() || null,
        body: body.value.trim(),
        status: "published"
      };
      var result = await client.from("insights_article_reviews").upsert(payload, { onConflict: "article_slug,author_id" }).select().single();
      submit.disabled = false;
      if (result.error) message(result.error.message, true);
      else {
        message("Your review has been published.");
        await loadCommunity();
      }
    });
    reviewComposer.appendChild(form);
  }

  function renderReviews() {
    if (!reviewList) return;
    reviewList.replaceChildren();
    if (!state.reviews.length) {
      reviewList.appendChild(el("p", "community-empty", "No reviews yet. Be the first to share what you thought."));
      return;
    }
    state.reviews.forEach(function (review) {
      var card = el("article", "community-review");
      var top = el("div", "community-review-top");
      top.appendChild(el("strong", "", review.insights_profiles ? review.insights_profiles.display_name : "Member"));
      top.appendChild(el("span", "community-muted", formatDate(review.created_at)));
      card.appendChild(top);
      card.appendChild(el("div", "community-review-stars", "★".repeat(review.rating) + "☆".repeat(5 - review.rating)));
      if (review.title) card.appendChild(el("h4", "", review.title));
      card.appendChild(el("p", "", review.body));
      if (state.isAdmin && review.status === "published") {
        card.appendChild(button("Hide review", "community-text-button", async function () {
          var result = await client.from("insights_article_reviews").update({ status: "hidden" }).eq("id", review.id);
          if (result.error) message(result.error.message, true); else await loadCommunity();
        }));
      }
      reviewList.appendChild(card);
    });
  }

  function commentCard(comment, replies) {
    var card = el("article", "community-comment");
    var top = el("div", "community-comment-top");
    var identity = el("div", "community-identity");
    identity.appendChild(el("span", "community-avatar", initials(comment.insights_profiles ? comment.insights_profiles.display_name : "Member")));
    var who = el("div");
    who.appendChild(el("strong", "", comment.insights_profiles ? comment.insights_profiles.display_name : "Member"));
    who.appendChild(el("span", "community-muted", formatDate(comment.created_at)));
    identity.appendChild(who);
    top.appendChild(identity);
    card.appendChild(top);
    card.appendChild(el("p", "community-comment-body", comment.body));

    var actions = el("div", "community-comment-actions");
    var likes = comment.insights_comment_likes || [];
    var liked = state.user && likes.some(function (like) { return like.user_id === state.user.id; });
    if (!state.user || state.user.id !== comment.author_id) {
      actions.appendChild(button((liked ? "Liked" : "Like") + " · " + likes.length, liked ? "community-action-button is-active" : "community-action-button", async function () {
      if (!state.user) return signedInPrompt();
      var result = liked
        ? await client.from("insights_comment_likes").delete().eq("comment_id", comment.id).eq("user_id", state.user.id)
        : await client.from("insights_comment_likes").insert({ comment_id: comment.id, user_id: state.user.id });
      if (result.error) message(result.error.message, true); else await loadCommunity();
      }));
    }
    if (!comment.parent_id) {
      actions.appendChild(button("Reply", "community-action-button", function () {
        if (!state.user) return signedInPrompt();
        state.replyTo = state.replyTo === comment.id ? null : comment.id;
        renderComments();
      }));
    }
    if (state.isAdmin) {
      actions.appendChild(button("Hide", "community-action-button", async function () {
        var result = await client.from("insights_comments").update({ status: "hidden" }).eq("id", comment.id);
        if (result.error) message(result.error.message, true); else { message("Comment hidden from public view."); await loadCommunity(); }
      }));
    } else if (state.user && state.user.id === comment.author_id) {
      actions.appendChild(button("Delete", "community-action-button", async function () {
        if (!window.confirm("Delete this comment and its replies?")) return;
        var result = await client.from("insights_comments").delete().eq("id", comment.id);
        if (result.error) message(result.error.message, true); else await loadCommunity();
      }));
    }
    if (state.user && state.user.id !== comment.author_id) {
      actions.appendChild(button("Report", "community-action-button", async function () {
        var reason = window.prompt("Why are you reporting this comment? Enter spam, harassment, hate, misinformation, personal_information or other.");
        if (!reason) return;
        reason = reason.trim().toLowerCase();
        var allowed = ["spam","harassment","hate","misinformation","personal_information","other"];
        if (allowed.indexOf(reason) === -1) return message("Choose one of the listed report reasons.", true);
        var result = await client.from("insights_comment_reports").insert({ comment_id: comment.id, reporter_id: state.user.id, reason: reason });
        if (result.error) message(result.error.code === "23505" ? "You have already reported this comment." : result.error.message, true);
        else message("Thank you. The report has been sent for review.");
      }));
    }
    card.appendChild(actions);

    if (state.replyTo === comment.id) {
      var replyForm = el("form", "community-reply-form");
      var reply = el("textarea");
      reply.required = true;
      reply.maxLength = 2000;
      reply.rows = 2;
      reply.placeholder = "Write a thoughtful reply...";
      reply.setAttribute("aria-label", "Your reply");
      var send = el("button", "community-primary-button", "Post reply");
      send.type = "submit";
      replyForm.append(reply, send);
      replyForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        send.disabled = true;
        var result = await client.from("insights_comments").insert({
          article_slug: articleSlug, parent_id: comment.id, author_id: state.user.id, body: reply.value.trim(), status: "published"
        });
        send.disabled = false;
        if (result.error) message(result.error.message, true);
        else { state.replyTo = null; message("Your reply has been posted."); await loadCommunity(); }
      });
      card.appendChild(replyForm);
    }

    if (replies && replies.length) {
      var replyList = el("div", "community-replies");
      replies.forEach(function (replyItem) { replyList.appendChild(commentCard(replyItem, [])); });
      card.appendChild(replyList);
    }
    return card;
  }

  function renderComments() {
    if (!commentList) return;
    commentList.replaceChildren();
    var roots = state.comments.filter(function (comment) { return !comment.parent_id; });
    if (state.sort === "popular") {
      roots.sort(function (a, b) { return (b.insights_comment_likes || []).length - (a.insights_comment_likes || []).length; });
    } else {
      roots.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
    }
    if (!roots.length) {
      commentList.appendChild(el("p", "community-empty", "No comments yet. Start a constructive conversation."));
      return;
    }
    roots.forEach(function (comment) {
      var replies = state.comments.filter(function (item) { return item.parent_id === comment.id; });
      commentList.appendChild(commentCard(comment, replies));
    });
  }

  function renderCommentComposer() {
    if (!commentComposer) return;
    commentComposer.replaceChildren();
    if (!state.user) {
      commentComposer.appendChild(el("p", "community-muted", "Sign in to leave a comment or reply."));
      commentComposer.appendChild(button("Sign in to comment", "community-outline-button", signedInPrompt));
      return;
    }
    var form = el("form", "community-comment-form");
    var textarea = el("textarea");
    textarea.name = "comment";
    textarea.required = true;
    textarea.maxLength = 2000;
    textarea.rows = 3;
    textarea.placeholder = "Add something useful to the conversation...";
    textarea.setAttribute("aria-label", "Write a comment");
    var submit = el("button", "community-primary-button", "Post comment");
    submit.type = "submit";
    form.append(textarea, submit);
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      submit.disabled = true;
      var result = await client.from("insights_comments").insert({
        article_slug: articleSlug, author_id: state.user.id, body: textarea.value.trim(), status: "published"
      });
      submit.disabled = false;
      if (result.error) message(result.error.message, true);
      else { textarea.value = ""; message("Your comment has been posted."); await loadCommunity(); }
    });
    commentComposer.appendChild(form);
  }

  async function loadCommunity() {
    var reviewResult = await client.from("insights_article_reviews")
      .select("id,article_slug,author_id,rating,title,body,status,created_at,updated_at,insights_profiles!insights_article_reviews_author_id_fkey(display_name)")
      .eq("article_slug", articleSlug).eq("status", "published").order("created_at", { ascending: false });
    var commentResult = await client.from("insights_comments")
      .select("id,article_slug,parent_id,author_id,body,status,created_at,updated_at,insights_profiles!insights_comments_author_id_fkey(display_name),insights_comment_likes(user_id)")
      .eq("article_slug", articleSlug).eq("status", "published").order("created_at", { ascending: true });
    if (reviewResult.error || commentResult.error) {
      message("The discussion is temporarily unavailable. Please try again later.", true);
      return;
    }
    state.reviews = reviewResult.data || [];
    state.comments = commentResult.data || [];
    renderSummary();
    renderReviewComposer();
    renderReviews();
    renderCommentComposer();
    renderComments();
  }

  var sortBar = root.querySelector("[data-comment-sort]");
  if (sortBar) {
    sortBar.addEventListener("change", function () {
      state.sort = sortBar.value;
      renderComments();
    });
  }
  var refresh = root.querySelector("[data-community-refresh]");
  if (refresh) refresh.addEventListener("click", loadCommunity);

  client.auth.onAuthStateChange(function (_event, session) {
    state.user = session && session.user ? session.user : null;
    Promise.resolve().then(async function () {
      await loadProfile();
      renderAuth();
      await loadCommunity();
    });
  });
  client.auth.getSession().then(async function (result) {
    state.user = result.data && result.data.session ? result.data.session.user : null;
    await loadProfile();
    renderAuth();
    await loadCommunity();
  });
})();

/* Load The Swayphics Edit signup on article pages. */
(function(){var l=document.createElement("link");l.rel="stylesheet";l.href="/insights/newsletter.css?v=20261221-prominent-feedback-1";document.head.appendChild(l);var s=document.createElement("script");s.src="/insights/newsletter.js?v=20261218-1";s.defer=true;document.body.appendChild(s)})();
