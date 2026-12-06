import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const out = new URL('../playtest-output/', import.meta.url).pathname;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/repl/tools/bin/chromium') ? '/repl/tools/bin/chromium' : undefined),
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const failures = [];
const evidence = [];
const errors = [];
const menuViewports = [
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 844, height: 390 },
];
async function shot(page, name) {
  await page.screenshot({ path: `${out}${name}.png` });
  evidence.push(name);
}
async function assertMenuFits(page, viewport, surfaceSelector, panelSelector = surfaceSelector) {
  await page.setViewportSize(viewport);
  await page.locator(surfaceSelector).evaluate(surface => {
    for (const animation of surface.getAnimations({ subtree: true })) {
      try { animation.finish(); } catch { /* Ignore animations that cannot be finished. */ }
    }
  });
  const fit = await page.locator(surfaceSelector).evaluate((surface, panelSelector) => {
    const panel = surface.querySelector(panelSelector) ?? surface;
    const controls = [...surface.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled])')]
      .filter(el => el.getClientRects().length > 0);
    return {
      height: window.innerHeight,
      pageHeight: document.documentElement.scrollHeight,
      surfaceHeight: surface.clientHeight,
      surfaceScroll: surface.scrollHeight,
      panelHeight: panel.clientHeight,
      panelScroll: panel.scrollHeight,
      controlsInView: controls.every(el => {
        const r = el.getBoundingClientRect();
        return r.top >= -1 && r.bottom <= window.innerHeight + 1;
      }),
    };
  }, panelSelector);
  console.log('FIT', surfaceSelector, `${viewport.width}x${viewport.height}`, JSON.stringify(fit));
  expect(fit.pageHeight).toBeLessThanOrEqual(fit.height);
  expect(fit.surfaceScroll).toBeLessThanOrEqual(fit.surfaceHeight + 2);
  expect(fit.panelScroll).toBeLessThanOrEqual(fit.panelHeight + 2);
  expect(fit.controlsInView).toBe(true);
  return fit;
}
async function assertMenuFitsAll(page, surface, panel = surface) {
  const originalViewport = page.viewportSize();
  const canvas = page.locator('canvas');
  await canvas.evaluate(el => {
    const host = el.parentElement;
    if (host) {
      host.dataset.playtestDisplay = host.style.display;
      host.style.display = 'none';
    }
  });
  try {
    for (const viewport of menuViewports) await assertMenuFits(page, viewport, surface, panel);
  } finally {
    await canvas.evaluate(el => {
      const host = el.parentElement;
      if (!host) return;
      if (host.dataset.playtestDisplay) host.style.display = host.dataset.playtestDisplay;
      else host.style.removeProperty('display');
      delete host.dataset.playtestDisplay;
    });
    if (originalViewport) await page.setViewportSize(originalViewport);
  }
}
async function focusByTab(page, target, limit = 20) {
  for (let i = 0; i < limit; i++) {
    if (await target.evaluate(el => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Não foi possível chegar ao controle pelo teclado: ${await target.getAttribute('data-testid').catch(() => 'controle')}`);
}
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); }
  catch (e) {
    failures.push({ name, error: String(e) });
    console.error(`FAIL ${name}: ${e}`);
    if (process.argv.includes('--menus-only') || process.argv.includes('--layout-only')) process.exit(1);
  }
}
const context = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const watchPage = observed => {
  observed.on('pageerror', e => errors.push(`Erro da página: ${String(e)}`));
  observed.on('console', message => {
    if (message.type() === 'error') errors.push(`Console: ${message.text()}`);
  });
};
watchPage(page);
const diagnostics = p => p.evaluate(async () => (await import('/src/game/audio.ts')).audio.diagnostics());
if (!process.argv.includes('--mobile-only')) {
  const keyboardContext = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const keyboardPage = await keyboardContext.newPage();
  watchPage(keyboardPage);
  await check('Fresh load starts a race with keyboard only', async () => {
    await keyboardPage.goto(process.env.PLAYTEST_URL || 'http://localhost:80/', { waitUntil: 'networkidle' });
    const play = keyboardPage.getByTestId('button-play');
    await expect(play).toBeFocused();
    const focusStyle = await play.evaluate(el => ({
      outlineWidth: Number.parseFloat(getComputedStyle(el).outlineWidth),
      outlineColor: getComputedStyle(el).outlineColor,
    }));
    expect(focusStyle.outlineWidth).toBeGreaterThanOrEqual(3);
    expect(focusStyle.outlineColor).toContain('113');

    await keyboardPage.keyboard.press('ArrowDown');
    await expect(keyboardPage.getByTestId('button-instructions')).toBeFocused();
    await keyboardPage.keyboard.press('ArrowDown');
    const difficulty = keyboardPage.getByTestId('select-difficulty');
    await expect(difficulty).toBeFocused();
    await keyboardPage.keyboard.press('ArrowRight');
    await expect(difficulty).toHaveValue('berserk');
    await keyboardPage.keyboard.press('ArrowDown');
    const motor = keyboardPage.getByTestId('select-motor');
    await expect(motor).toBeFocused();
    await keyboardPage.keyboard.press('ArrowRight');
    await expect(motor).toHaveValue('turbo');
    await keyboardPage.keyboard.press('ArrowUp');
    await expect(difficulty).toBeFocused();
    await keyboardPage.keyboard.press('ArrowUp');
    await expect(keyboardPage.getByTestId('button-instructions')).toBeFocused();
    await keyboardPage.keyboard.press('ArrowUp');
    await expect(play).toBeFocused();

    await keyboardPage.keyboard.press('Enter');
    await expect(keyboardPage.getByTestId('button-race')).toBeFocused();
    await expect(keyboardPage.getByTestId('button-back')).not.toBeFocused();
    await keyboardPage.keyboard.press('ArrowRight');
    await expect(keyboardPage.getByTestId('text-character-name')).toHaveText('Zumbi');
    await expect(keyboardPage.getByTestId('button-race')).toBeFocused();
    await keyboardPage.keyboard.press('Space');
    await expect(keyboardPage.getByTestId('race-hud')).toBeVisible();
    await expect(keyboardPage.getByTestId('text-countdown')).toBeVisible();
    await expect(keyboardPage.getByTestId('race-hud')).toHaveAttribute('data-item', '');
    await expect(keyboardPage.getByTestId('race-hud')).toHaveAttribute('data-drift-direction', '0');
    await expect(keyboardPage.getByTestId('text-speed')).toHaveText('0');

    await keyboardPage.reload({ waitUntil: 'networkidle' });
    await expect(play).toBeFocused();
    await keyboardPage.keyboard.press('Enter');
    await expect(keyboardPage.getByTestId('button-race')).toBeFocused();
    await keyboardPage.keyboard.press('Shift+Tab');
    await keyboardPage.keyboard.press('Shift+Tab');
    await keyboardPage.keyboard.press('Shift+Tab');
    await expect(keyboardPage.getByTestId('button-character-5')).toBeFocused();
    await keyboardPage.keyboard.press('Enter');
    await expect(keyboardPage.getByTestId('race-hud')).toBeVisible();
    await expect(keyboardPage.getByTestId('text-countdown')).toBeVisible();
    expect(errors).toEqual([]);
  });
  await keyboardContext.close();
  if (process.argv.includes('--keyboard-start-only')) {
    await context.close();
    await writeFile(`${out}report-keyboard-start.json`, JSON.stringify({ failures, errors, evidence }, null, 2));
    await browser.close();
    process.exit(failures.length || errors.length ? 1 : 0);
  }
}
if (!process.argv.includes('--mobile-only')) {
await page.goto(process.env.PLAYTEST_URL || 'http://localhost:80/', { waitUntil: 'networkidle' });
// The 3D attract loop is irrelevant to menu geometry checks. Keep its canvas
// hidden until the first race to avoid headless SwiftShader stalls.
await page.locator('canvas').evaluate(el => { if (el.parentElement) el.parentElement.style.display = 'none'; });
await check('Title fits all requested desktop and landscape viewports with keyboard focus', async () => {
  await expect(page.getByTestId('button-play')).toBeFocused();
  expect((await diagnostics(page)).started).toBe(false);
  await assertMenuFitsAll(page, '[data-menu-surface="title"]');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('button-instructions')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('button-close-help')).toBeVisible();
  await assertMenuFitsAll(page, '[data-menu-surface="help"]', '.help-panel');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('button-close-help')).toHaveCount(0);
  await expect(page.getByTestId('button-play')).toBeFocused();
});
if (process.argv.includes('--layout-only')) {
  await page.keyboard.press('Space');
  await assertMenuFitsAll(page, '[data-menu-surface="select"]', '.select-panel');
  await context.close();
  await browser.close();
  process.exit(failures.length || errors.length ? 1 : 0);
}
await check('Autoplay protection, audible original music, separate sliders and persistence', async () => {
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const difficulty = page.getByTestId('select-difficulty');
  await expect(difficulty).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(difficulty).toHaveValue('berserk');
  await page.keyboard.press('ArrowDown');
  const motor = page.getByTestId('select-motor');
  await expect(motor).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(motor).toHaveValue('turbo');
  await page.keyboard.press('ArrowDown');
  const mute = page.getByTestId('audio-mute');
  await expect(mute).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await diagnostics(page)).settings.muted).toBe(true);
  await page.keyboard.press('Enter');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('ArrowDown');
  const music = page.getByTestId('volume-music'), effects = page.getByTestId('volume-effects');
  await expect(music).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(effects).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(music).toHaveValue('56');
  await expect(effects).toHaveValue('81');
  await expect.poll(async () => (await diagnostics(page)).musicNotes, { timeout: 10000 }).toBeGreaterThan(2);
  const playing = await diagnostics(page);
  expect(playing.scene).toBe('menu');
  expect(playing.state).toBe('running');
  expect(playing.musicNotes).toBeGreaterThan(2);
  const saved = await page.evaluate(() => ({
    difficulty: localStorage.getItem('hk-difficulty'),
    motor: localStorage.getItem('hk-motor-class'),
    audio: JSON.parse(localStorage.getItem('hk-audio') || '{}'),
  }));
  expect(saved).toEqual({ difficulty: 'berserk', motor: 'turbo', audio: expect.objectContaining({ muted: false, music: 0.56, effects: 0.81 }) });
  await page.keyboard.press('ArrowUp');
  await expect(music).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(mute).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(motor).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(motor).toHaveValue('normal');
  await page.keyboard.press('ArrowUp');
  await expect(difficulty).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(difficulty).toHaveValue('normal');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('button-instructions')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('button-play')).toBeFocused();
});
await check('Title and all six character selections', async () => {
  await expect(page.getByTestId('button-play')).toBeVisible();
  await expect(page).toHaveTitle('Haunted Kart');
  await page.keyboard.press('Space');
  await assertMenuFitsAll(page, '[data-menu-surface="select"]', '.select-panel');
  await expect(page.getByTestId('button-race')).toBeFocused();
  await expect(page.getByTestId('button-back')).not.toBeFocused();
  for (const name of ['Zumbi', 'Múmia', 'Frankenstein', 'Vampiro', 'Lobisomem', 'Fantasma']) {
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('text-character-name')).toHaveText(name);
    await expect(page.getByText('Velocidade', { exact: true })).toBeVisible();
    await expect(page.getByText('Aceleração', { exact: true })).toBeVisible();
    await expect(page.getByText('Dirigibilidade', { exact: true })).toBeVisible();
  }
  await expect(page.getByTestId('button-race')).toBeFocused();
  expect((await diagnostics(page)).signatures.every(n => n >= 1)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('button-play')).toBeVisible();
  await expect(page.getByTestId('button-play')).toBeFocused();
});
await check('Keyboard settings keep Berserk and motor choices separate', async () => {
  await page.keyboard.press('Space');
  const motor = page.getByTestId('select-motor');
  const difficulty = page.getByTestId('select-difficulty');
  await page.keyboard.press('ArrowUp');
  await expect(motor).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(motor).toHaveValue('turbo');
  await page.keyboard.press('ArrowUp');
  await expect(difficulty).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(difficulty).toHaveValue('berserk');
  const savedOptions = await page.evaluate(() => ({
    difficulty: localStorage.getItem('hk-difficulty'),
    motor: localStorage.getItem('hk-motor-class'),
  }));
  expect(savedOptions).toEqual({ difficulty: 'berserk', motor: 'turbo' });
  await page.keyboard.press('ArrowDown');
  await expect(motor).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(motor).toHaveValue('normal');
  await page.keyboard.press('ArrowUp');
  await expect(difficulty).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(difficulty).toHaveValue('normal');
  await page.keyboard.press('ArrowDown');
  await expect(motor).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('button-race')).toBeFocused();
});
if (process.argv.includes('--menus-only')) {
  await context.close();
  await browser.close();
  process.exit(failures.length || errors.length ? 1 : 0);
}
await check('Complete keyboard race and six-row results', async () => {
  // Control random item selection, not kart progress or race time. Every item
  // must still be collected from a real box and activated with a real Space key.
  await page.evaluate(() => { window.__originalRandom = Math.random; Math.random = () => 0.02; });
  await page.locator('canvas').evaluate(el => { if (el.parentElement) el.parentElement.style.removeProperty('display'); });
  await focusByTab(page, page.getByTestId('button-race'));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('race-hud')).toBeVisible();
  await expect(page.getByTestId('text-lap')).toHaveText('1/3');
  await page.waitForFunction(() => {
    const cd = Number(document.querySelector('[data-testid="race-hud"]')?.getAttribute('data-countdown') ?? 3);
    return cd <= 1.05 && cd >= 0.3;
  }, undefined, { timeout: 20000 });
  await page.keyboard.down('ArrowUp');
  await expect.poll(async () => (await diagnostics(page)).eventCounts.launch ?? 0, { timeout: 15000 }).toBeGreaterThan(0);
  console.log('PASS Rocket start with Arrow Up');
  await expect.poll(async () => Number(await page.getByTestId('text-speed').innerText()), { timeout: 45000 }).toBeGreaterThan(30);
  await expect.poll(async () => (await diagnostics(page)).engineGear, { timeout: 15000 }).toBeGreaterThanOrEqual(3);
  const engineNodeCount = (await diagnostics(page)).engineNodes;
  expect(engineNodeCount).toBe(10);
  expect((await diagnostics(page)).scene).toBe('race');
  await expect(page.getByTestId('minimap').locator('circle')).toHaveCount(6);
  const hud = page.getByTestId('race-hud');
  const angleDelta = (to, from) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  const directionStart = Number(await hud.getAttribute('data-heading'));
  await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(300); await page.keyboard.up('ArrowLeft');
  const directionLeft = Number(await hud.getAttribute('data-heading'));
  expect(angleDelta(directionLeft, directionStart)).toBeGreaterThan(0);
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(300); await page.keyboard.up('ArrowRight');
  expect(angleDelta(Number(await hud.getAttribute('data-heading')), directionLeft)).toBeLessThan(0);
  console.log('PASS Chromium notebook keyboard: left yaw is screen-left, right yaw is screen-right');
  await shot(page, 'race-keyboard');
  await page.evaluate(() => {
    window.__preventedKeys = [];
    window.addEventListener('keydown', e => {
      if (e.code === 'Space' || e.code.startsWith('Arrow')) {
        window.__preventedKeys.push({
          code: e.code,
          prevented: e.defaultPrevented,
          racing: !!document.querySelector('[data-testid="race-hud"]')
            && !document.querySelector('[data-menu-surface="pause"]'),
        });
      }
    });
  });
  await page.keyboard.press('Space');
  await expect(hud).toHaveAttribute('data-drift-direction', '0');
  expect(Number(await hud.getAttribute('data-drift'))).toBe(0);
  await page.keyboard.down('ArrowUp');
  await page.evaluate(() => {
    const driver = window.__hauntedKartPlaytestDriver = { active: true, steer: '', braking: false };
    const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, {
      code, key: code, bubbles: true, cancelable: true,
    }));
    const tick = () => {
      if (!driver.active) {
        if (driver.steer) send('keyup', driver.steer);
        if (driver.braking) send('keyup', 'ArrowDown');
        driver.steer = '';
        driver.braking = false;
        return;
      }
      const hud = document.querySelector('[data-testid="race-hud"]');
      if (!hud) {
        driver.active = false;
        requestAnimationFrame(tick);
        return;
      }
      const heading = Number(hud.getAttribute('data-heading'));
      const tangent = Number(hud.getAttribute('data-track-angle'));
      const lane = Number(hud.getAttribute('data-lane'));
      const error = Math.atan2(Math.sin(tangent - heading - lane * 0.08),
        Math.cos(tangent - heading - lane * 0.08));
      const steer = error > 0.04 ? 'ArrowLeft' : error < -0.04 ? 'ArrowRight' : '';
      if (steer !== driver.steer) {
        if (driver.steer) send('keyup', driver.steer);
        if (steer) send('keydown', steer);
        driver.steer = steer;
      }

      const speed = Number(document.querySelector('[data-testid="text-speed"]')?.textContent ?? 0);
      const needsBrake = Math.abs(error) > 0.24 || Math.abs(lane) > 5.6;
      const shouldBrake = driver.braking
        ? speed > 18 && (Math.abs(error) > 0.12 || Math.abs(lane) > 4.4)
        : speed > 32 && needsBrake;
      if (shouldBrake !== driver.braking) {
        send(shouldBrake ? 'keydown' : 'keyup', 'ArrowDown');
        driver.braking = shouldBrake;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  let usedItems = 0;
  let rouletteSeen = false;
  const used = new Set();
  const laps = new Set();
  let lastLap = '';
  let finishOverlaySeen = false;
  let waitingPauseChecked = false;
  const start = Date.now();
  while (!(await page.getByTestId('button-race-again').isVisible()) && Date.now() - start < 360000) {
    const lap = await page.getByTestId('text-lap').innerText().catch(() => '');
    laps.add(lap);
    if (lap && lap !== lastLap) {
      console.log('Lap', lap, 'timer', await page.getByTestId('text-timer').innerText());
      lastLap = lap; await shot(page, `race-lap-${lap[0]}`);
    }
    if (lap === '3/3') await expect(page.getByTestId('last-lap-indicator')).toBeVisible();
    if (Number.parseInt(lap, 10) > 1) {
      await expect(page.getByTestId('lap-times')).toContainText('Volta 1:');
      await expect(page.getByTestId('lap-times')).toContainText('Melhor:');
    }
    const finishOverlay = page.getByTestId('finish-wait-overlay');
    if (await finishOverlay.isVisible().catch(() => false)) {
      finishOverlaySeen = true;
      const overlayText = await finishOverlay.innerText();
      expect(overlayText).toMatch(/Chegou em \d+º!/);
      expect(overlayText).toContain('Na bandeirada');
      expect(overlayText).toContain('Aguardando');
      if (!waitingPauseChecked) {
        await page.evaluate(() => { if (window.__hauntedKartPlaytestDriver) window.__hauntedKartPlaytestDriver.active = false; });
        await page.keyboard.up('ArrowUp');
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('button-resume')).toBeVisible();
        const waitingTime = await hud.getAttribute('data-race-time');
        await page.waitForTimeout(350);
        await expect(hud).toHaveAttribute('data-race-time', waitingTime);
        await page.keyboard.press('Enter');
        await expect(finishOverlay).toBeVisible();
        waitingPauseChecked = true;
      }
    }
    const item = await hud.getAttribute('data-item').catch(() => '');
    rouletteSeen ||= await hud.getAttribute('data-roulette').catch(() => '') === 'true';
    if (item && await hud.getAttribute('data-item-ready') === 'true'
      && await hud.getAttribute('data-player-finished') !== 'true') {
      const useEvent = `use:${item}`;
      const usesBefore = (await diagnostics(page)).eventCounts[useEvent] ?? 0;
      await page.keyboard.press('Space');
      await expect.poll(async () => (await diagnostics(page)).eventCounts[useEvent] ?? 0, { timeout: 5000 }).toBeGreaterThan(usesBefore);
      usedItems++; used.add(item);
      console.log('Used item', item);
      const next = ['bats', 'pumpkin', 'ghost', 'bones', 'slime'].findIndex(i => !used.has(i));
      await page.evaluate(async index => {
        const { itemWeightsForPosition } = await import('/src/game/engine.ts');
        const position = Number.parseInt(document.querySelector('[data-testid="text-position"]')?.textContent ?? '1', 10) || 1;
        const weights = itemWeightsForPosition(position, 6);
        const roll = weights.slice(0, Math.max(0, index)).reduce((sum, weight) => sum + weight, 0)
          + weights[Math.max(0, index)] * 0.5;
        Math.random = () => roll;
      }, next);
    }
    await page.waitForTimeout(100);
  }
  await page.evaluate(() => {
    if (window.__hauntedKartPlaytestDriver) window.__hauntedKartPlaytestDriver.active = false;
  });
  await page.keyboard.up('ArrowUp');
  await expect(page.getByTestId('button-race-again')).toBeVisible();
  await expect(page.locator('[data-testid^="row-result-"]')).toHaveCount(6);
  const estimatedCount = await page.getByText('Estimado · não concluiu').count();
  if (estimatedCount > 0) {
    await expect(page.getByTestId('result-timeout-note')).toBeVisible();
    console.log('PASS Safety timeout marked incomplete racers', estimatedCount);
  }
  console.log('Results standings', JSON.stringify(await page.locator('[data-testid^="row-result-"]').allInnerTexts()));
  expect([...laps]).toEqual(expect.arrayContaining(['1/3', '2/3', '3/3']));
  await expect(page.getByTestId('button-race-again')).toBeFocused();
  await assertMenuFitsAll(page, '[data-menu-surface="results"]', '.results-panel');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('button-change-character')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('text-character-name')).toBeVisible();
  await assertMenuFitsAll(page, '[data-menu-surface="select"]', '.select-panel');
  const sound = await diagnostics(page);
  for (const name of ['pickup', 'lap', 'finalLap', 'finish', 'boost', 'launch', 'pad']) expect(sound.eventCounts[name]).toBeGreaterThan(0);
  expect(sound.signatures.every(n => n >= 1)).toBe(true);
  expect(sound.engineAudible).toBe(false);
  expect(sound.engineNodes).toBe(engineNodeCount);
  console.log('Audio and render evidence', JSON.stringify({ ...sound,
    render: await page.locator('canvas').evaluate(c => ({ ...c.dataset })) }));
  console.log('Race evidence', JSON.stringify({ laps: [...laps], usedItems, used: [...used], finishOverlaySeen, waitingPauseChecked, elapsed: Date.now() - start }));
  expect([...used].sort()).toEqual(['bats', 'pumpkin', 'ghost', 'bones', 'slime'].sort());
  expect(rouletteSeen).toBe(true);
  const raceKeys = await page.evaluate(() => window.__preventedKeys.filter(k => k.racing));
  expect(raceKeys.length).toBeGreaterThan(0);
  expect(raceKeys.filter(k => !k.prevented)).toEqual([]);
  await focusByTab(page, page.getByTestId('button-race'));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('race-hud')).toBeVisible();
  await expect(page.getByTestId('text-lap')).toHaveText('1/3');
  expect((await diagnostics(page)).engineNodes).toBe(engineNodeCount);
  // Keyboard pause must not leak menu navigation back into the race.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('button-resume')).toBeVisible();
  await expect(page.getByTestId('button-resume')).toBeFocused();
  await assertMenuFitsAll(page, '[data-menu-surface="pause"]', '.pause-panel');
  expect((await diagnostics(page)).engineAudible).toBe(false);
  await page.waitForTimeout(200); // Allow the 100 ms HUD snapshot to catch the frozen simulation.
  const pausedTime = await page.getByTestId('text-timer').innerText();
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('text-timer')).toHaveText(pausedTime);
  const pauseEffects = page.getByTestId('volume-effects');
  await page.keyboard.press('ArrowUp');
  await expect(pauseEffects).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(pauseEffects).toHaveValue('80');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('button-resume')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('button-resume')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('button-quit')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('button-play')).toBeFocused();
  await assertMenuFitsAll(page, '[data-menu-surface="title"]');
  await page.evaluate(() => { Math.random = window.__originalRandom; });
});
}

await context.close();
if (!process.argv.includes('--desktop-only')) {
const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const mobile = await mobileContext.newPage();
watchPage(mobile);
await check('Touch controls on a phone viewport', async () => {
  await mobile.goto('http://localhost:80/', { waitUntil: 'networkidle' });
  await mobile.getByTestId('button-play').tap();
  await mobile.getByTestId('button-character-5').tap();
  await expect(mobile.getByTestId('text-character-name')).toHaveText('Lobisomem');
  await shot(mobile, 'mobile-selection');
  await mobile.getByTestId('button-race').tap();
  for (const key of ['accelerate', 'brake', 'left', 'right', 'drift', 'item']) {
    await expect(mobile.getByTestId(`touch-${key}`)).toBeVisible();
  }
  // CDP emits real multi-touch events; each point stays held until touchEnd.
  const cdp = await mobileContext.newCDPSession(mobile);
  const center = async key => {
    const b = await mobile.getByTestId(`touch-${key}`).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const gas = await center('accelerate');
  const left = await center('left');
  const right = await center('right');
  const drift = await center('drift');
  const brake = await center('brake');
  const touch = points => cdp.send('Input.dispatchTouchEvent', { type: points.length ? 'touchStart' : 'touchEnd', touchPoints: points.map((p, id) => ({ ...p, id, radiusX: 4, radiusY: 4 })) });
  const mhud = mobile.getByTestId('race-hud');
  await touch([gas]);
  await expect.poll(async () => Number(await mobile.getByTestId('text-speed').innerText()), { timeout: 45000 }).toBeGreaterThan(25);
  await touch([]);
  const before = Number(await mobile.getByTestId('text-speed').innerText());
  await touch([brake]); await mobile.waitForTimeout(450); await touch([]);
  const after = Number(await mobile.getByTestId('text-speed').innerText());
  expect(after).toBeLessThan(before);
  console.log('Touch brake', { before, after });
  for (const [key, point] of [['left', left], ['right', right], ['drift', drift]]) {
    await touch([point]);
    await expect(mobile.getByTestId(`touch-${key}`)).toHaveClass(/scale-90/);
    await touch([]);
  }
  console.log('PASS Touch acceleration, steering and drift buttons respond');
  await shot(mobile, 'mobile-race');
  await expect(mobile.getByTestId('text-speed')).toBeInViewport({ ratio: 1 });
  await expect(mobile.getByTestId('touch-item')).toBeVisible();
  await mobile.getByTestId('touch-item').tap();
  if (process.argv.includes('--handling')) {
    await touch([brake]);
    await expect(mobile.getByTestId('warning-wrong-way')).toBeVisible({ timeout: 20000 });
    await shot(mobile, 'mobile-wrong-way');
    await touch([]); await touch([gas]);
    await expect(mobile.getByTestId('warning-wrong-way')).toBeHidden({ timeout: 20000 });
    await expect.poll(async () => Number(await mobile.getByTestId('text-speed').innerText()), { timeout: 20000 }).toBeGreaterThan(40);
    await touch([gas, right]);
    await expect(mhud).toHaveAttribute('data-offroad', 'true', { timeout: 20000 });
    await expect.poll(async () => (await diagnostics(mobile)).eventCounts.wall ?? 0, { timeout: 20000 }).toBeGreaterThan(0);
    expect(Math.abs(Number(await mhud.getAttribute('data-lane')))).toBeLessThanOrEqual(6.15);
    expect(Number(await mobile.getByTestId('text-speed').innerText())).toBeGreaterThan(0);
    await shot(mobile, 'mobile-offroad');
    await touch([]); await touch([gas, left]);
    await expect.poll(async () => Math.abs(Number(await mhud.getAttribute('data-lane'))), { timeout: 20000 }).toBeLessThan(2);
    await touch([]); await touch([gas]);
    await expect(mhud).toHaveAttribute('data-offroad', 'false');
    await expect.poll(async () => Number(await mobile.getByTestId('text-speed').innerText()), { timeout: 20000 }).toBeGreaterThan(65);
    await touch([]);
    console.log('PASS Touch reverse, wrong-way warning, wall bounce and offroad recovery');
  }
  await mobile.getByTestId('button-help').tap();
  await mobile.waitForTimeout(200);
  const helpTime = await mobile.getByTestId('text-timer').innerText();
  await mobile.waitForTimeout(1200);
  await expect(mobile.getByTestId('text-timer')).toHaveText(helpTime);
  await mobile.getByTestId('button-close-help').tap();
  await mobile.getByTestId('button-pause').tap();
  if (process.argv.includes('--handling')) {
    await mobile.getByTestId('volume-music').focus();
    await mobile.getByTestId('volume-music').press('Home');
    await mobile.getByTestId('volume-effects').focus();
    await mobile.getByTestId('volume-effects').press('End');
    await expect(mobile.getByTestId('volume-music')).toHaveValue('0');
    await expect(mobile.getByTestId('volume-effects')).toHaveValue('100');
    const sound = await diagnostics(mobile);
    expect(sound.settings.music).toBe(0); expect(sound.settings.effects).toBe(1);
    await shot(mobile, 'mobile-pause-audio');
    console.log('PASS Independent volume changes in pause');
  }
  await mobile.getByTestId('button-quit').tap();
  await mobile.setViewportSize({ width: 844, height: 390 });
  await assertMenuFits(mobile, { width: 844, height: 390 }, '[data-menu-surface="title"]');
  await expect(mobile.getByTestId('button-play')).toBeFocused();
  await mobile.keyboard.press('ArrowDown');
  await mobile.keyboard.press('Enter');
  await assertMenuFits(mobile, { width: 844, height: 390 }, '[data-menu-surface="help"]', '.help-panel');
  await mobile.keyboard.press('Escape');
  await mobile.keyboard.press('Space');
  await assertMenuFits(mobile, { width: 844, height: 390 }, '[data-menu-surface="select"]', '.select-panel');
  await expect(mobile.getByTestId('button-race')).toBeInViewport();
});
}
await check('No browser crashes', async () => expect(errors).toEqual([]));
await writeFile(`${out}${process.argv.includes('--mobile-only') ? 'report-mobile' : process.argv.includes('--desktop-only') ? 'report-desktop' : 'report'}.json`, JSON.stringify({ failures, errors, evidence }, null, 2));
await browser.close();
if (failures.length) process.exitCode = 1;
