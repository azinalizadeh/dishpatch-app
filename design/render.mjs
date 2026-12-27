import { chromium } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Render every image referenced by the design specification.
const spec = readFileSync(new URL('../03-design.md', import.meta.url), 'utf8');
const names = [...new Set([...spec.matchAll(/design\/screens\/([\w-]+)\.png/g)].map(match => match[1]))];
mkdirSync(new URL('./screens/', import.meta.url), { recursive: true });
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const page = await browser.newPage();
  for (const name of names) {
    const mobile = name.includes('-mobile');
    const dark = name.includes('-dark');
    const [screen, ...state] = name.replace(/-(mobile|dark)/g, '').split('-');
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    const url = new URL('./mockup.html', import.meta.url);
    url.search = '?shot=1';
    url.hash = [screen, ...state].join('/');
    await page.goto(url.href);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: fileURLToPath(new URL(`./screens/${name}.png`, import.meta.url)), fullPage: true });
  }
  console.log(`Rendered ${names.length} design screens.`);
} finally {
  await browser.close();
}
