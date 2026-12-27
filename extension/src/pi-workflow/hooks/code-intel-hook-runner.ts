// SA4E-454 Part B: Runtime Hook Runner for .code-intel/hooks/*.json + *.kiro.hook
// Parses Kiro hook schema, caches them, runs on events (agentStop, etc.).

import * as path from 'path';
import * as fs from 'fs';
import { debugLog } from '../../debug-logger.js';

export interface KiroHook {
  enabled: boolean;
  name: string;
  description: string;
  version: string;
  when: {
    type: 'promptSubmit' | 'agentStop' | 'fileEdited' | 'fileCreated' | 'fileDeleted' | 'preToolUse' | 'postToolUse';
    patterns?: string[];
  };
  then: {
    type: 'askAgent' | 'runCommand';
    prompt?: string;
    command?: string;
  };
}

interface HookCache {
  hooks: KiroHook[];
  workspaceRoot: string;
  fileStats: Map<string, { mtime: number; size: number }>;
}

let hookCache: HookCache | null = null;

/** Load and parse all enabled hooks from .code-intel/hooks/*.json + *.kiro.hook */
export function loadCodeIntelHooks(workspaceRoot: string): KiroHook[] {
  const hooksDir = path.join(workspaceRoot, '.code-intel', 'hooks');
  
  // Check cache validity (detects added, removed, or modified hook files).
  if (hookCache && hookCache.workspaceRoot === workspaceRoot) {
    let cacheValid = true;
    const currentFiles = fs.existsSync(hooksDir)
      ? fs.readdirSync(hooksDir).filter((f) => f.endsWith('.json') || f.endsWith('.kiro.hook'))
      : [];
    if (currentFiles.length !== hookCache.fileStats.size) {
      cacheValid = false;
    } else {
      for (const file of currentFiles) {
        const cached = hookCache.fileStats.get(file);
        if (!cached) { cacheValid = false; break; }
        const currentStat = fs.statSync(path.join(hooksDir, file));
        if (currentStat.mtimeMs !== cached.mtime || currentStat.size !== cached.size) {
          cacheValid = false; break;
        }
      }
    }
    if (cacheValid) return hookCache.hooks;
  }

  const hooks: KiroHook[] = [];
  const fileStats = new Map<string, { mtime: number; size: number }>();

  if (fs.existsSync(hooksDir)) {
    const files = fs.readdirSync(hooksDir)
      .filter(f => f.endsWith('.json') || f.endsWith('.kiro.hook'));
    
    for (const file of files) {
      try {
        const fullPath = path.join(hooksDir, file);
        const stat = fs.statSync(fullPath);
        const content = fs.readFileSync(fullPath, 'utf8');
        const parsed = JSON.parse(content);
        
        if (parsed.enabled === true && validateHook(parsed)) {
          fileStats.set(file, { mtime: stat.mtimeMs, size: stat.size });
          hooks.push(normalizeHook(parsed));
        }
      } catch (err) {
        debugLog(`[Hooks] skipped ${file}: ${(err as Error).message}`);
      }
    }
  }

  hookCache = { workspaceRoot, hooks, fileStats };

  return hooks;
}

/** Validate hook has required Kiro schema fields. */
function validateHook(hook: unknown): boolean {
  if (!hook || typeof hook !== 'object') return false;
  const h = hook as Record<string, unknown>;
  const enabledOk: boolean = typeof h.enabled === 'boolean';
  const nameOk: boolean = typeof h.name === 'string';
  const descOk: boolean = typeof h.description === 'string';
  const versionOk: boolean = typeof h.version === 'string';
  const whenObj = h.when as Record<string, unknown> | undefined;
  const whenOk: boolean = !!whenObj && typeof whenObj === 'object' && typeof whenObj.type === 'string';
  const thenObj = h.then as Record<string, unknown> | undefined;
  const thenOk: boolean = !!thenObj && typeof thenObj === 'object' && typeof thenObj.type === 'string';
  return enabledOk && nameOk && descOk && versionOk && whenOk && thenOk;
}

/** Normalize hook to ensure all fields present. */
function normalizeHook(hook: KiroHook): KiroHook {
  return {
    enabled: hook.enabled,
    name: hook.name,
    description: hook.description,
    version: hook.version,
    when: {
      type: hook.when.type,
      patterns: Array.isArray(hook.when.patterns) ? hook.when.patterns : undefined,
    },
    then: {
      type: hook.then.type,
      prompt: typeof hook.then.prompt === 'string' ? hook.then.prompt : undefined,
      command: typeof hook.then.command === 'string' ? hook.then.command : undefined,
    },
  };
}

/** Invalidate cache when workspace files change. */
export function invalidateCodeIntelHooks(workspaceRoot: string): void {
  if (hookCache && hookCache.workspaceRoot === workspaceRoot) {
    hookCache.hooks = [];
    hookCache.fileStats.clear();
  }
}

/** Context passed to hook runner from the caller. */
export interface HookRunnerContext {
  workspaceRoot: string;
  /** Callback for askAgent hooks — caller provides the LLM invocation. */
  onAskAgent?: (hook: KiroHook, prompt: string) => Promise<void>;
}

/** Run all hooks matching the event type. Fail-open: one hook error doesn't stop others. */
export async function runHooksForEvent(
  eventType: KiroHook['when']['type'],
  ctx: HookRunnerContext,
): Promise<void> {
  const hooks = loadCodeIntelHooks(ctx.workspaceRoot);
  const matching = hooks.filter(h => h.when.type === eventType);
  
  if (matching.length === 0) return;

  debugLog(`[Hooks] running ${matching.length} hook(s) for event "${eventType}"`);

  const promises = matching.map(async (hook) => {
    try {
      // Match file patterns if specified
      // Note: file events would pass the file path in a more complete implementation
      
      if (hook.then.type === 'runCommand' && hook.then.command) {
        await runCommandWithTimeout(hook.then.command, ctx.workspaceRoot, 5000);
        debugLog(`[Hooks] ${hook.name}: command executed`);
      } else if (hook.then.type === 'askAgent' && hook.then.prompt) {
        if (ctx.onAskAgent) {
          await ctx.onAskAgent(hook, hook.then.prompt);
          debugLog(`[Hooks] ${hook.name}: askAgent dispatched`);
        } else {
          debugLog(`[Hooks] [dry-run] askAgent skipped (no background runner wired): ${hook.name}`);
        }
      }
    } catch (err) {
      debugLog(`[Hooks] ${hook.name} failed: ${(err as Error).message} (fail-open)`);
    }
  });

  await Promise.allSettled(promises);
}

function runCommandWithTimeout(command: string, cwd: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { spawn } = require('child_process');
    const [cmd, ...args] = command.split(' ');
    const proc = spawn(cmd, args, { cwd, shell: true, timeout: timeoutMs });
    
    let output = '';
    proc.stdout.on('data', (d: Buffer) => { output += d.toString(); });
    proc.stderr.on('data', (d: Buffer) => { output += d.toString(); });
    
    proc.on('close', (code: number | null) => {
      if (code === 0) resolve();
      else reject(new Error(`command exited with ${code}: ${output.slice(0, 200)}`));
    });
    
    proc.on('error', reject);
  });
}
