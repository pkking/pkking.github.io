// Phase 4: ADHD-friendly colloquial rewrite of PR #56 article.
// Same single main writer handles diagnosis + rewrite + all revisions.
// Five independent read-only gates + independent blind mobile first-screen scan + judge.

const WORK = "/home/lcr/orca/workspaces/pkking.github.io/bannerfish";
const SLUG = "hf-xet-oci-image-digest";
const SPEC_DIR = WORK + "/.agents/article-specs/" + SLUG;
const DRAFT_REL = ".agents/article-specs/" + SLUG + "/pilot/pyramid-draft.md";
const DRAFT_ABS = WORK + "/" + DRAFT_REL;
const BODY_REL = "source/_posts/" + SLUG + ".md";
const BODY_ABS = WORK + "/" + BODY_REL;
const PAGE_REL = "public/2026/12/21/" + SLUG + "/index.html";
const READ_BRIEF_REL = ".agents/article-specs/" + SLUG + "/pilot/readability-brief.md";
const PYRAMID_BRIEF_REL = ".agents/article-specs/" + SLUG + "/pilot/pyramid-brief.md";
const DIAG_REL = ".agents/article-specs/" + SLUG + "/pilot/readability-diagnosis.md";
const EXPAND_CMD = "python3 .agents/article-specs/" + SLUG + "/pilot/expand_refs.py";
const EXTRACT_CMD = "python3 .agents/article-specs/" + SLUG + "/pilot/extract_firstscreen.py";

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

const DIAG_SCHEMA = {
  type: "object",
  required: ["path", "passages", "summary"],
  properties: {
    path: { type: "string" },
    passages: { type: "array", items: { type: "string" } },
    summary: { type: "string" }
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

const BLIND_SCHEMA = {
  type: "object",
  required: ["verdict", "readerA", "readerB", "nonApplicable", "nextStep", "awkwardSentences", "findings", "mustFix", "evidenceSummary"],
  properties: {
    verdict: { type: "string", enum: ["PASS", "FAIL"] },
    readerA: { type: "string" },
    readerB: { type: "string" },
    nonApplicable: { type: "string" },
    nextStep: { type: "string" },
    awkwardSentences: { type: "array", items: { type: "string" } },
    findings: { type: "array", items: { type: "string" } },
    mustFix: { type: "array", items: { type: "string" } },
    evidenceSummary: { type: "string" }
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

async function makeBlindArtifacts(rev) {
  const png = "/tmp/blind-mobile-r" + rev + ".png";
  const txt = "/tmp/blind-firstscreen-r" + rev + ".txt";
  const cmd = [
    "python3 -m http.server 4183 --directory public >/tmp/blind-http-r" + rev + ".log 2>&1 & SPID=$!; sleep 1;",
    "timeout 25 /home/lcr/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --hide-scrollbars --window-size=390,844 --virtual-time-budget=4000 --screenshot=" + png + " http://127.0.0.1:4183/2026/12/21/" + SLUG + "/ >/tmp/blind-chrome-r" + rev + ".log 2>&1; RC=$?;",
    "kill $SPID 2>/dev/null || true; echo CHROME_RC=$RC;"
  ].join(" ");
  const shot = await shell(cmd);
  const ext = await shell(EXTRACT_CMD + " '" + PAGE_REL + "' '" + txt + "'");
  return {
    pngPath: png,
    txtPath: txt,
    screenshotOk: shot.stdout.indexOf("CHROME_RC=0") >= 0,
    extractOk: ext.exitCode === 0,
    extractOut: (ext.stdout || "").trim(),
    screenshotOut: (shot.stdout || "").trim()
  };
}

function sharedContext() {
  return [
    "Working directory: " + WORK + ".",
    "Project rules: read AGENTS.md and .agents/ARCHITECTURE.md.",
    "This round brief (binding): " + READ_BRIEF_REL + ". Evidence boundaries from " + PYRAMID_BRIEF_REL + " remain in force.",
    "Evidence contract files: " + SPEC_DIR + "/article-spec.yml, " + SPEC_DIR + "/measurement_plan.md, " + SPEC_DIR + "/research_report.md, " + SPEC_DIR + "/advocate_critique.md.",
    "Manuscript path: " + BODY_REL + " (assets in source/_posts/" + SLUG + "/; cover stays cover.webp).",
    "Fixed source commit: huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441.",
    "User-priority constraints: ADHD-friendly colloquial rewrite; not synonym polish; no fabricated experience; do not claim to represent all ADHD readers; no fabricated benchmarks; distinguish local measured / public data / simulation / code inference; no accounts/public pushes/large pulls; no merge/deploy."
  ].join("\n");
}

phase("diagnose");

const mainWriter = agent.create({
  name: "main-writer-readability",
  label: "blog-drafter-readability",
  contextFiles: ["project"]
});

const diagPrompt = [
  "You are the single main writer for this ADHD-readability rewrite and ALL later revisions. The previous workflow's persistent handle was scoped to completed run 79707809-cc3a-4855-a731-1bab0ce9d837 and cannot be restored across runs; this single persistent handle owns diagnosis, rewrite and every revision.",
  sharedContext(),
  "Read in full before diagnosing:",
  "- " + READ_BRIEF_REL,
  "- " + PYRAMID_BRIEF_REL,
  "- .agents/skills/blog-editor/SKILL.md",
  "- .agents/skills/editor-copy/SKILL.md",
  "- .agents/skills/blog-drafter/SKILL.md",
  "- " + BODY_REL + " (current PR #56 version at commit 1e126c0e58b90dfd6474f5c68fe4ca9c5d591f88)",
  "- " + SPEC_DIR + "/measurement_plan.md",
  "",
  "FIRST, before rewriting, find the 3 most disruptive specific passages for ADHD readers in the current article. Title and first screen MUST be included among the 3. For each passage give: exact old quote (with line numbers), why it breaks real reading/use flow, and the new reading-path direction. Write this diagnosis to " + DIAG_REL + ".",
  "Return a concise structured summary (path, 3 passages, summary). Do not edit the article yet."
].join("\n");

const diagnosis = await mainWriter.send(diagPrompt, { outputSchema: DIAG_SCHEMA });
log("Diagnosis written: " + diagnosis.path);

phase("rewrite");

const rewritePrompt = [
  "Now rewrite the article as the same single main writer, applying your diagnosis and " + READ_BRIEF_REL + " fully. This is NOT synonym polishing: change the reading path around real use situations.",
  sharedContext(),
  "Edit ONLY " + DRAFT_REL + " (with {{key}} placeholders; expand_refs.py generates the final source post). Do not edit " + BODY_REL + " directly; do not edit article-spec.yml, measurement_plan.md, research_report.md, skills, cover.webp, or other posts. Keep the existing cover.webp and reference it AFTER the first-screen answers.",
  "",
  "Must-do requirements:",
  "- Title and first screen use plain Chinese short sentences understandable without knowing OCI/Xet. Start titles from reader actions, e.g. '我只拉镜像，要不要换？' and '我经常发大镜像，为什么值得试？'. Do NOT pile English terms (OCI, Xet, digest, chunk, hf containers, etc.) in title or first screen; explain terms only when needed — e.g. first say '按指纹锁定的镜像', and when first needed parenthesize digest.",
  "- First screen MUST let a blind mobile reader restate: (a) what a pull-only reader gets and should do; (b) what a frequent large-image publisher gets and why worth trying; (c) one non-applicable/caution condition; (d) next step. Put cover image after these first-screen answers. No jargon pile.",
  "- Reading path per real use: one paragraph does one thing; conclusion first then example; necessary conditions sit next to the conclusion (no back-and-forth searching); use concrete person/action/consequence; varied sentence lengths; read aloud smoothly.",
  "- Long tables in main body must become mobile-friendly short comparisons (short comparison cards / 2-column short items / compact lists; avoid wide multi-column tables). Keep core diagrams (mermaid) and accessible primary citations. Move full experiment commands and deep principle/manifest/diff_id/source details to appendix.",
  "- Keep all key technical facts, numbers and boundaries from " + PYRAMID_BRIEF_REL + "/measurement_plan.md: standard OCI registry compatibility (docs L18 official claim, not our client test); docker pull slower (uncompressed layers, one connection per layer); cold/warm cache and client differences; pytorch.org data only default path/its test conditions; PR #34 default whole-layer pull; PR #18 cold pull with 20 GB cache slower; vLLM no-cache 13.4 GB vs classic 10.0 GB; PR #18 gradio/vllm numbers if used; chunk cache HF_CONTAINER_CHUNK_CACHE_BYTES default 0; old HF_IMAGE_CHUNK_CACHE_BYTES only as PR #34 quote; doc 2GB/100MB hypothetical; pytorch upload/storage numbers 5.3/14.2, 6.2/9.8, 33.2/85.0, 37.9/58.9, download 10.0/10.2, vLLM 10.0/13.4/7.2, PyTorch cache 7.8, local disk 114/139/193, 211/305/405; --preserve-digests costs and no public measurement; GC/tag; multi-arch missing locally; containerd image store; repo must exist/lowercase/layer<=100GB/manifest<=4MiB/pull rate limit; 2026-12-04 changelog; pytorch 2026-12-18 three-party co-signed announcement, copied from Docker Hub/GHCR, CI direct push adding steps; not joint release; 0 open issues; E2/E3/E4/E5/E6 baseline numbers and labels (E4 simulation, E6 code inference); no fabricated benchmarks/first-person.",
  "- Keep 16 citation placeholders (all keys), 5 exact internal links, 3 representative FAQ, action checklist ending main body, appendix with full commands/source index/principle details. Do not pile review jargon/tags or irrelevant links.",
  "- Natural colleague Chinese: no stiff fragment piles, no internet slang, no translationese, no review/audit meta-language; no fabricated experience; do not claim to represent all ADHD readers.",
  "- Front matter: keep slug/date/tags/categories/keywords; conclusion/action-style plain title <=60 chars; description 120-160 chars in plain language answering the two reader questions.",
  "Return concise summary (draftPath, title, sections, summary)."
].join("\n");

let draft = await mainWriter.send(rewritePrompt, { outputSchema: DRAFT_SCHEMA });
log("Rewrite written: " + draft.title);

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

await shell("mkdir -p '" + SPEC_DIR + "/pilot/readability-revisions' && cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/readability-revisions/rev1.md'");
let currentSha = await fileSha(BODY_ABS);
log("Frozen rev1 sha256=" + currentSha);

phase("build");
let build = await runBuild();
log("Build rev1 ok=" + build.ok + " exit=" + build.generateExitCode);
let blindArtifacts = await makeBlindArtifacts(1);
log("Blind artifacts r1: " + JSON.stringify({ screenshotOk: blindArtifacts.screenshotOk, extractOk: blindArtifacts.extractOk }));

const GATES = ["technical-evidence", "structure-pyramid", "visual", "citation", "readability"];

function gateInstructions(gate, rev, sha, prev) {
  const common = [
    "You are an independent, read-only reviewer for gate `" + gate + "` in the project's multi-agent publishing pipeline. Revision round " + rev + ".",
    sharedContext(),
    "Frozen manuscript SHA-256 you must review: " + sha + ".",
    "FIRST run `sha256sum " + BODY_REL + "` and confirm it equals " + sha + ". Return that value in reviewedSha256. If it differs, return FAIL immediately.",
    "Read the full manuscript, " + READ_BRIEF_REL + ", " + PYRAMID_BRIEF_REL + ", and relevant evidence files. Do not edit any repository file (no write/edit tools). Temp files only under /tmp/review-" + gate + "-r" + rev + "/. No accounts/logins/public pushes/large image pulls. Report PASS or FAIL with file line/section references, concrete evidence, and mandatory fix items; evidence insufficient means FAIL."
  ];
  const delta = (prev && prev.verdict === "PASS" && prev.delta)
    ? "This is a DELTA re-review: this gate PASSed at the previous frozen revision " + prev.prevSha + ". The old manuscript copy is " + SPEC_DIR + "/pilot/readability-revisions/rev" + (rev - 1) + ".md. Diff it against the current file, focus on changed regions, and verify this gate still fully passes with no regression."
    : "";
  let specific = "";
  if (gate === "technical-evidence") {
    specific = [
      "Gate focus: technical evidence for the readability rewrite.",
      "Reuse existing recorded evidence where unchanged; spot-check/re-run changed parts. Verify all key facts/numbers/boundaries are still accurate: fixed commit d84c46eb55d7c9fabc7f35201f6fd7ef07d39441 lines; E2/E3/E4/E5/E6 baseline values; four digest types not mixed; E4 simulation label; E6 code inference; OCI client compatibility official claim not locally tested; docker pull slower; cold/warm cache and client differences explicit; pytorch data only default path/its test conditions; PR #34 default whole-layer pull; PR #18 cold pull with cache slower; vLLM no-cache 13.4 GB vs classic 10.0 GB; doc 2GB/100MB hypothetical; HF_CONTAINER_CHUNK_CACHE_BYTES only variable (old name only PR #34 quote); preserve costs/no public measurement; GC/tag; multi-arch missing locally; containerd image store/repo/layer/manifest/rate limits; not PyTorch/vLLM joint release; no fabricated benchmarks or first-person; every benefit still backed by measurement or first-hand source; appendix commands still runnable/correct. Check long tables converted to short comparisons did not drop necessary conditions/numbers.",
      "Return experimentRecords with concise records: tool version | command/check | output/digest | limitation/label."
    ].join("\n");
  } else if (gate === "structure-pyramid") {
    specific = [
      "Gate focus: structure, reading path and Pyramid logic after ADHD rewrite.",
      "Check strictly: title from reader action and no English-term pile in title/first screen; first screen answers '我只拉镜像，要不要换？' and '我经常发大镜像，为什么值得试？' in plain short sentences, includes each audience's benefit + one non-applicable condition + next step; cover does not block; one paragraph does one thing; conclusion first then example; necessary conditions sit next to conclusion; no back-and-forth searching; sections follow real use situations for both audiences; every heading conclusion/action; long main-body tables converted to mobile-friendly short comparisons; core diagrams and accessible primary citations retained; appendix has full commands/principle/source details; main body ends with action checklist; 3 FAQ; 5 internal links; no review-checklist meta/tag pile/irrelevant links.",
      "Return findings with H2/H3/section/line references."
    ].join("\n");
  } else if (gate === "visual") {
    specific = [
      "Gate focus: visuals, mobile first screen/title, and generated page.",
      "Inspect the built page at " + PAGE_REL + " and asset folder source/_posts/" + SLUG + "/. Start a temporary read-only static server on a unique port (e.g. python3 -m http.server 4184 --directory public) and use headless Chrome (binary under ~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome) to render mobile 390x844 and desktop 1280x800 screenshots into /tmp/review-visual-r" + rev + "/; inspect screenshots. Check: title and mobile first screen are plain, not English-term pile; two audience answers visible without cover blocking; long tables replaced by mobile-friendly short comparisons (no wide table overflow in main body); mermaid renders to SVG, cover loads, captions basis/示意 vs 实测; no horizontal overflow/overlap; visual density appropriate. Build evidence: " + JSON.stringify(build) + "; blind artifacts: " + JSON.stringify(blindArtifacts) + ".",
      "Return visualEvidence with commands/screenshots/observations."
    ].join("\n");
  } else if (gate === "citation") {
    specific = [
      "Gate focus: citations, links, code provenance.",
      "Enumerate EVERY external citation/URL in the body and reference section. For each: perform GET (curl or fetch), follow redirects, record original URL, final URL, HTTP status, access date (today 2026-12-26), the claim it supports, and whether fetched content actually supports that sentence. Delete/replace unreachable or login-only references (report as must-fix).",
      "Check every fixed-commit code citation against huggingface/hf-containers@d84c46eb55d7c9fabc7f35201f6fd7ef07d39441 raw files or a /tmp clone with sed -n: file+line must exist and support the claim. Verify internal links against source/_posts front matter dates and generated public/YYYY/MM/DD/slug/index.html targets (use TZ=UTC build and live site). Verify first-mention term [N] citations and `## 参考资料` list definitions map one-to-one. Check forbidden claims zero occurrence. Check public data attributed as public/official, not our own measurement; every core benefit has an accessible primary link.",
      "Return linkRecords with one line per external URL: URL | final URL | status | date | claim | supported yes/no; and internalLinkRecords with target + verified result."
    ].join("\n");
  } else {
    specific = [
      "Gate focus: ADHD readability, colloquial Chinese, read-aloud smoothness.",
      "Check: first screen plain short sentences understandable without OCI/Xet; titles from reader actions; terms explained only when needed (e.g. '按指纹锁定的镜像' then digest); one paragraph one thing; conclusion first then example; necessary conditions next to conclusion; no back-and-forth; varied sentence lengths; reads aloud smoothly; specific person/action/consequence; no stiff fragment piles, no internet slang, no translationese, no review/audit meta-language, no evidence-tag pile, no FAQ pile, no irrelevant links; no fabricated first-person experience; does not claim to represent all ADHD readers. Quote any sentences that read awkwardly aloud and give must-fix rewrites.",
      "Return findings with line/paragraph references."
    ].join("\n");
  }
  return [common.join("\n"), delta, specific].join("\n\n");
}

function blindPrompt(rev, artifacts) {
  return [
    "You are an independent, read-only blind reviewer. You are given ONLY a rendered mobile first-screen screenshot and the rendered title/first-screen text extracted from the actual built page. Do not read repository source, briefs, or any other file; answer only from these rendered artifacts.",
    "Artifacts:",
    "- Mobile screenshot (390x844): " + artifacts.pngPath,
    "- Rendered title + first-screen text: " + artifacts.txtPath,
    "Read both files (the screenshot image and the text file). Then answer from what you see:",
    "1) A person who only pulls images: what benefit/next step do they get?",
    "2) A person who frequently publishes large images: what benefit/why worth trying do they get?",
    "3) What is one situation where this is not suitable or needs caution?",
    "4) What is the next step?",
    "5) Pick out any sentences that do not read aloud smoothly; quote the original sentence and say why.",
    "Then give PASS/FAIL: FAIL if the two audiences' benefits, one non-applicable condition, or the next step cannot be clearly restated from the rendered first screen, or if read-aloud phrasing is clearly awkward. This is one independent blind read-only check, not user testing, and does not claim to represent all ADHD readers. Do not edit any file.",
    "Return structured fields: readerA, readerB, nonApplicable, nextStep, awkwardSentences, findings, mustFix, verdict, evidenceSummary."
  ].join("\n");
}

function judgePrompt(rev, sha, reviews, blind, buildEvidence, revisionHistory) {
  return [
    "You are the independent, read-only judge for this ADHD readability rewrite. Revision round " + rev + ".",
    sharedContext(),
    "The frozen manuscript SHA-256 under judgment is " + sha + ". FIRST verify `sha256sum " + BODY_REL + "` equals it; if not, return FAIL immediately.",
    "Do not edit any repository file (no write/edit tools). Temp files only under /tmp/judge-adhd-r" + rev + "/.",
    "You must collect and bind: (a) five independent reviewer results for this exact SHA; (b) independent blind mobile first-screen scan result for this exact rendered version; (c) build evidence; (d) link/experiment evidence summaries.",
    "Build evidence: " + JSON.stringify(buildEvidence),
    "Five reviewer results (JSON): " + JSON.stringify(reviews),
    "Blind mobile first-screen scan (JSON): " + JSON.stringify(blind),
    "Revision history: " + JSON.stringify(revisionHistory),
    "Read the manuscript, " + READ_BRIEF_REL + ", and " + PYRAMID_BRIEF_REL + " to verify anything you need. Rules: all five gates must be PASS; blind scan must be PASS; no unresolved must-fix; build must succeed; evidence must be sufficient and internally consistent. If any gate FAILs, blind scan FAILs, any must-fix remains, build fails, or evidence is insufficient, verdict MUST be FAIL. For FAIL, list concrete requiredFixes with gate and line/section references, and affectedGates (subset of technical-evidence, structure-pyramid, visual, citation, readability, blind-mobile-scan). For PASS, requiredFixes must be empty. Pay special attention to the ADHD/colloquial acceptance: plain first-screen answers, reader-action titles, one paragraph one thing, conclusion-then-example, necessary conditions attached, mobile short comparisons, read-aloud smoothness, no fabricated experience, and no claim to represent all ADHD readers. Blind scan is not user testing.",
    "Return the structured judgment bound to reviewedSha256."
  ].join("\n");
}

const MAX_REVISION_ROUNDS = 4;
let revisionHistory = [];
let finalState = { passed: false, reviewRounds: [], lastJudge: null, lastReviews: null, lastBlind: null, lastSha: currentSha, lastBuild: build };
let prevByGate = null;
let prevSha = null;

for (let rev = 1; rev <= MAX_REVISION_ROUNDS; rev++) {
  phase("review-r" + rev);
  const opts = (gate) => ({
    label: "reviewer-" + gate + "-r" + rev,
    contextFiles: ["project"],
    excludeTools: ["write", "edit", "generate_image"],
    outputSchema: REVIEW_SCHEMA
  });
  const prev = (gate) => (prevByGate ? prevByGate[gate] : null);
  const reviewPromise = parallel("reviewers", {
    "technical-evidence": () => agent(gateInstructions("technical-evidence", rev, currentSha, prev("technical-evidence")), opts("technical-evidence")),
    "structure-pyramid": () => agent(gateInstructions("structure-pyramid", rev, currentSha, prev("structure-pyramid")), opts("structure-pyramid")),
    "visual": () => agent(gateInstructions("visual", rev, currentSha, prev("visual")), opts("visual")),
    "citation": () => agent(gateInstructions("citation", rev, currentSha, prev("citation")), opts("citation")),
    "readability": () => agent(gateInstructions("readability", rev, currentSha, prev("readability")), opts("readability"))
  });
  const blindPromise = agent(blindPrompt(rev, blindArtifacts), {
    label: "blind-mobile-scan-r" + rev,
    contextFiles: [],
    tools: ["!*", "read"],
    outputSchema: BLIND_SCHEMA
  });
  const both = await Promise.all([reviewPromise, blindPromise]);
  const reviews = both[0];
  const blind = both[1];
  log("Review round " + rev + " complete; blind=" + blind.verdict);

  phase("judge-r" + rev);
  const judge = await agent(judgePrompt(rev, currentSha, reviews, blind, build, revisionHistory), {
    label: "judge-adhd-r" + rev,
    contextFiles: ["project"],
    excludeTools: ["write", "edit", "generate_image"],
    outputSchema: JUDGE_SCHEMA
  });

  revisionHistory.push({
    round: rev,
    sha256: currentSha,
    buildOk: build.ok,
    reviewerVerdicts: Object.fromEntries(GATES.map((g) => [g, reviews[g].verdict])),
    blindVerdict: blind.verdict,
    judgeVerdict: judge.verdict,
    requiredFixes: judge.requiredFixes,
    affectedGates: judge.affectedGates
  });

  finalState.reviewRounds.push({ round: rev, sha256: currentSha, build, blindArtifacts, reviews, blind, judge });

  if (judge.verdict === "PASS" && GATES.every((g) => reviews[g].verdict === "PASS") && blind.verdict === "PASS" && build.ok) {
    finalState.passed = true;
    finalState.lastJudge = judge;
    finalState.lastReviews = reviews;
    finalState.lastBlind = blind;
    finalState.lastSha = currentSha;
    finalState.lastBuild = build;
    break;
  }

  if (rev >= MAX_REVISION_ROUNDS) {
    finalState.lastJudge = judge;
    finalState.lastReviews = reviews;
    finalState.lastBlind = blind;
    finalState.lastSha = currentSha;
    finalState.lastBuild = build;
    break;
  }

  await shell("cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/readability-revisions/rev" + rev + ".md'");
  prevSha = currentSha;

  const allMustFix = [];
  for (const g of GATES) {
    for (const f of (reviews[g].mustFix || [])) allMustFix.push("[" + g + "] " + f);
  }
  for (const f of (blind.mustFix || [])) allMustFix.push("[blind-mobile-scan] " + f);
  for (const f of (judge.requiredFixes || [])) allMustFix.push("[judge] " + f);
  const affected = Array.from(new Set([
    ...(judge.affectedGates || []),
    ...GATES.filter((g) => reviews[g].verdict === "FAIL"),
    ...(blind.verdict === "FAIL" ? ["readability", "structure-pyramid", "visual"] : [])
  ]));

  phase("revision-r" + (rev + 1));
  const revisionPrompt = [
    "You are the same main writer. Your frozen draft revision " + rev + " (sha256 " + currentSha + ") was judged FAIL.",
    sharedContext(),
    "Edit ONLY " + DRAFT_REL + " (with {{key}} placeholders; do not edit " + BODY_REL + " directly). Read the current manuscript, diagnosis, and briefs as needed.",
    "Judge rationale: " + judge.rationale,
    "Affected gates: " + affected.join(", "),
    "Blind scan result: " + JSON.stringify(blind),
    "Mandatory fixes (consolidated from 5 reviewers, blind scan, and judge):",
    allMustFix.join("\n- "),
    "",
    "Apply ALL mandatory fixes rigorously in " + DRAFT_REL + " while keeping full compliance with " + READ_BRIEF_REL + ", " + PYRAMID_BRIEF_REL + ", all evidence constraints, and unaffected sections. Do not fabricate anything or remove verified evidence. Return concise summary (draftPath, title, summary)."
  ].join("\n");

  const revised = await mainWriter.send(revisionPrompt, { outputSchema: DRAFT_SCHEMA });
  log("Revision " + (rev + 1) + " written: " + revised.summary.slice(0, 160));

  expandRes = await expandRefs();
  if (expandRes.exitCode !== 0) {
    throw new Error("expand_refs failed after revision: " + (expandRes.stderr || expandRes.stdout));
  }
  await shell("cp '" + BODY_ABS + "' '" + SPEC_DIR + "/pilot/readability-revisions/rev" + (rev + 1) + ".md'");
  currentSha = await fileSha(BODY_ABS);
  build = await runBuild();
  blindArtifacts = await makeBlindArtifacts(rev + 1);
  log("Rev" + (rev + 1) + " sha=" + currentSha + " buildOk=" + build.ok + " blindArtifacts=" + JSON.stringify({ screenshotOk: blindArtifacts.screenshotOk, extractOk: blindArtifacts.extractOk }));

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
  diagnosis,
  reviewRounds: finalState.reviewRounds.map((r) => ({
    round: r.round,
    sha256: r.sha256,
    buildOk: r.build.ok,
    blindArtifacts: r.blindArtifacts,
    reviewerVerdicts: Object.fromEntries(GATES.map((g) => [g, r.reviews[g].verdict])),
    reviewers: r.reviews,
    blind: r.blind,
    judge: r.judge
  })),
  finalJudge: finalState.lastJudge,
  finalReviews: finalState.lastReviews,
  finalBlind: finalState.lastBlind
};
