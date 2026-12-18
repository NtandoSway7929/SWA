(function attachSwayphicsAdminSessionClient(global) {
  "use strict";

  const AUTH_PATHS = new Set([
    "/api/login",
    "/api/session",
    "/api/logout"
  ]);
  const ALLOWED_METHODS = new Set(["GET", "POST", "PUT"]);

  class AdminSessionError extends Error {
    constructor(message, status, payload) {
      super(message);
      this.name = "AdminSessionError";
      this.status = Number.isInteger(status) ? status : 0;
      this.payload = payload && typeof payload === "object" ? payload : null;
      this.code = typeof this.payload?.code === "string" ? this.payload.code : null;
    }
  }

  function resolveApiPath(path) {
    if (typeof path !== "string" || !path.trim() || path.length > 2048) {
      throw new TypeError("A valid same-origin admin API path is required.");
    }

    const origin = global.location && typeof global.location.origin === "string"
      ? global.location.origin
      : "";

    if (!origin) {
      throw new Error("The admin API client requires a browser origin.");
    }

    let url;
    try {
      url = new URL(path, origin);
    } catch {
      throw new TypeError("The admin API path is invalid.");
    }

    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      url.hash ||
      !(
        AUTH_PATHS.has(url.pathname) ||
        url.pathname.startsWith("/api/admin/")
      )
    ) {
      throw new TypeError("Only same-origin Swayphics admin API routes are allowed.");
    }

    return url.pathname + url.search;
  }

  async function readJsonResponse(response) {
    if (response.status === 204) {
      return null;
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new AdminSessionError(
        "The admin service returned an invalid response.",
        response.status,
        null
      );
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new AdminSessionError(
        "The admin service returned an invalid response.",
        response.status,
        null
      );
    }

    if (!response.ok) {
      const message = typeof payload.error === "string" && payload.error.trim()
        ? payload.error.trim().slice(0, 500)
        : typeof payload.message === "string" && payload.message.trim()
          ? payload.message.trim().slice(0, 500)
          : "The admin request could not be completed.";

      throw new AdminSessionError(message, response.status, payload);
    }

    return payload;
  }

  async function request(path, options) {
    const config = options === undefined ? {} : options;
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new TypeError("Admin request options must be an object.");
    }

    const allowedOptions = new Set(["method", "body", "signal"]);
    if (Object.keys(config).some((key) => !allowedOptions.has(key))) {
      throw new TypeError("The admin client does not accept custom headers or credentials.");
    }

    const method = typeof config.method === "string"
      ? config.method.toUpperCase()
      : "GET";

    if (!ALLOWED_METHODS.has(method)) {
      throw new TypeError("The admin API method is not supported.");
    }

    const url = resolveApiPath(path);
    const hasBody = Object.prototype.hasOwnProperty.call(config, "body");

    if (method === "GET" && hasBody) {
      throw new TypeError("GET requests cannot contain a JSON body.");
    }
    if (method !== "GET" && !hasBody) {
      throw new TypeError("A JSON body is required for admin mutations.");
    }

    let serializedBody;
    if (hasBody) {
      const body = config.body;
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new TypeError("Admin mutation bodies must be JSON objects.");
      }
      try {
        serializedBody = JSON.stringify(body);
      } catch {
        throw new TypeError("The admin request body could not be serialized.");
      }
      if (typeof serializedBody !== "string" || serializedBody.length > 12 * 1024 * 1024) {
        throw new TypeError("The admin request body exceeds the client safety limit.");
      }
    }

    const headers = {
      Accept: "application/json"
    };
    if (hasBody) {
      headers["Content-Type"] = "application/json";
    }

    let response;
    try {
      response = await global.fetch(url, {
        method,
        headers,
        body: serializedBody,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "same-origin",
        ...(config.signal ? { signal: config.signal } : {})
      });
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw error;
      }
      throw new AdminSessionError(
        "The admin service could not be reached. Check the connection and try again.",
        0,
        null
      );
    }

    return readJsonResponse(response);
  }

  function signIn(email, password, options) {
    if (typeof email !== "string" || !email.trim() ||
        typeof password !== "string" || !password) {
      return Promise.reject(new TypeError("An email address and password are required."));
    }

    return request("/api/login", {
      method: "POST",
      body: {
        email: email.trim(),
        password
      },
      ...(options && options.signal ? { signal: options.signal } : {})
    });
  }

  function getSession(options) {
    return request("/api/session", {
      method: "GET",
      ...(options && options.signal ? { signal: options.signal } : {})
    });
  }

  function signOut(options) {
    return request("/api/logout", {
      method: "POST",
      body: {},
      ...(options && options.signal ? { signal: options.signal } : {})
    });
  }

  const client = Object.freeze({
    version: "1.0.0",
    request,
    signIn,
    getSession,
    signOut,
    AdminSessionError
  });

  Object.defineProperty(global, "SwayphicsAdminSession", {
    configurable: false,
    enumerable: false,
    writable: false,
    value: client
  });
})(globalThis);
