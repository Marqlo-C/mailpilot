import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isGlassdoorEmail,
  parseGlassdoorDigest,
  stripGlassdoorStarRating,
} from "../glassdoor";

function extractHtmlFromRawEml(raw: string): string {
  const boundaryMatch = raw.match(/boundary="?([^"\r\n;]+)"?/i);
  const htmlHeaderIdx = raw.search(/Content-Type:\s*text\/html/i);
  if (htmlHeaderIdx === -1) return "";
  const afterHeader = raw.slice(htmlHeaderIdx);
  const bodyStart = afterHeader.search(/\r?\n\r?\n/);
  if (bodyStart === -1) return "";
  let body = afterHeader.slice(bodyStart).replace(/^\r?\n\r?\n/, "");
  if (boundaryMatch?.[1]) {
    const endMarker = `--${boundaryMatch[1]}`;
    const endIdx = body.indexOf(endMarker);
    if (endIdx !== -1) {
      body = body.slice(0, endIdx);
    }
  }
  const headerSlice = raw.slice(Math.max(0, htmlHeaderIdx - 200), htmlHeaderIdx + bodyStart);
  const isQp = /Content-Transfer-Encoding:\s*quoted-printable/i.test(headerSlice);
  if (!isQp) return body;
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

const GLASSDOOR_ALERT_HTML = `
<html><body>
  <a href="https://www.glassdoor.com/partner/jobListing.htm?pos=101&amp;jobListingId=1010341976351&amp;ea=1">
    <table><tr><td>
      <span><span>Acme Robotics</span><span>4.4 &#9733;</span></span>
      <p>Embedded Systems Engineer</p>
      <p>Rochester, NY</p>
      <p>$50 - $55 (Employer est.)</p>
      <p>Easy Apply</p>
      <p>1d</p>
    </td></tr></table>
  </a>
  <a href="https://www.glassdoor.com/partner/jobListing.htm?pos=102&amp;jobListingId=1010340363289">
    <table><tr><td>
      <span><span>Northwind Health 3.8 ★</span></span>
      <p>Clinical Operations Lead</p>
      <p>Laurel, MD</p>
      <p>$104K - $155K (Employer est.)</p>
      <p>Best Place to Work</p>
      <p>2d</p>
    </td></tr></table>
  </a>
  <a href="https://www.glassdoor.com/partner/jobListing.htm?pos=103&amp;jobListingId=1010315225209">
    <table><tr><td>
      <span><span>Meridian Lab</span></span>
      <p>Research Associate</p>
      <p>Oakland, CA</p>
      <p>$70 - $85 (Glassdoor est.)</p>
      <p>4d</p>
    </td></tr></table>
  </a>
  <a href="https://www.glassdoor.com/partner/jobListing.htm?pos=999">
    <span>Create</span>
  </a>
</body></html>
`;

const GLASSDOOR_MIXED_BOWL_HTML = `
<html><body>
  <a href="https://www.glassdoor.com/partner/jobListing.htm?pos=101&amp;jobListingId=1010252529118&amp;ea=1">
    <span><span>Harbor Legal</span><span>4.4 ★</span></span>
    <p>Associate Attorney</p>
    <p>Greenbrae, CA</p>
    <p>$110K - $190K (Employer est.)</p>
    <p>Easy Apply</p>
  </a>
  <a href="https://mail8.content.glassdoor.com/ls/click?upn=community-bowl-post">
    <span>Staff Design</span>
    <p>Posted in InterviewTips Bowl</p>
    <p>Does anyone know interview tips for beginners?</p>
  </a>
</body></html>
`;

const GLASSDOOR_NON_DIGEST_REVIEWS_HTML = `
<html><body>
  <a href="https://mail8.content.glassdoor.com/ls/click?upn=review-1">
    <span>3.0</span>
    <p>Good people working in a challenging environment</p>
    <p>Current Employee in Longmont, CO</p>
  </a>
  <a href="https://mail8.content.glassdoor.com/ls/click?upn=more-reviews">
    <span>See more reviews</span>
  </a>
</body></html>
`;

describe("Glassdoor Deterministic Digest Parser", () => {
  it("detects Glassdoor sender headers accurately", () => {
    expect(isGlassdoorEmail("noreply@glassdoor.com")).toBe(true);
    expect(isGlassdoorEmail("alerts@mail8.content.glassdoor.com")).toBe(true);
    expect(isGlassdoorEmail(null, "Glassdoor Jobs")).toBe(true);
    expect(isGlassdoorEmail("alerts@indeed.com", "Indeed")).toBe(false);
  });

  it("strips Glassdoor star ratings from company names", () => {
    expect(stripGlassdoorStarRating("Acme Robotics 4.4 ★")).toBe("Acme Robotics");
    expect(stripGlassdoorStarRating("Northwind Health 3.8 &#9733;")).toBe(
      "Northwind Health"
    );
    expect(stripGlassdoorStarRating("Meridian Lab 5.0 ⭐")).toBe("Meridian Lab");
    expect(stripGlassdoorStarRating("Plain Employer")).toBe("Plain Employer");
  });

  it("extracts structured job cards, strips star ratings, normalizes hourly/annual pay, and ignores Create links", () => {
    const result = parseGlassdoorDigest(GLASSDOOR_ALERT_HTML, {
      subject: "Job alert: Embedded Systems Engineer and 2 more jobs",
    });

    expect(result).not.toBeNull();
    expect(result?.email_category).toBe("JOB_BOARD_DIGEST");
    expect(result?.sourceTier).toBe("TIER 3 (HEURISTIC)");
    expect(result?.jobs).toHaveLength(3);

    expect(result?.jobs[0]).toMatchObject({
      company: "Acme Robotics",
      title: "Embedded Systems Engineer",
      location: "Rochester, NY",
      salary: "$50-$55/Hr",
      isEasyApply: true,
      applicationType: "QUICK_APPLY",
      postedAt: "1d",
    });
    expect(result?.jobs[0].company).not.toMatch(/★|4\.4/);

    expect(result?.jobs[1]).toMatchObject({
      company: "Northwind Health",
      title: "Clinical Operations Lead",
      location: "Laurel, MD",
      salary: "$104K-$155K",
      isEasyApply: false,
      applicationType: "EXTERNAL_LINK",
      postedAt: "2d",
    });
    expect(result?.jobs[1].company).not.toMatch(/★|3\.8/);

    expect(result?.jobs[2]).toMatchObject({
      company: "Meridian Lab",
      title: "Research Associate",
      location: "Oakland, CA",
      salary: "$70-$85/Hr",
      postedAt: "4d",
    });
  });

  it("extracts only jobListing cards and excludes Glassdoor Community Bowl posts", () => {
    const result = parseGlassdoorDigest(GLASSDOOR_MIXED_BOWL_HTML, {
      subject: "Jobs at Harbor Legal are still available. Apply Soon.",
    });

    expect(result).not.toBeNull();
    expect(result?.jobs).toHaveLength(1);
    expect(result?.jobs[0]).toMatchObject({
      company: "Harbor Legal",
      title: "Associate Attorney",
      location: "Greenbrae, CA",
      salary: "$110K-$190K",
      isEasyApply: true,
    });
  });

  it("returns null for non-digest Glassdoor emails (employee reviews) so pipeline falls back to LLM", () => {
    const result = parseGlassdoorDigest(GLASSDOOR_NON_DIGEST_REVIEWS_HTML, {
      subject: "Just in at Acme: This week's employee reviews and more",
    });

    expect(result).toBeNull();
  });

  it("returns null when Glassdoor template format changes so pipeline falls back to LLM", () => {
    const redesignedHtml = `
      <html><body>
        <div class="new-card-v2">
          <h2>Senior Analyst</h2>
          <p>Some redesigned layout without jobListing anchors</p>
        </div>
      </body></html>
    `;
    expect(parseGlassdoorDigest(redesignedHtml)).toBeNull();
  });

  const digestDir = path.join(process.cwd(), "Glassdoor Digest");
  if (fs.existsSync(digestDir)) {
    it("parses all real Glassdoor Digest EMLs cleanly (zero star leaks) and returns null for NOT A DIGEST.eml", () => {
      const files = fs
        .readdirSync(digestDir)
        .filter((f) => f.endsWith(".eml"))
        .sort();

      for (const file of files) {
        const html = extractHtmlFromRawEml(
          fs.readFileSync(path.join(digestDir, file), "utf8")
        );
        const result = parseGlassdoorDigest(html, { subject: file });
        if (file === "NOT A DIGEST.eml") {
          expect(result).toBeNull();
        } else {
          expect(result, `Expected ${file} to parse as digest`).not.toBeNull();
          expect(result!.jobs.length).toBeGreaterThanOrEqual(4);
          for (const job of result!.jobs) {
            expect(job.company).not.toMatch(/[★☆⭐]|\b\d\.\d\b/);
            expect(job.company.toLowerCase()).not.toBe("glassdoor");
            expect(job.title.length).toBeGreaterThan(1);
            expect(job.applyUrl).toMatch(/glassdoor\.com\/partner\/jobListing\.htm/i);
          }
        }
      }
    });
  }
});
