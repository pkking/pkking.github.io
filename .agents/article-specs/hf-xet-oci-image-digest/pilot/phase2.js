// Phase 2 pilot workflow:
// 1) Persistent main writer drafts article + cover (same handle for all revisions).
// 2) Freeze revision hash, build Hexo site.
// 3) Five independent read-only reviewers review the SAME frozen revision in parallel.
// 4) Independent read-only judge collects 5 reviews + build/link evidence and binds verdict to hash.
// 5) On FAIL: only same main writer revises; affected gates re-review, unaffected gates delta-verify, then judge again.

const WORK = "/home/lcr/orca/workspaces/pkking.github.io/bannerfish";
const SLUG = "hf-xet-oci-image-digest";
const SPEC_DIR = WORK + "/.agents/article-specs/" + SLUG;
const BODY_REL = "source/_posts/" + SLUG + ".md";
const BODY_ABS = WORK + "/" + BODY_REL;
const ASSET_REL = "source/_posts/" + SLUG;
const PAGE_REL = "public/2026/12/21/" + SLUG + "/index.html";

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

async function fileSha(path) {
  const r = await shell("sha256sum '" + path + "'");
  if (r.exitCode !== 0) throw new Error("sha256sum failed: " + r.stderr);
  return r.stdout.trim().split(/[ ]+/)[0];
}

async function runBuild() {
  const clean = await shell("npx hexo clean");
  const gen = await shell("npx hexo generate");
  const check = await shell(
    "if [ -f '" + PAGE_REL + "' ]; then echo PAGE_OK; else echo PAGE_MISSING; fi; " +
    "echo MERMAID_BLOCKS=$(grep -c 'class=\"mermaid\"' '" + PAGE_REL + "' 2>/dev/null || true); " +
    "echo COVER_LINKED=$(grep -c 'cover.webp' '" + PAGE_REL + "' 2>/dev/null || true); " +
    "echo TITLE=$(grep -o '<title>[^<]*' '" + PAGE_REL + "' | head -1)"
  );
  return {
    cleanExitCode: clean.exitCode,
    generateExitCode: gen.exitCode,
    generateStdoutTail: (gen.stdout || "").slice(-600),
    generateStderrTail: (gen.stderr || "").slice(-600),
    artifactCheck: (check.stdout || "").trim(),
    ok: clean.exitCode === 0 && gen.exitCode === 0 && (check.stdout || "").indexOf("PAGE_OK") >= 0
  };
}

function sharedContext() {
  return [
    "Working directory: " + WORK + ".",
    "Project rules: read AGENTS.md and .agents/ARCHITECTURE.md.",
    "Article contract files: " + SPEC_DIR + "/article-spec.yml, " + SPEC_DIR + "/measurement_plan.md, " + SPEC_DIR + "/research_report.md, " + SPEC_DIR + "/advocate_critique.md.",
    "Manuscript path: " + BODY_REL + " (assets in " + ASSET_REL + "/).",
    "Fixed source commit: huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441.",
    "User-priority constraints: Chinese Hexo article; no fabricated first-person experience; no fabricated benchmark; no unauthorized accounts/public pushes; short paragraphs; evidence labels must distinguish 实测 / 只读探测 / 模拟 / 代码推断 / 一手来源."
  ].join("\n");
}

phase("draft");

const mainWriter = agent.create({
  name: "main-writer",
  label: "blog-drafter-main",
  contextFiles: ["project"]
});

const draftPrompt = [
  "You are the single main writer (blog-drafter role) for this article pilot. You will write the article body and ALL later revisions. No other agent may edit the body.",
  sharedContext(),
  "Before writing, read in full:",
  "- .agents/skills/blog-writer/SKILL.md",
  "- .agents/skills/blog-drafter/SKILL.md",
  "- .agents/skills/blog-cover-image/SKILL.md",
  "- .agents/skills/editor-citation/SKILL.md",
  "- .agents/skills/editor-evidence/SKILL.md",
  "- .agents/skills/editor-format/SKILL.md",
  "- " + SPEC_DIR + "/article-spec.yml",
  "- " + SPEC_DIR + "/measurement_plan.md",
  "- " + SPEC_DIR + "/research_report.md",
  "- " + SPEC_DIR + "/advocate_critique.md",
  "- source/_posts/homelab-gitops-journey.md and source/_posts/gh-aw-overview.md as project format examples",
  "",
  "Deliverables (only these project files may be created/modified):",
  "1. " + BODY_REL + " — the complete Chinese Hexo Markdown article.",
  "2. " + ASSET_REL + "/cover.webp — 1200x630 WebP, quality 85, <200KB; follow the blog-cover-image skill. Use the generate_image tool if available (English conceptual cover prompt, no text), then crop/resize/convert to WebP with ImageMagick (magick/convert) and verify with identify/file. If generate_image is unavailable, use a clean ImageMagick procedural cover with a CJK font found via fc-list, and inspect it. Never use absolute local paths in the article.",
  "3. " + SPEC_DIR + "/drafter_report.md — stats (word count, internal links, external links, code blocks, visuals), validation/build result, and note that tone/AI-word enforcement belongs to independent reviewer gate 5.",
  "Do NOT modify article-spec.yml, measurement_plan.md, research_report.md, skills, or other posts.",
  "",
  "Content and format requirements (follow article-spec.yml as the binding contract):",
  "- Front matter: valid YAML with layout: post, a title <=60 characters that keeps the core keywords (use e.g. '只改了一小块 chunk，digest 为何全变？——Xet OCI 镜像 digest 机制与保留判据'), date: 2026-12-21 23:30:00 +0800, tags, categories, description (120-160 chars, directly answers the search question), keywords, cover: cover.webp. First line after front matter: ![ALT](cover.webp).",
  "- Structure: 总分总; opening (150-250 Chinese chars / first few short paragraphs) gives the core judgment immediately, then SCQA conflict; middle follows Why (§1) -> What (§2-3) -> How (§4-5); ending §6 gives selection guidance and next steps. All 6 H2s from article-spec.yml, each a reader question/informative heading, answering within the first two lines. Every H2 has mapped evidence.",
  "- Target ADHD-scannable readers: short paragraphs (1-3 sentences), conclusion first, high-information subheadings, plain language, explain every term on first use (citation `[N]` for terms as editor-citation requires; basic concepts only superscript + link, no condescending parentheses). Never write '本文将探讨'/'近年来'/'不是...而是'/'最真实的'/'很多时候'/'总而言之'/'毫无疑问' or didactic '你必须知道/显然'.",
  "- No fabricated first-person experience. Only state first-person judgment ('我的判断是') or factual '本次实测/本地复跑/匿名只读' that maps to research_report.md / measurement_plan.md records. No invented anecdotes, timings, or benchmarks.",
  "- Do not frame as a PyTorch/vLLM joint release. Correct relationship: HF docs -> example container page -> recommended client repo; official public launch 2026-12-04 HF changelog; pytorch.org 2026-12-18 is a three-party co-signed announcement, images then copied from Docker Hub/GHCR. Do not write cr.hf.org; do not treat huggingface.co as the OCI data plane.",
  "- Use the fixed commit d84c46eb55d7c9fabc7f35201f6fd7ef07d39441 with file:line numbers for all code citations. Put a 2-4 sentence plain-language translation directly below every code block. Put the panorama mermaid diagram before any code block.",
  "- Must include all visual plan items: cover.webp + 3 mermaid diagrams (panorama, digest transmission chain, decision tree) + 5 tables (concept comparison, three push paths, one-hand data summary, variant matrix, closing action table). Every visual caption/alt states its basis and explicitly labels 示意 vs 实测/一手来源. Quote mermaid node labels containing punctuation. Use relative image paths only.",
  "- Evidence labeling is mandatory everywhere: distinguish [一手来源] / [只读探测] / [本地实测] / [模拟] / [代码推断]. E4 must be labeled 模拟，非 xet-core. E6 must be labeled 代码推断. Mechanism sentences end with [代码推断] or equivalent. Use the exact baseline numbers from measurement_plan.md: gunzip 310784 B; manifest f37e980a... -> 80387010...; CDC 210/212 chunks, 209 reused, 98.6%/99.1%; v0 layer 0c5d8972... (493 B), diff_id 1b949938..., manifest f37e980a..., config 1ff4760f...; v2 layer a7975ba8...; v3 layer unchanged 0c5d8972...; E5 40/40 and 37/37; index c7fd8911... (667 B), amd64 manifest d88581b6... (6329 B), config ed4090fb... (46292 B). Never cite research_report.md §6.2 stale values.",
  "- Forbidden claims: cr.hf.org; 'PyTorch/vLLM 联合发布'; chunk count determines digest; HF_IMAGE_CHUNK_CACHE_BYTES as a setting for readers (only HF_CONTAINER_CHUNK_CACHE_BYTES; old name only as quoted PR #34 history); claiming pull saves bandwidth by default; claiming --preserve-digests fights GC; moving pytorch.org numbers to --preserve-digests; presenting the doc 2GB/100MB as measured; third-party social numbers; 56.5% as HF official benchmark (if mentioned, qualify as page field with capture time 2026-12-20 14:48:53 GMT and formula undisclosed).",
  "- Research/experiment sections: include concrete minimal reproducible commands (E2/E3 buildx OCI layout with tar -xf unpack, E4 simulation labeled, E5 anonymous read-only curl with digest fallback) and explain each block in plain language. For write path / --preserve-digests, explain E6 fixed-commit code deduction steps and clearly state what was not run. Record tool versions.",
  "- References: cite all 16 primary sources S1-S16 with `[N]` citations and end with `## 参考资料` containing `- [N] 术语名: URL` lines plus `[N]: URL` definitions. Ensure first-mention terms have [N] citations. Include the answers to all FAQ items from the spec (at least 5, ideally all 7).",
  "- Internal links: exactly the 5 verified permalinks at the spec-mapped sections: §1 /2017/05/11/analysis-1/, §3 /2023/08/29/stable-diffusion-webui/, §4 /2026/07/05/homelab-gitops-journey/, §5 /2026/02/08/dotfiles/, §6 /2026/06/28/gh-aw-overview/.",
  "- After writing, run `npx hexo generate` (dependencies are installed) and fix any build/front-matter/YAML/markdown errors. Verify the generated page public/2026/12/21/" + SLUG + "/index.html exists and cover.webp is present.",
  "",
  "Return a concise structured summary (not the full article): bodyPath, coverPath, drafterReportPath, wordCount, summary."
].join("\n");

const DRAFT_SCHEMA = {
  type: "object",
  required: ["bodyPath", "coverPath", "drafterReportPath", "summary"],
  properties: {
    bodyPath: { type: "string" },
    coverPath: { type: "string" },
    drafterReportPath: { type: "string" },
    wordCount: { type: "number" },
    summary: { type: "string" }
  }
};

const draft = await mainWriter.send(draftPrompt, { outputSchema: DRAFT_SCHEMA });
log("Draft complete: " + draft.bodyPath);

// Save frozen revision copy and compute hash.
await shell("mkdir -p '" + SPEC_DIR + "/pilot/revisions' && cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/revisions/rev1.md'");
let currentSha = await fileSha(BODY_ABS);
log("Frozen rev1 sha256=" + currentSha);

phase("build");
let build = await runBuild();
log("Build rev1 ok=" + build.ok + " exit=" + build.generateExitCode);

const GATES = [
  "technical-evidence",
  "structure",
  "visual",
  "citation",
  "readability"
];

function gateInstructions(gate, rev, sha, prev) {
  const common = [
    "You are an independent, read-only reviewer for gate `" + gate + "` in the project's multi-agent publishing pipeline. Revision round " + rev + ".",
    sharedContext(),
    "Frozen manuscript SHA-256 you must review: " + sha + ".",
    "FIRST run `sha256sum " + BODY_REL + "` and confirm it equals " + sha + ". Return that value in reviewedSha256. If it differs, return FAIL immediately.",
    "Read the full manuscript and " + SPEC_DIR + "/article-spec.yml plus relevant evidence files. Do not edit any repository file (no write/edit tools). Put temporary files only under /tmp/review-" + gate + "-r" + rev + "/. Do not use accounts, logins, public pushes, or large image pulls. Report PASS or FAIL with file line/paragraph references, concrete evidence, and mandatory fix items; evidence insufficient means FAIL."
  ];
  const delta = (prev && prev.verdict === "PASS" && prev.delta)
    ? "This is a DELTA re-review: this gate PASSed at the previous frozen revision " + prev.prevSha + ". The old manuscript copy is " + SPEC_DIR + "/pilot/revisions/rev" + (rev - 1) + ".md. Diff it against the current file, focus on changed regions, and verify this gate still fully passes with no regression."
    : "";
  let specific = "";
  if (gate === "technical-evidence") {
    specific = [
      "Gate focus: technical evidence (mapped editor-evidence + editor-citation fact-source norms).",
      "Prefer a real reproducible minimal experiment. Record tool versions, exact commands, output, manifest/layer digests, and experiment limits. Use only read-only or local experiments; no unauthorized accounts/public pushes; no large image pulls (never pull/download vllm layers). If the write path cannot be run, use fixed commit d84c46eb55d7c9fabc7f35201f6fd7ef07d39441 + line numbers of hf-containers core code step-by-step and clearly separate actually run parts from code deduction.",
      "Independently verify: E0 fixed commit line numbers; E1 no-canonicalization; E2/E3 minimal local buildx scratch image OCI layout experiment (remember type=oci output is a tar package, dest must be a file, unpack with tar -xf before reading index.json) including layer/config/manifest/diff_id separation; E4 CDC simulation (must be labeled simulation, not xet-core); E5 anonymous read-only cr.hf.co manifest/config check (no layer bodies, no auth); E6 code deduction if write path unavailable.",
      "Check the manuscript against measurement_plan.md: every claimed measured number must match the recorded baseline and be internally consistent; four digest types must not be swapped; HF_CONTAINER_CHUNK_CACHE_BYTES is the only variable readers are told to set; pytorch.org numbers only apply to default path; 2GB/100MB is a doc hypothetical example; no fabricated benchmark. Check panorama appears before any code block, every code block has a 2-4 sentence plain-language translation below it, and no generic textbook-only diagram.",
      "Return experimentRecords with concise records: tool version | command/check | output/digest | limitation/label."
    ].join("\n");
  } else if (gate === "structure") {
    specific = [
      "Gate focus: structure and argument (mapped blog-writer 总分总, editor-evidence panorama/friction norms).",
      "Check: opening 150-250 chars/thirds gives the core judgment immediately and has no '近年来/本文将探讨' opening; shape is 总分总 and middle order is Why (§1) -> What (§2-3) -> How (§4-5); ending gives selection guidance and next steps. Each H2 is a reader question/informative heading and answers it in the first two lines. Panorama appears before any code block. At least 2 misconceptions, 3 hard cases/data, explicit boundaries/trade-offs, reader actions are locatable. Check exact internal-link placement and verified permalinks: §1 /2017/05/11/analysis-1/, §3 /2023/08/29/stable-diffusion-webui/, §4 /2026/07/05/homelab-gitops-journey/, §5 /2026/02/08/dotfiles/, §6 /2026/06/28/gh-aw-overview/. Check the 're-sign' third exit in the §4 decision tree. Check title <=60 chars and description 120-160 chars if present.",
      "Return findings with H2/section/line or paragraph references."
    ].join("\n");
  } else if (gate === "visual") {
    specific = [
      "Gate focus: visuals and generated page (mapped editor-format mermaid/image rules and blog-writer visual norms).",
      "Check every core argument is directly supported by a mechanism diagram or comparison table; cover.webp + at least 4 content visuals exist; every visual caption/alt states its basis and explicitly distinguishes 示意 vs 实测/一手来源; mermaid nodes with punctuation are quoted; images use relative paths only; no broken asset paths.",
      "Inspect the built page at " + PAGE_REL + " and asset folder " + ASSET_REL + "/. Start a temporary read-only static server on a unique port (e.g. python3 -m http.server 4179 --directory public) and use headless Chrome (binary under ~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome or headless shell) to render desktop (1280x800) and mobile (390x844) screenshots into /tmp/review-visual-r" + rev + "/; inspect screenshots with the read tool if supported. Verify mermaid actually renders to SVG in the generated page, cover loads, no horizontal overflow/overlap on mobile, tables readable. Also verify build evidence: " + JSON.stringify(build) + ".",
      "Return visualEvidence with commands/screenshots/observations."
    ].join("\n");
  } else if (gate === "citation") {
    specific = [
      "Gate focus: citations, links, code provenance (mapped editor-citation norms).",
      "Enumerate EVERY external citation/URL in the body and reference section. For each: perform GET (curl or fetch), follow redirects, record original URL, final URL, HTTP status, access date (today 2026-12-21), the claim it supports, and whether the fetched content actually supports that sentence. Delete/replace unreachable or login-only references (report as must-fix).",
      "Check every fixed-commit code citation against huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441 raw files or a /tmp clone with sed -n: file+line must exist and support the claim. Verify internal links against source/_posts front matter dates and generated public/YYYY/MM/DD/slug/index.html targets. Verify first-mention term [N] citations and `## 参考资料` list definitions map one-to-one. Check forbidden claims zero occurrence.",
      "Return linkRecords with one line per external URL: URL | final URL | status | date | claim | supported yes/no; and internalLinkRecords with target + verified result."
    ].join("\n");
  } else {
    specific = [
      "Gate focus: readability for ADHD readers (mapped editor-copy norms, with user-priority override on first person).",
      "Check: conclusions first; paragraphs are short (1-3 sentences); informative subheadings; terms explained in plain language on first use; no unexplained jargon; no walls of text (>700-1000 chars without visual pause); no AI phrases ('不是...而是', '最真实的', '很多时候', '做对了什么', '这是我最满意的部分', '总而言之', '不可否认', '毫无疑问', '本文将探讨'); no didactic/preachy tone; no fabricated first-person experience. Every first-person sentence must map to a real experiment/probe record in research_report.md or measurement_plan.md or be a judgment statement, otherwise must-fix. Check tone is peer-to-peer and plain language.",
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
    "structure": () => agent(gateInstructions("structure", rev, sha, prev("structure")), opts("structure")),
    "visual": () => agent(gateInstructions("visual", rev, sha, prev("visual")), opts("visual")),
    "citation": () => agent(gateInstructions("citation", rev, sha, prev("citation")), opts("citation")),
    "readability": () => agent(gateInstructions("readability", rev, sha, prev("readability")), opts("readability"))
  });
  log("Review round " + rev + " complete");
  return results;
}

function judgePrompt(rev, sha, reviews, buildEvidence, revisionHistory) {
  return [
    "You are the independent, read-only judge for this article pilot. Revision round " + rev + ".",
    sharedContext(),
    "The frozen manuscript SHA-256 under judgment is " + sha + ". FIRST verify `sha256sum " + BODY_REL + "` equals it; if not, return FAIL immediately.",
    "Do not edit any repository file (no write/edit tools). Temp files only under /tmp/judge-r" + rev + "/.",
    "You must collect and bind: (a) five independent reviewer results for this exact SHA; (b) build evidence; (c) link/experiment evidence summaries.",
    "Build evidence: " + JSON.stringify(buildEvidence),
    "Five reviewer results (JSON): " + JSON.stringify(reviews),
    "Revision history: " + JSON.stringify(revisionHistory),
    "Read the manuscript and contract files to verify anything you need. Rules: all five gates must be PASS; no unresolved must-fix; build must succeed; evidence must be sufficient and internally consistent. If any gate FAILs, any must-fix remains, build fails, or evidence is insufficient, verdict MUST be FAIL. For FAIL, list concrete requiredFixes with gate and line/section references, and affectedGates (subset of technical-evidence, structure, visual, citation, readability). For PASS, requiredFixes must be empty. Do not waive hard constraints for style.",
    "Return the structured judgment bound to reviewedSha256."
  ].join("\n");
}

const MAX_REVISION_ROUNDS = 4;
let revisionHistory = [];
let finalState = {
  passed: false,
  reviewRounds: [],
  lastJudge: null,
  lastReviews: null,
  lastSha: currentSha,
  lastBuild: build
};

let prevByGate = null;
let prevSha = null;

for (let rev = 1; rev <= MAX_REVISION_ROUNDS; rev++) {
  const reviews = await reviewRound(rev, currentSha, build, prevByGate);

  phase("judge-r" + rev);
  const judge = await agent(judgePrompt(rev, currentSha, reviews, build, revisionHistory), {
    label: "judge-r" + rev,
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

  // Preserve current revision before revision; already copied for rev1. Copy current as rev<rev>.md (for next delta).
  await shell("cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/revisions/rev" + rev + ".md'");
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
    "Read the current manuscript and the latest critique/evidence files as needed.",
    "Judge rationale: " + judge.rationale,
    "Affected gates: " + affected.join(", "),
    "Mandatory fixes (consolidated from 5 reviewers and judge):",
    allMustFix.join("\n- "),
    "",
    "Apply ALL mandatory fixes rigorously in " + BODY_REL + " while keeping full compliance with article-spec.yml, measurement_plan.md, user-priority rules, and all unaffected sections. Do not remove verified evidence or fabricate anything. Do not modify article-spec.yml/measurement_plan.md/research_report.md or skills. Update " + SPEC_DIR + "/drafter_report.md with a revision note. Do not touch other posts.",
    "Return a concise summary (bodyPath, coverPath, drafterReportPath, summary)."
  ].join("\n");

  const revised = await mainWriter.send(revisionPrompt, { outputSchema: DRAFT_SCHEMA });
  log("Revision " + (rev + 1) + " written: " + revised.summary.slice(0, 160));

  await shell("cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/revisions/rev" + (rev + 1) + ".md'");
  currentSha = await fileSha(BODY_ABS);
  build = await runBuild();
  log("Rev" + (rev + 1) + " sha=" + currentSha + " buildOk=" + build.ok);

  // Build prevByGate: unaffected PASS gates get delta note; affected/failed do full re-review.
  prevByGate = {};
  for (const g of GATES) {
    const wasPass = reviews[g].verdict === "PASS" && !affected.includes(g);
    prevByGate[g] = {
      verdict: reviews[g].verdict,
      prevSha: prevSha,
      delta: wasPass
    };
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
