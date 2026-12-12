/** SA4E-445 PHẦN 9 — a fragment that is really CODE, not a FACT. */
 /** (Tách logic dữ liệu ra `thinking-key-points-facts.ts` để giảm bớt module này. */
 
 import type { ThinkingKeyPoints } from '../session-host/models/temp-kb-compaction.js';
 import {
   splitSentences,
   filterProseSentences,
   extractProse,
   extractKeyPointsFromProse,
   uniqueCap,
   renderDigestParts,
 } from './thinking-key-points-facts.js';
 
 const FILE_REF_RE = /(?:[A-Za-z0-9_.-]+\/)*(?:[A-Za-z0-9_.-]+\.)(?:ts|tsx|js|jsx|py|json|md|sql|svelte|vue|sh|ps1)(?::\d+(?:-\d+)?\b)?/g;
 const FACT_RE = /\b(?:confirmed|verified|finding|vulnerability|sqli|injection|bola|rbac|bypass|unsafe|safe|bound|leak|missing|bug|issue|defect|error)\b/gi;
 const DEAD_END_RE = /\b(?:enoent|file_not_found|no matches found|no results found|ruled out|not injectable|not a defect|outside.*scope)\b/gi;
 const REJECTION_MARKER_RE = /^REJECTED:/i;  // Regex to identify rejection marker lines
 
 /** Deterministically extract file:line refs, verified facts and dead-ends from thinking/tool text. */
 export function extractThinkingKeyPoints(rawText: string): ThinkingKeyPoints {
   // Get file:line refs from the regex match
   const fileLineMatches = rawText.match(FILE_REF_RE) || [];
   const fileLineRefs = uniqueCap(fileLineMatches, 6, 80);
   
   // Filter out rejection marker lines before processing
   const sentences = filterProseSentences(splitSentences(rawText)).filter(sentence => !REJECTION_MARKER_RE.test(sentence));
   const prose = extractProse(sentences);
   const { verifiedFacts, deadEnds, openQuestions } = extractKeyPointsFromProse(prose, FACT_RE, DEAD_END_RE);
 
   // Also include sentences containing any file:line ref as verified facts (JJ15/N4)
   const fileLineSentences = prose.filter((s) =>
     fileLineRefs.some((ref) => s.includes(ref)),
   );
   const factCandidates = fileLineSentences.length > 0 ? fileLineSentences : fileLineRefs;
   const allVerifiedFacts = uniqueCap([...verifiedFacts, ...factCandidates], 3, 110);
 
   const parts = renderDigestParts(fileLineRefs, allVerifiedFacts, deadEnds, openQuestions);
   const digest = parts.join(' | ').slice(0, 320);
   return { fileLineRefs, verifiedFacts: allVerifiedFacts, deadEnds, openQuestions, digest };
 }