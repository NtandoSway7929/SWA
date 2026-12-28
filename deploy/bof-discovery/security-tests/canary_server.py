#!/usr/bin/env python3
"""Disposable HTTP canary for BOF egress tests; never serves real data."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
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

    def log_message(self, fmt, *args):
        # Log only a synthetic path and peer; no visitor or customer content.
        print("CANARY_REACHED", self.client_address[0], self.path, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind", default="0.0.0.0")
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args()
    ThreadingHTTPServer((args.bind, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
