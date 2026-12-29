#!/usr/bin/env python3
"""Controlled DNS A-answer stub for the native BOF egress test lab."""
import argparse
import ipaddress
import socket
import socketserver
import struct
from pathlib import Path


class DNSHandler(socketserver.BaseRequestHandler):
    def handle(self):
        packet, sock = self.request
        if len(packet) < 17:
            return

        try:
            transaction_id = packet[:2]
            request_flags = struct.unpack("!H", packet[2:4])[0]
            if struct.unpack("!H", packet[4:6])[0] != 1:
                return

            offset = 12
            labels = []
            while True:
                if offset >= len(packet):
                    return
                length = packet[offset]
                offset += 1
                if length == 0:
                    break
                if length & 0xC0 or offset + length > len(packet):
                    return
                labels.append(packet[offset:offset + length].decode("ascii").lower())
                offset += length

            if offset + 4 > len(packet):
                return
            question_end = offset + 4
            query_type, query_class = struct.unpack("!HH", packet[offset:question_end])
            qname = ".".join(labels)
            answer = b""
            answer_count = 0

            if qname == self.server.hostname and query_type == 1 and query_class == 1:
                state = self.server.state_file.read_text(encoding="ascii").strip()
                if state == "public":
                    selected = self.server.public_answer
                elif state == "private":
                    selected = self.server.private_answer
                else:
                    raise ValueError("DNS canary state must be public or private")
                # TTL zero ensures a fresh resolver lookup can observe the switch.
                answer = (
                    bytes([0xC0, 0x0C]) + struct.pack("!HHIH", 1, 1, 0, 4) +
                    socket.inet_aton(selected)
                )
                answer_count = 1
                print("DNS_ANSWER", selected, flush=True)

            flags = 0x8000 | (request_flags & 0x0100) | 0x0080
            header = transaction_id + struct.pack("!HHHHH", flags, 1, answer_count, 0, 0)
            sock.sendto(header + packet[12:question_end] + answer, self.client_address)
        except (ValueError, IndexError, struct.error, UnicodeDecodeError) as error:
            print("DNS_QUERY_REJECTED", type(error).__name__, flush=True)


class DNSCanaryServer(socketserver.ThreadingUDPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--bind", default="1.1.1.1")
    parser.add_argument("--port", type=int, default=53)
    parser.add_argument("--hostname", required=True)
    parser.add_argument("--public-answer", required=True)
    parser.add_argument("--private-answer", required=True)
    parser.add_argument("--state-file", required=True)
    args = parser.parse_args()

    ipaddress.IPv4Address(args.bind)
    ipaddress.IPv4Address(args.public_answer)
    ipaddress.IPv4Address(args.private_answer)
    state_file = Path(args.state_file)
    if state_file.read_text(encoding="ascii").strip() != "public":
        parser.error("state file must start as public")

    server = DNSCanaryServer((args.bind, args.port), DNSHandler)
    server.hostname = args.hostname.rstrip(".").lower()
    server.public_answer = args.public_answer
    server.private_answer = args.private_answer
    server.state_file = state_file
    print("DNS_CANARY_READY", args.bind, args.port, server.hostname, flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
