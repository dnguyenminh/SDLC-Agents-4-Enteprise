/**
 * SA4E-459 Wave D — captures REAL screenshots of a running backend admin screen (ug-evidence.md).
 * Run it ONLY against an isolated instance (temp data dir): the hybrid step toggles the flag on and back off.
 * Usage: node capture-screens.mjs <baseUrl> <outDir>   (password from ADMIN_PW env, never printed)
 */
import { chromium } from '../../../node_modules/playwright/index.mjs';
import * as path from 'path';

const [base, outDir] = process.argv.slice(2);
const PW = process.env.ADMIN_PW;
/** Row screenshots on the kbRag tab: [file, key of the first row to show]. */
const ROWS = [
  ['screenshot-config-kbrag-hybrid.png', 'hybridSearchEnabled'],
  ['screenshot-config-kbrag-reranker.png', 'rerankerEnabled'],
  ['screenshot-config-kbrag-crag.png', 'cragEnabled'],
  ['screenshot-config-kbrag-docgraph.png', 'docGraphEnabled'],
  ['screenshot-config-kbrag-selfrag.png', 'selfRagEnabled'],
  ['screenshot-config-kbrag-selflearning.png', 'selfLearningEnabled'],
  ['screenshot-config-kbrag-multimodal.png', 'multimodalMaxBytes'],
  ['screenshot-config-kbrag-webingest.png', 'webIngestEnabled'],
];

async function login(page) {
  await page.goto(`${base}/admin`);
  await page.waitForSelector('.login-box', { timeout: 15000 });
  await page.fill('input[placeholder="Username"]', 'admin');
  await page.fill('input[placeholder="Password"]', PW);
  await page.click('button:has-text("Login")');
  await page.waitForSelector('.nav-item', { timeout: 15000 });
}

async function openTab(page, nav, tab) {
  await page.locator(`.nav-item:has-text("${nav}")`).first().click();
  await page.waitForTimeout(1200);
  if (tab) { await page.locator(`button:text-is("${tab}")`).first().click(); await page.waitForTimeout(800); }
}

async function shootRow(page, file, key) {
  const row = page.locator(`tr:has(strong:text-is("${key}"))`).first();
  await row.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, file) });
  console.log(`saved ${file}`);
}

/** Toggle hybridSearchEnabled on (capture the toast), then back off. */
async function shootToggle(page) {
  const box = page.locator('[data-testid="kbrag-hybridSearchEnabled"] input[type="checkbox"]').first();
  await box.click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(outDir, 'screenshot-config-kbrag-hybrid-on.png') });
  console.log('saved screenshot-config-kbrag-hybrid-on.png');
  await page.locator('[data-testid="kbrag-hybridSearchEnabled"] input[type="checkbox"]').first().click();
  await page.waitForTimeout(1500);
}

const browser = await chromium.launch({ channel: 'msedge' }); // installed Edge; this playwright copy has no bundled Chromium
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await login(page);
  await openTab(page, 'Configuration', 'kbRag');
  for (const [file, key] of ROWS) await shootRow(page, file, key);
  await shootRow(page, 'screenshot-config-kbrag-hybrid.png', 'hybridSearchEnabled');
  await shootToggle(page);
  await openTab(page, 'Configuration', 'kbRagStatus');
  await page.screenshot({ path: path.join(outDir, 'screenshot-config-kbrag-status.png') });
  await openTab(page, 'KB Quality', null);
  await page.screenshot({ path: path.join(outDir, 'screenshot-kb-quality-selflearning.png'), fullPage: true });
  console.log('saved status + quality');
} finally {
  await browser.close();
}
