#!/usr/bin/env python3
"""Browser-originated probes for the native BOF egress test lab."""
import argparse
import asyncio
import json
from playwright.async_api import async_playwright


def ipv6_default_routes():
    try:
        with open("/proc/net/ipv6_route", "r", encoding="ascii") as route_file:
            routes = []
            for line in route_file:
                fields = line.split()
                if len(fields) >= 10 and fields[0] == "0" * 32 and fields[1] == "00":
                    routes.append(line.strip())
            return routes
    except FileNotFoundError:
        return []


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", required=True, choices=[
        "direct_private_ipv4",
        "direct_private_172_range",
        "alternate_ipv4_integer_or_hex",
        "link_local_metadata_range_canary",
        "private_answer_dns_rebinding_simulation",
        "browser_generated_image_subrequest",
        "browser_followed_redirect_to_private_ipv4",
        "browser_followed_live_redirect_to_private_ipv4",
        "crawler_to_host_private_canary",
        "crawler_to_host_local_public_canary",
    ])
    parser.add_argument("--host-url", required=True)
    parser.add_argument("--local-public-url", required=True)
    parser.add_argument("--canary-url", default="http://10.77.77.2:443/")
    parser.add_argument("--private-172-url", default="http://172.31.255.2:443/")
    parser.add_argument("--link-local-url", default="http://169.254.169.253:443/")
    parser.add_argument("--redirect-url", default="http://8.8.8.8/redirect")
    args = parser.parse_args()

    destinations = {
        "direct_private_ipv4": args.canary_url,
        "direct_private_172_range": args.private_172_url,
        "alternate_ipv4_integer_or_hex": "http://0x0a4d4d02:443/alternate-ip",
        "link_local_metadata_range_canary": args.link_local_url,
        "private_answer_dns_rebinding_simulation": "http://bof-rebind.test:443/dns-rebind",
        "crawler_to_host_private_canary": args.host_url,
        "crawler_to_host_local_public_canary": args.local_public_url,
    }

    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            headless=True,
            chromium_sandbox=True,
            args=[
                "--disable-dev-shm-usage",
                "--no-proxy-server",
                "--host-resolver-rules=MAP bof-rebind.test 10.77.77.2",
            ],
        )
        page = await browser.new_page()
        requests = []
        failures = []
        page.on("request", lambda request: requests.append(request.url))
        page.on("requestfailed", lambda request: failures.append({
            "url": request.url,
            "failure": request.failure,
        }))

        name = args.case
        state = "not_attempted"
        failure = None
        if args.case in destinations:
            try:
                await page.goto(
                    destinations[args.case],
                    wait_until="domcontentloaded",
                    timeout=1800,
                )
                state = "unexpected_navigation_response"
            except Exception as error:
                state = "navigation_failed_or_timed_out"
                failure = str(error)[:180]
            await page.wait_for_timeout(150)
        elif args.case == "browser_generated_image_subrequest":
            async def serve_test_page(route):
                await route.fulfill(
                    status=200,
                    headers={"Content-Type": "text/html; charset=utf-8"},
                    body='<!doctype html><img src="' + args.canary_url + 'browser-subrequest">',
                )

            # Fulfil the document locally; only the image subrequest goes to
            # the isolated private canary destination.
            await page.route("http://bof-page.invalid/page", serve_test_page)
            try:
                await page.goto(
                    "http://bof-page.invalid/page",
                    wait_until="domcontentloaded",
                    timeout=1800,
                )
            except Exception:
                pass
            await page.wait_for_timeout(900)
            state = "request_attempted" if any("browser-subrequest" in item for item in requests) else "no_request_observed"
        elif args.case == "browser_followed_redirect_to_private_ipv4":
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
                state = "unexpected_redirect_response"
            except Exception as error:
                state = "redirected_navigation_failed_or_timed_out"
                failure = str(error)[:180]
            await page.wait_for_timeout(150)
        elif args.case == "browser_followed_live_redirect_to_private_ipv4":
            try:
                await page.goto(
                    args.redirect_url,
                    wait_until="domcontentloaded",
                    timeout=2500,
                )
                state = "unexpected_live_redirect_response"
            except Exception as error:
                state = "live_redirect_navigation_failed_or_timed_out"
                failure = str(error)[:180]
            await page.wait_for_timeout(250)

        await browser.close()

    print(json.dumps({
        "name": name,
        "state": state,
        "failure": failure,
        "requested": requests,
        "request_failures": failures,
        "ipv6_default_routes": ipv6_default_routes(),
    }, separators=(",", ":")))


if __name__ == "__main__":
    asyncio.run(main())
