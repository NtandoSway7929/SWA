import { DurableObject } from "cloudflare:workers";
import { createAdminSessionActor } from "./admin-session-core.mjs";

export class AdminSessionDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.handleRequest = createAdminSessionActor(ctx.storage, env);
  }

  fetch(request) {
    return this.handleRequest(request);
  }
}
