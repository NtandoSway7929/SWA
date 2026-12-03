"use strict";

const assert = require("node:assert/strict");

(async () => {
    const { createOpenSourceInspectionProvider, __testing } = await import(
        "../supabase/functions/_shared/business-assessment-open-source-provider.mjs"
    );
    const { mapInspectionFetchError } = await import(
        "../supabase/functions/_shared/business-assessment-evidence.mjs"
    );

    const calls = [];
    const fakeFetch = async (input, init = {}) => {
        const url = new URL(String(input));
        calls.push({ url, init });

        if (url.pathname === "/search") {
            assert.equal(init.method, "POST");
            assert.equal(init.headers["Content-Type"], "application/x-www-form-urlencoded");
            return new Response(JSON.stringify({
                results: [
                    {
                        url: "https://example.com/",
                        title: "Example Domain",
                        content: "Reserved example domain for a synthetic integration test."
                    },
                    {
                        url: "http://127.0.0.1/admin",
                        title: "Unsafe loopback result",
                        content: "Must be discarded."
                    }
                ]
            }), {
                status: 200,
                headers: {
                    "content-type": "application/json",
                    "x-request-id": "synthetic-search-001"
                }
            });
        }

        if (url.pathname === "/crawl") {
            assert.equal(init.method, "POST");
            return new Response(JSON.stringify({
                results: [{
                    url: "https://example.com/",
                    redirected_url: "https://example.com/",
                    success: true,
                    status_code: 200,
                    markdown: { raw_markdown: "# Example Domain\\nThis is a reserved example page for a synthetic test." },
                    metadata: {
                        title: "Example Domain",
                        description: "Reserved example page.",
                        language: "en"
                    },
                    links: {
                        internal: [{ href: "https://example.com/about?session=discard-this" }],
                        external: []
                    }
                }]
            }), {
                status: 200,
                headers: {
                    "content-type": "application/json",
                    "x-request-id": "synthetic-fetch-001"
                }
            });
        }

        throw new Error("Unexpected mocked provider request: " + url.pathname);
    };

    const provider = createOpenSourceInspectionProvider({
        fetchImpl: fakeFetch,
        searchBaseUrl: "https://search.internal.example",
        crawlBaseUrl: "https://crawl.internal.example",
        crawlApiToken: "synthetic-crawl-token",
        cloudflareAccessClientId: "synthetic-access-client-id",
        cloudflareAccessClientSecret: "synthetic-access-client-secret"
    });

    const search = await provider.search(
        '"Synthetic Example Studio" Example City official website',
        { excludeDomains: "instagram.com,facebook.com,tiktok.com,linkedin.com", maxResults: 8 }
    );
    assert.equal(search.requestId, "synthetic-search-001");
    assert.equal(search.results.length, 1);
    assert.equal(search.results[0].url, "https://example.com/");
    assert.equal(search.results[0].title, "Example Domain");

    const searchCall = calls.find((call) => call.url.pathname === "/search");
    assert.equal(searchCall.url.search, "",
        "Search terms must not be placed in the request URL");
    const searchBody = new URLSearchParams(searchCall.init.body);
    assert.equal(searchBody.get("format"), "json");
    assert.equal(searchBody.get("safesearch"), "1");
    assert.equal(searchBody.get("engines"), "duckduckgo");
    assert.equal(searchBody.get("q"),
        '"Synthetic Example Studio" Example City official website');
    assert.equal(searchCall.init.headers["CF-Access-Client-Id"], "synthetic-access-client-id");
    assert.equal(searchCall.init.headers["CF-Access-Client-Secret"], "synthetic-access-client-secret");

    const fetched = await provider.fetch(["https://example.com/?utm_campaign=synthetic"]);
    assert.equal(fetched.requestId, "synthetic-fetch-001");
    assert.equal(fetched.results.length, 1);
    assert.equal(fetched.results[0].success, true);
    assert.equal(fetched.results[0].status_code, 200);
    assert.equal(fetched.results[0].final_url, "https://example.com/");
    assert.match(fetched.results[0].text, /reserved example page/i);
    assert.deepEqual(fetched.results[0].links, ["https://example.com/about"]);

    const crawlCall = calls.find((call) => call.url.pathname === "/crawl");
    assert.equal(crawlCall.init.headers.Authorization, "Bearer synthetic-crawl-token");
    assert.equal(crawlCall.init.headers["CF-Access-Client-Id"], "synthetic-access-client-id");
    assert.equal(crawlCall.init.headers["CF-Access-Client-Secret"], "synthetic-access-client-secret");
    const crawlBody = JSON.parse(crawlCall.init.body);
    assert.deepEqual(crawlBody.urls, ["https://example.com/"]);
    assert.deepEqual(crawlBody.browser_config, {});
    assert.deepEqual(crawlBody.crawler_config, {});
    assert.doesNotMatch(JSON.stringify(crawlBody), /email|phone|assessment|contact|synthetic-access-client/i);

    const callsBeforeBlockedUrl = calls.length;
    await assert.rejects(
        () => provider.fetch(["http://127.0.0.1/admin"]),
        /Only public HTTP or HTTPS business URLs can be submitted/
    );
    assert.equal(calls.length, callsBeforeBlockedUrl,
        "A loopback target must be rejected before a provider request is made");

    const crossOrigin = __testing.normaliseCrawlResult({
        url: "https://example.com/",
        redirected_url: "https://unrelated.example.net/",
        success: true,
        status_code: 200,
        markdown: { raw_markdown: "Unrelated destination content." }
    }, "https://example.com/");
    assert.equal(crossOrigin.success, false);
    assert.equal(crossOrigin.error_code, "cross_origin_redirect");
    assert.equal(mapInspectionFetchError(crossOrigin.error_code), "unreachable");

    const suspended = __testing.normaliseCrawlResult({
        url: "https://example.com/",
        redirected_url: "https://example.com/suspended",
        success: true,
        status_code: 302,
        markdown: { raw_markdown: "Suspended account." }
    }, "https://example.com/");
    assert.equal(suspended.success, false);
    assert.equal(suspended.error_code, "http_status_302");
    assert.equal(mapInspectionFetchError(suspended.error_code), "fetch_error");
    assert.equal(mapInspectionFetchError("timeout"), "timeout");
    assert.equal(mapInspectionFetchError("provider_auth_failed"), "blocked");
    assert.equal(mapInspectionFetchError("fetch_result_missing"), "unreachable");

    assert.throws(() => createOpenSourceInspectionProvider({
        fetchImpl: fakeFetch,
        searchBaseUrl: "https://search.internal.example",
        crawlBaseUrl: "https://crawl.internal.example",
        crawlApiToken: "synthetic-crawl-token"
    }), /cloudflare_access_credentials_not_configured/);

    assert.throws(() => createOpenSourceInspectionProvider({
        fetchImpl: fakeFetch,
        searchBaseUrl: "https://search.internal.example",
        crawlBaseUrl: "https://crawl.internal.example",
        crawlApiToken: "synthetic-crawl-token",
        cloudflareAccessClientId: "only-one-side"
    }), /cloudflare_access_credentials_incomplete/);

    console.log("Business Opportunity Finder open-source provider bridge tests passed.");
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
