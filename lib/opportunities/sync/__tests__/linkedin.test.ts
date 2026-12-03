import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isLinkedInEmail, parseLinkedInDigest } from "../linkedin";

function extractHtmlFromRawEml(raw: string): string {
  const boundaryMatch = raw.match(/boundary="?([^"\r\n;]+)"?/i);
  const htmlHeaderIdx = raw.search(/Content-Type:\s*text\/html/i);
  if (htmlHeaderIdx === -1) return "";
  const afterHeader = raw.slice(htmlHeaderIdx);
  const bodyStart = afterHeader.search(/\r?\n\r?\n/);
  if (bodyStart === -1) return "";
  let body = afterHeader.slice(bodyStart).replace(/^\r?\n\r?\n/, "");
  if (boundaryMatch?.[1]) {
    const endIdx = body.indexOf(`--${boundaryMatch[1]}`);
    if (endIdx !== -1) body = body.slice(0, endIdx);
  }
  const headerSlice = raw.slice(
    Math.max(0, htmlHeaderIdx - 200),
    htmlHeaderIdx + bodyStart
  );
  if (!/Content-Transfer-Encoding:\s*quoted-printable/i.test(headerSlice)) {
    return body;
  }
  const unfolded = body.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (
      unfolded[i] === "=" &&
      i + 2 < unfolded.length &&
      /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))
    ) {
      bytes.push(Number.parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

const LINKEDIN_DIGEST_HTML = `
<html><body>
  <a href="https://www.linkedin.com/comm/jobs/view/4485845140/?trackingId=abc">
    <p>Clinical Research Coordinator</p>
    <p>Northwind Health &middot; Boston, MA (Hybrid)</p>
  </a>
  <a href="https://www.linkedin.com/comm/jobs/view/4485845140/?trackingId=dup">
    <p>Clinical Research Coordinator</p>
  </a>
  <a href="https://www.linkedin.com/comm/jobs/view/4487531735/?trackingId=def">
    <p>Operations Analyst</p>
    <p>Meridian Logistics &middot; United States (Remote)</p>
    <p>Easy Apply</p>
  </a>
</body></html>
`;

const LINKEDIN_NON_DIGEST_HTML = `
<html><body>
  <a href="https://www.linkedin.com/comm/feed/update/urn:li:activity:12345">
    <p>Alex reacted to a post</p>
  </a>
</body></html>
`;

describe("LinkedIn Deterministic Digest Parser", () => {
  it("detects LinkedIn sender headers accurately", () => {
    expect(isLinkedInEmail("jobalerts-noreply@linkedin.com")).toBe(true);
    expect(isLinkedInEmail(null, "LinkedIn Job Alerts")).toBe(true);
    expect(isLinkedInEmail("alerts@indeed.com", "Indeed")).toBe(false);
  });

  it("extracts deduplicated job cards with canonical applyUrl and Easy Apply", () => {
    const result = parseLinkedInDigest(LINKEDIN_DIGEST_HTML);
    expect(result).not.toBeNull();
    expect(result?.email_category).toBe("JOB_BOARD_DIGEST");
    expect(result?.sourceTier).toBe("TIER 3 (HEURISTIC)");
    expect(result?.jobs).toHaveLength(2);

    expect(result?.jobs[0]).toMatchObject({
      company: "Northwind Health",
      title: "Clinical Research Coordinator",
      location: "Boston, MA (Hybrid)",
      applyUrl: "https://www.linkedin.com/jobs/view/4485845140/",
      isEasyApply: false,
      applicationType: "EXTERNAL_LINK",
    });

    expect(result?.jobs[1]).toMatchObject({
      company: "Meridian Logistics",
      title: "Operations Analyst",
      location: "United States (Remote)",
      applyUrl: "https://www.linkedin.com/jobs/view/4487531735/",
      isEasyApply: true,
      applicationType: "QUICK_APPLY",
    });
  });

  it("returns null for non-digest LinkedIn emails so pipeline falls back to LLM", () => {
    expect(parseLinkedInDigest(LINKEDIN_NON_DIGEST_HTML)).toBeNull();
  });

  const jobDir = path.join(process.cwd(), "Test HTML", "Test Gmail Html");
  if (fs.existsSync(jobDir)) {
    it("parses real LinkedIn 1 & 2 EMLs cleanly", () => {
      for (const file of ["LinkedIn 1.eml", "LinkedIn 2.eml"]) {
        const fullPath = path.join(jobDir, file);
        if (!fs.existsSync(fullPath)) continue;
        const html = extractHtmlFromRawEml(fs.readFileSync(fullPath, "utf8"));
        const res = parseLinkedInDigest(html);
        expect(res, `Expected ${file} to parse`).not.toBeNull();
        expect(res!.jobs.length).toBeGreaterThanOrEqual(5);
        for (const job of res!.jobs) {
          expect(job.company.toLowerCase()).not.toBe("linkedin");
          expect(job.applyUrl).toMatch(/^https:\/\/www\.linkedin\.com\/jobs\/view\/\d+\/$/);
        }
      }
    });
  }
});
