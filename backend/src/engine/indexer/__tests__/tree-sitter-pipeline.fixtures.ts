/**
 * Shared fixtures for the KSA-145 tree-sitter pipeline integration test.
 * Extracted from tree-sitter-pipeline.test.ts to keep each file under the CI
 * line-count gate (<=200 lines). No logic changed — fixtures relocated.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { AppConfig } from '../../config.js';

const SERVICE_TS = [
  'export class UserService {',
  '  private db: Database;',
  '',
  '  constructor(db: Database) {',
  '    this.db = db;',
  '  }',
  '',
  '  async getUser(id: string): Promise<User> {',
  '    return this.db.findById(id);',
  '  }',
  '',
  '  async createUser(data: CreateUserDto): Promise<User> {',
  '    const user = new User(data);',
  '    return this.db.save(user);',
  '  }',
  '}',
  '',
  'export interface User {',
  '  id: string;',
  '  name: string;',
  '  email: string;',
  '}',
  '',
  'export function validateEmail(email: string): boolean {',
  '  return email.includes("@");',
  '}',
].join('\n');

const UTILS_PY = [
  'class DataProcessor:',
  '    def __init__(self, config):',
  '        self.config = config',
  '',
  '    def process(self, data):',
  '        return self._transform(data)',
  '',
  'def helper_function(x, y):',
  '    return x + y',
].join('\n');

export interface WorkspaceFixture {
  /** Root of the throw-away workspace. */
  tmpDir: string;
  /** Directory holding the generated source files. */
  srcDir: string;
}

/** Create a temp workspace containing one TypeScript and one Python source file. */
export function createWorkspaceFixture(): WorkspaceFixture {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksa145-test-'));
  const srcDir = path.join(tmpDir, 'src', 'example');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'service.ts'), SERVICE_TS);
  fs.writeFileSync(path.join(srcDir, 'utils.py'), UTILS_PY);
  return { tmpDir, srcDir };
}

/** Config fields that do not depend on the throw-away workspace path. */
const BASE_CONFIG = {
  port: 0,
  host: '127.0.0.1',
  onnxModelPath: '',
  logLevel: 'info' as const,
  projectId: 'test',
  viewerPort: 0,
  watchEnabled: false,
  watchDebounceMs: 500,
  ollamaUrl: null,
  ollamaModel: 'nomic-embed-text',
  excludePatterns: ['node_modules', '.git', '.code-intel'],
  includeExtensions: ['.ts', '.tsx', '.js', '.py', '.kt', '.java', '.go', '.rs'],
  maxFileSize: 512_000,
};

/** Build the AppConfig the indexing engine runs with inside the temp workspace. */
export function buildTestConfig(tmpDir: string, dbPath: string): AppConfig {
  return {
    ...BASE_CONFIG,
    dataDir: tmpDir,
    sqliteDbPath: dbPath,
    orchestrationConfigPath: path.join(tmpDir, '.code-intel', 'orchestration.json'),
    workspace: tmpDir,
    indexTempDir: path.join(tmpDir, 'CodeIntel'),
    dbPath,
    configPath: path.join(tmpDir, '.code-intel', 'config.json'),
  };
}
