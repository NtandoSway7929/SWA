"use strict";

const fs = require("node:fs");
const pathModule = require("node:path");

const ADMIN_HOST = "admin.swayphics.co.za";
const PUBLIC_ASSETS = new Set([
  "/FIST.webp",
  "/swayphics-logo.png",
  "/background%20branded%20wallpaper.webp",
  "/swayphics-motion.css",
  "/swayphics-motion.js"
]);

function resolveAdminFile(pathname, repositoryRoot) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  let relativePath;
  if (decodedPath === "/admin" || decodedPath === "/admin/") {
    relativePath = "admin/index.html";
  } else if (decodedPath.startsWith("/admin/")) {
    relativePath = decodedPath.slice(1);
  } else if (decodedPath === "/admin-dashboard" || decodedPath === "/admin-dashboard/") {
    relativePath = "admin-dashboard/index.html";
  } else if (decodedPath.startsWith("/admin-dashboard/")) {
    relativePath = decodedPath.slice(1);
  } else if (PUBLIC_ASSETS.has(pathname)) {
    relativePath = decodedPath.replace(/^\/+/, "");
  } else {
    return null;
  }

  const root = pathModule.resolve(repositoryRoot);
  let filePath = pathModule.resolve(root, relativePath);
  if (!filePath.startsWith(root + pathModule.sep)) return null;

  const allowedSubtrees = ["admin", "admin-dashboard"];
  const subtree = allowedSubtrees.find(name => relativePath.startsWith(name + "/"));
  if (subtree) {
    const subtreeRoot = pathModule.resolve(root, subtree);
    if (filePath !== subtreeRoot && !filePath.startsWith(subtreeRoot + pathModule.sep)) {
      return null;
    }
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = pathModule.join(filePath, "index.html");
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return null;

  return filePath;
}

async function serveAdminDomainRequest(route, repositoryRoot, onRequest = () => {}) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.hostname !== ADMIN_HOST) {
    return route.abort();
  }

  const method = request.method().toUpperCase();
  onRequest({ method, path: url.pathname });

  const commonHeaders = {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer"
  };

  if (url.pathname === "/") {
    return route.fulfill({
      status: 302,
      headers: { ...commonHeaders, Location: "/admin/" + url.search },
      body: ""
    });
  }

  if (url.pathname === "/admin" || url.pathname === "/admin-dashboard") {
    return route.fulfill({
      status: 302,
      headers: { ...commonHeaders, Location: url.pathname + "/" + url.search },
      body: ""
    });
  }

  if (method !== "GET" && method !== "HEAD") {
    return route.fulfill({
      status: 405,
      headers: { ...commonHeaders, Allow: "GET, HEAD" },
      body: "Method not allowed."
    });
  }

  const filePath = resolveAdminFile(url.pathname, repositoryRoot);
  if (!filePath) {
    return route.fulfill({
      status: 404,
      headers: commonHeaders,
      body: "Not found."
    });
  }

  return route.fulfill({
    status: 200,
    path: filePath,
    headers: commonHeaders
  });
}

module.exports = { ADMIN_HOST, resolveAdminFile, serveAdminDomainRequest };
