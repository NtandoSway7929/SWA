"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(
  path.join(root, "admin-dashboard", "index.html"),
  "utf8"
);

const helperStart = html.indexOf("    function setPushStatus(message, enabled) {");
const helperEnd = html.indexOf(
  "\n    async function getCurrentUser()",
  helperStart
);

assert.ok(helperStart >= 0 && helperEnd > helperStart,
  "the dashboard must expose the phone push status helper");
const helperSource = html.slice(helperStart, helperEnd);

function makeFixture() {
  const control = {
    hidden: false,
    attributes: {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    }
  };
  const status = { textContent: "Get important Swayphics alerts outside the dashboard." };
  const button = { hidden: false, disabled: false };
  const nodes = {
    "sway-push-control": control,
    "sway-push-status": status,
    "sway-push-enable": button
  };
  const sandbox = {
    document: {
      getElementById(id) {
        return nodes[id] || null;
      }
    }
  };
  vm.runInNewContext(
    helperSource + "\nthis.setPushStatus = setPushStatus;",
    sandbox
  );
  return { control, status, button, setPushStatus: sandbox.setPushStatus };
}

{
  const fixture = makeFixture();
  fixture.setPushStatus(
    "Enabled. Important alerts can now reach this device.",
    true
  );

  assert.equal(fixture.control.hidden, true,
    "the complete phone-notification card must disappear after a successful enable");
  assert.equal(fixture.control.attributes["aria-hidden"], "true",
    "the hidden phone-notification card must be removed from the accessibility tree");
  assert.equal(fixture.button.hidden, true,
    "the Enable action must also be hidden after success");
  assert.equal(fixture.button.disabled, true,
    "the Enable action must remain disabled after success");
}

{
  const fixture = makeFixture();
  fixture.setPushStatus("Notification permission was not granted.", false);

  assert.equal(fixture.control.hidden, false,
    "an unsuccessful or incomplete setup must leave the phone-notification card visible");
  assert.equal(fixture.control.attributes["aria-hidden"], "false",
    "an incomplete setup must remain available to assistive technology");
  assert.equal(fixture.button.hidden, false,
    "the administrator must retain the retry action after a failed setup");
  assert.equal(fixture.status.textContent, "Notification permission was not granted.",
    "the actual setup error must remain visible");
}

assert.match(html,
  /<div class="sway-push-control" id="sway-push-control" role="group" aria-label="Phone notification settings">/,
  "the phone notification card must have a descriptive accessible group name");
assert.match(html,
  /id="sway-push-status" aria-live="polite"/,
  "push setup messages must be announced to assistive technology");

assert.ok(
  html.includes("<strong>Phone notifications</strong>") &&
  html.includes('id="sway-push-status"') &&
  html.includes('id="sway-push-enable"'),
  "the notification panel must retain its heading, status and action controls"
);

const pushStyleStart = html.indexOf('<style id="sway-admin-push-ui">');
const pushStyleEnd = html.indexOf("</style>", pushStyleStart);
assert.ok(pushStyleStart >= 0 && pushStyleEnd > pushStyleStart,
  "the dedicated phone-notification styles must remain present");
const pushStyles = html.slice(pushStyleStart, pushStyleEnd);
assert.ok(pushStyles.includes("width: calc(100% - 34px)") &&
  pushStyles.includes("margin: 0 auto 12px") &&
  pushStyles.includes("grid-template-columns: minmax(0, 1fr) auto") &&
  pushStyles.includes("align-items: center"),
  "the card and its content must align to the notification panel width");
assert.ok(pushStyles.includes(".admin-notification-panel .sway-push-control[hidden]") &&
  pushStyles.includes("display: none !important"),
  "the enabled card must not leave an empty layout gap");
assert.ok(pushStyles.includes("@media (max-width: 420px)") &&
  pushStyles.includes("@media (max-width: 340px)"),
  "the card must remain aligned at phone and very narrow viewport widths");

const enableStart = html.indexOf("    async function enableSwayphicsPush() {");
const enableEnd = html.indexOf("\n    function isIosOrIpadOs()", enableStart);
const enableSource = html.slice(enableStart, enableEnd);
const saveInEnable = enableSource.indexOf("await savePushSubscription(");
const successInEnable = enableSource.indexOf('setPushStatus(\n                "Enabled. Important alerts can now reach this device.",');
assert.ok(saveInEnable >= 0 && successInEnable > saveInEnable,
  "the new hidden state must only follow a successfully saved push subscription");

const initialiseStart = html.indexOf("    async function initialiseSwayphicsPush()");
const initialiseEnd = html.indexOf("\n    if (document.readyState === \"loading\")", initialiseStart);
const initialiseSource = html.slice(initialiseStart, initialiseEnd);
const saveOnRestore = initialiseSource.indexOf("await savePushSubscription(");
const successOnRestore = initialiseSource.indexOf('setPushStatus(\n                        "Enabled. Important alerts can now reach this device.",');
assert.ok(saveOnRestore >= 0 && successOnRestore > saveOnRestore,
  "an existing device subscription must also hide the card once it has been restored and saved");


const finalStyleStart = html.lastIndexOf('<style id="sway-admin-push-ui-final">');
const finalStyleEnd = html.indexOf("</style>", finalStyleStart);
const bodyEnd = html.lastIndexOf("</body>");
assert.ok(finalStyleStart > pushStyleEnd && finalStyleEnd > finalStyleStart &&
  bodyEnd > finalStyleEnd,
  "the final phone-notification overrides must load after the dashboard's other styles");
const finalPushStyles = html.slice(finalStyleStart, finalStyleEnd);
for (const rule of [
  ".admin-notification-panel > #sway-push-control",
  "width: auto !important",
  "margin: 14px 17px 12px !important",
  "grid-template-columns: minmax(0, 1fr) max-content !important",
  "font-size: 0.78rem !important",
  "font-size: 0.70rem !important",
  '#sway-push-control[hidden]',
  "display: none !important",
  "@media (max-width: 420px)",
  "@media (max-width: 340px)"
]) {
  assert.ok(finalPushStyles.includes(rule),
    "the final high-priority notification styles must include: " + rule);
}

console.log("Phone notification UI tests passed.");
