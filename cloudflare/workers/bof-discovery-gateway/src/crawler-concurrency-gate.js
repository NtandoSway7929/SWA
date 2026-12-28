/**
 * Storage and request logic for the BOF crawler concurrency Durable Object.
 * Kept separate from the Cloudflare base-class wrapper so Node regression
 * tests can exercise lock acquisition/release without mocking workerd modules.
 */

