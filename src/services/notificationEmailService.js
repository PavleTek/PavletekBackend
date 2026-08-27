const prisma = require("../lib/prisma");
const { sendEmail } = require("./emailService");

/** Trim trailing slash; empty uses fallback. */
function originOrFallback(raw, fallback) {
  const s = raw != null && String(raw).trim() ? String(raw).trim() : "";
  if (!s) return fallback.replace(/\/$/, "");
  return s.replace(/\/$/, "");
}

/** Logo + static assets in notification HTML (landing site). */
function getLandingPageUrl() {
  return originOrFallback(
    process.env.LandingPageURL || process.env.LANDING_PAGE_ORIGIN,
    "https://pavletek.com"
  );
}

/** CTA links open the admin dashboard (PavleTekFront). */
function getAdminPageUrl() {
  return originOrFallback(
    process.env.AdminPageURL || process.env.ADMIN_URL,
    "http://localhost:5174"
  );
}

function escapeHtml(value) {
  if (value == null) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isPresent(value) {
  if (value == null) return false;
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return !Number.isNaN(value);
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

function formatMultiline(value) {
  return escapeHtml(value).replace(/\r\n|\r|\n/g, "<br>");
}

function formatEnum(value, map) {
  if (!isPresent(value)) return "";
  const key = String(value);
  return map[key] || key.replace(/_/g, " ");
}

const PROJECT_TYPE_LABELS = {
  new_build: "New build",
  existing: "Existing product",
  audit: "Audit",
  staff_augmentation: "Staff augmentation",
};

const PROJECT_CATEGORY_LABELS = {
  web: "Web",
  mobile: "Mobile",
  saas: "SaaS",
  api: "API",
  devops: "DevOps",
};

const CONTACT_METHOD_LABELS = {
  email: "Email",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  signal: "Signal",
};

const URGENCY_LABELS = {
  flexible: "Flexible",
  "1_3": "1–3 months",
  "3_6": "3–6 months",
  "6_plus": "6+ months",
};

const BUDGET_RANGE_LABELS = {
  lt_5k: "Under $5k",
  "5k_15k": "$5k–$15k",
  "15k_50k": "$15k–$50k",
  "50k_150k": "$50k–$150k",
  "150k_500k": "$150k–$500k",
  "150k_plus": "$150k+",
  "1m_plus": "$1M+",
  unknown: "Unknown / not sure",
};

function fieldHtml(label, rawValue, { multiline = false, mapped = null } = {}) {
  if (!isPresent(rawValue)) return "";
  const display = mapped
    ? formatEnum(rawValue, mapped)
    : multiline
      ? formatMultiline(rawValue)
      : escapeHtml(rawValue);
  if (!isPresent(display)) return "";
  return `
      <div class="field">
        <span class="label">${escapeHtml(label)}</span>
        <div class="value">${display}</div>
      </div>`;
}

function listFieldHtml(label, items) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const bullets = items
    .map((item) => String(item).trim())
    .filter(Boolean)
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("");
  if (!bullets) return "";
  return `
      <div class="field">
        <span class="label">${escapeHtml(label)}</span>
        <div class="value"><ul class="value-list">${bullets}</ul></div>
      </div>`;
}

function sectionHtml(title, fieldsHtml) {
  if (!fieldsHtml || !fieldsHtml.trim()) return "";
  return `
    <h2 class="section-title">${escapeHtml(title)}</h2>
    <div class="field-group">${fieldsHtml}</div>`;
}

function attachmentNames(attachments = []) {
  return attachments
    .map((file) => file?.originalname || file?.fileName || file?.name || file?.filename)
    .filter((name) => typeof name === "string" && name.trim().length > 0);
}

/**
 * Loads the notification configuration from the database.
 * Returns null if notifications are disabled or misconfigured.
 */
async function loadNotificationConfig() {
  try {
    const config = await prisma.configuration.findFirst();

    const recipientEmails = Array.isArray(config?.inquiriesNotificationEmails)
      ? config.inquiriesNotificationEmails
          .map((email) => (typeof email === "string" ? email.trim() : ""))
          .filter(Boolean)
      : [];

    if (!config || recipientEmails.length === 0 || !config.notificationEmailSenderId) {
      return null;
    }

    const sender = await prisma.emailSender.findUnique({
      where: { id: config.notificationEmailSenderId }
    });

    if (!sender) {
      console.warn("[notify] Notification sender not found in database");
      return null;
    }

    return {
      recipientEmails,
      fromEmail: sender.email,
      appName: config.appName || "PavleTek"
    };
  } catch (error) {
    console.error("[notify] Failed to load notification config:", error);
    return null;
  }
}

/**
 * Generates the common HTML wrapper for notification emails.
 */
function getHtmlWrapper(content, title, ctaLink, ctaText) {
  const landingPageUrl = getLandingPageUrl();

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body {
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          background-color: #f7fafa;
          color: #0e1330;
          margin: 0;
          padding: 0;
          -webkit-font-smoothing: antialiased;
        }
        .container {
          max-width: 600px;
          margin: 40px auto;
          padding: 20px;
        }
        .card {
          background-color: #ffffff;
          border-radius: 24px;
          padding: 40px;
          box-shadow: 0 22px 60px -20px rgba(30, 26, 120, 0.12);
          border: 1px solid rgba(30, 26, 120, 0.05);
        }
        .logo {
          margin-bottom: 32px;
          text-align: center;
        }
        .logo img {
          height: 48px;
          width: auto;
        }
        h1 {
          font-family: 'Space Grotesk', 'Inter', sans-serif;
          font-size: 24px;
          font-weight: 600;
          color: #1e1a78;
          margin: 0 0 16px 0;
          text-align: center;
        }
        .content {
          font-size: 16px;
          line-height: 1.6;
          color: #0e1330;
          margin-bottom: 32px;
        }
        .section-title {
          font-family: 'Space Grotesk', 'Inter', sans-serif;
          font-size: 14px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #1e1a78;
          margin: 24px 0 10px 0;
        }
        .section-title:first-child {
          margin-top: 0;
        }
        .field-group {
          margin-bottom: 8px;
          padding: 20px;
          background-color: #f7fafa;
          border-radius: 16px;
          border: 1px solid rgba(30, 26, 120, 0.05);
        }
        .field {
          margin-bottom: 12px;
        }
        .field:last-child {
          margin-bottom: 0;
        }
        .label {
          font-size: 12px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #6b7280;
          margin-bottom: 4px;
          display: block;
        }
        .value {
          font-size: 14px;
          color: #0e1330;
          word-break: break-word;
        }
        .value-list {
          margin: 0;
          padding-left: 18px;
        }
        .cta-container {
          text-align: center;
          margin-top: 32px;
        }
        .cta-button {
          display: inline-block;
          padding: 14px 32px;
          background: linear-gradient(to right, #7dd3c0, #3fb8a0);
          color: #13105a !important;
          text-decoration: none;
          font-weight: 600;
          border-radius: 12px;
          font-size: 14px;
          transition: opacity 0.2s;
        }
        .footer {
          margin-top: 32px;
          text-align: center;
          font-size: 12px;
          color: #6b7280;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="card">
          <div class="logo">
            <img src="${landingPageUrl}/logo.png" alt="PavleTek Logo">
          </div>
          <h1>${title}</h1>
          <div class="content">
            ${content}
          </div>
          ${ctaLink ? `
            <div class="cta-container">
              <a href="${ctaLink}" class="cta-button">${ctaText}</a>
            </div>
          ` : ""}
        </div>
        <div class="footer">
          &copy; ${new Date().getFullYear()} PavleTek. All rights reserved.
        </div>
      </div>
    </body>
    </html>
  `;
}

function buildQuoteSummaryHtml(inquiry, attachments = []) {
  const contactFields = [
    fieldHtml("Client Name", inquiry.fullName),
    fieldHtml("Company", inquiry.company),
    fieldHtml("Role", inquiry.role),
    fieldHtml("Email", inquiry.email),
    fieldHtml("Phone", inquiry.phone),
    fieldHtml("Timezone", inquiry.timezone),
    fieldHtml("Preferred contact", inquiry.contactMethod, { mapped: CONTACT_METHOD_LABELS }),
    fieldHtml("Best time to contact", inquiry.contactTime),
  ].join("");

  const projectFields = [
    fieldHtml("Project Name", inquiry.projectName),
    fieldHtml("Project Type", inquiry.projectType, { mapped: PROJECT_TYPE_LABELS }),
    fieldHtml("Project Category", inquiry.projectCategory, { mapped: PROJECT_CATEGORY_LABELS }),
  ].join("");

  const scopeFields = [
    fieldHtml("Description", inquiry.description, { multiline: true }),
    fieldHtml("Goals", inquiry.goals, { multiline: true }),
    fieldHtml("Users", inquiry.users, { multiline: true }),
    fieldHtml("Metrics", inquiry.metrics, { multiline: true }),
    listFieldHtml("Key features", inquiry.keyFeatures),
  ].join("");

  const techFields = listFieldHtml("Technologies", inquiry.technologyIds);

  const timelineFields = [
    fieldHtml("Start date", inquiry.startDate),
    fieldHtml("End date", inquiry.endDate),
    fieldHtml("Urgency", inquiry.urgency, { mapped: URGENCY_LABELS }),
    inquiry.deadlineHard ? fieldHtml("Hard deadline", "Yes") : "",
  ].join("");

  const budgetFields = [
    fieldHtml("Budget range", inquiry.budgetRange, { mapped: BUDGET_RANGE_LABELS }),
    fieldHtml("Funding source", inquiry.fundingSource),
  ].join("");

  const isStaffAug = inquiry.projectType === "staff_augmentation";
  const staffFields = isStaffAug
    ? [
        fieldHtml("Engineers needed", inquiry.engineerCount),
        inquiry.seniorityJunior > 0 ? fieldHtml("Junior", inquiry.seniorityJunior) : "",
        inquiry.seniorityMid > 0 ? fieldHtml("Mid", inquiry.seniorityMid) : "",
        inquiry.senioritySenior > 0 ? fieldHtml("Senior", inquiry.senioritySenior) : "",
        inquiry.seniorityLead > 0 ? fieldHtml("Lead", inquiry.seniorityLead) : "",
        fieldHtml("Required skills", inquiry.requiredSkills, { multiline: true }),
      ].join("")
    : "";

  const existingFields = [
    fieldHtml("Repository URL", inquiry.repoUrl),
    fieldHtml("Current stack", inquiry.currentStack, { multiline: true }),
    fieldHtml("Pain points", inquiry.painPoints, { multiline: true }),
  ].join("");

  const names = attachmentNames(attachments);
  const extrasFields = [
    inquiry.ndaRequested ? fieldHtml("NDA requested", "Yes") : "",
    fieldHtml("Referral", inquiry.referral),
    fieldHtml("Notes", inquiry.notes, { multiline: true }),
    names.length > 0
      ? listFieldHtml("Attachments", names)
      : fieldHtml("Attachments", "None"),
  ].join("");

  return `
    <p>A new quote inquiry has been submitted through the landing page. Here is the full summary:</p>
    ${sectionHtml("Contact", contactFields)}
    ${sectionHtml("Project", projectFields)}
    ${sectionHtml("Scope", scopeFields)}
    ${sectionHtml("Technologies", techFields)}
    ${sectionHtml("Timeline", timelineFields)}
    ${sectionHtml("Budget", budgetFields)}
    ${sectionHtml("Staff augmentation", staffFields)}
    ${sectionHtml("Existing product / audit", existingFields)}
    ${sectionHtml("Extras", extrasFields)}
  `;
}

/**
 * Sends a notification email for a new quote inquiry.
 */
async function sendQuoteInquiryNotification(inquiry, attachments = []) {
  const config = await loadNotificationConfig();
  if (!config) return;

  const adminUrl = getAdminPageUrl();
  const ctaLink = `${adminUrl}/submissions?tab=inquiries&id=${inquiry.id}`;

  const html = getHtmlWrapper(
    buildQuoteSummaryHtml(inquiry, attachments),
    "New Quote Inquiry",
    ctaLink,
    "View Full Inquiry"
  );

  const subjectProject =
    inquiry.projectName && String(inquiry.projectName).trim()
      ? inquiry.projectName.trim()
      : "No project name";

  return sendEmail({
    fromEmail: config.fromEmail,
    toEmails: config.recipientEmails,
    subject: `[${config.appName}] New Quote Inquiry: ${subjectProject}`,
    content: html,
    isHtml: true
  });
}

/**
 * Sends a notification email for a new meeting request.
 */
async function sendMeetingRequestNotification(request) {
  const config = await loadNotificationConfig();
  if (!config) return;

  const adminUrl = getAdminPageUrl();
  const ctaLink = `${adminUrl}/submissions?tab=meetings&id=${request.id}`;

  const fieldsHtml = `
    <div class="field-group">
      ${fieldHtml("Client Name", request.fullName)}
      ${fieldHtml("Email", request.email)}
      ${fieldHtml("Message", request.message, { multiline: true })}
    </div>
  `;

  const html = getHtmlWrapper(
    `<p>A new meeting request has been submitted through the landing page. Here is a summary:</p>${fieldsHtml}`,
    "New Meeting Request",
    ctaLink,
    "View Request Details"
  );

  return sendEmail({
    fromEmail: config.fromEmail,
    toEmails: config.recipientEmails,
    subject: `[${config.appName}] New Meeting Request from ${request.fullName}`,
    content: html,
    isHtml: true
  });
}

module.exports = {
  sendQuoteInquiryNotification,
  sendMeetingRequestNotification
};
