/**
 * Pure helpers for IdeSessionManager CDP launch and frame-targeted evaluation
 * (DEFECT-CDP-01: strip ELECTRON_RUN_AS_NODE, support workspacePath & frameUrlPattern).
 */
import { IdeLaunchError } from "./ide-launch-helpers";

const CONTROL_CHAR_REGEX = /[\0\x00-\x1f\x7f]/;

/** Clone environment and strip ELECTRON_RUN_AS_NODE so child IDE runs as GUI, not Node. */
export function buildCleanSpawnEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const spawnEnv: NodeJS.ProcessEnv = { ...baseEnv };
  delete spawnEnv.ELECTRON_RUN_AS_NODE;
  return spawnEnv;
}

/** Build spawn arguments for launching a VSCode-like IDE with CDP debugging. */
export function buildLaunchArgs(
  debuggingPortArg: number,
  profileDir: string,
  workspacePath?: string,
): string[] {
  const args = [
    `--remote-debugging-port=${debuggingPortArg}`,
    "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--disable-gpu",
  ];
  if (typeof workspacePath === "string" && workspacePath.trim()) {
    const cleaned = workspacePath.trim();
    if (CONTROL_CHAR_REGEX.test(cleaned)) {
      throw new IdeLaunchError("workspacePath contains null byte or control characters");
    }
    args.push(cleaned);
  }
  return args;
}

/** Match a frame URL against a substring or regular expression pattern. */
export function matchFrameUrl(url: string, pattern: string): boolean {
  if (url.includes(pattern)) return true;
  try {
    return new RegExp(pattern).test(url);
  } catch {
    return false;
  }
}

function collectAllFrames(page: { frames?: () => any[] }): any[] {
  const rootFrames = typeof page.frames === "function" ? page.frames() : [];
  const seen = new Set<any>();
  const all: any[] = [];
  const visit = (frame: any): void => {
    if (!frame || seen.has(frame)) return;
    seen.add(frame);
    all.push(frame);
    if (typeof frame.childFrames === "function") {
      for (const child of frame.childFrames()) visit(child);
    }
  };
  for (const frame of rootFrames) visit(frame);
  return all;
}

/** Locate the first frame in page.frames() (including nested iframes) matching frameUrlPattern. */
export function findMatchingFrame(page: { frames?: () => any[] }, frameUrlPattern: string): any {
  const frames = collectAllFrames(page);
  const match = frames.find(
    (f) => typeof f.url === "function" && matchFrameUrl(String(f.url()), frameUrlPattern),
  );
  if (!match) {
    const urls = frames.map((f) => (typeof f.url === "function" ? String(f.url()) : "<unknown>")).join(", ");
    throw new IdeLaunchError(
      `No frame matched frameUrlPattern "${frameUrlPattern}". Available frames: [${urls}]`,
    );
  }
  return match;
}
