#!/usr/bin/env python3
"""Small, single-slot HTTP adapter for the Crawl4AI Python package.

Only the Worker-required /health and /crawl routes are exposed. Request-supplied
hooks, JavaScript, browser arguments, deep-crawl settings and arbitrary crawler
configuration are intentionally ignored.
"""
from __future__ import annotations

import asyncio
import hmac
import ipaddress
import json
import os
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from crawl4ai import AsyncWebCrawler, BrowserConfig, CacheMode, CrawlerRunConfig

HOST = "127.0.0.1"
PORT = 11235
MAX_BODY_BYTES = 8_192
MAX_MARKDOWN_CHARS = 12_000
CRAWL_TIMEOUT_SECONDS = 10
API_TOKEN = os.environ.get("CRAWL4AI_API_TOKEN", "")
CRAWL_LOCK = threading.Lock()


def valid_public_web_url(value: object) -> bool:
    if not isinstance(value, str) or not value or len(value) > 2048:
        return False
    try:
        parsed = urlsplit(value)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return False
        if parsed.username or parsed.password:
            return False
        if parsed.port and parsed.port not in (80, 443):
            return False
        hostname = parsed.hostname.lower().rstrip(".")
        if (
            hostname == "localhost"
            or hostname.endswith((".localhost", ".local", ".internal"))
            or hostname in ("metadata", "metadata.google.internal")
            or "." not in hostname
        ):
            return False
        # Reject IP literals and legacy/non-canonical IPv4 spellings. The
        # host nftables policy remains the authoritative DNS/redirect SSRF boundary.
        try:
            ipaddress.ip_address(hostname.strip("[]"))
            return False
        except ValueError:
            pass
        try:
            socket.inet_aton(hostname)
            return False
        except OSError:
            pass
        return True
    except (ValueError, UnicodeError):
        return False


async def retrieve(url: str) -> dict:
    # no_sandbox=False is intentional: Crawl4AI's compatibility default may
    # disable Chromium's sandbox. Do not relax this if the host cannot run it.
    browser_config = BrowserConfig(
        browser_type="chromium",
        headless=True,
        no_sandbox=False,
        verbose=False,
    )
    crawler_config = CrawlerRunConfig(
        cache_mode=CacheMode.BYPASS,
        page_timeout=8_000,
        check_robots_txt=True,
        exclude_external_links=True,
        word_count_threshold=10,
        verbose=False,
    )

    async def run_once():
        async with AsyncWebCrawler(config=browser_config) as crawler:
            return await crawler.arun(url=url, config=crawler_config)

    result = await asyncio.wait_for(run_once(), timeout=CRAWL_TIMEOUT_SECONDS)
    markdown_value = getattr(result, "markdown", "")
    markdown = (
        markdown_value
        if isinstance(markdown_value, str)
        else getattr(markdown_value, "raw_markdown", "")
    )
    if not isinstance(markdown, str):
        markdown = ""
    metadata = getattr(result, "metadata", None)
    title = metadata.get("title", "") if isinstance(metadata, dict) else ""
    final_url = getattr(result, "url", url)
    if not valid_public_web_url(final_url):
        final_url = url
    status_code = getattr(result, "status_code", None)
    if not isinstance(status_code, int):
        status_code = None

    return {
        "success": bool(getattr(result, "success", False)),
        "url": final_url,
        "status_code": status_code,
        "metadata": {"title": str(title or "")[:180]},
        "markdown": markdown[:MAX_MARKDOWN_CHARS],
        "content_truncated": len(markdown) > MAX_MARKDOWN_CHARS,
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "BOF-Crawl4AI"
    sys_version = ""

    def log_message(self, _format: str, *_args) -> None:
        # Never log target URLs, query strings, bearer tokens or page content.
        return

    def send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(raw)
        self.close_connection = True

    def do_GET(self) -> None:
        if self.path == "/health":
            self.send_json(200, {"ok": True, "service": "bof-crawl4ai-native"})
        else:
            self.send_json(404, {"ok": False, "code": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/crawl":
            self.send_json(404, {"ok": False, "code": "not_found"})
            return
        if not API_TOKEN or not hmac.compare_digest(
            self.headers.get("Authorization", ""),
            "Bearer " + API_TOKEN,
        ):
            self.send_json(401, {"ok": False, "code": "unauthorized"})
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(415, {"ok": False, "code": "content_type_required"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"ok": False, "code": "invalid_content_length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self.send_json(413, {"ok": False, "code": "request_too_large"})
            return
        try:
            body = json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {"ok": False, "code": "invalid_json"})
            return
        urls = body.get("urls") if isinstance(body, dict) else None
        if (
            not isinstance(urls, list)
            or len(urls) != 1
            or not valid_public_web_url(urls[0])
        ):
            self.send_json(400, {"ok": False, "code": "one_public_url_required"})
            return

        if not CRAWL_LOCK.acquire(blocking=False):
            self.send_json(429, {"ok": False, "state": "busy"})
            return
        try:
            result = asyncio.run(retrieve(urls[0]))
            self.send_json(200, {"results": [result]})
        except Exception:
            # Exception text can contain submitted URLs or untrusted page data.
            self.send_json(502, {"ok": False, "code": "crawl_failed"})
        finally:
            CRAWL_LOCK.release()


def main() -> None:
    if len(API_TOKEN) < 32:
        raise SystemExit("CRAWL4AI_API_TOKEN must contain at least 32 characters.")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    server.request_queue_size = 1
    server.serve_forever(poll_interval=0.5)


if __name__ == "__main__":
    main()
