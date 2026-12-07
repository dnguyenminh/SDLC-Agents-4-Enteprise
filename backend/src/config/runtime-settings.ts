import * as fs from 'fs';
import * as path from 'path';
import pino from 'pino';
import { getWorkspacePath } from './index.js';

const logger = pino({ name: 'runtime-settings' });

export interface RuntimeSettings {
  mcpUrl: string;
  host: string;
  port: number;
  pid: number;
  version: string;
  workspace: string;
  startedAt: string;
}

export interface RuntimeSettingsInput {
  port: number;
  host: string;
  version: string;
}

export function getRuntimeSettingsPath(workspace?: string): string {
  const ws = workspace ?? getWorkspacePath();
  const dataDir = process.env['CODE_INTEL_DATA_DIR'] || '.code-intel';
  const dir = path.isAbsolute(dataDir) ? dataDir : path.join(ws, dataDir);
  return path.join(dir, 'settings.json');
}

export function readRuntimeSettings(workspace?: string): RuntimeSettings | null {
  try {
    const settingsPath = getRuntimeSettingsPath(workspace);
    if (!fs.existsSync(settingsPath)) return null;
    return JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as RuntimeSettings;
  } catch (err) {
    logger.warn({ err }, 'Failed to read runtime settings');
    return null;
  }
}

export function writeRuntimeSettings(input: RuntimeSettingsInput): void {
  try {
    const host = normalizeHost(input.host);
    const settings: RuntimeSettings = {
      mcpUrl: `http://${host}:${input.port}/mcp`,
      host,
      port: input.port,
      pid: process.pid,
      version: input.version,
      workspace: getWorkspacePath(),
      startedAt: new Date().toISOString(),
    };
    const settingsPath = getRuntimeSettingsPath();
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
    logger.info({ settingsPath, mcpUrl: settings.mcpUrl }, 'Runtime settings written');
  } catch (err) {
    logger.warn({ err }, 'Failed to write runtime settings (non-fatal)');
  }
}

export function clearRuntimeSettings(): void {
  try {
    const settingsPath = getRuntimeSettingsPath();
    if (fs.existsSync(settingsPath)) {
      fs.unlinkSync(settingsPath);
      logger.info({ settingsPath }, 'Runtime settings cleared on shutdown');
    }
  } catch (err) {
    logger.warn({ err }, 'Failed to clear runtime settings (non-fatal)');
  }
}

function normalizeHost(host: string): string {
  return host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
}
