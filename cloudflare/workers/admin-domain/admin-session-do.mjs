import { createAdminSessionActor } from "./admin-session-core.mjs";

export class AdminSessionDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.handleRequest = createAdminSessionActor(ctx.storage, env);
  }

  fetch(request) {
    return this.handleRequest(request);
  }

  async alarm() {
    // Session records are short-lived and must not remain at rest after expiry,
    // even when a browser abandons the session without calling /api/logout.
    await this.ctx.storage.delete("admin_session_v1");
    await this.ctx.storage.delete("admin_login_rate_limit_v1");
    await this.ctx.storage.deleteAlarm();
  }
}
