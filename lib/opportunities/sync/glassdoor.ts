import type { JobClassification, ExtractedJob } from "@/lib/ai/classification";
import {
  buildSynthesizedJobOverview,
  sanitizeCompanyName,
} from "@/lib/opportunities/context";
import { parseSalaryMax, normalizeSalaryDisplay } from "@/lib/ai/classifier";

const GLASSDOOR_JOB_LINK_RE =
  /glassdoor\.com\/(?:partner\/jobListing\.htm\?[^"'\s<>]*jobListingId=\d+|job-listing\/)/i;

const STAR_RATING_ONLY_RE = /^\d(?:\.\d)?\s*[★☆⭐]?$/u;
const TRAILING_STAR_RATING_RE = /\s+\d(?:\.\d)?\s*[★☆⭐]\s*$/u;
const SALARY_LINE_RE = /^\$[\d,.]+/i;
const SALARY_EST_SUFFIX_RE = /\s*\((?:employer|glassdoor)\s+est\.?\)\s*$/i;
const POSTED_AGE_RE = /^(?:\d+\s*[hdwm]\+?|today|yesterday|just\s+posted)$/i;
const EASY_APPLY_RE = /^easy\s+apply$/i;
const BADGE_NOISE_RE = /^(?:best\s+place\s+to\s+work|urgent(?:ly)?\s+hiring|new|featured)$/i;

/**
 * Checks whether an incoming message sender matches Glassdoor.
 */
export function isGlassdoorEmail(
  senderEmail?: string | null,
  senderName?: string | null,
  fromHeader?: string | null
): boolean {
  if (
    senderEmail &&
    /@(?:[a-z0-9-]+\.)*glassdoor\.com$/i.test(senderEmail.trim())
  ) {
    return true;
  }
  if (senderName && /\bglassdoor\b/i.test(senderName.trim())) {
    return true;
  }
  if (fromHeader && /\bglassdoor\b/i.test(fromHeader)) {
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

/**
 * Strips Glassdoor company star ratings (e.g. "4.4 ★", "4.0★", "3.8 ⭐") from a company name.
 */
export function stripGlassdoorStarRating(raw: string): string {
  return cleanText(raw)
    .replace(TRAILING_STAR_RATING_RE, "")
    .replace(/\s*[★☆⭐]\s*/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractLeafTexts(html: string, tag: "span" | "p"): string[] {
  const re = new RegExp(
    `<${tag}\\b[^>]*>((?:(?!<\\/?(?:span|p|div|td)\\b)[\\s\\S])*?)<\\/${tag}>`,
    "gi"
  );
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const text = cleanText(match[1]);
    if (text) out.push(text);
  }
  return out;
}

function normalizeGlassdoorSalary(rawLine: string): {
  salary: string | null;
  salaryMax: number | null;
} {
  const stripped = rawLine.replace(SALARY_EST_SUFFIX_RE, "").trim();
  if (!stripped || !SALARY_LINE_RE.test(stripped)) {
    return { salary: null, salaryMax: null };
  }

  // Glassdoor omits "/Hr" on hourly ranges like "$50 - $55 (Employer est.)" or "$70 (Employer est.)".
  const hasKOrLarge = /k\b|\$\d{1,3},\d{3}/i.test(stripped);
  const withUnit =
    !hasKOrLarge && !/\/(?:hr|hour|yr|year|mo|month)\b/i.test(stripped)
      ? `${stripped}/Hr`
      : stripped;

  const display = normalizeSalaryDisplay(withUnit) ?? withUnit;
  const max = parseSalaryMax(display);
  return { salary: display, salaryMax: max };
}

function extractJobListingId(href: string): string | null {
  const match = href.match(/jobListingId=(\d+)/i);
  if (match) return match[1];
  const slugMatch = href.match(/\/job-listing\/[^/?#]*?(\d{6,})/i);
  return slugMatch ? slugMatch[1] : null;
}

/**
 * Deterministic parser for Glassdoor job alert and "still available" digest emails.
 *
 * Extracts individual job cards directly from `<a href="...glassdoor.com/partner/jobListing.htm?...">`
 * anchors (stripping star ratings and ignoring non-job Community Bowl posts).
 *
 * Returns `null` for non-digest Glassdoor emails (e.g. employee reviews, Bowl threads,
 * pay reports) or if the HTML structure changes, allowing the pipeline to fall back to the LLM.
 */
export function parseGlassdoorDigest(
  html: string,
  _options: {
    subject?: string;
    receivedAt?: Date;
  } = {}
): JobClassification | null {
  if (!html || typeof html !== "string") {
    return null;
  }

  const anchorRe = /<a\b([^>]*?)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  const jobs: ExtractedJob[] = [];
  const seenKeys = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = decodeHtmlEntities(match[2]).trim();
    if (!GLASSDOOR_JOB_LINK_RE.test(rawHref)) continue;

    const innerHtml = match[4];
    const spanTexts = extractLeafTexts(innerHtml, "span");
    const pTexts = extractLeafTexts(innerHtml, "p");

    // Genuine Glassdoor job cards always have a company <span> and at least title + location <p> tags.
    if (spanTexts.length === 0 || pTexts.length < 2) continue;

    const rawCompany =
      spanTexts.find((s) => !STAR_RATING_ONLY_RE.test(s)) ?? "";
    const strippedCompany = stripGlassdoorStarRating(rawCompany);
    const company = sanitizeCompanyName(strippedCompany);
    if (!company || /^glassdoor$/i.test(company)) continue;

    const title = pTexts[0]?.trim() ?? "";
    if (!title || title.length < 2) continue;

    const listingId = extractJobListingId(rawHref);
    const dedupeKey = listingId
      ? `id:${listingId}`
      : `${company.toLowerCase()}::${title.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    let location: string | null = null;
    let salary: string | null = null;
    let salaryMax: number | null = null;
    let isEasyApply = false;
    let postedAt: string | null = null;

    for (let i = 1; i < pTexts.length; i++) {
      const line = pTexts[i];
      if (!line) continue;

      if (EASY_APPLY_RE.test(line)) {
        isEasyApply = true;
        continue;
      }
      if (BADGE_NOISE_RE.test(line)) {
        continue;
      }
      if (POSTED_AGE_RE.test(line)) {
        postedAt = line;
        continue;
      }
      if (SALARY_LINE_RE.test(line)) {
        const parsedSal = normalizeGlassdoorSalary(line);
        salary = parsedSal.salary;
        salaryMax = parsedSal.salaryMax;
        continue;
      }
      if (!location && !STAR_RATING_ONLY_RE.test(line)) {
        location = line;
      }
    }

    const description = buildSynthesizedJobOverview({
      roleTitle: title,
      company,
      location: location ?? undefined,
      salary: salary ?? undefined,
    });

    jobs.push({
      company,
      companyDomain: null,
      logoUrl: null,
      title,
      location: location ?? "Unspecified",
      salary,
      salaryMax,
      postedAt,
      description,
      applyUrl: rawHref,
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
      `Tier 3: GLASSDOOR_PARSER -> SUCCESS (${jobs.length} jobs extracted)`,
    ],
  };
}
