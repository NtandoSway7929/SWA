import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import {
  looksLikeRichEmailHtml,
  richHtmlToPlainText,
  sanitizeEmailRichHtml,
} from "./rich-text-helpers.mjs";

const ALLOWED_ORIGINS = new Set(["https://swayphics.co.za", "https://admin.swayphics.co.za"]);
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://swayphics.co.za",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SWAYPHICS_LOGO_URL =
  "https://swayphics.co.za/swayphics-logo-320.webp";
const SWAYPHICS_LOGO_CID = "swayphics-logo";

interface EmailRequest {
  contact_type?: "client" | "lead";
  contact_id?: string;
  recipient_email?: string;
  subject?: string;
  message?: string;
  proposal_type?: "improv-website" | "no-website" | "not-website-related";
  email_consent_action?: "permission_request" | "marketing";
  email_mode?: "personal" | "branded";
  in_reply_to?: string;
  references?: string;
  thread_id?: string;
  popia_direct_marketing_acknowledged?: boolean;
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function cleanEmailHeader(value: unknown, maxLength = 1800) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function emailParagraphs(value: string, richHtml: string | null = null) {
  if (richHtml) {
    return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.8;color:#56627A;">' +
      richHtml +
    "</div>";
  }
  return String(value || "")
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        '<p style="margin:0 0 18px;font-size:15px;line-height:1.8;color:#56627A;">' +
        escapeHtml(paragraph).replaceAll("\n", "<br>") +
        "</p>",
    )
    .join("");
}

function personalEmailDetails(
  recipientName: string,
  businessName: string,
  message: string,
  messageHtml: string | null,
  isReply: boolean,
) {
  const normalizedRecipientName = cleanRecipientName(recipientName);
  const normalizedBusinessName = cleanRecipientName(businessName);
  const plainMessage = messageHtml
    ? richHtmlToPlainText(messageHtml)
    : String(message || "").trim();
  const alreadyHasGreeting = /^(?:good\s+(?:morning|afternoon|evening|day)\b|dear\b|hello\b|hi\b)/i
    .test(plainMessage.trimStart());
  const greetingRecipient = normalizedRecipientName ||
    (normalizedBusinessName ? normalizedBusinessName + " team" : "");
  const greeting = isReply || alreadyHasGreeting
    ? ""
    : "Good day" + (greetingRecipient ? " " + greetingRecipient : "") + ",";
  const signature = "Kind Regards,\nLesego Gumede\nSwayphics\nEMPOWERING THROUGH DESIGN";

  return { plainMessage, greeting, signature };
}

function personalEmailText(
  recipientName: string,
  businessName: string,
  message: string,
  messageHtml: string | null,
  isReply: boolean,
) {
  const details = personalEmailDetails(
    recipientName,
    businessName,
    message,
    messageHtml,
    isReply,
  );
  return [details.greeting, details.plainMessage, details.signature]
    .filter(Boolean)
    .join("\n\n");
}

function personalEmailHtml(
  recipientName: string,
  businessName: string,
  message: string,
  messageHtml: string | null,
  isReply: boolean,
) {
  const details = personalEmailDetails(
    recipientName,
    businessName,
    message,
    messageHtml,
    isReply,
  );
  const greetingMarkup = details.greeting
    ? '<p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:#56627A;">' +
      escapeHtml(details.greeting) +
      "</p>"
    : "";
  const signatureMarkup =
    '<div style="margin-top:24px;font-size:14px;line-height:1.65;color:#56627A;">' +
      "<p style=\"margin:0 0 3px;\">Kind Regards,</p>" +
      '<p style="margin:0;font-weight:700;color:#081533;">Lesego Gumede</p>' +
      '<p style="margin:0;font-size:12px;color:#56627A;">Swayphics · EMPOWERING THROUGH DESIGN</p>' +
    "</div>";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Swayphics correspondence</title>
</head>
<body style="margin:0;padding:0;background:#FFFFFF;">
  <div style="max-width:640px;margin:0 auto;padding:22px 20px 28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7;color:#56627A;">
    ${greetingMarkup}
    ${emailParagraphs(message, messageHtml)}
    ${signatureMarkup}
  </div>
</body>
</html>`;
}

function cleanRecipientName(value: unknown) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function brandedEmailHtml(
  recipientName: string,
  businessName: string,
  message: string,
  proposalType: "improv-website" | "no-website" | "not-website-related",
  subject: string,
  messageHtml: string | null = null,
  isReply = false,
) {
  const normalizedBusinessName = cleanRecipientName(businessName);
  const normalizedRecipientName = cleanRecipientName(recipientName);
  const isProposal = proposalType !== "not-website-related";

  const eyebrow = isReply
    ? "EMAIL REPLY"
    : proposalType === "improv-website"
      ? "WEBSITE IMPROVEMENT"
      : proposalType === "no-website"
        ? "WEBSITE PROPOSAL"
        : "BUSINESS CORRESPONDENCE";

  const proposalTitle =
    proposalType === "improv-website"
      ? "There may be more potential in your website."
      : proposalType === "no-website"
        ? "Your next customer should be able to find you online."
        : "Creative support for your business.";

  const subjectHeading = cleanEmailHeader(subject, 150)
    .replace(/^Swayphics\s*(?:\||:|-|—)\s*/i, "")
    .trim();

  const displayTitle = isReply
    ? cleanEmailHeader(subject, 150) || "A reply from Swayphics"
    : isProposal
      ? proposalTitle
      : subjectHeading ||
        (normalizedBusinessName
          ? "A note for " + normalizedBusinessName
          : "A note from Swayphics");

  const proposalImage =
    proposalType === "improv-website"
      ? '<img src="cid:swayphics-improvement-website" alt="Swayphics website improvement proposal" width="100%" style="display:block;width:100%;height:auto;border:0;border-radius:12px;" />'
      : proposalType === "no-website"
        ? '<img src="cid:swayphics-no-website" alt="Swayphics website proposal" width="100%" style="display:block;width:100%;height:auto;border:0;border-radius:12px;" />'
        : "";

  const proposalVisualMarkup =
    proposalImage
      ? '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 28px;"><tr><td style="padding:8px;background:#F4F7FC;border:1px solid #E1E7F0;border-radius:16px;">' +
          proposalImage +
        "</td></tr></table>"
      : "";

  const ctaText =
    proposalType === "improv-website" ||
    proposalType === "no-website"
      ? "LET'S TALK ABOUT IT"
      : "EXPLORE SWAYPHICS";

  const ctaUrl =
    proposalType === "improv-website" ||
    proposalType === "no-website"
      ? "https://wa.me/27692087424?text=Hi%20Swayphics%2C%20I%27d%20like%20to%20chat%20about%20the%20proposal."
      : "https://swayphics.co.za";

  const ctaMarkup = isProposal
    ? '<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:2px 0 28px;"><tr><td bgcolor="#0152F4" style="border-radius:10px;">' +
      '<a href="' +
        ctaUrl +
        '" style="display:inline-block;padding:13px 20px;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1;font-weight:700;letter-spacing:0.06em;color:#FFFFFF;text-decoration:none;border-radius:10px;">' +
        ctaText +
      "</a></td></tr></table>"
    : "";

  const plainMessageForGreeting = messageHtml
    ? richHtmlToPlainText(messageHtml)
    : message;
  const alreadyHasGreeting = /^(?:good\s+(?:morning|afternoon|evening|day)\b|dear\b|hello\b|hi\b)/i
    .test(String(plainMessageForGreeting || "").trimStart());
  const greetingRecipient = normalizedRecipientName ||
    (normalizedBusinessName ? normalizedBusinessName + " team" : "");
  const greetingMarkup = isReply || alreadyHasGreeting
    ? ""
    : '<p style="margin:0 0 18px;font-size:15px;line-height:1.8;color:#56627A;">Good day' +
      (greetingRecipient ? " " + escapeHtml(greetingRecipient) : "") +
      ",</p>";

  const headingMarkup =
    '<div style="margin:0 0 24px;font-family:Arial,Helvetica,sans-serif;">' +
      '<p style="margin:0 0 8px;font-size:10px;line-height:1.4;font-weight:700;letter-spacing:0.14em;color:#0152F4;">' +
        escapeHtml(eyebrow) +
      "</p>" +
      '<h1 class="sway-email-title" style="margin:0;color:#081533;font-family:Arial,Helvetica,sans-serif;font-size:27px;line-height:1.2;font-weight:700;letter-spacing:-0.025em;">' +
        escapeHtml(displayTitle) +
      "</h1>" +
      (normalizedBusinessName && !isReply
        ? '<p style="margin:10px 0 0;color:#7A899D;font-size:11px;line-height:1.5;">Prepared for <strong style="color:#56627A;">' +
            escapeHtml(normalizedBusinessName) +
          "</strong></p>"
        : "") +
    "</div>";

  const messageMarkup =
    '<div style="font-family:Arial,Helvetica,sans-serif;">' +
      greetingMarkup +
      emailParagraphs(message, messageHtml) +
    "</div>";

  const signatureMarkup =
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:28px;"><tr><td style="border-top:1px solid #E7ECF4;padding-top:20px;">' +
      '<p style="margin:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#56627A;">Kind Regards,</p>' +
      '<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;font-weight:700;color:#081533;">Lesego Gumede</p>' +
      '<p style="margin:2px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;font-weight:700;letter-spacing:0.08em;color:#0152F4;">SWAYPHICS</p>' +
      '<p style="margin:3px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.5;color:#7A899D;">EMPOWERING THROUGH DESIGN</p>' +
    "</td></tr></table>";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <title>Swayphics</title>
  <style>
    @media screen and (max-width: 620px) {
      .sway-email-shell { width: 100% !important; }
      .sway-email-gutter { padding-left: 16px !important; padding-right: 16px !important; }
      .sway-email-content { padding: 28px 20px 24px !important; }
      .sway-email-footer { padding: 18px 20px !important; }
      .sway-email-title { font-size: 23px !important; }
      .sway-email-logo { width: 230px !important; }
    }
    .sway-rich-checklist { list-style:none !important; padding-left:0 !important; }
    .sway-rich-checklist li { list-style:none !important; }
    .sway-rich-task-box { color:#0152F4; font-size:16px; }
  </style>
</head>
<body style="margin:0;padding:0;background:#F4F7FC;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">
    ${escapeHtml(displayTitle)}
  </div>

  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#F4F7FC">
    <tr>
      <td class="sway-email-gutter" style="padding:30px 18px;">
        <table role="presentation" class="sway-email-shell" width="680" cellspacing="0" cellpadding="0" border="0" align="center" style="width:100%;max-width:680px;background:#FFFFFF;border:1px solid #E0E6F0;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px 22px;background:#FFFFFF;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" valign="middle">
                    <img src="cid:${SWAYPHICS_LOGO_CID}" alt="Swayphics" width="280" class="sway-email-logo" style="display:block;width:280px;max-width:100%;height:auto;border:0;">
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td class="sway-email-content" style="padding:34px 34px 28px;background:#FFFFFF;">
              ${headingMarkup}
              ${messageMarkup}
              ${proposalVisualMarkup}
              ${ctaMarkup}
              ${signatureMarkup}
            </td>
          </tr>

          <tr>
            <td class="sway-email-footer" style="padding:18px 28px 20px;background:#F7FAFF;border-top:1px solid #E7ECF4;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="font-family:Arial,Helvetica,sans-serif;">
                    <p style="margin:0;font-size:11px;line-height:1.6;font-weight:700;color:#081533;">SWAYPHICS</p>
                    <p style="margin:1px 0 0;font-size:10px;line-height:1.6;color:#7A899D;">Creative &amp; Design Lab · Empowering through design.</p>
                  </td>
                  <td align="right" valign="top" style="font-family:Arial,Helvetica,sans-serif;">
                    <a href="https://swayphics.co.za" style="font-size:10px;line-height:1.6;color:#0152F4;text-decoration:none;font-weight:700;">SWAYPHICS.CO.ZA</a>
                  </td>
                </tr>
              </table>

              <p style="margin:11px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.7;color:#7A899D;">
                <a href="mailto:info@swayphics.co.za" style="color:#56627A;text-decoration:none;">info@swayphics.co.za</a>
                <span style="color:#B4BFCE;padding:0 5px;">·</span>
                <a href="https://wa.me/27692087424?text=Hi%20Swayphics%2C%20I%27d%20like%20to%20chat." style="color:#0152F4;text-decoration:none;font-weight:600;">WhatsApp Swayphics</a>
              </p>

              <p style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:9px;line-height:1.7;color:#8A97A8;">
                <a href="https://swayphics.co.za/privacy-policy/" style="color:#56627A;text-decoration:underline;">Privacy Policy</a>
                <span style="padding:0 5px;color:#B4BFCE;">·</span>
                <a href="https://swayphics.co.za/terms-and-conditions/" style="color:#56627A;text-decoration:underline;">Terms &amp; Conditions</a>
                <br>
                © 2026 Swayphics. All rights reserved.
              </p>

              <p style="margin:9px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:9px;line-height:1.6;color:#9AA5B5;">
                This email and any attachments are intended only for the addressed recipient. If received in error, please notify the sender and delete it.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function emailImageDataUri(url: string) {
  const response = await fetch(url, {
    headers: { Accept: "image/avif,image/webp,image/png,image/*" },
  });
  if (!response.ok) {
    throw new Error("Email preview image request failed with HTTP " + response.status + ".");
  }

  const contentType = String(response.headers.get("content-type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].includes(contentType)) {
    throw new Error("Email preview asset did not return a supported image.");
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 3 * 1024 * 1024) {
    throw new Error("Email preview image is empty or exceeds the 3 MB limit.");
  }

  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }

  return "data:" + contentType + ";base64," + btoa(binary);
}

async function buildDashboardEmailPreview(
  html: string,
  proposalType: "improv-website" | "no-website" | "not-website-related",
) {
  let previewHtml = html;
  const assets = [{
    source: 'src="cid:' + SWAYPHICS_LOGO_CID + '"',
    url: SWAYPHICS_LOGO_URL,
  }];

  if (proposalType === "improv-website") {
    assets.push({
      source: 'src="cid:swayphics-improvement-website"',
      url: "https://raw.githubusercontent.com/NtandoSway7929/SWA/main/Improvement%20Website%20Proposal.webp",
    });
  } else if (proposalType === "no-website") {
    assets.push({
      source: 'src="cid:swayphics-no-website"',
      url: "https://raw.githubusercontent.com/NtandoSway7929/SWA/main/No%20Website%20Proposal.webp",
    });
  }

  for (const asset of assets) {
    try {
      const dataUri = await emailImageDataUri(asset.url);
      previewHtml = previewHtml.replaceAll(asset.source, 'src="' + dataUri + '"');
    } catch (error) {
      // Keep the dashboard preview readable if the optional inline preview fetch fails.
      previewHtml = previewHtml.replaceAll(asset.source, 'src="' + asset.url + '"');
      // Keep sending even if a preview-only image cannot be embedded.
      console.warn("Unable to embed a Swayphics email preview image:", error);
    }
  }

  return previewHtml;
}

const handleRequest = async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders,
    });
  }

  if (req.method !== "POST") {
    return Response.json(
      { error: "Method not allowed." },
      {
        status: 405,
        headers: corsHeaders,
      },
    );
  }

  try {
    const authorization =
      req.headers.get("Authorization") ||
      req.headers.get("authorization");

    const accessToken =
      authorization?.replace(
        /^Bearer\s+/i,
        "",
      );

    if (!accessToken) {
      return Response.json(
        { error: "Authentication required." },
        {
          status: 401,
          headers: corsHeaders,
        },
      );
    }

    const body: EmailRequest =
      await req.json();

    const contactType =
      body.contact_type === "lead"
        ? "lead"
        : body.contact_type === "client"
          ? "client"
          : null;

    const rawContactId =
      String(body.contact_id || "").trim();

    const contactId =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        rawContactId,
      )
        ? rawContactId
        : "";

    const rawRecipient =
      String(body.recipient_email || "").trim();

    const requestedRecipientEmail =
      rawRecipient.toLowerCase();

    const validRecipientEmail =
      requestedRecipientEmail.length <= 254 &&
      /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(
        requestedRecipientEmail,
      );

    if (rawRecipient && !validRecipientEmail) {
      return Response.json(
        { error: "Enter one valid recipient email address." },
        { status: 400, headers: corsHeaders },
      );
    }

    const rawMessage =
      String(body.message || "").trim();

    if (rawMessage.length > 60000) {
      return Response.json(
        { error: "Email message is too long." },
        { status: 400, headers: corsHeaders },
      );
    }

    const messageHtml =
      looksLikeRichEmailHtml(rawMessage)
        ? sanitizeEmailRichHtml(rawMessage)
        : null;

    const message =
      messageHtml
        ? richHtmlToPlainText(messageHtml)
        : rawMessage;

    const proposalType =
      body.proposal_type === "improv-website"
        ? "improv-website"
        : body.proposal_type === "no-website"
          ? "no-website"
          : "not-website-related";

    if (!contactId && !requestedRecipientEmail) {
      return Response.json(
        { error: "A valid recipient email address or saved contact is required." },
        {
          status: 400,
          headers: corsHeaders,
        },
      );
    }

    if (message.length < 2) {
      return Response.json(
        { error: "Email message is required." },
        {
          status: 400,
          headers: corsHeaders,
        },
      );
    }

    if (message.length > 10000) {
      return Response.json(
        { error: "Email message is too long." },
        {
          status: 400,
          headers: corsHeaders,
        },
      );
    }

    if (body.email_consent_action === "permission_request") {
      const permissionText = message.toLowerCase();
      const requiredPermissionPhrases = [
        "one-time request for permission only",
        "consent to receive occasional business-to-business marketing emails",
        "we will not send promotional material unless you explicitly agree",
        "no response will be treated as no consent",
        "you may withdraw consent"
      ];
      if (
        proposalType !== "not-website-related" ||
        requiredPermissionPhrases.some((phrase) => !permissionText.includes(phrase))
      ) {
        return Response.json(
          { error: "A permission-request email must retain the required consent wording and cannot include a promotional proposal type." },
          { status: 400, headers: corsHeaders },
        );
      }
    }

    const supabaseUrl =
      Deno.env.get("SUPABASE_URL");

    const serviceRoleKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    const resendApiKey =
      Deno.env.get("RESEND_API_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error(
        "Supabase server configuration is missing.",
      );
    }

    if (!resendApiKey) {
      return Response.json(
        {
          error:
            "Email sending is not configured yet. Add RESEND_API_KEY to your Supabase Edge Function secrets.",
        },
        {
          status: 503,
          headers: corsHeaders,
        },
      );
    }

    const publicApiKey =
      req.headers.get("apikey") ||
      Deno.env.get("SUPABASE_ANON_KEY") ||
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY");

    if (!publicApiKey) {
      throw new Error(
        "Supabase public API key is missing.",
      );
    }

    const authSupabase =
      createClient(
        supabaseUrl,
        publicApiKey,
        {
          global: {
            headers: {
              Authorization:
                "Bearer " + accessToken,
            },
          },
          auth: {
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false,
          },
        },
      );

    const {
      data: userData,
      error: userError,
    } =
      await authSupabase.auth.getUser(
        accessToken,
      );

    if (userError || !userData.user) {
      return Response.json(
        { error: "Your session is no longer valid." },
        {
          status: 401,
          headers: corsHeaders,
        },
      );
    }

    const {
      data: isAdmin,
      error: adminError,
    } =
      await authSupabase.rpc(
        "is_swayphics_admin",
      );

    if (adminError || isAdmin !== true) {
      return Response.json(
        {
          error:
            "You are not an active Swayphics admin.",
        },
        {
          status: 403,
          headers: corsHeaders,
        },
      );
    }

    const supabase =
      createClient(
        supabaseUrl,
        serviceRoleKey,
        {
          auth: {
            autoRefreshToken: false,
            persistSession: false,
          },
        },
      );

    const columns =
      "id,business_name,contact_name,email";

    let contact: {
      id: string;
      business_name?: string | null;
      contact_name?: string | null;
      email?: string | null;
      email_consent_required?: boolean | null;
      email_consent_status?: string | null;
    } | null = null;

    let resolvedContactType =
      contactType;

    let contactError: unknown = null;

    type ResolvedEmailContact = {
      id: string;
      business_name?: string | null;
      contact_name?: string | null;
      email?: string | null;
      email_consent_required?: boolean | null;
      email_consent_status?: string | null;
    };

    const lookupTable =
      async (
        tableName: "leads" | "clients",
      ): Promise<{
        contact: ResolvedEmailContact;
        error: unknown;
        type: "lead" | "client";
      } | null> => {
        if (contactId) {
          const byId =
            await supabase
              .from(tableName)
              .select(tableName === "leads" ? columns + ",email_consent_required,email_consent_status" : columns)
              .eq("id", contactId)
              .maybeSingle();

          if (byId.data) {
            return {
              contact: byId.data as unknown as ResolvedEmailContact,
              error: byId.error || null,
              type:
                tableName === "clients"
                  ? "client"
                  : "lead",
            };
          }

          contactError =
            byId.error || contactError;
        }

        if (requestedRecipientEmail) {
          const byEmail =
            await supabase
              .from(tableName)
              .select(tableName === "leads" ? columns + ",email_consent_required,email_consent_status" : columns)
              .ilike("email", requestedRecipientEmail)
              .maybeSingle();

          if (byEmail.data) {
            return {
              contact: byEmail.data as unknown as ResolvedEmailContact,
              error: byEmail.error || null,
              type:
                tableName === "clients"
                  ? "client"
                  : "lead",
            };
          }

          contactError =
            byEmail.error || contactError;
        }

        return null;
      };

    const primaryTable =
      contactType === "lead"
        ? "leads"
        : "clients";

    const secondaryTable =
      primaryTable === "leads"
        ? "clients"
        : "leads";

    const primaryLookup =
      await lookupTable(primaryTable);

    const secondaryLookup =
      primaryLookup ||
      await lookupTable(secondaryTable);

    if (secondaryLookup) {
      contact =
        secondaryLookup.contact;
      resolvedContactType =
        secondaryLookup.type;
    }

    /*
     * The dashboard already supplies the recipient email from the selected
     * lead/client. Resolve the record when possible for auditing and
     * communication logging, but do not block a legitimate admin send merely
     * because the contact row cannot be resolved at that exact moment.
     */
    if (!contact && requestedRecipientEmail) {
      contact = {
        id: contactId || "",
        business_name: "",
        contact_name: "",
        email: requestedRecipientEmail,
      };
    }

    if (!contact) {
      console.error(
        "Recipient lookup failed and no usable recipient email was supplied:",
        {
          requested_contact_type: contactType,
          contact_id: contactId,
          recipient_email: requestedRecipientEmail,
          error: contactError,
        },
      );

      throw new Error(
        "A valid recipient email address is required to send this message.",
      );
    }

    const recipientName =
      cleanRecipientName(
        contact.contact_name,
      );

    const recipientBusinessName =
      cleanRecipientName(
        contact.business_name,
      );

    console.log(
      "Swayphics email recipient resolved:",
      {
        contact_type: resolvedContactType,
        contact_id: contact.id || null,
      },
    );

    const recipientEmail =
      String(
        contact.email ||
        requestedRecipientEmail ||
        "",
      ).trim().toLowerCase();

    if (!recipientEmail) {
      return Response.json(
        {
          error:
            "The selected contact does not have an email address.",
        },
        {
          status: 422,
          headers: corsHeaders,
        },
      );
    }

    if (
      requestedRecipientEmail &&
      contact.email &&
      recipientEmail !==
        requestedRecipientEmail
    ) {
      throw new Error(
        "The selected recipient email does not match the saved contact. Refresh the dashboard and select the recipient again.",
      );
    }

    const hasVerifiedContactSelection = Boolean(
      contactId &&
      (primaryLookup || secondaryLookup) &&
      contact?.id === contactId
    );
    const requestedThreadId = cleanEmailHeader(body.thread_id, 500);
    const requestedInReplyTo = cleanEmailHeader(body.in_reply_to, 998);
    let hasExistingThreadContext = false;

    if (requestedThreadId) {
      const existingThread = await supabase
        .from("email_messages")
        .select("id")
        .eq("thread_id", requestedThreadId)
        .limit(1)
        .maybeSingle();

      if (existingThread.error) {
        throw new Error("The existing email conversation could not be verified.");
      }
      hasExistingThreadContext = Boolean(existingThread.data);
    }

    if (!hasExistingThreadContext && requestedInReplyTo) {
      const existingReplyMessage = await supabase
        .from("email_messages")
        .select("id")
        .eq("message_id", requestedInReplyTo)
        .limit(1)
        .maybeSingle();

      if (existingReplyMessage.error) {
        throw new Error("The existing email conversation could not be verified.");
      }
      hasExistingThreadContext = Boolean(existingReplyMessage.data);
    }

    const isConsentWorkflow =
      body.email_consent_action === "permission_request" ||
      body.email_consent_action === "marketing";

    if (
      !hasVerifiedContactSelection &&
      !hasExistingThreadContext &&
      !isConsentWorkflow &&
      body.popia_direct_marketing_acknowledged !== true
    ) {
      return Response.json(
        {
          error: "Confirm the POPIA basis for this one-off message before sending to a manual recipient."
        },
        { status: 400, headers: corsHeaders },
      );
    }

    const emailConsentAction = body.email_consent_action;
    if (
      body.email_mode !== undefined &&
      body.email_mode !== "personal" &&
      body.email_mode !== "branded"
    ) {
      return Response.json(
        { error: "Choose a valid email layout." },
        { status: 400, headers: corsHeaders },
      );
    }
    const emailMode = body.email_mode === "personal" ? "personal" : "branded";
    if (
      emailMode === "personal" &&
      (
        proposalType !== "not-website-related" ||
        isConsentWorkflow ||
        (
          !hasExistingThreadContext &&
          !(resolvedContactType === "client" && hasVerifiedContactSelection)
        )
      )
    ) {
      return Response.json(
        { error: "Personal correspondence layout is limited to verified client messages and existing email replies." },
        { status: 400, headers: corsHeaders },
      );
    }
    let emailConsentClaimed = false;
    if (emailConsentAction && (!primaryLookup && !secondaryLookup || resolvedContactType !== "lead")) {
      return Response.json(
        { error: "Email-consent actions require a verified Standard Lead record." },
        { status: 403, headers: corsHeaders },
      );
    }

    if (resolvedContactType === "lead" && contact.email_consent_required === true) {
      if (emailConsentAction === "permission_request") {
        if (contact.email_consent_status !== "not_requested") {
          return Response.json(
            { error: "A one-time email permission request has already been sent or this lead is not eligible for another request." },
            { status: 409, headers: corsHeaders },
          );
        }
      } else if (emailConsentAction === "marketing") {
        if (contact.email_consent_status !== "granted") {
          return Response.json(
            { error: "Marketing email is blocked until explicit email consent has been recorded." },
            { status: 403, headers: corsHeaders },
          );
        }
      } else {
        return Response.json(
          { error: "This lead requires a recorded email-consent state. Use the permission-request action first." },
          { status: 403, headers: corsHeaders },
        );
      }
    }

    const subject =
      String(body.subject || "").trim() ||
      (
        "Swayphics | " +
        String(
          contact.business_name ||
          "Business correspondence",
        ).trim()
      );

    if (subject.length > 180) {
      return Response.json(
        { error: "Email subject is too long." },
        {
          status: 400,
          headers: corsHeaders,
        },
      );
    }

    if (resolvedContactType === "lead" && emailConsentAction === "permission_request") {
      const claim = await supabase
        .from("leads")
        .update({
          email_consent_status: "sending",
          email_consent_channel: "Email",
          email_consent_evidence: "Permission-request send is in progress; check the Swayphics Mail result before retrying.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", contact.id)
        .eq("email_consent_required", true)
        .eq("email_consent_status", "not_requested")
        .select("id")
        .maybeSingle();
      if (claim.error || !claim.data) {
        return Response.json(
          { error: "This one-time permission request has already been claimed or sent. Check the lead consent history before retrying." },
          { status: 409, headers: corsHeaders },
        );
      }
      emailConsentClaimed = true;
    }

    const fromEmail =
      Deno.env.get("RESEND_FROM_EMAIL") ||
      "Swayphics <info@swayphics.co.za>";

    const replyTo =
      "info@swayphics.co.za";

    const inReplyTo =
      cleanEmailHeader(body.in_reply_to, 998) || null;

    const referencesHeader =
      cleanEmailHeader(body.references, 1800) || null;

    const threadId =
      cleanEmailHeader(body.thread_id, 500) || null;

    const emailHeaders: Record<string, string> = {};
    const isReply = Boolean(inReplyTo || referencesHeader || threadId);

    const htmlBody = emailMode === "personal"
      ? personalEmailHtml(
          recipientName,
          recipientBusinessName,
          message,
          messageHtml,
          isReply,
        )
      : brandedEmailHtml(
          recipientName,
          recipientBusinessName,
          message,
          proposalType,
          subject,
          messageHtml,
          isReply,
        );
    const plainTextBody = emailMode === "personal"
      ? personalEmailText(
          recipientName,
          recipientBusinessName,
          message,
          messageHtml,
          isReply,
        )
      : null;
    const dashboardPreviewHtml = emailMode === "personal"
      ? htmlBody
      : await buildDashboardEmailPreview(
          htmlBody,
          proposalType,
        );


    const proposalAttachments =
      proposalType === "improv-website"
        ? [{
            path: "https://raw.githubusercontent.com/NtandoSway7929/SWA/main/Improvement%20Website%20Proposal.webp",
            filename: "Improvement Website Proposal.webp",
            content_id: "swayphics-improvement-website",
            content_type: "image/webp",
          }]
        : proposalType === "no-website"
          ? [{
              path: "https://raw.githubusercontent.com/NtandoSway7929/SWA/main/No%20Website%20Proposal.webp",
              filename: "No Website Proposal.webp",
              content_id: "swayphics-no-website",
              content_type: "image/webp",
            }]
          : [];

    const logoAttachment = {
      path: SWAYPHICS_LOGO_URL,
      filename: "swayphics-logo-320.webp",
      content_id: SWAYPHICS_LOGO_CID,
      content_type: "image/webp",
    };
    const emailAttachments = emailMode === "personal"
      ? []
      : [logoAttachment, ...proposalAttachments];

    if (inReplyTo) {
      emailHeaders["In-Reply-To"] = inReplyTo;
    }

    if (referencesHeader) {
      emailHeaders["References"] = referencesHeader;
    }

    const emailResponse =
      await fetch(
        "https://api.resend.com/emails",
        {
          method: "POST",
          headers: {
            Authorization:
              "Bearer " + resendApiKey,
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [recipientEmail],
            reply_to: replyTo,
            subject,
            ...(Object.keys(emailHeaders).length
              ? { headers: emailHeaders }
              : {}),
            html: htmlBody,
            ...(plainTextBody ? { text: plainTextBody } : {}),
            ...(emailAttachments.length
              ? { attachments: emailAttachments }
              : {}),
          }),
        },
      );

    const responseText =
      await emailResponse.text();

    let result: any = {};

    try {
      result =
        responseText
          ? JSON.parse(responseText)
          : {};
    } catch {
      result = {
        raw: responseText,
      };
    }

    if (!emailResponse.ok) {
      if (emailConsentClaimed) {
        await supabase
          .from("leads")
          .update({
            email_consent_status: "not_requested",
            email_consent_channel: null,
            email_consent_evidence: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", contact.id)
          .eq("email_consent_status", "sending");
      }
      const messageText =
        result?.message ||
        result?.error?.message ||
        responseText ||
        "Email provider rejected the request.";

      throw new Error(
        String(messageText),
      );
    }

    const emailId =
      result?.id ||
      null;

    let resendMessageId =
      cleanEmailHeader(
        result?.message_id,
        998
      ) || null;

    if (emailId && !resendMessageId) {
      try {
        const retrieveResponse =
          await fetch(
            "https://api.resend.com/emails/" +
            encodeURIComponent(emailId),
            {
              method: "GET",
              headers: {
                Authorization:
                  "Bearer " +
                  resendApiKey
              }
            }
          );

        if (retrieveResponse.ok) {
          const retrievedEmail =
            await retrieveResponse.json();

          resendMessageId =
            cleanEmailHeader(
              retrievedEmail?.message_id,
              998
            ) || null;
        }
      } catch (retrieveError) {
        console.warn(
          "Unable to retrieve Resend Message-ID after sending:",
          retrieveError
        );
      }
    }

    let emailConsentRecorded: boolean | null = null;
    let emailConsentRecordError: string | null = null;

    if (resolvedContactType === "lead" && emailConsentAction === "permission_request") {
      const requestedAt = new Date().toISOString();
      const consentEvidence =
        "One-time permission request sent through branded Swayphics Mail.\nSubject: " +
        subject +
        "\n\n" +
        message;
      const consentUpdate = await supabase
        .from("leads")
        .update({
          email_consent_status: "requested",
          email_consent_requested_at: requestedAt,
          email_consent_channel: "Email",
          email_consent_evidence: consentEvidence,
          updated_at: requestedAt,
        })
        .eq("id", contact.id)
        .eq("email_consent_required", true)
        .eq("email_consent_status", "sending")
        .select("id,business_name,email")
        .maybeSingle();

      if (consentUpdate.error || !consentUpdate.data) {
        emailConsentRecorded = false;
        emailConsentRecordError = consentUpdate.error?.message ||
          "The email was sent, but the consent request could not be recorded. Do not send a second request; reconcile the lead record first.";
      } else {
        emailConsentRecorded = true;
        const eventInsert = await supabase.rpc("record_swayphics_lead_email_request_sent", {
          p_lead_id: contact.id,
          p_email_address: recipientEmail,
          p_evidence: consentEvidence,
          p_actor_id: userData.user.id,
        });
        if (eventInsert.error || !eventInsert.data?.success) {
          emailConsentRecorded = false;
          emailConsentRecordError = "The permission request was sent and the lead status was updated, but its audit event could not be saved: " +
            (eventInsert.error?.message || "The audit RPC did not confirm success.");
        }
      }
    }

    const canLogContact =
      Boolean(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          String(contact.id || ""),
        ),
      );

    let communicationInsert =
      canLogContact
        ? await supabase
            .from("communication_logs")
            .insert({
              client_id:
                resolvedContactType === "client"
                  ? contact.id
                  : null,
              lead_id:
                resolvedContactType === "lead"
                  ? contact.id
                  : null,
              channel: "Email",
              direction: "outbound",
              subject,
              message,
              contacted_at:
                new Date().toISOString(),
              created_by:
                userData.user.id,
            })
        : {
            error: {
              message:
                "The email was sent, but the selected contact record could not be resolved for communication logging.",
            },
          };

    // Retry once using the normalized contact type. This protects against
    // stale client/lead selections after a contact has been converted.
    if (communicationInsert.error && canLogContact) {
      const retryContactedAt = new Date().toISOString();
      if (resolvedContactType === "client") {
        communicationInsert = await supabase
          .from("communication_logs")
          .insert({
            client_id: contact.id,
            lead_id: null,
            channel: "Email",
            direction: "outbound",
            subject,
            message,
            contacted_at: retryContactedAt,
            created_by: userData.user.id,
          });
      } else {
        communicationInsert = await supabase
          .from("communication_logs")
          .insert({
            client_id: null,
            lead_id: contact.id,
            channel: "Email",
            direction: "outbound",
            subject,
            message,
            contacted_at: retryContactedAt,
            created_by: userData.user.id,
          });
      }
    }

    if (communicationInsert.error) {
      console.error(
        "Email sent but communication log insert failed:",
        communicationInsert.error,
      );
    }

    const emailMessageInsert =
      await supabase
        .from("email_messages")
        .insert({
          direction:
            "outbound",
          mailbox:
            "info@swayphics.co.za",
          source_key:
            "resend:" +
            (
              emailId ||
              crypto.randomUUID()
            ),
          imap_uid:
            null,
          external_id:
            emailId,
          message_id:
            resendMessageId,
          in_reply_to:
            inReplyTo,
          references_header:
            referencesHeader,
          thread_id:
            threadId ||
            (
              "resend:" +
              (
                resendMessageId ||
                emailId ||
                crypto.randomUUID()
              )
            ),
          from_name:
            "Swayphics",
          from_email:
            "info@swayphics.co.za",
          to_email:
            recipientEmail,
          subject:
            subject || null,
          text_body:
            message,
          html_body:
            dashboardPreviewHtml,
          received_at:
            new Date().toISOString(),
          is_read:
            true,
          client_id:
            canLogContact &&
            resolvedContactType === "client"
              ? contact.id
              : null,
          lead_id:
            canLogContact &&
            resolvedContactType === "lead"
              ? contact.id
              : null,
          created_by:
            userData.user.id
        });

    if (emailMessageInsert.error) {
      console.error(
        "Email sent but email message insert failed:",
        emailMessageInsert.error,
      );
    }

    await supabase
      .from("activity_log")
      .insert({
        actor_id:
          userData.user.id,
        action:
          "Sent email to " +
          String(
            contact.business_name ||
            recipientEmail,
          ).trim(),
        entity_type:
          canLogContact
            ? (
                resolvedContactType === "client"
                  ? "clients"
                  : "leads"
              )
            : "email",
        entity_id:
          canLogContact
            ? contact.id
            : null,
      });

    const communicationError = communicationInsert.error;
    const communicationErrorDetails =
      communicationError && "details" in communicationError
        ? communicationError.details
        : null;

    return Response.json(
      {
        success: true,
        email_id: emailId,
        message_id:
          resendMessageId,
        email_message_logged:
          !emailMessageInsert.error,
        recipient:
          recipientEmail,
        communication_logged:
          !communicationInsert.error,
        communication_log_error:
          communicationInsert.error
            ? String(
                communicationInsert.error.message ||
                communicationErrorDetails ||
                "Communication log insert failed."
              )
            : null,
        email_consent_recorded: emailConsentRecorded,
        email_consent_record_error: emailConsentRecordError,
      },
      {
        status: 200,
        headers: corsHeaders,
      },
    );
  } catch (error) {
    console.error(
      "Swayphics email function error:",
      error,
    );

    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to send the email.",
      },
      {
        status: 500,
        headers: corsHeaders,
      },
    );
  }
};

function withAdminSubdomainCors(response: Response, origin: string) {
  const headers = new Headers(response.headers);
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response("Origin not allowed.", { status: 403 });
  }
  const response = await handleRequest(req);
  return withAdminSubdomainCors(response, origin);
});
