#!/usr/bin/env node
import fs from 'fs';
import os from 'os';
import path from 'path';
import { convertAgentMarkdown } from './opencode-to-antigravity/agent-converter.mjs';
import {
  buildMcpConfig,
  buildPluginManifest,
  buildPluginReadme,
  copySkills,
  writeJson,
} from './opencode-to-antigravity/bundle-writer.mjs';

function parseArgs(argv) {
  const opts = {
    mode: 'plugin',
    pluginName: 'sdlc-agents',
    out: '',
    workspace: process.cwd(),
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode' && argv[i + 1]) opts.mode = argv[++i];
    else if (a === '--name' && argv[i + 1]) opts.pluginName = argv[++i];
    else if (a === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (a === '--workspace' && argv[i + 1]) opts.workspace = path.resolve(argv[++i]);
    else if (a === '--dry-run') opts.dryRun = true;
  }
  if (!opts.out) {
    opts.out =
      opts.mode === 'workspace'
        ? path.join(opts.workspace, '.agents')
        : path.join(os.homedir(), '.gemini', 'config', 'plugins', opts.pluginName);
  }
  return opts;
}

function readOpencodeConfig(workspace) {
  const cfgPath = path.join(workspace, 'opencode.json');
  if (!fs.existsSync(cfgPath)) return {};
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

function convertAgents(workspace, outDir, opencodeCfg, dryRun) {
  const srcDir = path.join(workspace, '.opencode', 'agents');
  if (!fs.existsSync(srcDir)) throw new Error(`Missing source directory: ${srcDir}`);
  const dstDir = path.join(outDir, 'agents');
  if (!dryRun) fs.mkdirSync(dstDir, { recursive: true });
  const converted = [];
  for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.md')).sort()) {
    const agentName = file.replace(/\.md$/, '');
    const raw = fs.readFileSync(path.join(srcDir, file), 'utf8');
    const out = convertAgentMarkdown(agentName, raw, opencodeCfg?.agent?.[agentName]);
    if (!dryRun) fs.writeFileSync(path.join(dstDir, file), out, 'utf8');
    converted.push(agentName);
  }
  return converted;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const opencodeCfg = readOpencodeConfig(opts.workspace);
  const mcpConfig = buildMcpConfig(opencodeCfg);
  const mcpNames = Object.keys(mcpConfig.mcpServers);
  const agents = convertAgents(opts.workspace, opts.out, opencodeCfg, opts.dryRun);

  let skillsCount = 0;
  if (opts.mode === 'plugin') {
    const skills = copySkills(
      path.join(opts.workspace, '.opencode', 'skills'),
      path.join(opts.out, 'skills'),
      opts.dryRun,
    );
    skillsCount = skills.length;
    writeJson(path.join(opts.out, 'plugin.json'), buildPluginManifest(opts.pluginName), opts.dryRun);
    writeJson(path.join(opts.out, 'mcp_config.json'), mcpConfig, opts.dryRun);
    if (!opts.dryRun) {
      const readme = buildPluginReadme(opts.pluginName, agents, skillsCount, mcpNames);
      fs.writeFileSync(path.join(opts.out, 'README.md'), readme, 'utf8');
    }
  } else {
    writeJson(
      path.join(opts.out, 'skills.json'),
      { entries: [{ path: '.opencode/skills' }] },
      opts.dryRun,
    );
    writeJson(path.join(opts.out, 'mcp_config.json'), mcpConfig, opts.dryRun);
  }

  console.log(
    JSON.stringify(
      { mode: opts.mode, out: opts.out, dryRun: opts.dryRun, agents, skillsCount, mcpServers: mcpNames },
      null,
      2,
    ),
  );
}

main();
