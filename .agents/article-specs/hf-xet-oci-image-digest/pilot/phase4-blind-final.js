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
const prompt = [
  "You are an independent, read-only blind reviewer. You are given ONLY a rendered mobile first-screen screenshot and the rendered title/first-screen text extracted from the actual built page. Do not read repository source, briefs, or any other file; answer only from these rendered artifacts.",
  "Artifacts:",
  "- Mobile screenshot (390x844): /tmp/review-visual-r4/mobile-01-top.png",
  "- Rendered title + first-screen text: /tmp/blind-firstscreen-r4.txt",
  "Read both files (the screenshot image and the text file). Then answer from what you see:",
  "1) A person who only pulls images: what benefit/next step do they get?",
  "2) A person who frequently publishes large images: what benefit/why worth trying do they get?",
  "3) What is one situation where this is not suitable or needs caution?",
  "4) What is the next step?",
  "5) Pick out any sentences that do not read aloud smoothly; quote the original sentence and say why.",
  "Then give PASS/FAIL: FAIL if the two audiences' benefits, one non-applicable condition, or the next step cannot be clearly restated from the rendered first screen, or if read-aloud phrasing is clearly awkward. This is one independent blind read-only check, not user testing, and does not claim to represent all ADHD readers. Do not edit any file.",
  "Return structured fields: readerA, readerB, nonApplicable, nextStep, awkwardSentences, findings, mustFix, verdict, evidenceSummary."
].join("\n");
const res = await agent(prompt, { label: "blind-mobile-scan-final", contextFiles: [], tools: ["!*", "read"], outputSchema: BLIND_SCHEMA });
return { sha256: "22499b5beb99e2321f9e0865844f7525c8c0a118fe2b18ea897f509175a40f7d", result: res };
