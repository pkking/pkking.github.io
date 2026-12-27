// Phase 3: Pyramid rewrite of PR #56 article with one persistent main writer,
// five independent read-only reviewers, and an independent judge.

const WORK = "/home/lcr/orca/workspaces/pkking.github.io/bannerfish";
const SLUG = "hf-xet-oci-image-digest";
const SPEC_DIR = WORK + "/.agents/article-specs/" + SLUG;
const DRAFT_REL = ".agents/article-specs/" + SLUG + "/pilot/pyramid-draft.md";
const DRAFT_ABS = WORK + "/" + DRAFT_REL;
const BODY_REL = "source/_posts/" + SLUG + ".md";
const BODY_ABS = WORK + "/" + BODY_REL;
const PAGE_REL = "public/2026/12/21/" + SLUG + "/index.html";
const BRIEF_REL = ".agents/article-specs/" + SLUG + "/pilot/pyramid-brief.md";
const EXPAND_CMD = "python3 .agents/article-specs/" + SLUG + "/pilot/expand_refs.py";

const REVIEW_SCHEMA = {
  type: "object",
  required: ["gate", "verdict", "reviewedSha256", "findings", "mustFix", "evidenceSummary"],
  properties: {
    gate: { type: "string" },
    verdict: { type: "string", enum: ["PASS", "FAIL"] },
    reviewedSha256: { type: "string" },
    findings: { type: "array", items: { type: "string" } },
    mustFix: { type: "array", items: { type: "string" } },
    evidenceSummary: { type: "string" },
    experimentRecords: { type: "array", items: { type: "string" } },
    linkRecords: { type: "array", items: { type: "string" } },
    internalLinkRecords: { type: "array", items: { type: "string" } },
    visualEvidence: { type: "array", items: { type: "string" } }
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

const DRAFT_SCHEMA = {
  type: "object",
  required: ["draftPath", "title", "summary"],
  properties: {
    draftPath: { type: "string" },
    title: { type: "string" },
    sections: { type: "array", items: { type: "string" } },
    summary: { type: "string" }
  }
};

async function fileSha(path) {
  const r = await shell("sha256sum '" + path + "'");
  if (r.exitCode !== 0) throw new Error("sha256sum failed: " + r.stderr);
  return r.stdout.trim().split(/[ ]+/)[0];
}

async function expandRefs() {
  return await shell(EXPAND_CMD);
}

async function runBuild() {
  const clean = await shell("TZ=UTC npx hexo clean");
  const gen = await shell("TZ=UTC npx hexo generate");
  const check = await shell(
    "if [ -f '" + PAGE_REL + "' ]; then echo PAGE_OK; else echo PAGE_MISSING; fi; " +
    "echo MERMAID_BLOCKS=$(grep -c 'class=\"highlight mermaid\"' '" + PAGE_REL + "' 2>/dev/null || true); " +
    "echo COVER_LINKED=$(grep -c 'cover.webp' '" + PAGE_REL + "' 2>/dev/null || true); " +
    "echo TITLE=$(grep -o '<title>[^<]*' '" + PAGE_REL + "' | head -1)"
  );
  return {
    cleanExitCode: clean.exitCode,
    generateExitCode: gen.exitCode,
    generateStdoutTail: (gen.stdout || "").slice(-500),
    generateStderrTail: (gen.stderr || "").slice(-500),
    artifactCheck: (check.stdout || "").trim(),
    ok: clean.exitCode === 0 && gen.exitCode === 0 && (check.stdout || "").indexOf("PAGE_OK") >= 0
  };
}

function sharedContext() {
  return [
    "Working directory: " + WORK + ".",
    "Project rules: read AGENTS.md and .agents/ARCHITECTURE.md.",
    "New task brief (binding, supersedes old article structure): " + BRIEF_REL + ".",
    "Evidence contract files: " + SPEC_DIR + "/article-spec.yml, " + SPEC_DIR + "/measurement_plan.md, " + SPEC_DIR + "/research_report.md, " + SPEC_DIR + "/advocate_critique.md.",
    "Manuscript path: " + BODY_REL + " (assets in source/_posts/" + SLUG + "/; cover stays cover.webp).",
    "Fixed source commit: huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441.",
    "User-priority constraints: Pyramid restructure is authorized; do not merge/deploy; do not fabricate first-person experience or benchmarks; distinguish local measured / public metadata / simulation / code inference; no unauthorized accounts or public pushes; no large image pulls."
  ].join("\n");
}

phase("draft-pyramid");

const mainWriter = agent.create({
  name: "main-writer-pyramid",
  label: "blog-drafter-pyramid",
  contextFiles: ["project"]
});

const draftPrompt = [
  "You are the single main writer responsible for the full Pyramid rewrite of this article and ALL later revisions. The previous workflow's persistent handle was scoped to completed run 4dbba076-fb4d-48ee-a316-2c0954a1bae9 and cannot be restored across runs; this single persistent handle owns the entire rewrite so one writer is accountable for all prose.",
  sharedContext(),
  "Before writing, read in full:",
  "- " + BRIEF_REL,
  "- .agents/skills/blog-writer/SKILL.md",
  "- .agents/skills/blog-drafter/SKILL.md",
  "- " + SPEC_DIR + "/article-spec.yml",
  "- " + SPEC_DIR + "/measurement_plan.md",
  "- " + SPEC_DIR + "/research_report.md",
  "- " + SPEC_DIR + "/advocate_critique.md",
  "- " + BODY_REL + " (current PR #56 version at commit 40cb3155a62581c8cdb61806eb19e52e3c0803fd)",
  "- source/_posts/homelab-gitops-journey.md and source/_posts/gh-aw-overview.md for the blog's narrative voice",
  "",
  "Write the complete rewritten article to " + DRAFT_REL + " (create/overwrite this draft file). Do NOT edit " + BODY_REL + " directly; the coordinator's expand_refs.py will generate the final source post from your draft. Do not edit article-spec.yml, measurement_plan.md, research_report.md, skills, cover.webp, or other posts.",
  "",
  "Structure and content requirements (follow the updated " + BRIEF_REL + " exactly; it supersedes the old digest-first framing):",
  "- Front matter: keep slug/file path, date 2026-12-21 23:30:00, tags/categories/keywords; use a conclusion-style title <=60 chars that keeps core keywords; description 120-160 chars answering the two-audience choice.",
  "- Audience focus: article is for (A) people pulling/deploying images and (B) people building/publishing images. Core is what value cr.hf.co brings and when it is worth trying; mechanism only explains why benefits hold or fail. First screen MUST give each audience one sentence conclusion (not digest mechanism first). Put the cover image AFTER these two conclusions; immediately follow with one quick-reference table: 谁 / 什么场景 / 收益与代价 / 下一步. Add a small style block for reading typography/callout/sup/mobile table as needed.",
  "- Then unfold by the questions each audience asks, in three non-overlapping conclusion groups: (1) 使用者组 — 现有 Docker/K8s 能不能直接用？哪些场景下载可能更快、哪些可能下载更多（明示冷/热缓存、客户端差异）？换仓时 pinned digest/签名怎么办？ (2) 制作者组 — 反复发大镜像能省哪部分上传？跟现有仓库的实际路径比值不值得试？已有 CI 和签名怎么迁？ (3) 原理与边界组放后 — Why 这些收益成立或不成立（Xet chunk 去重需要未压缩 tar、默认 push 改写 manifest 字段所以 digest 会变、pull 默认整层下载所以传得少不等于一定更快）；digest 只在影响部署或签名时讲，manifest/diff_id 与源码细节下沉到附录。Every H1/H2/H3 title must be a conclusion statement, not a question or listicle label.",
  "- Each section's first sentence states its claim, then a key diagram/table or minimal measurement/first-hand evidence proves it. Every benefit must have a measurement or first-hand source; never present simulation or official data as our own measurement; never equate less transfer with definitely faster.",
  "- 使用者组 must answer: standard OCI registry compatibility (docs L18: Docker/Podman/containerd/K8s/crane/skopeo/ORAS/Helm/cosign work as-is; official claim, not our client test; pytorch.org says docker pull works but is slower because uncompressed layers and one connection per layer); download comparisons must state cold/warm cache and client differences (pytorch.org default/cache data only for its test conditions; PR #34 default whole-layer pull; PR #18 cold pull with 20 GB cache slower; vLLM no-cache 13.4 GB vs classic 10.0 GB); pinned digest/signatures: re-sign if possible, preserve if not (costs and GC/multi-arch boundaries).",
  "- 制作者组 must answer: repeated large image rebuilds save chunk upload on uncompressed layers (doc 2GB/100MB hypothetical; pytorch.org push/storage numbers only default path vs classic, not preserve); storage billed uncompressed size; whether worth migrating vs existing registry path; CI/signing migration: hf containers CLI, Docker containerd image store requirement, repo must exist/lowercase/layer <=100GB/manifest <=4MiB/pull rate limit, multi-arch all platform manifests for preserve, keep tag against GC; pytorch.org then copied from Docker Hub/GHCR and CI direct push still adding steps; not a PyTorch/vLLM joint release.",
  "- 原理与边界组 must explain concisely why benefits hold/fail: Xet CDC chunk dedupe requires uncompressed tar; hf containers default rewrites layer digest->diff_id, size->uncompressed, mediaType OCI so manifest bytes/digest change; pull defaults to whole-layer download; digest matters only for deployment/signing; put full manifest/diff_id/source details and E2/E3/E4/E5/E6 commands in appendix.",
  "- Main body ends with a numbered action checklist (can separate 使用者 / 制作者 steps); FAQ/appendix/references are back matter. Terms explained in plain language when used; no review-checklist meta sentences; do not pile [本地实测]/[代码推断]/[只读探测] tags or irrelevant links. Distinguish local measured / public data / simulation / code inference naturally in prose.",
  "- Appendix after main body: full reproducible commands (E2/E3 local buildx OCI layout with tar -xf; E5 anonymous curl; E4 simulation summary/label; E6 fixed-commit code deduction steps and source line index), manifest/diff_id details, variant matrix/secondary boundaries/unverified list. Keep complete enough for technical-evidence reviewer, clearly back matter.",
  "- FAQ: keep only 3 concise representative questions (no FAQ pile). References generated from placeholders.",
  "- Citations: use {{key}} placeholders in body text for all 16 keys (list in " + BRIEF_REL + "). Do not write literal [N] citations or references section; expand_refs.py generates them in first-appearance order with superscript. Use citations at key claims, not every clause.",
  "- Internal links: keep all 5 exact permalinks, embedded naturally in relevant sections: /2017/05/11/analysis-1/, /2023/08/29/stable-diffusion-webui/, /2026/07/05/homelab-gitops-journey/, /2026/02/08/dotfiles/, /2026/06/27/gh-aw-overview/.",
  "- Never include cr.hf.org, PyTorch/vLLM 联合发布, old HF_IMAGE_CHUNK_CACHE_BYTES as a setting (only PR #34 historical quote), stale research numbers (303616/a90b8494/17c79d86/99.5%/98.1%/209-210), or fabricated benchmarks/first-person experience.",
  "",
  "Return a concise summary (draftPath, title, sections, summary), not the full article."
].join("\n");

let draft = await mainWriter.send(draftPrompt, { outputSchema: DRAFT_SCHEMA });
log("Draft written: " + draft.title);

// Expand citations; repair once if the writer missed a key.
let expandRes = await expandRefs();
if (expandRes.exitCode !== 0) {
  log("expand_refs failed, requesting repair: " + (expandRes.stderr || expandRes.stdout).slice(0, 400));
  const repairPrompt = [
    "expand_refs.py failed on " + DRAFT_REL + ":",
    (expandRes.stderr || expandRes.stdout),
    "Fix the draft so all 16 citation keys are used with valid {{key}} placeholders and no generated references section is left in the draft. Edit only " + DRAFT_REL + ". Return the concise summary."
  ].join("\n");
  draft = await mainWriter.send(repairPrompt, { outputSchema: DRAFT_SCHEMA });
  expandRes = await expandRefs();
  if (expandRes.exitCode !== 0) throw new Error("expand_refs failed after repair: " + (expandRes.stderr || expandRes.stdout));
}
log(expandRes.stdout.trim());

await shell("mkdir -p '" + SPEC_DIR + "/pilot/pyramid-revisions' && cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/pyramid-revisions/rev1.md'");
let currentSha = await fileSha(BODY_ABS);
log("Frozen rev1 sha256=" + currentSha);

phase("build");
let build = await runBuild();
log("Build rev1 ok=" + build.ok + " exit=" + build.generateExitCode);

const GATES = ["technical-evidence", "structure-pyramid", "visual", "citation", "readability"];

function gateInstructions(gate, rev, sha, prev) {
  const common = [
    "You are an independent, read-only reviewer for gate `" + gate + "` in the project's multi-agent publishing pipeline. Revision round " + rev + ".",
    sharedContext(),
    "Frozen manuscript SHA-256 you must review: " + sha + ".",
    "FIRST run `sha256sum " + BODY_REL + "` and confirm it equals " + sha + ". Return that value in reviewedSha256. If it differs, return FAIL immediately.",
    "Read the full manuscript, " + BRIEF_REL + ", and relevant evidence files. Do not edit any repository file (no write/edit tools). Put temporary files only under /tmp/review-" + gate + "-r" + rev + "/. No accounts/logins/public pushes/large image pulls. Report PASS or FAIL with file line/section references, concrete evidence, and mandatory fix items; evidence insufficient means FAIL."
  ];
  const delta = (prev && prev.verdict === "PASS" && prev.delta)
    ? "This is a DELTA re-review: this gate PASSed at the previous frozen revision " + prev.prevSha + ". The old manuscript copy is " + SPEC_DIR + "/pilot/pyramid-revisions/rev" + (rev - 1) + ".md. Diff it against the current file, focus on changed regions, and verify this gate still fully passes with no regression."
    : "";
  let specific = "";
  if (gate === "technical-evidence") {
    specific = [
      "Gate focus: technical evidence for the two-audience value article.",
      "Independently verify the technical claims and evidence in the rewritten article. Prefer minimal reproducible checks; you may reuse the existing measurement_plan.md recorded baseline where it matches, but spot-check/re-run at least E0 fixed-commit line checks, E1 no-canonicalization, E2/E3 minimal local buildx scratch experiment (remember type=oci output is a tar package, dest is a file, unpack with tar -xf), E4 simulation (must be labeled simulation, not xet-core), E5 anonymous read-only cr.hf.co manifest/config check (no layer bodies, no auth), and verify E6 code deduction at fixed commit d84c46eb55d7c9fabc7f35201f6fd7ef07d39441.",
      "Check: every benefit claim (upload savings, storage dedupe, pull/download behavior, compatibility, migration) has a measurement or first-hand source; official/public data (pytorch.org, PR #18/#34, docs) are never presented as our own measurement; simulation (E4) and code inference (E6) clearly labeled; cold/warm cache and client differences are explicit; never equate less transfer with definitely faster; pytorch numbers only for default path vs classic, not preserve; doc 2GB/100MB hypothetical; OCI client compatibility claim from docs L18 marked official/not locally tested; HF_CONTAINER_CHUNK_CACHE_BYTES only variable; no cr.hf.org / joint-release claim; four digest types not mixed; baseline numbers match measurement_plan (gunzip 310784 B, manifest f37e980a -> 80387010, CDC 210/212 209 98.6%/99.1%, v0 layer 0c5d8972/493 B, diff_id 1b949938, manifest f37e980a, config 1ff4760f, v2 a7975ba8, v3 layer unchanged, E5 40/40 and 37/37, index c7fd8911/667 B, amd64 d88581b6/6329 B, config ed4090fb/46292 B); full commands in appendix runnable or clearly labeled code inference; distinguish local measured vs public data vs inference.",
      "Return experimentRecords with concise records: tool version | command/check | output/digest | limitation/label."
    ].join("\n");
  } else if (gate === "structure-pyramid") {
    specific = [
      "Gate focus: Pyramid structure and argument for the two-audience value article.",
      "Check strictly: (1) first screen gives each audience one sentence conclusion — 使用者 (Docker/K8s can be used directly; download faster/more depends on cache and client; pinned digest/signing needs re-sign or preserve) and 制作者 (repeated large image rebuilds mainly save chunk upload; migration worth depends on upload/storage gains vs pull/migration costs) — NOT digest mechanism first, and cover does not block these conclusions; (2) immediately near top is one quick-reference table: 谁 / 什么场景 / 收益与代价 / 下一步; (3) main body unfolds by the questions each audience asks in three non-overlapping conclusion groups: 使用者, 制作者, 原理与边界 (mechanism only explains why benefits hold/fail); (4) every H1/H2/H3 title is a conclusion statement, not a question or listicle label; (5) each section's first sentence states its claim, followed by a key diagram/table or minimal measurement/first-hand evidence; (6) main body ends with a numbered action checklist (can separate 使用者/制作者); FAQ (3 max), appendix, references are back matter; (7) full rerun commands, manifest/diff_id details, source details, secondary boundaries are in appendix/collapsible, not cluttering main text; digest is discussed only where it affects deployment or signing; (8) terms explained in plain language at use; (9) main text reads like an argument, not a review checklist, tag pile or link pile; (10) both audiences can quickly find 值不值得 / 怎么开始 / 哪个坑要绕; title conclusion-style <=60 chars, description 120-160 chars.",
      "Return findings with H2/H3/section/line references."
    ].join("\n");
  } else if (gate === "visual") {
    specific = [
      "Gate focus: visuals and generated page.",
      "Check the quick-reference table 谁/什么场景/收益与代价/下一步 and key diagrams/tables directly support the core claims; first-screen two-audience conclusions are visible before/without being blocked by the cover; cover image and key diagrams/tables are present; captions state basis and distinguish 示意 vs 实测/公开数据; mermaid labels with punctuation are quoted; images use relative paths only; visual density is appropriate (not table overload).",
      "Inspect the built page at " + PAGE_REL + " and asset folder source/_posts/" + SLUG + "/. Start a temporary read-only static server on a unique port (e.g. python3 -m http.server 4181 --directory public) and use headless Chrome (binary under ~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome) to render desktop (1280x800) and mobile (390x844) screenshots into /tmp/review-visual-r" + rev + "/; inspect screenshots if supported. Verify mermaid renders to SVG in the generated page, cover loads, no horizontal overflow/overlap on mobile, tables readable. Build evidence: " + JSON.stringify(build) + ".",
      "Return visualEvidence with commands/screenshots/observations."
    ].join("\n");
  } else if (gate === "citation") {
    specific = [
      "Gate focus: citations, links, code provenance.",
      "Enumerate EVERY external citation/URL in the body and reference section. For each: perform GET (curl or fetch), follow redirects, record original URL, final URL, HTTP status, access date (today 2026-12-26), the claim it supports, and whether fetched content actually supports that sentence. Delete/replace unreachable or login-only references (report as must-fix).",
      "Check every fixed-commit code citation against huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441 raw files or a /tmp clone with sed -n: file+line must exist and support the claim. Verify internal links against source/_posts front matter dates and generated public/YYYY/MM/DD/slug/index.html targets (use TZ=UTC build and live site). Verify first-mention term [N] citations and `## 参考资料` list definitions map one-to-one. Check forbidden claims zero occurrence. Check that public data (pytorch.org, PR #18/#34, docs) is attributed as public/official, not our own measurement, and every cited benefit is supported by the fetched source.",
      "Return linkRecords with one line per external URL: URL | final URL | status | date | claim | supported yes/no; and internalLinkRecords with target + verified result."
    ].join("\n");
  } else {
    specific = [
      "Gate focus: readability for ADHD readers, natural blog voice.",
      "Check: first screen gives each audience a clear conclusion; conclusions first; paragraphs are short/scannable (mostly 1-4 sentences; no walls >700-1000 chars without a visual/structural pause); headings are informative conclusions; terms explained in plain language when used; no unexplained jargon; no AI phrases ('不是...而是', '最真实的', '很多时候', '总而言之', '毫无疑问', '本文将探讨'); no didactic tone; no fabricated first-person experience; no review-checklist meta-language or evidence-tag pile; no FAQ pile; no irrelevant links; both audiences can quickly find 值不值得 / 怎么开始 / 哪个坑要绕; main text flows as an argument and appendix is clearly back matter. Check tone is peer-to-peer and plain language.",
      "Return findings with line/paragraph references."
    ].join("\n");
  }
  return [common.join("\n"), delta, specific].join("\n\n");
}

async function reviewRound(rev, sha, buildEvidence, prevByGate) {
  phase("review-r" + rev);
  const opts = (gate) => ({
    label: "reviewer-" + gate + "-r" + rev,
    contextFiles: ["project"],
    excludeTools: ["write", "edit", "generate_image"],
    outputSchema: REVIEW_SCHEMA
  });
  const prev = (gate) => (prevByGate ? prevByGate[gate] : null);
  const results = await parallel("reviewers", {
    "technical-evidence": () => agent(gateInstructions("technical-evidence", rev, sha, prev("technical-evidence")), opts("technical-evidence")),
    "structure-pyramid": () => agent(gateInstructions("structure-pyramid", rev, sha, prev("structure-pyramid")), opts("structure-pyramid")),
    "visual": () => agent(gateInstructions("visual", rev, sha, prev("visual")), opts("visual")),
    "citation": () => agent(gateInstructions("citation", rev, sha, prev("citation")), opts("citation")),
    "readability": () => agent(gateInstructions("readability", rev, sha, prev("readability")), opts("readability"))
  });
  log("Review round " + rev + " complete");
  return results;
}

function judgePrompt(rev, sha, reviews, buildEvidence, revisionHistory) {
  return [
    "You are the independent, read-only judge for this article Pyramid rewrite. Revision round " + rev + ".",
    sharedContext(),
    "The frozen manuscript SHA-256 under judgment is " + sha + ". FIRST verify `sha256sum " + BODY_REL + "` equals it; if not, return FAIL immediately.",
    "Do not edit any repository file (no write/edit tools). Temp files only under /tmp/judge-pyramid-r" + rev + "/.",
    "You must collect and bind: (a) five independent reviewer results for this exact SHA; (b) build evidence; (c) link/experiment evidence summaries.",
    "Build evidence: " + JSON.stringify(buildEvidence),
    "Five reviewer results (JSON): " + JSON.stringify(reviews),
    "Revision history: " + JSON.stringify(revisionHistory),
    "Read the manuscript and " + BRIEF_REL + " to verify anything you need. Rules: all five gates must be PASS; no unresolved must-fix; build must succeed; evidence must be sufficient and internally consistent. If any gate FAILs, any must-fix remains, build fails, or evidence is insufficient, verdict MUST be FAIL. For FAIL, list concrete requiredFixes with gate and line/section references, and affectedGates (subset of technical-evidence, structure-pyramid, visual, citation, readability). For PASS, requiredFixes must be empty. Pay special attention to the updated acceptance: first-screen two-audience conclusions + quick-reference table, three non-overlapping conclusion groups (使用者 / 制作者 / 原理与边界), conclusion-style headings, claim-first sections, key visual/table/minimal measurement, digest only where it affects deployment/signing, manifest/diff_id/source details in appendix, action checklist ending, and both audiences can quickly find 值不值得 / 怎么开始 / 哪个坑要绕 with every benefit backed by measurement or first-hand evidence.",
    "Return the structured judgment bound to reviewedSha256."
  ].join("\n");
}

const MAX_REVISION_ROUNDS = 4;
let revisionHistory = [];
let finalState = { passed: false, reviewRounds: [], lastJudge: null, lastReviews: null, lastSha: currentSha, lastBuild: build };
let prevByGate = null;
let prevSha = null;

for (let rev = 1; rev <= MAX_REVISION_ROUNDS; rev++) {
  const reviews = await reviewRound(rev, currentSha, build, prevByGate);

  phase("judge-r" + rev);
  const judge = await agent(judgePrompt(rev, currentSha, reviews, build, revisionHistory), {
    label: "judge-pyramid-r" + rev,
    contextFiles: ["project"],
    excludeTools: ["write", "edit", "generate_image"],
    outputSchema: JUDGE_SCHEMA
  });

  revisionHistory.push({
    round: rev,
    sha256: currentSha,
    buildOk: build.ok,
    reviewerVerdicts: Object.fromEntries(GATES.map((g) => [g, reviews[g].verdict])),
    judgeVerdict: judge.verdict,
    requiredFixes: judge.requiredFixes,
    affectedGates: judge.affectedGates
  });

  finalState.reviewRounds.push({ round: rev, sha256: currentSha, build, reviews, judge });

  if (judge.verdict === "PASS" && GATES.every((g) => reviews[g].verdict === "PASS") && build.ok) {
    finalState.passed = true;
    finalState.lastJudge = judge;
    finalState.lastReviews = reviews;
    finalState.lastSha = currentSha;
    finalState.lastBuild = build;
    break;
  }

  if (rev >= MAX_REVISION_ROUNDS) {
    finalState.lastJudge = judge;
    finalState.lastReviews = reviews;
    finalState.lastSha = currentSha;
    finalState.lastBuild = build;
    break;
  }

  await shell("cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/pyramid-revisions/rev" + rev + ".md'");
  prevSha = currentSha;

  const allMustFix = [];
  for (const g of GATES) {
    for (const f of (reviews[g].mustFix || [])) allMustFix.push("[" + g + "] " + f);
  }
  for (const f of (judge.requiredFixes || [])) allMustFix.push("[judge] " + f);
  const affected = Array.from(new Set([...(judge.affectedGates || []), ...GATES.filter((g) => reviews[g].verdict === "FAIL")]));

  phase("revision-r" + (rev + 1));
  const revisionPrompt = [
    "You are the same main writer. Your frozen draft revision " + rev + " (sha256 " + currentSha + ") was judged FAIL.",
    sharedContext(),
    "Edit ONLY " + DRAFT_REL + " (with {{key}} placeholders; do not edit " + BODY_REL + " directly). Read the current manuscript and brief as needed.",
    "Judge rationale: " + judge.rationale,
    "Affected gates: " + affected.join(", "),
    "Mandatory fixes (consolidated from 5 reviewers and judge):",
    allMustFix.join("\n- "),
    "",
    "Apply ALL mandatory fixes rigorously in " + DRAFT_REL + " while keeping full compliance with " + BRIEF_REL + ", all evidence constraints, and unaffected sections. Do not fabricate anything or remove verified evidence. Return concise summary (draftPath, title, summary)."
  ].join("\n");

  const revised = await mainWriter.send(revisionPrompt, { outputSchema: DRAFT_SCHEMA });
  log("Revision " + (rev + 1) + " written: " + revised.summary.slice(0, 160));

  expandRes = await expandRefs();
  if (expandRes.exitCode !== 0) {
    throw new Error("expand_refs failed after revision: " + (expandRes.stderr || expandRes.stdout));
  }
  await shell("cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/pyramid-revisions/rev" + (rev + 1) + ".md'");
  currentSha = await fileSha(BODY_ABS);
  build = await runBuild();
  log("Rev" + (rev + 1) + " sha=" + currentSha + " buildOk=" + build.ok);

  prevByGate = {};
  for (const g of GATES) {
    const wasPass = reviews[g].verdict === "PASS" && !affected.includes(g);
    prevByGate[g] = { verdict: reviews[g].verdict, prevSha: prevSha, delta: wasPass };
  }
}

return {
  passed: finalState.passed,
  finalSha256: finalState.lastSha,
  build: finalState.lastBuild,
  reviewRounds: finalState.reviewRounds.map((r) => ({
    round: r.round,
    sha256: r.sha256,
    buildOk: r.build.ok,
    reviewerVerdicts: Object.fromEntries(GATES.map((g) => [g, r.reviews[g].verdict])),
    reviewers: r.reviews,
    judge: r.judge
  })),
  finalJudge: finalState.lastJudge,
  finalReviews: finalState.lastReviews
};
