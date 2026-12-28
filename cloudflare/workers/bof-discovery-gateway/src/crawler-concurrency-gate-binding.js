import { DurableObject } from "cloudflare:workers";
import { CrawlerConcurrencyGateLogic } from "./crawler-concurrency-gate.js";
import { crawlCandidate, validPublicWebUrl } from "./worker-handler.js";

/**
 * Cloudflare runtime wrapper for the globally named single-crawler gate.
 */
export class CrawlerConcurrencyGate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.gate = new CrawlerConcurrencyGateLogic(ctx, env, {
      validPublicWebUrl,
      crawlCandidate
    });
  }

  fetch(request) {
    return this.gate.fetch(request);
  }
}
