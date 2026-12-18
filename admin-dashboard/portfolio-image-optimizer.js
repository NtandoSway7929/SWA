(function (window) {
    "use strict";

    const MAX_IMAGE_DIMENSION = 1600;
    const WEBP_QUALITY = 0.84;
    const JPEG_TYPES = new Set(["image/jpeg", "image/jpg"]);

    async function optimizeImage(file) {
        if (!file || !JPEG_TYPES.has(String(file.type || "").toLowerCase())) {
            return file;
        }

        if (
            typeof window.createImageBitmap !== "function" ||
            typeof window.File !== "function" ||
            !window.document ||
            typeof window.document.createElement !== "function"
        ) {
            return file;
        }

        let bitmap = null;

        try {
            bitmap = await window.createImageBitmap(file, {
                imageOrientation: "from-image"
            });

            if (
                !bitmap ||
                !Number.isFinite(bitmap.width) ||
                !Number.isFinite(bitmap.height) ||
                bitmap.width < 1 ||
                bitmap.height < 1
            ) {
                return file;
            }

            const scale = Math.min(
                1,
                MAX_IMAGE_DIMENSION / Math.max(bitmap.width, bitmap.height)
            );
            const width = Math.max(1, Math.round(bitmap.width * scale));
            const height = Math.max(1, Math.round(bitmap.height * scale));
            const canvas = window.document.createElement("canvas");

            canvas.width = width;
            canvas.height = height;

            const context = canvas.getContext("2d");

            if (!context || typeof canvas.toBlob !== "function") {
                return file;
            }

            context.drawImage(bitmap, 0, 0, width, height);

            const webpBlob = await new Promise(resolve => {
                canvas.toBlob(resolve, "image/webp", WEBP_QUALITY);
            });

            // Keep the original when WebP is unsupported or does not save bytes.
            if (
                !webpBlob ||
                webpBlob.type !== "image/webp" ||
                !Number.isFinite(webpBlob.size) ||
                webpBlob.size >= file.size
            ) {
                return file;
            }

            const originalName = String(file.name || "portfolio-image.jpg");
            const webpName = originalName.replace(/\.jpe?g$/i, "") + ".webp";

            return new window.File(
                [webpBlob],
                webpName,
                {
                    type: "image/webp",
                    lastModified: file.lastModified || Date.now()
                }
            );
        } catch (error) {
            // Image optimisation is a progressive enhancement: upload the
            // original when decoding or encoding is unavailable.
            return file;
        } finally {
            if (bitmap && typeof bitmap.close === "function") {
                bitmap.close();
            }
        }
    }

    window.SwayphicsPortfolioImageOptimizer = Object.freeze({
        optimizeImage,
        maxImageDimension: MAX_IMAGE_DIMENSION,
        webpQuality: WEBP_QUALITY
    });
})(window);
