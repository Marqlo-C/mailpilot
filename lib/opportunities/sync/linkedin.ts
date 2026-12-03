import type { JobClassification, ExtractedJob } from "@/lib/ai/classification";
import {
  buildSynthesizedJobOverview,
  sanitizeCompanyName,
} from "@/lib/opportunities/context";
import { parseSalaryMax, normalizeSalaryDisplay } from "@/lib/ai/classifier";

const LINKEDIN_JOB_VIEW_RE =
  /linkedin\.com\/(?:comm\/)?jobs\/view\/(\d+)/i;

const EASY_APPLY_RE = /\beasy\s+apply\b/i;
const SALARY_RE = /\$[\d,.]+(?:\s*[kK])?(?:\s*[-–]\s*\$?[\d,.]+(?:\s*[kK])?)?(?:\s*\/?\s*(?:yr|year|hr|hour|mo|month))?/i;
const META_NOISE_RE =
  /^(?:easy\s+apply|actively\s+recruiting|promoted|\d+\s+(?:school\s+|company\s+)?alumn(?:i|us)|\d+\s+connections?\s+work\s+here|be\s+an\s+early\s+applicant|viewed|applied)$/i;

/**
 * Checks whether an incoming message sender matches LinkedIn Job Alerts.
 */
export function isLinkedInEmail(
  senderEmail?: string | null,
  senderName?: string | null,
  fromHeader?: string | null
): boolean {
  if (
    senderEmail &&
    /@(?:[a-z0-9-]+\.)*linkedin\.com$/i.test(senderEmail.trim())
  ) {
    return true;
  }
  if (senderName && /\blinkedin\b/i.test(senderName.trim())) {
    return true;
  }
  if (fromHeader && /\blinkedin\b/i.test(fromHeader)) {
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
    .replace(/&middot;|&#183;|&#xb7;/gi, "·")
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

function extractAnchorLines(innerHtml: string): string[] {
  // Split on block boundaries (<p>, <div>, <tr>, <br>, <td>) to preserve card lines.
  const withBreaks = innerHtml.replace(
    /<\/?(?:p|div|tr|td|th|br|li|h[1-6])\b[^>]*>/gi,
    "\n"
  );
  return withBreaks
    .split("\n")
    .map((chunk) => cleanText(chunk))
    .filter(Boolean);
}

/**
 * Deterministic parser for LinkedIn job alert digest emails.
 *
 * Extracts job cards from `<a href="...linkedin.com/(comm/)?jobs/view/<id>...">`
 * anchors containing `Title` and `Company · Location`.
 *
 * Returns `null` for non-digest LinkedIn emails (social posts, profile views,
 * invitations, InMail) or if the HTML structure changes, so the pipeline falls back to the LLM.
 */
export function parseLinkedInDigest(
  html: string
): JobClassification | null {
  if (!html || typeof html !== "string") {
    return null;
  }

  const anchorRe = /<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const bestByJobId = new Map<
    string,
    { lines: string[]; rawText: string; endIndex: number; startIndex: number }
  >();

  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = decodeHtmlEntities(match[1]).trim();
    const idMatch = rawHref.match(LINKEDIN_JOB_VIEW_RE);
    if (!idMatch) continue;

    const jobId = idMatch[1];
    const lines = extractAnchorLines(match[2]);
    if (lines.length === 0) continue;

    const rawText = lines.join(" | ");
    const existing = bestByJobId.get(jobId);
    const hasDot = rawText.includes("·");
    const existingHasDot = existing ? existing.rawText.includes("·") : false;

    // Prefer the richest card anchor (the one containing `Company · Location`).
    if (
      !existing ||
      (hasDot && !existingHasDot) ||
      (hasDot === existingHasDot && lines.length > existing.lines.length)
    ) {
      bestByJobId.set(jobId, {
        lines,
        rawText,
        startIndex: match.index,
        endIndex: match.index + match[0].length,
      });
    }
  }

  const entries = Array.from(bestByJobId.entries());
  const jobs: ExtractedJob[] = [];

  for (let i = 0; i < entries.length; i++) {
    const [jobId, entry] = entries[i];
    let lines = entry.lines;
    let rawText = entry.rawText;

    // LinkedIn digests often wrap a title <a> inside an outer card <a>, leaving
    // `Company · Location` and `Easy Apply` right after the inner closing </a>.
    if (!rawText.includes("·")) {
      const nextStart =
        i + 1 < entries.length
          ? entries[i + 1][1].startIndex
          : Math.min(html.length, entry.endIndex + 1500);
      const trailingHtml = html.slice(
        entry.endIndex,
        Math.min(nextStart, entry.endIndex + 1500)
      );
      const trailingLines = extractAnchorLines(trailingHtml);
      if (trailingLines.length > 0) {
        lines = [...lines, ...trailingLines];
        rawText = lines.join(" | ");
      }
    }

    const companyLocIdx = lines.findIndex((line) => line.includes("·"));
    if (companyLocIdx <= 0) continue;

    const companyLocLine = lines[companyLocIdx];
    const dotParts = companyLocLine
      .split("·")
      .map((p) => p.trim())
      .filter(Boolean);
    if (dotParts.length < 2) continue;

    const company = sanitizeCompanyName(dotParts[0]);
    if (!company || /^linkedin$/i.test(company)) continue;

    const location = dotParts.slice(1).join(" · ").trim() || "Unspecified";
    const title = lines.slice(0, companyLocIdx).join(" | ").trim();
    if (!title || title.length < 2) continue;

    const trailingLines = lines.slice(companyLocIdx + 1);
    const isEasyApply =
      EASY_APPLY_RE.test(rawText) ||
      trailingLines.some((l) => EASY_APPLY_RE.test(l));

    let salary: string | null = null;
    let salaryMax: number | null = null;
    for (const line of trailingLines) {
      if (META_NOISE_RE.test(line)) continue;
      const salMatch = line.match(SALARY_RE);
      if (salMatch) {
        salary = normalizeSalaryDisplay(salMatch[0]) ?? salMatch[0];
        salaryMax = parseSalaryMax(salary);
        break;
      }
    }

    const applyUrl = `https://www.linkedin.com/jobs/view/${jobId}/`;
    const description = buildSynthesizedJobOverview({
      roleTitle: title,
      company,
      location,
      salary: salary ?? undefined,
    });

    jobs.push({
      company,
      companyDomain: null,
      logoUrl: null,
      title,
      location,
      salary,
      salaryMax,
      postedAt: null,
      description,
      applyUrl,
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
      `Tier 3: LINKEDIN_PARSER -> SUCCESS (${jobs.length} jobs extracted)`,
    ],
  };
}
