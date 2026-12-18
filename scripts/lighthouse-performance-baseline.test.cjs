"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const workflow = fs.readFileSync(
  path.join(root, ".github/workflows/lighthouse-performance-baseline.yml"),
  "utf8",
);
const mobile = JSON.parse(
  fs.readFileSync(path.join(root, ".github/lighthouse/swayphics-mobile.json"), "utf8"),
);
const desktop = JSON.parse(
  fs.readFileSync(path.join(root, ".github/lighthouse/swayphics-desktop.json"), "utf8"),
);

const expectedRoutes = [
  "/",
  "/services/",
  "/services/website-design/",
  "/book/",
  "/insights/business-presence-check/",
];

test("Lighthouse measures the candidate site on five representative routes", () => {
  for (const route of expectedRoutes) {
    assert.ok(
      workflow.includes("http://127.0.0.1:8765" + route),
      "missing Lighthouse route: " + route,
    );
  }
  assert.match(workflow, /python3 -m http\.server 8765 --bind 127\.0\.0\.1/);
  assert.match(workflow, /Capture mobile Lighthouse baseline/);
  assert.match(workflow, /Capture desktop Lighthouse baseline/);
});

test("Lighthouse action is pinned and results remain private workflow artifacts", () => {
  assert.match(
    workflow,
    /treosh\/lighthouse-ci-action@3e7e23fb74242897f95c0ba9cabad3d0227b9b18 # v12/,
  );
  assert.equal((workflow.match(/treosh\/lighthouse-ci-action@/g) || []).length, 2);
  assert.match(workflow, /uploadArtifacts: true/);
  assert.match(workflow, /temporaryPublicStorage: false/);
  assert.match(workflow, /artifactName: swayphics-lighthouse-mobile/);
  assert.match(workflow, /artifactName: swayphics-lighthouse-desktop/);
});

test("mobile and desktop profiles measure core user-facing Lighthouse categories", () => {
  const expected = ["performance", "accessibility", "best-practices", "seo"];
  for (const profile of [mobile, desktop]) {
    assert.ok(profile.ci && profile.ci.collect && profile.ci.collect.settings);
    assert.deepEqual(profile.ci.collect.settings.onlyCategories, expected);
  }
  assert.equal(mobile.ci.collect.settings.preset, "mobile");
  assert.equal(desktop.ci.collect.settings.preset, "desktop");
});

test("baseline has three runs and does not set arbitrary score thresholds", () => {
  assert.equal((workflow.match(/runs: 3/g) || []).length, 2);
  assert.doesNotMatch(workflow, /minScore|maxNumericValue|categories:performance.*error/);
  assert.doesNotMatch(
    JSON.stringify(mobile) + JSON.stringify(desktop),
    /assertions|minScore|maxNumericValue/,
  );
});
