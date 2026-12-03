import type { JobClassification, ExtractedJob } from "@/lib/ai/classification";
import {
  buildSynthesizedJobOverview,
  sanitizeCompanyName,
} from "@/lib/opportunities/context";
import { parseSalaryMax, normalizeSalaryDisplay } from "@/lib/ai/classifier";

const INDEED_CARD_HEADING_RE =
  /<h2\b[^>]*>\s*<a\b[^>]*?href=["']([^"']*indeed\.com\/(?:rc|pagead)\/clk[^"']*)["'][^>]*>([\s\S]*?)<\/a>\s*<\/h2>/gi;

const FOOTER_STOP_RE =
  /\b(?:view\s+all\s+jobs|see\s+more\s+jobs|edit\s+this\s+job\s+alert|unsubscribe|manage\s+your\s+job\s+alerts|do\s+not\s+share\s+my\s+personal)\b/i;

const SALARY_LINE_RE =
  /^\$[\d,.]+(?:\s*[kK])?(?:\s*[-–]\s*\$?[\d,.]+(?:\s*[kK])?)?(?:\s*(?:a\s+year|a\s+month|an\s+hour|a\s+week|a\s+day|\/\s*(?:yr|hr|mo)))?/i;

const EASILY_APPLY_RE = /^easil?y\s+apply$/i;
const POSTED_AGE_RE =
  /^(?:just\s+posted|today|yesterday|\d+\+?\s*(?:days?|hours?|weeks?|months?)\s+ago|\d+[hdwm]\+?)$/i;
const STAR_RATING_RE = /^\d(?:\.\d)?\s*[★☆⭐]?$/u;
const TRAILING_RATING_RE = /\s+\d(?:\.\d)?\s*[★☆⭐]?\s*$/u;

/**
 * Checks whether an incoming message sender matches Indeed.
 */
export function isIndeedEmail(
  senderEmail?: string | null,
  senderName?: string | null,
  fromHeader?: string | null
): boolean {
  if (
    senderEmail &&
    /@(?:[a-z0-9-]+\.)*indeed\.com$/i.test(senderEmail.trim())
  ) {
    return true;
  }
  if (senderName && /\bindeed\b/i.test(senderName.trim())) {
    return true;
  }
  if (fromHeader && /\bindeed\b/i.test(fromHeader)) {
    return true;
  }
  return false;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&ndash;/gi, "-")
    .replace(/&mdash;/gi, "-")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : "";
    });
}

function cleanText(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/[\u200B-\u200F\uFEFF\u00AD\u00A0]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractBlockLines(htmlSlice: string): string[] {
  const withBreaks = htmlSlice.replace(
    /<\/?(?:p|div|tr|td|th|br|li|h[1-6]|table)\b[^>]*>/gi,
    "\n"
  );
  const lines: string[] = [];
  for (const chunk of withBreaks.split("\n")) {
    const text = cleanText(chunk);
    if (!text) continue;
    if (FOOTER_STOP_RE.test(text)) break;
    lines.push(text);
  }
  return lines;
}

function extractJobKey(href: string): string | null {
  const jk = href.match(/[?&]jk=([a-z0-9]+)/i);
  return jk ? jk[1] : null;
}

/**
 * Deterministic parser for Indeed job alert and match digest emails.
 *
 * Extracts job cards anchored by `<h2><a href="...indeed.com/(rc|pagead)/clk...">Title</a></h2>`
 * and their immediate sibling metadata (company, location, salary, Easily apply, posted age).
 *
 * Returns `null` for non-digest Indeed emails (application confirmations, employer
 * messages) or if the HTML structure changes, allowing the pipeline to fall back to the LLM.
 */
export function parseIndeedDigest(html: string): JobClassification | null {
  if (!html || typeof html !== "string") {
    return null;
  }

  const headings: Array<{
    href: string;
    title: string;
    endIndex: number;
    startIndex: number;
  }> = [];

  INDEED_CARD_HEADING_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INDEED_CARD_HEADING_RE.exec(html)) !== null) {
    const href = decodeHtmlEntities(match[1]).trim();
    const title = cleanText(match[2]);
    if (!href || !title || title.length < 2) continue;
    headings.push({
      href,
      title,
      startIndex: match.index,
      endIndex: match.index + match[0].length,
    });
  }

  if (headings.length === 0) {
    return null;
  }

  const jobs: ExtractedJob[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < headings.length; i++) {
    const current = headings[i];
    const nextStart =
      i + 1 < headings.length
        ? headings[i + 1].startIndex
        : Math.min(html.length, current.endIndex + 4000);
    const slice = html.slice(current.endIndex, nextStart);
    const lines = extractBlockLines(slice);

    let company = "";
    let location: string | null = null;
    let salary: string | null = null;
    let salaryMax: number | null = null;
    let isEasyApply = false;
    let postedAt: string | null = null;

    for (const line of lines) {
      if (STAR_RATING_RE.test(line)) continue;
      if (EASILY_APPLY_RE.test(line)) {
        isEasyApply = true;
        continue;
      }
      if (POSTED_AGE_RE.test(line)) {
        postedAt = line;
        continue;
      }
      if (!salary && SALARY_LINE_RE.test(line)) {
        salary = normalizeSalaryDisplay(line) ?? line;
        salaryMax = parseSalaryMax(salary);
        continue;
      }
      if (!company) {
        const cleaned = sanitizeCompanyName(
          line.replace(TRAILING_RATING_RE, "").trim()
        );
        if (cleaned && !/^indeed$/i.test(cleaned)) {
          company = cleaned;
        }
        continue;
      }
      if (!location) {
        // Indeed sometimes appends "Company - Location" on one line or puts location next.
        location = line;
        continue;
      }
    }

    if (!company) continue;

    // Handle merged "Company - City, ST" if location wasn't on a separate line.
    if (!location && company.includes(" - ")) {
      const [coPart, ...locParts] = company.split(" - ");
      const candidateCo = sanitizeCompanyName(coPart);
      if (candidateCo && locParts.length > 0) {
        company = candidateCo;
        location = locParts.join(" - ").trim();
      }
    }

    const jk = extractJobKey(current.href);
    const dedupeKey = jk
      ? `jk:${jk}`
      : `${company.toLowerCase()}::${current.title.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const description = buildSynthesizedJobOverview({
      roleTitle: current.title,
      company,
      location: location ?? undefined,
      salary: salary ?? undefined,
    });

    jobs.push({
      company,
      companyDomain: null,
      logoUrl: null,
      title: current.title,
      location: location ?? "Unspecified",
      salary,
      salaryMax,
      postedAt,
      description,
      applyUrl: current.href,
      applicationType: isEasyApply ? "QUICK_APPLY" : "EXTERNAL_LINK",
      recipientEmail: null,
      recipientName: null,
      isAlreadyApplied: false,
      isEasyApply,
      matchScore: undefined,
      matchReason: undefined,
      classificationMethod: "HEURISTIC",
    });
  }

  if (jobs.length === 0) {
    return null;
  }

  return {
    is_job_related: true,
    email_category: "JOB_BOARD_DIGEST",
    company_name: jobs[0].company,
    role_title: jobs[0].title,
    status: "LEAD",
    action_required: false,
    action_summary: null,
    action_url: jobs[0].applyUrl ?? null,
    deadline_iso: null,
    jobs,
    classificationMethod: "HEURISTIC",
    sourceTier: "TIER 3 (HEURISTIC)",
    routingLines: [
      `Tier 3: INDEED_PARSER -> SUCCESS (${jobs.length} jobs extracted)`,
    ],
  };
}
