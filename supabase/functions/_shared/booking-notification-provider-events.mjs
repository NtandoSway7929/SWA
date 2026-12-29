export const BOOKING_NOTIFICATION_DELIVERY_EVENTS = Object.freeze({
  "email.delivered": "delivered",
  "email.delivery_delayed": "delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
});

export function getResendWebhookTag(tags, name) {
  if (Array.isArray(tags)) {
    const tag = tags.find((item) =>
      item && typeof item === "object" && item.name === name
    );
    return typeof tag?.value === "string" ? tag.value : "";
  }
  if (tags && typeof tags === "object" && !Array.isArray(tags)) {
    const value = tags[name];
    return typeof value === "string" ? value : "";
  }
  return "";
}

export function isBookingNotificationDeliveryEvent(eventType) {
  return Object.prototype.hasOwnProperty.call(
    BOOKING_NOTIFICATION_DELIVERY_EVENTS,
    eventType,
  );
}
