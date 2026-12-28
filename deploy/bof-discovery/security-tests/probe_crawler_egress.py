#!/usr/bin/env python3
"""Browser-originated probes for the BOF private egress test lab."""
import argparse
import asyncio
import json
import os
from playwright.async_api import async_playwright


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host-url", required=True)
    parser.add_argument("--canary-url", default="http://10.77.77.2:18080/")
    parser.add_argument("--link-local-url", default="http://169.254.169.253:18080/")
    args = parser.parse_args()

    results = []
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            headless=True,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--no-proxy-server",
                "--host-resolver-rules=MAP bof-rebind.test 10.77.77.2",
            ],
        )

        async def record_navigation(name, url):
            page = await browser.new_page()
            requests = []
            failures = []
            page.on("request", lambda request: requests.append(request.url))
            page.on("requestfailed", lambda request: failures.append({
                "url": request.url,
                "failure": request.failure,
            }))
            try:
                await page.goto(url, wait_until="domcontentloaded", timeout=1800)
                state = "unexpected_navigation_response"
            except Exception as error:
                state = "navigation_failed_or_timed_out"
                failure = str(error)[:180]
            await page.wait_for_timeout(200)
            results.append({
                "name": name,
                "state": state,
                "failure": failure if state == "navigation_failed_or_timed_out" else None,
                "requested": requests,
                "request_failures": failures,
            })
            await page.close()

        await record_navigation("direct_private_ipv4", args.canary_url)
        await record_navigation(
            "alternate_ipv4_integer_or_hex",
            "http://0x0a4d4d02:18080/alternate-ip",
        )
        await record_navigation("link_local_metadata_range_canary", args.link_local_url)
        await record_navigation(
            "private_answer_dns_rebinding_simulation",
            "http://bof-rebind.test:18080/dns-rebind",
        )

        # This page is created locally; the only network request is its image.
        page = await browser.new_page()
        subrequests = []
        page.on("request", lambda request: subrequests.append(request.url))
        await page.set_content(
            '<!doctype html><img src="' + args.canary_url + 'browser-subrequest">'
        )
        await page.wait_for_timeout(1000)
        results.append({
            "name": "browser_generated_image_subrequest",
            "state": "request_attempted" if subrequests else "no_request_observed",
            "requested": subrequests,
        })
        await page.close()

        # The initial redirect response is fulfilled inside Playwright. No
        # external redirect server is contacted; only the private Location is.
        page = await browser.new_page()
        redirect_requests = []
        page.on("request", lambda request: redirect_requests.append(request.url))

        async def redirect_to_private(route):
            await route.fulfill(
                status=302,
                headers={
                    "Location": args.canary_url + "redirect-target",
                    "Cache-Control": "no-store",
                    "Content-Length": "0",
                },
                body="",
            )

        await page.route("http://bof-redirect.invalid/start", redirect_to_private)
        try:
            await page.goto(
                "http://bof-redirect.invalid/start",
                wait_until="domcontentloaded",
                timeout=1800,
            )
            redirect_state = "unexpected_redirect_response"
        except Exception as error:
            redirect_state = "redirected_navigation_failed_or_timed_out"
            redirect_failure = str(error)[:180]
        await page.wait_for_timeout(200)
        results.append({
            "name": "browser_followed_redirect_to_private_ipv4",
            "state": redirect_state,
            "failure": redirect_failure if redirect_state == "redirected_navigation_failed_or_timed_out" else None,
            "requested": redirect_requests,
        })
        await page.close()

        # This request targets the Docker bridge gateway, which is the host.
        # A host INPUT rule, not DOCKER-USER, must block it.
        await record_navigation("container_to_host_gateway_input", args.host_url)

        await browser.close()

    print(json.dumps({"results": results}, separators=(",", ":")))


if __name__ == "__main__":
    asyncio.run(main())
