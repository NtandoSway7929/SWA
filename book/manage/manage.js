(() => {
  "use strict";

  const SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB";
  const API_URL = SUPABASE_URL + "/functions/v1/swayphics-bookings";
  const TIME_ZONE = "Africa/Johannesburg";
  const MINIMUM_NOTICE_MS = 24 * 60 * 60 * 1000;
  const MAX_DAYS_AHEAD = 60;

  const params = new URLSearchParams(
    String(window.location.hash || "").replace(/^#/, ""),
  );
  const manageToken = params.get("token") || "";
  if (window.history && window.history.replaceState) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  const elements = {
    loading: document.getElementById("loading-panel"),
    loadingStatus: document.getElementById("loading-status"),
    booking: document.getElementById("booking-panel"),
    bookingStatus: document.getElementById("booking-status"),
    bookingDetails: document.getElementById("booking-details"),
    bookingActions: document.getElementById("booking-actions"),
    changeRule: document.getElementById("change-rule"),
    reschedule: document.getElementById("reschedule-panel"),
    rescheduleStatus: document.getElementById("reschedule-status"),
    newDate: document.getElementById("new-date"),
    newSlots: document.getElementById("new-slots"),
    selectedSlot: document.getElementById("selected-slot"),
    confirmReschedule: document.getElementById("confirm-reschedule"),
    cancel: document.getElementById("cancel-panel"),
    confirmCancel: document.getElementById("confirm-cancel"),
    result: document.getElementById("result-panel"),
    resultHeading: document.getElementById("result-heading"),
    resultMessage: document.getElementById("result-message"),
    resultWarning: document.getElementById("result-warning"),
    bookAnother: document.getElementById("book-another"),
    expired: document.getElementById("expired-panel"),
    showReschedule: document.getElementById("show-reschedule"),
    showCancel: document.getElementById("show-cancel"),
    backReschedule: document.getElementById("back-from-reschedule"),
    backCancel: document.getElementById("back-from-cancel")
  };

  let booking = null;
  let selectedTime = "";
  let requestVersion = 0;

  function headers() {
    return {
      "apikey": SUPABASE_PUBLISHABLE_KEY,
      "Authorization": "Bearer " + SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json"
    };
  }

  function sastDate(timestamp) {
    return new Date(timestamp + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
  }

  function addDays(dateValue, days) {
    const [year, month, day] = dateValue.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  }

  function weekday(dateValue) {
    return new Date(dateValue + "T12:00:00+02:00").getUTCDay();
  }

  function nextWeekday(dateValue) {
    let value = dateValue;
    while (weekday(value) === 0 || weekday(value) === 6) value = addDays(value, 1);
    return value;
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat("en-ZA", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: TIME_ZONE
    }).format(new Date(value));
  }

  function formatTime(value) {
    return new Intl.DateTimeFormat("en-ZA", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: TIME_ZONE
    }).format(new Date(value));
  }

  function formatDateTime(start, end) {
    return formatDate(start) + " · " + formatTime(start) + "–" +
      formatTime(end) + " SAST";
  }

  function setStatus(element, message, state) {
    element.textContent = message || "";
    if (state) element.dataset.state = state;
    else delete element.dataset.state;
  }

  function showOnly(...visible) {
    [
      elements.loading,
      elements.booking,
      elements.reschedule,
      elements.cancel,
      elements.result,
      elements.expired
    ].forEach((element) => {
      element.hidden = !visible.includes(element);
    });
  }

  async function post(payload) {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: headers(),
      cache: "no-store",
      body: JSON.stringify({
        action: "manage-booking",
        manageToken,
        ...payload
      })
    });

    let result = {};
    try {
      result = await response.json();
    } catch {
      throw new Error("The booking service returned an invalid response. Please try again.");
    }
    if (!response.ok || !result.ok) {
      const error = new Error(result.error || "Your request could not be completed.");
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function renderBooking(data) {
    booking = data;
    elements.bookingDetails.replaceChildren();

    const rows = [
      ["Booking reference", data.reference],
      ["Appointment", data.appointmentTitle],
      ["Date and time", formatDateTime(data.startsAt, data.endsAt)],
      ["Discussion channel", data.discussionChannel],
      ["Status", data.status === "confirmed" ? "Confirmed" : data.status]
    ];

    rows.forEach(([label, value]) => {
      const row = document.createElement("div");
      row.className = "detail-row";
      const name = document.createElement("span");
      name.textContent = label;
      const content = document.createElement("strong");
      content.textContent = value || "—";
      row.append(name, content);
      elements.bookingDetails.appendChild(row);
    });

    const canChange = data.canChange === true && data.status === "confirmed";
    elements.bookingActions.hidden = !canChange;
    elements.changeRule.textContent = canChange
      ? "You can cancel or reschedule until " +
        formatDate(data.changeDeadline) + " at " +
        formatTime(data.changeDeadline) + " SAST. Changes must be made at least 24 hours before the appointment."
      : "The 24-hour self-service change window has closed. Contact Swayphics for assistance.";
    setStatus(
      elements.bookingStatus,
      canChange ? "Your appointment is confirmed." : "This appointment can no longer be changed online.",
      canChange ? "success" : ""
    );
    showOnly(elements.booking);
  }

  function renderTimes(times) {
    elements.newSlots.replaceChildren();
    selectedTime = "";
    elements.confirmReschedule.disabled = true;
    elements.selectedSlot.textContent = "Choose a time to continue.";

    (times || []).forEach((time) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "slot";
      button.textContent = time;
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        selectedTime = time;
        elements.newSlots.querySelectorAll(".slot").forEach((item) => {
          item.setAttribute("aria-pressed", String(item === button));
        });
        elements.selectedSlot.textContent = formatDate(elements.newDate.value) +
          " · " + time + " SAST";
        elements.confirmReschedule.disabled = false;
      });
      elements.newSlots.appendChild(button);
    });

    if (!times || !times.length) {
      elements.selectedSlot.textContent = "No available times on this date. Choose another weekday.";
    }
  }

  async function loadTimes() {
    const version = ++requestVersion;
    selectedTime = "";
    elements.newSlots.replaceChildren();
    elements.confirmReschedule.disabled = true;
    const dateValue = elements.newDate.value;

    if (!dateValue) {
      setStatus(elements.rescheduleStatus, "Choose a date to view available times.", "");
      return;
    }
    if (weekday(dateValue) === 0 || weekday(dateValue) === 6) {
      setStatus(elements.rescheduleStatus, "Appointments are available Monday to Friday.", "");
      return;
    }

    setStatus(elements.rescheduleStatus, "Checking availability…", "");
    const query = new URLSearchParams({
      action: "availability",
      date: dateValue,
      appointmentType: booking.appointmentType
    });

    try {
      const response = await fetch(API_URL + "?" + query.toString(), {
        method: "GET",
        headers: headers(),
        cache: "no-store"
      });
      const result = await response.json();
      if (version !== requestVersion) return;
      if (!response.ok || !result.ok) {
        throw new Error(result.error || "Availability could not be loaded.");
      }
      renderTimes(result.slots || []);
      setStatus(
        elements.rescheduleStatus,
        result.slots?.length
          ? "Select a time. All times are shown in SAST and require at least 24 hours’ notice."
          : "No times are available on this date. Choose another weekday.",
        ""
      );
    } catch (error) {
      if (version !== requestVersion) return;
      setStatus(elements.rescheduleStatus, error.message, "error");
    }
  }

  function showResult(title, message, warning, allowAnother) {
    elements.resultHeading.textContent = title;
    elements.resultMessage.textContent = message;
    elements.resultWarning.hidden = !warning;
    elements.resultWarning.textContent = warning || "";
    elements.bookAnother.hidden = !allowAnother;
    showOnly(elements.result);
  }

  async function loadBooking() {
    if (!/^[a-f0-9]{64}$/.test(manageToken)) {
      showOnly(elements.expired);
      return;
    }

    try {
      const result = await post({ operation: "get" });
      renderBooking(result.booking);
    } catch (error) {
      if (error.status === 404 || error.status === 401) {
        showOnly(elements.expired);
        return;
      }
      setStatus(elements.loadingStatus, error.message, "error");
    }
  }

  elements.showReschedule.addEventListener("click", () => {
    const firstBookable = nextWeekday(sastDate(Date.now() + MINIMUM_NOTICE_MS));
    elements.newDate.min = firstBookable;
    elements.newDate.max = addDays(sastDate(Date.now()), MAX_DAYS_AHEAD);
    elements.newDate.value = firstBookable;
    showOnly(elements.reschedule);
    loadTimes();
  });

  elements.showCancel.addEventListener("click", () => {
    showOnly(elements.cancel);
  });

  elements.backReschedule.addEventListener("click", () => showOnly(elements.booking));
  elements.backCancel.addEventListener("click", () => showOnly(elements.booking));
  elements.newDate.addEventListener("change", loadTimes);

  elements.confirmCancel.addEventListener("click", async () => {
    elements.confirmCancel.disabled = true;
    elements.confirmCancel.textContent = "Cancelling…";
    try {
      const result = await post({ operation: "cancel" });
      showResult(
        "Your appointment has been cancelled.",
        result.message,
        result.calendarWarning,
        true
      );
    } catch (error) {
      setStatus(elements.bookingStatus, error.message, "error");
      showOnly(elements.booking);
    } finally {
      elements.confirmCancel.disabled = false;
      elements.confirmCancel.textContent = "Confirm cancellation";
    }
  });

  elements.confirmReschedule.addEventListener("click", async () => {
    if (!selectedTime) return;
    elements.confirmReschedule.disabled = true;
    elements.confirmReschedule.textContent = "Updating appointment…";
    try {
      const result = await post({
        operation: "reschedule",
        date: elements.newDate.value,
        time: selectedTime
      });
      showResult(
        "Your appointment has been rescheduled.",
        result.message + " New time: " + formatDateTime(result.startsAt, result.endsAt) + ".",
        result.calendarWarning,
        false
      );
    } catch (error) {
      setStatus(elements.rescheduleStatus, error.message, "error");
      elements.confirmReschedule.disabled = false;
    } finally {
      elements.confirmReschedule.textContent = "Confirm new time";
    }
  });

  loadBooking();
})();
