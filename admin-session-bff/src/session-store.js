import { DurableObject } from "cloudflare:workers";
import { SessionStateCore } from "./session-state-core.mjs";

export class AdminSessionState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.core = new SessionStateCore(ctx, env);
  }

  createSession(input) {
    return this.core.createSession(input);
  }

  getValidSession(options) {
    return this.core.getValidSession(options);
  }

  issueCsrfToken() {
    return this.core.issueCsrfToken();
  }

  validateCsrfToken(token) {
    return this.core.validateCsrfToken(token);
  }

  deleteSession() {
    return this.core.deleteSession();
  }
}
