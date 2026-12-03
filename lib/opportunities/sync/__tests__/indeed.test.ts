import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isIndeedEmail, parseIndeedDigest } from "../indeed";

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

const INDEED_DIGEST_HTML = `
<html><body>
  <table><tr><td>
    <h2><a href="https://www.indeed.com/rc/clk/dl?jk=abc123&amp;from=ja">Program Analyst I</a></h2>
    <div>State Community College District</div>
    <div>Sacramento, CA</div>
    <div>$9,634.34 - $12,678.14 a month</div>
    <div>Just posted</div>
  </td></tr></table>
  <table><tr><td>
    <h2><a href="https://www.indeed.com/pagead/clk/dl?mo=r&amp;ad=xyz">Operations Specialist</a></h2>
    <div>Northwind Corp 4.1 ★</div>
    <div>United States</div>
    <div>$18 - $20 an hour</div>
    <div>Easily apply</div>
    <div>3 days ago</div>
  </td></tr></table>
  <p>View all jobs | Edit this job alert</p>
</body></html>
`;

const INDEED_NON_DIGEST_HTML = `
<html><body>
  <h1>Your application was submitted</h1>
  <p>Thanks for applying via Indeed.</p>
</body></html>
`;

describe("Indeed Deterministic Digest Parser", () => {
  it("detects Indeed sender headers accurately", () => {
    expect(isIndeedEmail("donotreply@jobalert.indeed.com")).toBe(true);
    expect(isIndeedEmail("donotreply@match.indeed.com")).toBe(true);
    expect(isIndeedEmail(null, "Indeed")).toBe(true);
    expect(isIndeedEmail("noreply@glassdoor.com", "Glassdoor")).toBe(false);
  });

  it("extracts structured job cards with salary, Easily apply, posted age, and rating stripping", () => {
    const result = parseIndeedDigest(INDEED_DIGEST_HTML);
    expect(result).not.toBeNull();
    expect(result?.email_category).toBe("JOB_BOARD_DIGEST");
    expect(result?.sourceTier).toBe("TIER 3 (HEURISTIC)");
    expect(result?.jobs).toHaveLength(2);

    expect(result?.jobs[0]).toMatchObject({
      company: "State Community College District",
      title: "Program Analyst I",
      location: "Sacramento, CA",
      postedAt: "Just posted",
      isEasyApply: false,
      applicationType: "EXTERNAL_LINK",
    });

    expect(result?.jobs[1]).toMatchObject({
      company: "Northwind Corp",
      title: "Operations Specialist",
      location: "United States",
      isEasyApply: true,
      applicationType: "QUICK_APPLY",
      postedAt: "3 days ago",
    });
    expect(result?.jobs[1].company).not.toMatch(/★|4\.1/);
  });

  it("returns null for non-digest Indeed emails so pipeline falls back to LLM", () => {
    expect(parseIndeedDigest(INDEED_NON_DIGEST_HTML)).toBeNull();
  });

  const jobDir = path.join(process.cwd(), "Test HTML", "Test Gmail Html");
  if (fs.existsSync(jobDir)) {
    it("parses real Indeed 1, 2, & 3 EMLs cleanly", () => {
      for (const file of ["Indeed 1.eml", "Indeed 2.eml", "Indeed 3.eml"]) {
        const fullPath = path.join(jobDir, file);
        if (!fs.existsSync(fullPath)) continue;
        const html = extractHtmlFromRawEml(fs.readFileSync(fullPath, "utf8"));
        const res = parseIndeedDigest(html);
        expect(res, `Expected ${file} to parse`).not.toBeNull();
        expect(res!.jobs.length).toBeGreaterThanOrEqual(2);
        for (const job of res!.jobs) {
          expect(job.company.toLowerCase()).not.toBe("indeed");
          expect(job.applyUrl).toMatch(/indeed\.com\/(?:rc|pagead)\/clk/i);
        }
      }
    });
  }
});
