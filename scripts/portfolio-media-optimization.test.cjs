const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const optimizerPath = path.join(root, "admin-dashboard/portfolio-image-optimizer.js");
const adminHtmlPath = path.join(root, "admin-dashboard/index.html");
const workflowPath = path.join(root, ".github/workflows/validate-site.yml");
const optimizerSource = fs.readFileSync(optimizerPath, "utf8");
const adminHtml = fs.readFileSync(adminHtmlPath, "utf8");
const workflow = fs.readFileSync(workflowPath, "utf8");

function loadOptimizer(options = {}) {
    const state = {
        bitmapClosed: false,
        bitmapOptions: null,
        drawn: null,
        requestedFormat: null,
        requestedQuality: null,
        webpBlob: options.webpBlob || { type: "image/webp", size: 400 }
    };

    class FakeFile {
        constructor(parts, name, fileOptions = {}) {
            this.parts = parts;
            this.name = name;
            this.type = fileOptions.type || "";
            this.lastModified = fileOptions.lastModified || 0;
            this.size = parts.reduce((total, part) => total + Number(part?.size || 0), 0);
        }
    }

    const window = {
        File: FakeFile,
        createImageBitmap: options.createImageBitmap || (async (_file, bitmapOptions) => {
            state.bitmapOptions = bitmapOptions;
            return {
                width: options.width || 3200,
                height: options.height || 1600,
                close() {
                    state.bitmapClosed = true;
                }
            };
        }),
        document: {
            createElement(tag) {
                assert.equal(tag, "canvas");
                return {
                    width: 0,
                    height: 0,
                    getContext(kind) {
                        assert.equal(kind, "2d");
                        return {
                            drawImage(_bitmap, _x, _y, width, height) {
                                state.drawn = { width, height };
                            }
                        };
                    },
                    toBlob(callback, format, quality) {
                        state.requestedFormat = format;
                        state.requestedQuality = quality;
                        callback(state.webpBlob);
                    }
                };
            }
        }
    };

    vm.runInNewContext(optimizerSource, { window }, {
        filename: "portfolio-image-optimizer.js"
    });

    return { optimizer: window.SwayphicsPortfolioImageOptimizer, state };
}

test("JPEG portfolio photos are resized and converted to smaller WebP files", async () => {
    const { optimizer, state } = loadOptimizer({
        width: 3200,
        height: 1600,
        webpBlob: { type: "image/webp", size: 400 }
    });
    const original = {
        name: "Studio-Photo.JPG",
        type: "image/jpeg",
        size: 1200,
        lastModified: 12345
    };

    const optimized = await optimizer.optimizeImage(original);

    assert.notEqual(optimized, original);
    assert.equal(optimized.name, "Studio-Photo.webp");
    assert.equal(optimized.type, "image/webp");
    assert.equal(optimized.size, 400);
    assert.equal(optimized.lastModified, 12345);
    assert.deepEqual(state.drawn, { width: 1600, height: 800 });
    assert.equal(state.bitmapOptions.imageOrientation, "from-image");
    assert.equal(state.requestedFormat, "image/webp");
    assert.equal(state.requestedQuality, 0.84);
    assert.equal(state.bitmapClosed, true);
});

test("PNG, GIF and non-image uploads are left unchanged", async () => {
    const { optimizer, state } = loadOptimizer();
    for (const type of ["image/png", "image/gif", "image/webp", "video/mp4"]) {
        const file = { name: "asset", type, size: 1000 };
        assert.equal(await optimizer.optimizeImage(file), file);
    }
    assert.equal(state.bitmapClosed, false);
    assert.equal(state.drawn, null);
});

test("original JPEG is retained when WebP output is not smaller", async () => {
    const { optimizer } = loadOptimizer({
        webpBlob: { type: "image/webp", size: 1400 }
    });
    const original = {
        name: "already-small.jpg",
        type: "image/jpeg",
        size: 1200,
        lastModified: 123
    };

    assert.equal(await optimizer.optimizeImage(original), original);
});

test("original JPEG is retained when browser decoding fails", async () => {
    const { optimizer } = loadOptimizer({
        createImageBitmap: async () => {
            throw new Error("Image decoding unavailable");
        }
    });
    const original = {
        name: "source.jpg",
        type: "image/jpeg",
        size: 1200
    };

    assert.equal(await optimizer.optimizeImage(original), original);
});

test("portfolio admin loads the optimizer before the inline upload manager", () => {
    const include = '<script src="portfolio-image-optimizer.js?v=20261218-portfolio-webp-1"></script>';
    const includePosition = adminHtml.indexOf(include);
    const followingInlineScript = adminHtml.indexOf("<script>", includePosition);

    assert.ok(includePosition >= 0, "portfolio image optimizer script must be included");
    assert.ok(followingInlineScript > includePosition, "optimizer must load before the inline upload handler");
});

test("portfolio uploads use optimized image bytes, matching content type and a valid one-day cache directive", () => {
    assert.ok(adminHtml.includes("await window.SwayphicsPortfolioImageOptimizer.optimizeImage(imageFile)"));
    assert.ok(adminHtml.includes("(uploadFile.name || imageFile.name)"));
    assert.ok(adminHtml.includes('"Content-Type":\n                                    uploadFile.type'));
    assert.ok(adminHtml.includes('"Cache-Control":\n                                    "max-age=86400"'));
    assert.ok(adminHtml.includes("body:\n                                uploadFile"));
    assert.ok(adminHtml.includes("crypto.randomUUID()"));
});

test("portfolio image optimisation is included in the site validation workflow", () => {
    assert.ok(workflow.includes("node --check admin-dashboard/portfolio-image-optimizer.js"));
    assert.ok(workflow.includes("node --test scripts/portfolio-media-optimization.test.cjs"));
});
