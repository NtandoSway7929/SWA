(() => {
  "use strict";

  const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  const API_URL = SUPABASE_URL + "/functions/v1/swayphics-bookings";
  const TIME_ZONE = "Africa/Johannesburg";
  const MINIMUM_NOTICE_MS = 24 * 60 * 60 * 1000;
  const TYPES = {
    "introductory-consultation": "Introductory Consultation",
    "brand-design-consultation": "Brand & Design Consultation",
    "website-digital-consultation": "Website & Digital Consultation",
    "general-project-consultation": "General Project Consultation"
  };

  const CHANNELS = {
    "google-meet": "Google Meet",
    "whatsapp": "WhatsApp",
    "phone-call": "Phone call"
  };

  const typeButtons = Array.from(document.querySelectorAll("[data-appointment-type]"));
  const channelInputs = Array.from(document.querySelectorAll('input[name="discussion-channel"]'));
  const phoneInput = document.getElementById("phone");
  const phoneLabel = document.getElementById("phone-label");
  const phoneHint = document.getElementById("phone-hint");
  const selectedChannelSummary = document.getElementById("selected-channel-summary");
  const dateInput = document.getElementById("booking-date");
  const slotGrid = document.getElementById("booking-slots");
  const slotMessage = document.getElementById("slot-message");
  const selectedSummary = document.getElementById("selected-summary");
  const selectedTimeSummary = document.getElementById("selected-time-summary");
  const form = document.getElementById("booking-form");
  const submitButton = document.getElementById("submit-booking");
  const formStatus = document.getElementById("form-status");
  const successPanel = document.getElementById("booking-success");
  const successDetails = document.getElementById("success-details");
  const successReference = document.getElementById("success-reference");

  let selectedType = "introductory-consultation";
  let selectedChannel = "";
  let selectedTime = "";
  let requestSequence = 0;

  function headers() {
    return {
      "apikey": SUPABASE_PUBLISHABLE_KEY,
      "Authorization": "Bearer " + SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json"
    };
  }

  function sastDateAt(timestamp) {
    return new Date(timestamp + (2 * 60 * 60 * 1000)).toISOString().slice(0, 10);
  }

  function todayInSast() {
    return sastDateAt(Date.now());
  }

  function addDays(dateValue, days) {
    const parts = dateValue.split("-").map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days)).toISOString().slice(0, 10);
  }

  function dayOfWeek(dateValue) {
    return new Date(dateValue + "T12:00:00+02:00").getUTCDay();
  }

  function nextWeekday(dateValue) {
    let candidate = dateValue;
    while (dayOfWeek(candidate) === 0 || dayOfWeek(candidate) === 6) {
      candidate = addDays(candidate, 1);
    }
    return candidate;
  }

  function formatDate(dateValue) {
    const [year, month, day] = dateValue.split("-").map(Number);
    return new Intl.DateTimeFormat("en-ZA", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: TIME_ZONE
    }).format(new Date(Date.UTC(year, month - 1, day, 12, 0, 0)));
  }

  function setStatus(message, state) {
    formStatus.textContent = message || "";
    if (state) formStatus.dataset.state = state;
    else delete formStatus.dataset.state;
  }

  function updateChannelRequirements() {
    const requiresPhone = selectedChannel === "whatsapp" || selectedChannel === "phone-call";
    phoneInput.required = requiresPhone;
    phoneLabel.textContent = requiresPhone ? "Phone number *" : "Phone number";
    phoneHint.textContent = requiresPhone
      ? "Required so we can reach you for this discussion."
      : "Optional for Google Meet. Required for WhatsApp or a phone call.";
    selectedChannelSummary.textContent = selectedChannel
      ? "Discussion channel · " + CHANNELS[selectedChannel]
      : "Choose a discussion channel.";
  }

  function updateSummary() {
    const label = TYPES[selectedType];
    typeButtons.forEach((button) => {
      const indicator = button.querySelector(".option-status");
      if (indicator) {
        indicator.textContent = button.dataset.appointmentType === selectedType ? "Selected" : "";
      }
    });
    selectedSummary.querySelector("strong").textContent = label;
    selectedTimeSummary.textContent = selectedTime
      ? formatDate(dateInput.value) + " · " + selectedTime + " SAST"
      : "Select an available time.";
    submitButton.disabled = !selectedTime || !selectedChannel;
  }

  function selectType(type) {
    if (!Object.prototype.hasOwnProperty.call(TYPES, type)) return;
    selectedType = type;
    selectedTime = "";
    typeButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.appointmentType === type));
    });
    updateSummary();
    loadAvailableTimes();
  }

  function renderTimes(times) {
    slotGrid.replaceChildren();
    times.forEach((time, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "slot-button";
      button.style.animationDelay = Math.min(index * 24, 220) + "ms";
      button.textContent = time;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        selectedTime = time;
        slotGrid.querySelectorAll(".slot-button").forEach((item) => {
          item.setAttribute("aria-pressed", String(item === button));
        });
        updateSummary();
        setStatus("", "");
      });
      slotGrid.appendChild(button);
    });
  }

  async function loadAvailableTimes() {
    const sequence = ++requestSequence;
    selectedTime = "";
    updateSummary();
    renderTimes([]);
    slotMessage.hidden = false;

    const dateValue = dateInput.value;
    if (!dateValue) {
      slotMessage.textContent = "Choose a date to see available times.";
      return;
    }
    if (dayOfWeek(dateValue) === 0 || dayOfWeek(dateValue) === 6) {
      slotMessage.textContent = "Appointments are available Monday to Friday. Please choose a weekday.";
      return;
    }

    slotMessage.textContent = "Checking available times…";
    const query = new URLSearchParams({
      action: "availability",
      date: dateValue,
      appointmentType: selectedType
    });

    try {
      const response = await fetch(API_URL + "?" + query.toString(), {
        method: "GET",
        headers: headers(),
        cache: "no-store"
      });
      const result = await response.json();
      if (sequence !== requestSequence) return;
      if (!response.ok || !result.ok) {
        throw new Error(result.error || "Availability could not be loaded.");
      }

      renderTimes(result.slots || []);
      if (result.slots && result.slots.length) {
        slotMessage.textContent = "Select a time. Bookings require at least 24 hours’ notice. All times are shown in SAST.";
      } else {
        slotMessage.textContent = "No times meet the 24-hour notice requirement or remain available on this date. Choose another weekday.";
      }
    } catch (error) {
      if (sequence !== requestSequence) return;
      slotMessage.textContent = "We could not load availability. Please refresh the page or contact Swayphics.";
      setStatus(error.message || "Availability could not be loaded.", "");
    }
  }

  typeButtons.forEach((button) => {
    button.addEventListener("click", () => selectType(button.dataset.appointmentType));
  });

  channelInputs.forEach((input) => {
    input.addEventListener("change", () => {
      if (!input.checked || !Object.prototype.hasOwnProperty.call(CHANNELS, input.value)) return;
      selectedChannel = input.value;
      updateChannelRequirements();
      updateSummary();
      setStatus("", "");
    });
  });

  dateInput.addEventListener("change", () => {
    setStatus("", "");
    loadAvailableTimes();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus("", "");

    if (!selectedTime) {
      setStatus("Please choose an available appointment time.", "");
      return;
    }
    if (!selectedChannel) {
      setStatus("Please choose a discussion channel.", "");
      channelInputs[0]?.focus();
      return;
    }
    const selectedStartsAt = new Date(dateInput.value + "T" + selectedTime + ":00+02:00").getTime();
    if (!Number.isFinite(selectedStartsAt) || selectedStartsAt < Date.now() + MINIMUM_NOTICE_MS) {
      selectedTime = "";
      await loadAvailableTimes();
      setStatus("Bookings must be made at least 24 hours before the appointment. Please choose a later time.", "");
      return;
    }
    if (!form.reportValidity()) return;

    submitButton.disabled = true;
    submitButton.textContent = "Confirming…";

    const payload = {
      appointmentType: selectedType,
      date: dateInput.value,
      time: selectedTime,
      fullName: document.getElementById("full-name").value.trim(),
      businessName: document.getElementById("business-name").value.trim(),
      email: document.getElementById("email").value.trim(),
      phone: phoneInput.value.trim(),
      discussionChannel: selectedChannel,
      notes: document.getElementById("notes").value.trim(),
      website: document.getElementById("website").value.trim(),
      privacyAcknowledged: document.getElementById("privacy-consent").checked
    };

    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(payload)
      });
      const result = await response.json();

      if (!response.ok || !result.ok) {
        if (response.status === 409) {
          selectedTime = "";
          await loadAvailableTimes();
        }
        throw new Error(result.error || "Your appointment could not be booked. Please try another time.");
      }

      successDetails.textContent = result.appointmentTitle + " · " +
        formatDate(result.date) + " at " + result.time + " SAST · " +
        CHANNELS[selectedChannel] + ".";
      successReference.textContent = result.bookingReference;
      successPanel.hidden = false;
      form.closest(".contact-panel").hidden = true;
      const prefersReducedMotion = window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const scrollBehavior = prefersReducedMotion ? "auto" : "smooth";
      document.querySelector(".booking-layout").scrollIntoView({ behavior: scrollBehavior, block: "start" });
      successPanel.scrollIntoView({ behavior: scrollBehavior, block: "nearest" });
    } catch (error) {
      setStatus(error.message || "Your appointment could not be booked. Please try again.", "");
      submitButton.disabled = !selectedTime || !selectedChannel;
      submitButton.textContent = "Confirm appointment";
    }
  });

  function enablePremiumMotion() {
    const reduceMotion = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || !("IntersectionObserver" in window)) return;

    document.body.classList.add("motion-ready");
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -5% 0px" });

    document.querySelectorAll(".booking-reveal").forEach((element) => {
      revealObserver.observe(element);
    });
  }

  const today = todayInSast();
  const firstBookableDate = nextWeekday(sastDateAt(Date.now() + MINIMUM_NOTICE_MS));
  dateInput.min = firstBookableDate;
  dateInput.max = addDays(today, 60);
  dateInput.value = firstBookableDate;

  updateChannelRequirements();
  updateSummary();
  enablePremiumMotion();
  loadAvailableTimes();
})();