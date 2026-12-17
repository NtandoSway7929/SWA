import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const widget = await readFile(new URL("../innerme/assistant.js", import.meta.url), "utf8");
const styles = await readFile(new URL("../innerme/assistant.css", import.meta.url), "utf8");

test("ecosystem widget sends only a bounded message, in-page history and navigation context", () => {
  assert.match(widget, /MAX_MESSAGE_LENGTH = 1400/);
  assert.match(widget, /MAX_HISTORY_ITEMS = 8/);
  assert.match(widget, /context: getContext\(\)/);
  assert.match(widget, /history: previousHistory/);
  assert.match(widget, /action: "public_chat"/);
});

test("ecosystem widget does not serialise article bodies, booking form values or admin credentials", () => {
  assert.doesNotMatch(widget, /document\.body\.innerHTML/);
  assert.doesNotMatch(widget, /\.value\s*\}\s*,\s*context/);
  assert.doesNotMatch(widget, /Authorization:\s*["']Bearer/);
  assert.doesNotMatch(widget, /getElementById\(["']booking-form["']\)[\s\S]{0,200}FormData/);
});

test("ecosystem widget uses the documented session identifier but does not persist transcripts", () => {
  assert.match(widget, /swayphics_innerme_session/);
  assert.match(widget, /localStorage\.setItem\(SESSION_KEY, created\)/);
  assert.doesNotMatch(widget, /localStorage\.setItem\([^,]*(?:history|transcript|conversation)/i);
  assert.doesNotMatch(widget, /sessionStorage\.setItem\([^,]*(?:history|transcript|conversation)/i);
});

test("ecosystem widget renders messages as text, not injected HTML", () => {
  assert.match(widget, /node\.textContent = text/);
  assert.doesNotMatch(widget, /innerHTML\s*=\s*(?:messageText|answer|payload)/);
});

test("ecosystem widget maps Insights articles, FBO opportunities and booking pages to the v1 contract", () => {
  assert.match(widget, /surface: surface/);
  assert.match(widget, /task: surface === "booking" \? "booking_assistance" : "general_chat"/);
  assert.match(widget, /type: "article"/);
  assert.match(widget, /type: "fbo_opportunity"/);
  assert.match(widget, /path: window\.location\.pathname/);
});

test("widget visual styles maintain readable text/background pairings", () => {
  assert.match(styles, /background: #fff;[\s\S]{0,100}color: #14213b/);
  assert.match(styles, /background: #0031c5;[\s\S]{0,100}color: #fff/);
  assert.match(styles, /:focus-visible/);
});
