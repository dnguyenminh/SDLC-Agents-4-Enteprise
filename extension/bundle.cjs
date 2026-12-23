"use strict";

// shim.ts
globalThis.__suites__ = globalThis.__suites__ || [];
var __currentSuite__;
function describe(name, fn) {
  const suite = { name, tests: [] };
  __currentSuite__ = suite;
  globalThis.__suites__.push(suite);
  fn(suite);
}
function it(name, fn) {
  const current = __currentSuite__;
  if (current) {
    current.tests.push({ name, fn });
    return;
  }
  globalThis.__suites__.push({ name, fn });
}
function expect(value) {
  const toBe = (expected) => {
    if (Object.is(value, expected)) return { pass: true };
    return { pass: false, message: `expected ${JSON.stringify(value)} to be ${JSON.stringify(expected)}` };
  };
  const toBeNull = () => {
    if (value === null) return { pass: true };
    return { pass: false, message: `expected ${JSON.stringify(value)} to be null` };
  };
  const toContain = (sub) => {
    if (typeof value === "string" && value.includes(sub)) return { pass: true };
    return { pass: false, message: `expected ${JSON.stringify(value)} to contain ${JSON.stringify(sub)}` };
  };
  const toBeTruthy = () => {
    if (Boolean(value)) return { pass: true };
    return { pass: false, message: `expected ${JSON.stringify(value)} to be truthy` };
  };
  const toBeFalsy = () => {
    if (!Boolean(value)) return { pass: true };
    return { pass: false, message: `expected ${JSON.stringify(value)} to be falsy` };
  };
  return {
    toBe,
    toBeNull,
    toContain,
    toBeTruthy,
    toBeFalsy,
    toString: () => `Expected ${JSON.stringify(value)}`
  };
}

// src/chat/engine/ps-command-patterns.ts
var ENCODED_FLAG_RE = /-(?:encodedcommand|enc|ec|e)\b\s+(\S+)/i;
var BASE64_TOKEN_RE = /^[a-z0-9+/]+={0,2}$/i;
function decodeBase64Payload(b64) {
  try {
    const buf = Buffer.from(b64, "base64");
    const utf16 = buf.toString("utf16le");
    if (utf16 && !utf16.includes("\uFFFD")) return utf16;
    const utf8 = buf.toString("utf8");
    if (utf8 && !utf8.includes("\uFFFD")) return utf8;
    return null;
  } catch {
    return null;
  }
}
function stripEscapes(cmd) {
  return cmd.replace(/[`^]/g, "");
}
function resolveTrivialConcat(cmd) {
  return cmd.replace(/'([^']*)'\s*\+\s*'([^']*)'/g, (_m, a, b) => `'${a}${b}'`);
}
function collapse(cmd) {
  return cmd.replace(/\s+/g, " ").trim();
}
var DYNAMIC_EVAL_RE = /\b(?:iex|invoke-expression)\b/i;
var DYNAMIC_VAR_RE = /(?:iex|invoke-expression)\s+\$|\$\w+\s*\|\s*(?:iex|invoke-expression)/i;
function normalizePsCommand(raw) {
  const input = String(raw ?? "");
  let working = input;
  let decoded = true;
  for (let i = 0; i < 3; i++) {
    const m = ENCODED_FLAG_RE.exec(working);
    if (!m) break;
    const token = m[1];
    const plain = BASE64_TOKEN_RE.test(token) ? decodeBase64Payload(token) : null;
    if (plain === null) {
      decoded = false;
      break;
    }
    working = working.replace(m[0], ` ${plain} `);
  }
  working = resolveTrivialConcat(stripEscapes(working));
  const text = collapse(working).toLowerCase();
  if (DYNAMIC_VAR_RE.test(text) || DYNAMIC_EVAL_RE.test(text) && /\$\w+/.test(text)) {
    decoded = false;
  }
  return { text, decoded };
}
var DESTRUCTIVE_PS_PATTERNS = [
  // --- File/dir delete ---
  /\bremove-item\b/i,
  /\brm\b/i,
  /\bdel\b/i,
  /\berase\b/i,
  /\brd\b/i,
  /\brmdir\b/i,
  /\bremove-itemproperty\b/i,
  /\bclear-content\b/i,
  /\bclear-item\b/i,
  // --- File overwrite ---
  /\bset-content\b/i,
  /\bout-file\b/i,
  /\bnew-item\b.*-force\b/i,
  />>?/,
  /\bcopy-item\b.*-force\b/i,
  /\bmove-item\b/i,
  /\brename-item\b/i,
  // --- Process / service ---
  /\bstop-process\b/i,
  /\bkill\b/i,
  /\btaskkill\b/i,
  /\bstop-service\b/i,
  /\bset-service\b/i,
  /\brestart-service\b/i,
  /\brestart-computer\b/i,
  /\bshutdown\b/i,
  // --- Format / disk ---
  /\bformat-volume\b/i,
  /\bformat-\w+\b/i,
  /\bclear-disk\b/i,
  /\binitialize-disk\b/i,
  /\bdiskpart\b/i,
  // --- Docker / container data destruction (SA4E-335, closes SEC-06 parity) ---
  /\bdocker\s+volume\s+(rm|prune)\b/i,
  /\bdocker\s+compose\b.*\sdown\b.*\s(-v|--volumes)\b/i,
  /\bdocker\s+system\s+prune\b/i,
  // --- Policy / security ---
  /\bset-executionpolicy\b/i,
  /\bset-itemproperty\b/i,
  /\breg\s+delete\b/i,
  /\breg\s+add\b/i,
  /\bset-acl\b/i,
  // --- Accounts ---
  /\bnet\s+user\b/i,
  /\bnet\s+localgroup\b/i,
  /\bnew-localuser\b/i,
  /\bremove-localuser\b/i,
  /\badd-localgroupmember\b/i,
  // --- Scheduled tasks / persistence ---
  /\bschtasks\b/i,
  /\bregister-scheduledtask\b/i,
  /\bnew-service\b/i,
  // --- Code execution / obfuscation (MUST pend) ---
  /\binvoke-expression\b/i,
  /\biex\b/i,
  /-encodedcommand\b/i,
  /-enc\b/i,
  /-e\b/i,
  /&\s*[('"]/,
  /\bstart-process\b/i,
  /\bcmd\b/i,
  /\binvoke-command\b/i,
  // --- Download (RCE path) ---
  /\binvoke-webrequest\b/i,
  /\biwr\b/i,
  /\binvoke-restmethod\b/i,
  /\birm\b/i,
  /\bcurl\b/i,
  /\bwget\b/i,
  /\bstart-bitstransfer\b/i,
  /\bcertutil\b.*-urlcache\b/i,
  // --- Git destructive ---
  /\bgit\s+push\b/i,
  /\bgit\s+commit\b/i,
  /\bgit\s+reset\b.*--hard\b/i,
  /\bgit\s+clean\b/i,
  /\bgit\s+checkout\b/i
];
var READONLY_PS_PATTERNS = [
  /^get-childitem\b/i,
  /^get-content\b/i,
  /^test-path\b/i,
  /^get-item\b/i,
  /^get-itemproperty\b/i,
  /^get-location\b/i,
  /^get-process\b/i,
  /^get-service\b/i,
  /^select-string\b/i,
  /^measure-object\b/i,
  /^resolve-path\b/i,
  /^get-date\b/i,
  /^ls\b/i,
  /^cat\b/i,
  /^dir\b/i,
  /^pwd\b/i,
  /^gci\b/i,
  /^gc\b/i,
  /^type\b/i,
  /^where\b/i
];
var COMPOUND_SPLIT_RE = /\s*(?:;|\|\||&&|&)\s*/;
function isReadonlyPsCommand(normalizedText) {
  if (!normalizedText) return false;
  const segments = normalizedText.split(COMPOUND_SPLIT_RE).map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) return false;
  return segments.every((seg) => READONLY_PS_PATTERNS.some((p) => p.test(seg)));
}
function matchedDestructiveCategory(normalizedText) {
  for (const p of DESTRUCTIVE_PS_PATTERNS) {
    if (p.test(normalizedText)) {
      const token = p.source.replace(/\\b|\\s\+|\.\*|[\\^$()]/g, "").replace(/[^a-z0-9-]+/gi, "_");
      return `DESTRUCTIVE_${token.replace(/^_+|_+$/g, "").toUpperCase()}`;
    }
  }
  return null;
}

// src/chat/engine/__tests__/ps-command-patterns.test.ts
describe("normalizePsCommand (TDD \xA77.3.1)", () => {
  it("lower-cases and collapses whitespace", () => {
    const r = normalizePsCommand("  Get-ChildItem    .  ");
    expect(r.text).toBe("get-childitem .");
    expect(r.decoded).toBe(true);
  });
  it("strips backtick / caret escapes so remove-item is revealed", () => {
    expect(normalizePsCommand("Remo`ve-Item .").text).toContain("remove-item");
    expect(normalizePsCommand("Remo^ve-Item .").text).toContain("remove-item");
  });
  it("resolves trivial string concat", () => {
    expect(normalizePsCommand("& ('Remov'+'e-Item') .").text).toContain("remove-item");
  });
  it("decodes -EncodedCommand base64 payload", () => {
    const b64 = Buffer.from("Remove-Item -Recurse .", "utf16le").toString("base64");
    const r = normalizePsCommand(`powershell -EncodedCommand ${b64}`);
    expect(r.decoded).toBe(true);
    expect(r.text).toContain("remove-item");
  });
  it("flags undecodable encoded payload as decoded=false", () => {
    const r = normalizePsCommand("powershell -EncodedCommand @@@not-base64@@@");
    expect(r.decoded).toBe(false);
  });
  it("flags dynamic eval ($var) as decoded=false", () => {
    expect(normalizePsCommand("iex $runtimeString").decoded).toBe(false);
    expect(normalizePsCommand("Invoke-Expression $cmd").decoded).toBe(false);
  });
});
describe("isReadonlyPsCommand", () => {
  it("accepts anchored safe cmdlets", () => {
    expect(isReadonlyPsCommand("get-childitem .")).toBe(true);
    expect(isReadonlyPsCommand("get-content a.txt")).toBe(true);
  });
  it("rejects compound statements with a destructive tail", () => {
    expect(isReadonlyPsCommand("get-content a.txt; remove-item .")).toBe(false);
  });
  it("rejects empty + non-allowlisted commands", () => {
    expect(isReadonlyPsCommand("")).toBe(false);
    expect(isReadonlyPsCommand("get-random")).toBe(false);
  });
});
describe("matchedDestructiveCategory", () => {
  it("returns a category id for destructive commands", () => {
    expect(matchedDestructiveCategory("remove-item -recurse .")).toContain("DESTRUCTIVE_");
    expect(matchedDestructiveCategory("stop-process -name node")).toContain("DESTRUCTIVE_");
  });
  it("returns null for safe commands", () => {
    expect(matchedDestructiveCategory("get-childitem .")).toBeNull();
  });
});
