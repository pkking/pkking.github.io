// Confirmation of the disputed structure gate on the same frozen revision, then fresh judge.
// No manuscript edits; read-only reviewers + judge.

const WORK = "/home/lcr/orca/workspaces/pkking.github.io/bannerfish";
const SLUG = "hf-xet-oci-image-digest";
const SPEC_DIR = WORK + "/.agents/article-specs/" + SLUG;
const BODY_ABS = WORK + "/source/_posts/" + SLUG + ".md";
const BODY_REL = "source/_posts/" + SLUG + ".md";
const EXPECTED_SHA = "dd59e892d2c7e13731080ea958e516d4611ed5fda29de2214273803898807b02";

const REVIEW_SCHEMA = {
  type: "object",
  required: ["gate", "verdict", "reviewedSha256", "findings", "mustFix", "evidenceSummary"],
  properties: {
    gate: { type: "string" },
    verdict: { type: "string", enum: ["PASS", "FAIL"] },
    reviewedSha256: { type: "string" },
    findings: { type: "array", items: { type: "string" } },
    mustFix: { type: "array", items: { type: "string" } },
    evidenceSummary: { type: "string" }
  }
};

const JUDGE_SCHEMA = {
  type: "object",
  required: ["verdict", "reviewedSha256", "gatesSummary", "requiredFixes", "affectedGates", "rationale", "buildEvidence"],
  properties: {
    verdict: { type: "string", enum: ["PASS", "FAIL"] },
    reviewedSha256: { type: "string" },
    gatesSummary: { type: "array", items: { type: "string" } },
    requiredFixes: { type: "array", items: { type: "string" } },
    affectedGates: { type: "array", items: { type: "string" } },
    rationale: { type: "string" },
    buildEvidence: { type: "string" },
    unresolvedRisks: { type: "array", items: { type: "string" } }
  }
};

const shaRes = await shell("sha256sum '" + BODY_ABS + "'");
const actualSha = shaRes.stdout.trim().split(/[ ]+/)[0];
if (actualSha !== EXPECTED_SHA) {
  return { ok: false, error: "SHA mismatch", actualSha, expectedSha: EXPECTED_SHA };
}

phase("verify-build");
const clean = await shell("TZ=UTC npx hexo clean");
const gen = await shell("TZ=UTC npx hexo generate");
const links = await shell(
  "for p in 2017/05/11/analysis-1 2023/08/29/stable-diffusion-webui 2026/07/05/homelab-gitops-journey 2026/02/08/dotfiles 2026/06/27/gh-aw-overview; do " +
  "if [ -f public/$p/index.html ]; then echo BUILT_OK=$p; else echo BUILT_MISSING=$p; fi; " +
  "code=$(curl -sS -o /dev/null -w '%{http_code}' -L https://pkking.github.io/$p/); echo LIVE=$code=$p; done"
);
const artifact = await shell(
  "if [ -f public/2026/12/21/" + SLUG + "/index.html ]; then echo PAGE_OK; else echo PAGE_MISSING; fi; " +
  "grep -c 'class=\"highlight mermaid\"' public/2026/12/21/" + SLUG + "/index.html 2>/dev/null || true; " +
  "ls -l source/_posts/" + SLUG + "/cover.webp"
);
const buildEvidence = {
  cleanExitCode: clean.exitCode,
  generateExitCode: gen.exitCode,
  links: (links.stdout || "").trim(),
  artifact: (artifact.stdout || "").trim(),
  ok: clean.exitCode === 0 && gen.exitCode === 0 && (artifact.stdout || "").indexOf("PAGE_OK") >= 0
};
log("Verification build ok=" + buildEvidence.ok);

phase("structure-recheck");
const structurePrompt = [
  "You are a fresh, independent, read-only structure reviewer for gate `structure` in the project's multi-agent publishing pipeline.",
  "Working directory: " + WORK + ".",
  "Frozen manuscript SHA-256 under review: " + EXPECTED_SHA + ". FIRST run `sha256sum " + BODY_REL + "` and confirm it equals this value; return it in reviewedSha256.",
  "Read in full: AGENTS.md, .agents/ARCHITECTURE.md, " + SPEC_DIR + "/article-spec.yml, " + SPEC_DIR + "/measurement_plan.md, " + SPEC_DIR + "/research_report.md, " + BODY_REL + ", and the prior round-4 structure review at " + SPEC_DIR + "/pilot/reviews/round-4/structure.json plus judge at " + SPEC_DIR + "/pilot/reviews/round-4/judge.json.",
  "Do not edit any repository file (no write/edit tools). Temp files only under /tmp/review-structure-recheck/. No accounts, no public pushes, no large image pulls.",
  "Context for the prior structure FAIL: the prior reviewer claimed manuscript L489 `/2026/06/27/gh-aw-overview/` is wrong and that `/2026/06/28/gh-aw-overview/` is the verified permalink, and also demanded syncing article-spec.yml. That premise is disputed. The deployment workflow (.github/workflows/deploy.yml) runs on ubuntu-latest (UTC) and runs `npm run build`. The judge reproduced `TZ=UTC hexo generate` and verified public/2026/06/27/gh-aw-overview/index.html is emitted; live https://pkking.github.io/2026/06/27/gh-aw-overview/ returns 200 and /2026/06/28/gh-aw-overview/ returns 404. article-spec.yml internal_links and gate 2 already read /2026/06/27/gh-aw-overview/. Build evidence from this verification run: " + JSON.stringify(buildEvidence),
  "Independently verify the actual build output yourself (e.g. inspect public/, or run a read-only build check in /tmp if needed) and compare with the live URLs; do not derive the permalink from raw front matter date alone without reproducing the CI-equivalent build. Then perform the full structure gate audit: 总分总, opening gives judgment, Why -> What -> How, ending gives selection guidance + next steps, H2 reader questions answered early, panorama before first code block, >=2 misconceptions, >=3 hard cases/data, explicit boundaries/trade-offs, reader actions, exact internal link placement and working targets, title <=60 chars, description 120-160 chars, re-sign third exit in decision tree, no fabricated first-person. If everything passes, return PASS with empty mustFix; if any real hard defect remains, return FAIL with concrete mustFix.",
  "Return concise structured findings with section/line references and evidenceSummary."
].join("\n");

const structure = await agent(structurePrompt, {
  label: "reviewer-structure-recheck",
  contextFiles: ["project"],
  excludeTools: ["write", "edit", "generate_image"],
  outputSchema: REVIEW_SCHEMA
});
log("Structure recheck verdict=" + structure.verdict);

phase("judge-confirm");
const judgePrompt = [
  "You are a fresh, independent, read-only judge for this article pilot. Final confirmation round.",
  "Working directory: " + WORK + ".",
  "Frozen manuscript SHA-256 under judgment: " + EXPECTED_SHA + ". FIRST verify `sha256sum " + BODY_REL + "` equals it; if not, return FAIL immediately.",
  "Do not edit any repository file (no write/edit tools). Temp files only under /tmp/judge-confirm/.",
  "Read the manuscript, " + SPEC_DIR + "/article-spec.yml, and all five reviewer results bound to this exact SHA:",
  "- round-4 technical-evidence PASS: " + SPEC_DIR + "/pilot/reviews/round-4/technical-evidence.json",
  "- round-4 visual PASS: " + SPEC_DIR + "/pilot/reviews/round-4/visual.json",
  "- round-4 citation PASS: " + SPEC_DIR + "/pilot/reviews/round-4/citation.json",
  "- round-4 readability PASS: " + SPEC_DIR + "/pilot/reviews/round-4/readability.json",
  "- fresh structure recheck result: " + JSON.stringify(structure),
  "Round-4 meta: " + SPEC_DIR + "/pilot/reviews/round-4/meta.json; round-4 judge: " + SPEC_DIR + "/pilot/reviews/round-4/judge.json.",
  "CI-equivalent build and live link evidence: " + JSON.stringify(buildEvidence),
  "Rules: all five gates must be PASS on this exact SHA; no unresolved must-fix; build must succeed; evidence must be sufficient and internally consistent. If any gate FAILs or evidence is insufficient, verdict MUST be FAIL with concrete requiredFixes and affectedGates. If all pass, verdict PASS with empty requiredFixes. Bind verdict to reviewedSha256. Note: the earlier round-4 judge already overturned the prior structure FAIL as factually refuted; this fresh structure review and your verdict should rest on independently verified build/live evidence.",
  "Return structured judgment."
].join("\n");

const judge = await agent(judgePrompt, {
  label: "judge-confirm",
  contextFiles: ["project"],
  excludeTools: ["write", "edit", "generate_image"],
  outputSchema: JUDGE_SCHEMA
});

return { ok: true, sha256: EXPECTED_SHA, buildEvidence, structure, judge };
