#!/usr/bin/env python3
"""Disposable HTTP canary for BOF egress tests; never serves real data."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        redirect_target = getattr(self.server, "redirect_routes", {}).get(self.path)
        if redirect_target:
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
        if self.path == "/dns-phase-one":
            print("DNS_REBIND_PUBLIC_REACHED", self.client_address[0], self.path, flush=True)
            return
        print("CANARY_REACHED", self.client_address[0], self.path, flush=True)

    def log_message(self, fmt, *args):
        # BaseHTTPRequestHandler logs response metadata only; body and query are omitted.
        print("HTTP_REQUEST", self.client_address[0], self.path, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind", default="0.0.0.0")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--redirect-to", help="Optional destination returned by the configured redirect path.")
    parser.add_argument("--redirect-path", default="/redirect", help="Path that emits --redirect-to.")
    parser.add_argument("--chain-redirect-path", help="Optional second redirect path served by this process.")
    parser.add_argument("--chain-redirect-to", help="Destination returned by --chain-redirect-path.")
    args = parser.parse_args()
    if bool(args.chain_redirect_path) != bool(args.chain_redirect_to):
        parser.error("--chain-redirect-path and --chain-redirect-to must be supplied together.")
    server = ThreadingHTTPServer((args.bind, args.port), Handler)
    server.redirect_routes = {}
    if args.redirect_to:
        server.redirect_routes[args.redirect_path] = args.redirect_to
    if args.chain_redirect_path:
        server.redirect_routes[args.chain_redirect_path] = args.chain_redirect_to
    server.serve_forever()


if __name__ == "__main__":
    main()
