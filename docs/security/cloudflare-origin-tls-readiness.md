# Cloudflare origin TLS and mail/FTP DNS readiness

**Reviewed:** 17 December 2026  
**Zone:** `swayphics.co.za`  
**Scope:** Read-only Cloudflare zone settings, DNS records and edge certificate status. No DNS, SSL/TLS or origin configuration was changed.

## Current live state

- Cloudflare SSL/TLS encryption mode is `Full`, not `Full (strict)`.
- Cloudflare reports its universal edge certificate pack as active for `swayphics.co.za` and `*.swayphics.co.za`. The certificate shown in the edge certificate-pack response is issued by Let's Encrypt and expires on 25 February 2027.
- The edge certificate status does **not** verify the certificate presented by GitHub Pages to Cloudflare on the origin connection.
- The apex has proxied A records for the GitHub Pages IPv4 addresses. `www` and `insights` are proxied CNAMEs to `ntandosway7929.github.io`; `booking` is a proxied CNAME to the apex.
- `ftp.swayphics.co.za` and `mail.swayphics.co.za` are currently proxied CNAMEs to `swayphics.co.za`.
- The four apex MX records are DNS-only and point to HostAfrica's `mx001` through `mx004.hostafrica.xion.oxcs.net` hosts. HostAfrica's DKIM CNAME and the SPF, DMARC and Resend records are also DNS-only.

## Why Full (strict) is not approved yet

Cloudflare Full mode encrypts HTTPS connections to the origin but does not validate the origin certificate. Full (strict) validates the origin certificate. Cloudflare requires the origin certificate to be current, chain to a trusted CA (or an approved custom trust store), contain a matching SAN for the requested hostname, and be served over HTTPS on port 443. A failure can cause 526 responses.

The Cloudflare API's `/ssl/verification` result confirms the active **edge** certificate pack; it is not an origin-certificate test. A direct TLS handshake to the GitHub Pages A-record IP from the execution environment was refused, so origin certificate details could not be independently confirmed here. That refusal does not prove GitHub Pages is unavailable; it means the origin check was inconclusive.

Do not infer origin readiness from the browser-visible Cloudflare certificate or the certificate-pack status.

## Mail and FTP observations

Cloudflare's proxy handles HTTP/HTTPS traffic. Cloudflare's DNS documentation says records used for FTP and other non-HTTP protocols must be DNS-only; an orange-cloud proxy can drop the non-HTTP connection.

The current `ftp.swayphics.co.za` CNAME points at the website apex and is proxied. This is not a verified FTP origin. The current `mail.swayphics.co.za` CNAME also points at the apex, rather than a verified HostAfrica mail endpoint. The separate MX records are correctly DNS-only and point to HostAfrica, so inbound MX delivery uses those MX destinations; however, a mail client configured with `mail.swayphics.co.za` may not reach the HostAfrica mail service.

Do not simply toggle either alias to DNS-only. A DNS-only CNAME to the apex would still resolve to GitHub Pages, not to a confirmed HostAfrica mail or FTP server. The actual service hostnames/IPs and whether FTP is still used must be confirmed before changing these records.

## Recommended next steps

1. Obtain the exact HostAfrica incoming/outgoing mail hostnames and ports from the active email service configuration. Confirm whether the `mail.swayphics.co.za` alias is used by any email clients or applications.
2. Confirm whether FTP is required at all. Swayphics' website is deployed through GitHub Pages; do not retain an FTP alias unless a verified FTP service is still needed.
3. Verify the GitHub Pages origin certificate from an independent network that can reach the origin directly, checking validity dates, trusted chain and SANs for the proxied web hostnames. Verify each distinct origin/hostname used by the zone.
4. Confirm the GitHub Pages custom-domain and Cloudflare proxy configuration is supported for the apex, www and Insights hostnames, and that the origin serves valid HTTPS on port 443.
5. Only after those checks, schedule a controlled change from `Full` to `Full (strict)` with HTTP/HTTPS smoke tests for the homepage, www, Insights, booking and client portal, plus a documented rollback to `Full`.

## Change-control boundary

The live SSL mode remains `Full`. No DNS proxy flags, DNS targets, MX records, edge certificates or origin settings were changed. The mail/FTP records remain as found. Full (strict) is a recommended target, not a completed change.
