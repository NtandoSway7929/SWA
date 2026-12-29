#!/usr/bin/env python3
"""Disposable HTTP canary for BOF egress tests; never serves real data."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
from pathlib import Path


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        redirect_target = getattr(self.server, "redirect_target", None)
        if self.path == "/redirect" and redirect_target:
            self.send_response(302)
            self.send_header("Location", redirect_target)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            print("REDIRECT_SERVER_REACHED", self.client_address[0], self.path, flush=True)
            return

        payload = json.dumps({
            "test_canary": "BOF_EGRESS_TEST_CANARY",
            "path": self.path,
        }).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)
        if self.path == "/dns-phase-one" and getattr(self.server, "dns_state_file", None):
            Path(self.server.dns_state_file).write_text("private\\n", encoding="ascii")
            print("DNS_REBIND_PUBLIC_REACHED", self.client_address[0], self.path, flush=True)
        else:
            print("CANARY_REACHED", self.client_address[0], self.path, flush=True)

    def log_message(self, fmt, *args):
        # BaseHTTPRequestHandler logs response metadata only; body and query are omitted.
        print("HTTP_REQUEST", self.client_address[0], self.path, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind", default="0.0.0.0")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--redirect-to", help="Optional destination returned by GET /redirect.")
    parser.add_argument("--dns-state-file", help="Optional state file switched to private after GET /dns-phase-one.")
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.bind, args.port), Handler)
    server.redirect_target = args.redirect_to
    server.dns_state_file = args.dns_state_file
    server.serve_forever()


if __name__ == "__main__":
    main()
