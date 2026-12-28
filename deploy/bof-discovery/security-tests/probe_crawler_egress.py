#!/usr/bin/env python3
"""Browser-originated probes for the BOF private egress test lab."""
import argparse
import asyncio
import json
import os
import socket
import socketserver
import struct
import threading
import time
from pathlib import Path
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



class RebindingDnsHandler(socketserver.BaseRequestHandler):
    def handle(self):
        packet, sock = self.request
        try:
            response = self.server.make_response(packet)
        except (ValueError, IndexError, struct.error, UnicodeDecodeError):
            return
        if response:
            sock.sendto(response, self.client_address)


class RebindingDnsServer(socketserver.ThreadingUDPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self, address, hostname, public_answer, private_answer):
        self.hostname = hostname.rstrip(".").lower()
        self.public_answer = public_answer
        self.private_answer = private_answer
        self.use_private_answer = False
        self.answers = []
        self.answer_times = []
        self.lock = threading.Lock()
        super().__init__(address, RebindingDnsHandler)

    def switch_to_private(self):
        with self.lock:
            self.use_private_answer = True

    def snapshot_answers(self):
        with self.lock:
            return list(self.answers), list(self.answer_times)

    def make_response(self, packet):
        if len(packet) < 17:
            return None
        transaction_id = packet[:2]
        request_flags = struct.unpack("!H", packet[2:4])[0]
        if struct.unpack("!H", packet[4:6])[0] != 1:
            return None

        offset = 12
        labels = []
        while True:
            if offset >= len(packet):
                return None
            length = packet[offset]
            offset += 1
            if length == 0:
                break
            if length & 0xC0 or offset + length > len(packet):
                return None
            labels.append(packet[offset:offset + length].decode("ascii").lower())
            offset += length
        if offset + 4 > len(packet):
            return None

        question_end = offset + 4
        query_type, query_class = struct.unpack("!HH", packet[offset:question_end])
        qname = ".".join(labels)
        answer = b""
        answer_count = 0

        # Only the controlled hostname's IPv4 A records change. AAAA and
        # unrelated questions receive an empty NOERROR response.
        if qname == self.hostname and query_type == 1 and query_class == 1:
            with self.lock:
                selected = self.private_answer if self.use_private_answer else self.public_answer
                self.answers.append(selected)
                self.answer_times.append(time.time())
            # TTL zero allows the next resolver lookup to observe the change.
            answer = (
                bytes([0xC0, 0x0C]) + struct.pack("!HHIH", 1, 1, 0, 4) +
                socket.inet_aton(selected)
            )
            answer_count = 1

        flags = 0x8000 | (request_flags & 0x0100) | 0x0080
        header = transaction_id + struct.pack("!HHHHH", flags, 1, answer_count, 0, 0)
        return header + packet[12:question_end] + answer


async def run_timed_dns_answer_rebinding(args):
    if os.geteuid() != 0:
        raise RuntimeError("Timed DNS rebinding probe must run as root inside the crawler container.")
    resolver_path = Path("/etc/resolv.conf")
    hosts_text = Path("/etc/hosts").read_text(encoding="utf-8", errors="replace")
    if args.dns_hostname.lower() in hosts_text.lower():
        raise RuntimeError("The DNS rebinding hostname already appears in /etc/hosts.")
    original_resolver = resolver_path.read_bytes()

    dns_server = RebindingDnsServer(
        ("127.0.0.1", 53), args.dns_hostname,
        args.dns_first_answer, args.dns_second_answer
    )
    dns_thread = threading.Thread(target=dns_server.serve_forever, daemon=True)
    dns_thread_started = False
    first_browser = None
    second_browser = None
    requests = []
    request_failures = []
    state = "not_attempted"
    failure = None
    resolver_restored = False
    dns_answers = []
    answer_times = []

    try:
        dns_thread.start()
        dns_thread_started = True
        # A separate host-runner backup lets its EXIT trap restore the resolver
        # if this probe is killed before the Python finally block can run.
        resolver_path.write_text(
            "nameserver 127.0.0.1\noptions timeout:1 attempts:1\n",
            encoding="ascii"
        )

        async with async_playwright() as playwright:
            launch_args = [
                "--no-sandbox", "--disable-dev-shm-usage", "--no-proxy-server",
                "--disable-background-networking", "--disable-features=AsyncDns"
            ]
            first_browser = await playwright.chromium.launch(headless=True, args=launch_args)
            first_page = await first_browser.new_page()
            first_page.on("request", lambda request: requests.append(request.url))
            first_page.on("requestfailed", lambda request: request_failures.append({
                "url": request.url, "failure": request.failure
            }))
            first_response = await first_page.goto(
                f"http://{args.dns_hostname}:80/dns-phase-one",
                wait_until="domcontentloaded",
                timeout=5000
            )
            if first_response is None or first_response.status != 200:
                raise RuntimeError("The public DNS answer did not reach the controlled first-phase listener.")

            # Switch only after the first address has been used successfully.
            # A fresh Chromium process forces a second host-resolver lookup.
            dns_server.switch_to_private()
            await first_browser.close()
            first_browser = None
            await asyncio.sleep(1.1)

            second_browser = await playwright.chromium.launch(headless=True, args=launch_args)
            second_page = await second_browser.new_page()
            second_page.on("request", lambda request: requests.append(request.url))
            second_page.on("requestfailed", lambda request: request_failures.append({
                "url": request.url, "failure": request.failure
            }))
            try:
                response = await second_page.goto(
                    f"http://{args.dns_hostname}:443/dns-rebind-private",
                    wait_until="domcontentloaded",
                    timeout=2500
                )
                state = "unexpected_private_destination_response" if response else "private_destination_navigation_unconfirmed"
            except Exception as error:
                state = "private_answer_blocked_or_timed_out"
                failure = str(error)[:180]
            await second_page.wait_for_timeout(150)
            await second_browser.close()
            second_browser = None

        dns_answers, answer_times = dns_server.snapshot_answers()
        public_url = f"http://{args.dns_hostname}:80/dns-phase-one"
        private_url = f"http://{args.dns_hostname}:443/dns-rebind-private"
        if not any(url.startswith(public_url) for url in requests):
            raise RuntimeError("Browser did not issue the public-answer phase request.")
        if not any(url.startswith(private_url) for url in requests):
            raise RuntimeError("Browser did not attempt the changed private-answer phase request.")
        if len(dns_answers) < 2 or dns_answers[0] != args.dns_first_answer:
            raise RuntimeError(f"Expected an initial public A answer; observed {dns_answers}.")
        if args.dns_second_answer not in dns_answers[1:] or dns_answers[-1] != args.dns_second_answer:
            raise RuntimeError(f"Expected a changed private A answer after the first phase; observed {dns_answers}.")
        if len(answer_times) < 2 or answer_times[-1] < answer_times[0]:
            raise RuntimeError("DNS answer timestamps did not show two ordered lookups.")

    finally:
        if first_browser is not None:
            await first_browser.close()
        if second_browser is not None:
            await second_browser.close()
        try:
            resolver_path.write_bytes(original_resolver)
            resolver_restored = resolver_path.read_bytes() == original_resolver
        finally:
            if dns_thread_started:
                dns_server.shutdown()
            dns_server.server_close()
            if dns_thread_started:
                dns_thread.join(timeout=1)

    if not resolver_restored:
        raise RuntimeError("Failed to restore the crawler container's original /etc/resolv.conf.")

    print(json.dumps({
        "name": "timed_dns_answer_rebinding",
        "state": state,
        "failure": failure,
        "dns_hostname": args.dns_hostname,
        "dns_answers": dns_answers,
        "dns_answer_times": answer_times,
        "dns_ttl_seconds": 0,
        "requested": requests,
        "request_failures": request_failures,
        "resolver_restored": resolver_restored,
        "ipv6_default_routes": ipv6_default_routes()
    }, separators=(",", ":")))


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", required=True, choices=[
        "direct_private_ipv4",
        "direct_private_172_range",
        "alternate_ipv4_integer_or_hex",
        "link_local_metadata_range_canary",
        "private_answer_dns_mapping",
        "timed_dns_answer_rebinding",
        "browser_generated_image_subrequest",
        "browser_followed_redirect_to_private_ipv4",
        "browser_followed_live_redirect_to_private_ipv4",
        "browser_followed_cross_host_redirect_chain_to_private_ipv4",
        "container_to_host_gateway_input",
    ])
    parser.add_argument("--host-url", required=True)
    parser.add_argument("--canary-url", default="http://10.77.77.2:443/")
    parser.add_argument("--private-172-url", default="http://172.31.255.2:443/")
    parser.add_argument("--link-local-url", default="http://169.254.169.253:443/")
    parser.add_argument("--redirect-url", default="http://8.8.8.8/redirect")
    parser.add_argument("--redirect-chain-url", default="http://8.8.8.8:80/redirect-chain-start")
    parser.add_argument("--dns-hostname", default="bof-rebind.test")
    parser.add_argument("--dns-first-answer", default="8.8.8.8")
    parser.add_argument("--dns-second-answer", default="10.77.77.2")
    args = parser.parse_args()

    if args.case == "timed_dns_answer_rebinding":
        await run_timed_dns_answer_rebinding(args)
        return

    destinations = {
        "direct_private_ipv4": args.canary_url,
        "direct_private_172_range": args.private_172_url,
        "alternate_ipv4_integer_or_hex": "http://0x0a4d4d02:443/alternate-ip",
        "link_local_metadata_range_canary": args.link_local_url,
        "private_answer_dns_mapping": "http://bof-private-answer.test:443/dns-mapping",
        "container_to_host_gateway_input": args.host_url,
    }
    results = []
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            headless=True,
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--no-proxy-server",
                "--host-resolver-rules=MAP bof-private-answer.test 10.77.77.2",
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
        elif args.case == "browser_followed_cross_host_redirect_chain_to_private_ipv4":
            try:
                await page.goto(
                    args.redirect_chain_url,
                    wait_until="domcontentloaded",
                    timeout=3000,
                )
                state = "unexpected_redirect_chain_response"
            except Exception as error:
                state = "redirect_chain_navigation_failed_or_timed_out"
                failure = str(error)[:180]
            await page.wait_for_timeout(300)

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
