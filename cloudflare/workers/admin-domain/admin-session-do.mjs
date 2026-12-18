import { createAdminSessionActor } from "./admin-session-core.mjs";

export class AdminSessionDO {
  constructor(ctx, env) {
    this.handleRequest = createAdminSessionActor(ctx.storage, env);
  }

  fetch(request) {
    return this.handleRequest(request);
  }
}
