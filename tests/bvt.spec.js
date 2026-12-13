// BVT: happy path per playground plus coarse sad paths.
// Every test fails on any uncaught page error and on NaN / undefined / Infinity in a readout.
const { test, expect } = require('@playwright/test');

// TABS matches the app's TABS (less 'home'), in order. DRAFT tabs ship to prod hidden: they are left out of the tiles, the tab row, the strip
// and the lede count unless the URL has ?lab, but a deep link (#neuralese) always opens them. Publishing one = removing its data-draft.
const TABS = ['hodge', 'zeta', 'backprop', 'polynomials', 'mandelbrot', 'padic', 'pendulum', 'duality', 'newton', 'sandpile', 'stokes', 'rectangle', 'coloring', 'quaternions', 'spin', 'times', 'life', 'collatz', 'neuralese'];
const DRAFT = ['neuralese'];
const PUBLIC = TABS.filter(t => !DRAFT.includes(t));

test.beforeEach(async ({ page }, info) => {
  info.errors = [];
  page.on('pageerror', e => info.errors.push(String(e)));
  // Third-party fonts are optional; never let them block or fail a run.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
});

test.afterEach(async ({ page }, info) => {
  const bad = await page.evaluate(() =>
    [...document.querySelectorAll('.read')].map(e => e.textContent).filter(t => /NaN|undefined|Infinity/.test(t)));
  expect(bad, 'readouts must not show NaN / undefined / Infinity').toEqual([]);
  expect(info.errors, 'no uncaught page errors').toEqual([]);
  await expect(page.locator('#toast')).toBeHidden();
});

async function go(page, tab) {
  await page.goto('/index.html#' + tab);
  await expect(page.locator('#' + tab)).toHaveClass(/on/);
  await page.waitForTimeout(400);
}
async function setRange(page, id, v) {
  await page.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); }, [id, String(v)]);
}

/* ---------- happy paths ---------- */
/* let the page draw n frames: a frame count, not a fixed sleep, so a slow renderer simply takes longer */
const frames = (page, n = 30) => page.evaluate(n => new Promise(r => { let k = 0; const f = () => ++k >= n ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);

test('landing page shows every tile with loaded thumbnails and links work', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('#home')).toHaveClass(/on/);
  const tiles = page.locator('.tile');
  await expect(tiles).toHaveCount(PUBLIC.length);
  await page.waitForFunction(() => [...document.querySelectorAll('.tile img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 15_000 }).catch(() => {});
  for (const img of await page.locator('.tile img').all()) await img.scrollIntoViewIfNeeded();
  const ok = await page.evaluate(() => [...document.querySelectorAll('.tile img')].every(i => i.naturalWidth > 0));
  expect(ok, 'every thumbnail loads').toBe(true);
  await page.locator('.tile[href="#newton"]').click();
  await expect(page.locator('#newton')).toHaveClass(/on/);
});

test('landing page links to the GitHub repo README', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('#home .lede a.repo')).toHaveAttribute('href', 'https://github.com/chrisgriffis/play.math#readme');
});

test('share metadata is present', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /og\.jpg(\?v=[0-9a-f]+)?$/);
  const r = await page.request.get('/og.jpg');
  expect(r.ok()).toBe(true);
});

for (const tab of TABS) {
  test(`${tab}: opens and draws a non-empty canvas`, async ({ page }) => {
    await go(page, tab);
    const cv = page.locator(`#${tab} canvas`).first();
    const box = await cv.boundingBox();
    expect(box.width).toBeGreaterThan(100);
    expect(box.height).toBeGreaterThan(100);
    await page.waitForTimeout(tab === 'collatz' ? 2500 : 600);
    const png = await page.locator(`#${tab} .fig`).first().screenshot();
    expect(png.length, 'figure is not blank').toBeGreaterThan(6000);
  });
}

test('quaternions: scenes switch and the readout tracks q', async ({ page }) => {
  await go(page, 'quaternions');
  await expect(page.locator('#qread')).toContainText('q =');
  await page.click('#qscene [data-s=multiply]');
  await setRange(page, 'q-th', 300);
  await expect(page.locator('#qread')).toContainText('300');
  await page.click('#qscene [data-s=slice]');
  await expect(page.locator('#qread')).toContainText('slice');
});

/* quaternions autoplay + barber poles */
const qState = page => page.evaluate(() => window.mathExplorer.quaternions.state());
const qFrames = page => page.evaluate(() => new Promise(r => { let n = 0; const f = () => (++n >= 4 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));

test('quaternions: opens on Multiply with a gentle autoplay that moves q and the striped poles', async ({ page }) => {
  await go(page, 'quaternions');
  await expect(page.locator('#qscene [data-s=multiply]')).toHaveClass(/on/);
  await expect(page.locator('#qscene [data-s=multiply]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#qplay')).toHaveText('Pause');
  const s0 = await qState(page);
  expect(s0.scene).toBe('multiply');
  expect(s0.act).toBe('left');
  expect(s0.auto).toBe(true);
  expect(s0.speed).toBe(1);
  await expect.poll(async () => (await qState(page)).playing, { timeout: 10_000 }).toBe(true);
  await expect.poll(async () => Math.abs((await qState(page)).theta - s0.theta), { timeout: 20_000 }).toBeGreaterThan(3);
  await expect.poll(async () => Math.abs((await qState(page)).poles.slide - s0.poles.slide), { timeout: 20_000 }).toBeGreaterThan(.02);
  await expect.poll(async () => Math.abs((await qState(page)).poles.cube - s0.poles.cube), { timeout: 20_000 }).toBeGreaterThan(.04);
  await expect(page.locator('#qread')).toContainText('q =');
});

test('quaternions: autoplay gives way to a slider, a drag, a button and another tab; Play resumes it', async ({ page }) => {
  await go(page, 'quaternions');
  await expect.poll(async () => (await qState(page)).playing, { timeout: 10_000 }).toBe(true);
  /* a slider takes over at once and stays where the user put it */
  await setRange(page, 'q-th', 200);
  await expect(page.locator('#qplay')).toHaveText('Play');
  let s = await qState(page);
  expect(s.auto).toBe(false);
  expect(s.theta).toBe(200);
  await qFrames(page);
  const s1 = await qState(page);
  expect(s1.theta).toBe(200);
  expect(s1.autoT).toBe(s.autoT);
  /* Play resumes, from where the user left it */
  await page.click('#qplay');
  await expect(page.locator('#qplay')).toHaveText('Pause');
  expect((await qState(page)).autoUser).toBe(true);
  await expect.poll(async () => (await qState(page)).theta, { timeout: 20_000 }).not.toBe(200);
  /* a drag on the main view (Play may have scrolled it partly out of sight) */
  await page.locator('#qc2').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.getElementById('qc2').scrollIntoView({ block: 'center' }));
  const box = await page.locator('#qc2').boundingBox();
  await page.mouse.move(box.x + box.width * .6, box.y + box.height * .25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .6 + 30, box.y + box.height * .25 + 10);
  await page.mouse.up();
  await expect.poll(async () => (await qState(page)).auto).toBe(false);
  await expect(page.locator('#qplay')).toHaveText('Play');
  /* a scene button */
  await page.click('#qplay');
  await expect.poll(async () => (await qState(page)).auto).toBe(true);
  await page.click('#qact [data-a=right]');
  await expect.poll(async () => (await qState(page)).auto).toBe(false);
  /* off the tab it holds still, and on return it carries on */
  await page.click('#qplay');
  await expect.poll(async () => (await qState(page)).playing, { timeout: 10_000 }).toBe(true);
  await page.evaluate(() => { location.hash = 'zeta'; });
  await expect(page.locator('#zeta')).toHaveClass(/on/);
  await expect.poll(async () => (await qState(page)).playing, { timeout: 10_000 }).toBe(false);
  const off = await qState(page);
  await qFrames(page);
  expect((await qState(page)).autoT).toBe(off.autoT);
  expect((await qState(page)).auto).toBe(true);
  await page.evaluate(() => { location.hash = 'quaternions'; });
  await expect(page.locator('#quaternions')).toHaveClass(/on/);
  await expect.poll(async () => (await qState(page)).autoT, { timeout: 20_000 }).toBeGreaterThan(off.autoT);
  /* Spin, a user animation, takes over from the autoplay too */
  await page.click('#qspin');
  await expect(page.locator('#qspin')).toHaveText('Stop');
  expect((await qState(page)).auto).toBe(false);
  await page.click('#qspin');
});

test('quaternions: under reduced motion there is no ambient autoplay, but a pressed Play runs, faster', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'quaternions');
  await expect(page.locator('#qscene [data-s=multiply]')).toHaveClass(/on/);
  await expect(page.locator('#qplay')).toHaveText('Play');
  const s0 = await qState(page);
  expect(s0.auto).toBe(false);
  expect(s0.theta).toBe(90);
  await qFrames(page);
  expect((await qState(page)).theta).toBe(90);
  await page.click('#qplay');
  await expect(page.locator('#qplay')).toHaveText('Pause');
  const s1 = await qState(page);
  expect(s1.autoUser).toBe(true);
  expect(s1.speed).toBe(3);
  await expect.poll(async () => Math.abs((await qState(page)).theta - 90), { timeout: 20_000 }).toBeGreaterThan(3);
});

test('quaternions: barber-pole stripes slide and twist exactly as the action moves points', async ({ page }) => {
  await go(page, 'quaternions');
  await setRange(page, 'q-az', 0); await setRange(page, 'q-el', 0);
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const at = async th => { await setRange(page, 'q-th', th); return (await qState(page)).poles; };
  const near = (a, b) => expect(Math.abs(wrap(a - b))).toBeLessThan(1e-6);
  const r = d => d * Math.PI / 180;
  /* q·p: a screw, sliding θ/2 along the yellow line and twisting θ/2 around it */
  let p = await at(0); near(p.slide, 0); near(p.twist, 0); near(p.cube, 0);
  p = await at(100); near(p.slide, r(50)); near(p.twist, r(50)); near(p.cube, r(100));
  p = await at(160); near(p.slide, r(80)); near(p.twist, r(80)); near(p.cube, r(160));
  /* p·q twists the other way */
  await page.click('#qact [data-a=right]');
  p = (await qState(page)).poles; near(p.slide, r(80)); near(p.twist, r(-80));
  /* q p q⁻¹ only spins the tube, by the full θ, like the cube's striped axis */
  await page.click('#qact [data-a=conj]');
  p = (await qState(page)).poles; near(p.slide, 0); near(p.twist, r(160)); near(p.cube, r(160));
  /* Rotate shows left multiplication, as its white spokes do */
  await page.click('#qscene [data-s=rotate]');
  p = (await qState(page)).poles; near(p.slide, r(80)); near(p.twist, r(80));
  await page.click('#qscene [data-s=slice]');
  expect((await qState(page)).poles).toBe(null);
});

test('p-adic: glide toward x zooms in and views switch', async ({ page }) => {
  await go(page, 'padic');
  await page.click('#pz-x');
  await expect.poll(() => page.evaluate(() => window.mathExplorer.padic.state().gliding), { timeout: 5000 }).toBe(true);
  // a glide takes about 2 s, so it is still under way after half a second
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.mathExplorer.padic.state().gliding), 'gliding is slow enough to watch').toBe(true);
  await expect(page.locator('#pread')).toContainText('Zoomed in', { timeout: 15000 });
  await page.click('#pview [data-v=tree]');
  await expect(page.locator('#pcap')).toContainText('tree');
});

test('collatz: 3n+1 finds the 1-4-2 cycle', async ({ page }) => {
  await go(page, 'collatz');
  await expect(page.locator('#zread')).toContainText('1 → 4 → 2');
});

test('polynomials: a loop around a branch point reports a permutation', async ({ page }) => {
  await go(page, 'polynomials');
  await page.locator('#lbtns button').first().click();
  await expect(page.locator('#lread')).toContainText('σ =', { timeout: 15_000 });
});

test('polynomials: opens on the Roots view; the Riemann surface opens on z² with two continuous sheets', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'polynomials');
  await expect(page.locator('#lview [data-v=roots]')).toHaveClass(/on/);
  expect(await page.evaluate(() => window.mathExplorer.polynomials.view())).toBe('roots');
  await page.click('#lview [data-v=surface]');
  await expect(page.locator('#lcapz')).toContainText('Riemann surface');
  await expect(page.locator('#lread')).toContainText('2 sheets');
  const r = await page.evaluate(() => {
    const s = window.mathExplorer.polynomials.surface(), Z = s.z, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let worst = 0, cutMin = Infinity, resid = 0;
    for (let k = 0; k < s.n; k++) for (let i = 0; i <= s.NR; i++) for (let j = 0; j < s.NT; j++) {
      const z = Z[k][i][j], c = [s.rho[i] * Math.cos(s.theta[j]), s.rho[i] * Math.sin(s.theta[j])];
      resid = Math.max(resid, Math.hypot(z[0] * z[0] - z[1] * z[1] - c[0], 2 * z[0] * z[1] - c[1]));
      if (i < s.NR) worst = Math.max(worst, d(z, Z[k][i + 1][j]));
      if (i > 0) { const j2 = (j + 1) % s.NT, mid = (s.theta[j] + (j2 ? s.theta[j2] : s.theta[j2] + 2 * Math.PI)) / 2, e = d(z, Z[k][i][j2]);
        if (Math.abs(mid - Math.PI) < 1e-9) { if (i === s.NR) cutMin = Math.min(cutMin, e) } else worst = Math.max(worst, e) }
    }
    return { n: s.n, sheets: Z.length, worst, cutMin, resid, cuts: s.cuts };
  });
  expect(r.n).toBe(2);
  expect(r.sheets).toBe(2);
  expect(r.resid, 'every mesh point solves z² = c').toBeLessThan(1e-9);
  expect(r.worst, 'neighbors on a sheet are close, except across the cut').toBeLessThan(0.15);
  expect(r.cutMin, 'across the cut, at the rim, the labels jump between the two sheets').toBeGreaterThan(1.5);
  expect(r.cuts).toHaveLength(1);
  expect(r.cuts[0][1][0]).toBeCloseTo(-1, 6); // the principal √: cut along the negative reals
});

test('polynomials: looping c once around the branch point of z² moves each lifted point to the other sheet', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'polynomials');
  await page.click('#lview [data-v=surface]');
  const r = await page.evaluate(() => { const P = window.mathExplorer.polynomials; const a = P.lift(); const l = P.loop(1); return { a, b: P.lift(), perm: l.perm } });
  expect(r.a).toEqual([0, 1]);
  expect(r.b).toEqual([1, 0]);
  expect(r.perm).toEqual([1, 0]);
  await page.locator('#lbtns button').first().click(); // animated, the second time around: both come home
  await expect.poll(() => page.evaluate(() => window.mathExplorer.polynomials.lift()), { timeout: 20_000 }).toEqual([0, 1]);
  await expect(page.locator('#lread')).toContainText('climbed', { timeout: 20_000 });
});

test('polynomials: commutator walks: degree 2 always comes home, degree 5 never runs out', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'polynomials');
  await page.click('#lview [data-v=walk]');
  await expect(page.locator('#lview [data-v=walk]')).toHaveClass(/on/);
  const two = await page.evaluate(() => window.mathExplorer.polynomials.walk({ degree: 2, depth: 1 }));
  expect(two.res.identity).toBe(true);
  expect(two.res.ok).toBe(true);
  expect(two.series).toEqual([2, 1]);
  // the animated walk, through the button
  await page.click('#lwgo');
  await expect.poll(() => page.evaluate(() => { const w = window.mathExplorer.polynomials.state().walk; return w.res && !w.walking ? w.res.identity : null }), { timeout: 30_000 }).toBe(true);
  await expect(page.locator('#lread')).toContainText('identity');
  // degree 3 and 4: the commutator series reaches 1 after 2 and 3 steps (Cardano, the quartic formula)
  const s34 = await page.evaluate(() => { const P = window.mathExplorer.polynomials; return [P.walk({ degree: 3 }).series, P.walk({ degree: 4 }).series] });
  expect(s34[0]).toEqual([6, 3, 1]);
  expect(s34[1]).toEqual([24, 12, 4, 1]);
  const five = await page.evaluate(() => {
    const P = window.mathExplorer.polynomials; P.set({ degree: 5 }); const m = P.state().branch.length, out = [];
    for (let a = 1; a <= m; a++) for (let b = a + 1; b <= m; b++) { const w = P.walk({ alpha: a, beta: b, depth: 2 }); out.push({ a, b, id: w.res.identity, ok: w.res.ok, series: w.series }) }
    return out;
  });
  expect(five.length).toBeGreaterThan(0);
  expect(five.every(w => w.ok), 'tracked walks agree with the product of the loops').toBe(true);
  expect(five.some(w => !w.id), 'some depth-2 nested commutator still permutes the roots').toBe(true);
  expect(five[0].series).toEqual([120, 60, 60]);
  // Nest deeper from the default pair: depth 3 still moves something
  const d3 = await page.evaluate(() => { const P = window.mathExplorer.polynomials; P.walk({ depth: 1 }); P.nest(); P.nest(); return P.walk({}) });
  expect(d3.depth).toBe(3);
  expect(d3.res.identity).toBe(false);
  expect(d3.res.ok).toBe(true);
  await expect(page.locator('#lread')).toContainText('Depth 3');
});

test('polynomials sad paths: rapid view switching and degree changes mid-walk, junk input, clamped c', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'polynomials');
  await page.click('#lview [data-v=walk]');
  await page.click('#lwnest');
  await expect(page.locator('#lread')).toContainText('Depth 2');
  await page.click('#lwgo');
  for (let i = 0; i < 4; i++) for (const v of ['roots', 'surface', 'walk']) await page.click(`#lview [data-v=${v}]`);
  await page.click('#lwgo');
  await setRange(page, 'l-n', 6);
  await setRange(page, 'l-n', 3);
  await page.click('#lwgo');
  await page.click('#lview [data-v=surface]');
  await setRange(page, 'l-n', 7);
  await page.locator('#lbtns button').first().click();
  await page.click('#lview [data-v=roots]');
  const st = await page.evaluate(() => {
    const P = window.mathExplorer.polynomials;
    P.set({ degree: 'abc', c: [NaN, Infinity], roots: 'x' }); P.set(null); P.set({ roots: [[1, 2], 'q', [NaN, 1]] });
    const v = P.view('bogus'), l0 = P.loop(0), l1 = P.loop('x'), w = P.walk({ alpha: 99, beta: -1, depth: 1e9, speed: 'fast' });
    P.set({ c: [1e9, -1e9] }); const s = P.state();
    return { v, l0, l1, depth: w.depth, s, sf: P.surface().maxErr };
  });
  expect(st.v).toBe('roots');
  expect(st.l0).toBeNull();
  expect(st.l1).toBeNull();
  expect(st.depth).toBeLessThanOrEqual(4);
  expect(st.s.n).toBe(7);
  expect(Math.hypot(...st.s.c)).toBeLessThanOrEqual(st.s.Rd * 1.0001);
  expect([...st.s.c, ...st.s.roots.flat(), st.s.Rd, st.sf].every(Number.isFinite)).toBe(true);
  // dragging c far past the c-plane keeps it on the disc
  await page.click('#polynomials .swap');
  const box = await page.locator('#wc').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + 2, { steps: 4 });
  await page.mouse.up();
  const c = await page.evaluate(() => { const s = window.mathExplorer.polynomials.state(); return Math.hypot(...s.c) / s.Rd });
  expect(c).toBeLessThanOrEqual(1.0001);
  expect(c).toBeGreaterThan(0.5);
});

test('polynomials: the degree slider turns red at 5 and up, with a tooltip and a hint (and back at 4)', async ({ page }) => {
  await go(page, 'polynomials');
  const look = () => page.evaluate(() => { const i = document.getElementById('l-n'), row = i.closest('.row'), h = document.getElementById('ldeg-hint');
    return { hot: row.classList.contains('hot'), hint: h.hidden ? null : h.textContent, title: i.getAttribute('title'), desc: i.getAttribute('aria-describedby'),
      trk: getComputedStyle(i).getPropertyValue('--trk').trim(), val: getComputedStyle(row.querySelector('label b')).color }; });
  await setRange(page, 'l-n', 4);
  let r = await look();
  expect(r.hot).toBe(false);
  expect(r.hint).toBeNull();
  expect(r.title).toBeNull();
  expect(r.desc).toBeNull();
  expect(r.val).not.toBe('rgb(252, 98, 85)');
  await setRange(page, 'l-n', 5);
  r = await look();
  expect(r.hot).toBe(true);
  expect(r.hint).toContain('no general formula in radicals');
  expect(r.hint).toContain('Abel–Ruffini');
  expect(r.title).toBe(r.hint);
  expect(r.desc).toBe('ldeg-hint');
  expect(r.trk).toBe('#fc6255');
  expect(r.val).toBe('rgb(252, 98, 85)');
  await expect(page.locator('#ldeg-hint')).toBeVisible();
  await setRange(page, 'l-n', 7);
  expect((await look()).hot).toBe(true);
  await setRange(page, 'l-n', 4);
  r = await look();
  expect(r.hot).toBe(false);
  expect(r.desc).toBeNull();
  await expect(page.locator('#ldeg-hint')).toBeHidden();
  // presets and the API move the slider too
  await page.click('#lview [data-v=walk]');
  expect(await page.evaluate(() => window.mathExplorer.polynomials.state().n)).toBe(4);
  await page.evaluate(() => window.mathExplorer.polynomials.set({ degree: 6 }));
  expect((await look()).hot).toBe(true);
  await page.click('#lsq');
  expect((await look()).hot).toBe(false);
});

test('polynomials: a loop pauses while the tab is hidden, and a numbered root can be dragged', async ({ page }) => {
  await go(page, 'polynomials');
  await page.locator('#lbtns button').first().click();
  await page.evaluate(() => { location.hash = 'times' });
  await expect(page.locator('#times')).toHaveClass(/on/);
  const c0 = await page.evaluate(() => window.mathExplorer.polynomials.state().c);
  await page.waitForTimeout(1500);
  const s1 = await page.evaluate(() => window.mathExplorer.polynomials.state());
  expect(s1.animating).toBe(true);
  expect(s1.c).toEqual(c0);
  await page.evaluate(() => { location.hash = 'polynomials' });
  await expect.poll(() => page.evaluate(() => window.mathExplorer.polynomials.state().animating), { timeout: 20_000 }).toBe(false);
  // drag root 1 (moved off its ring first): c follows as f(z)
  await page.evaluate(() => window.mathExplorer.polynomials.set({ c: [0.3, 0.2] }));
  const before = await page.evaluate(() => window.mathExplorer.polynomials.state());
  const p = await page.evaluate(() => { const s = window.mathExplorer.polynomials.state(); return s.roots[0] });
  const scr = await page.evaluate(z => window.mathExplorer.polynomials.zScreen(z), p);
  await page.mouse.move(scr[0], scr[1]);
  await page.mouse.down();
  await page.mouse.move(scr[0] + 25, scr[1] + 15, { steps: 5 });
  await page.mouse.up();
  const after = await page.evaluate(() => window.mathExplorer.polynomials.state());
  expect(Math.hypot(after.c[0] - before.c[0], after.c[1] - before.c[1])).toBeGreaterThan(1e-3);
  expect(after.base, 'dragging a solution moves c, not the polynomial').toEqual(before.base);
});

test('mandelbrot: opens on the Julia viewer (c is live) and switches to the Mandelbrot viewer', async ({ page }) => {
  await go(page, 'mandelbrot');
  await expect(page.locator('#mcap')).toContainText('Julia');
  await expect(page.locator('#mmode [data-m="1"]')).toHaveClass(/on/);
  await page.click('#mmode [data-m="0"]');
  await expect(page.locator('#mcap')).toContainText('Mandelbrot set');
});

test('pendulum: time advances while visible', async ({ page }) => {
  await go(page, 'pendulum');
  await expect(page.locator('#dpread')).not.toContainText('t = 0.00', { timeout: 8000 });
});

test('newton: steps slider updates the readout', async ({ page }) => {
  await go(page, 'newton');
  await setRange(page, 'n-i', 7);
  await expect(page.locator('#nread')).toContainText('7 steps');
});

test('times tables: m = 3 is a nephroid', async ({ page }) => {
  await go(page, 'times');
  await page.click('#t3');
  await expect(page.locator('#tread')).toContainText('nephroid');
});

const tState = page => page.evaluate(() => window.mathExplorer.times.state());
test('times tables: Play m starts on its own when the tab opens, pauses off-tab and resumes on return', async ({ page }) => {
  await go(page, 'times');
  await expect.poll(async () => (await tState(page)).m, { timeout: 20_000 }).toBeGreaterThan(2.02);
  const s = await tState(page);
  expect(s).toMatchObject({ playing: true, auto: true, button: 'Pause', N: 200 });
  await page.evaluate(() => { location.hash = 'life' });
  await expect(page.locator('#life')).toHaveClass(/on/);
  const m1 = (await tState(page)).m, g0 = (await page.evaluate(() => window.mathExplorer.life.state())).gen;
  // Life's own autoplay proves frames keep coming while Times sits still
  await expect.poll(() => page.evaluate(() => window.mathExplorer.life.state().gen), { timeout: 20_000 }).toBeGreaterThan(g0 + 5);
  expect((await tState(page)).m, 'paused while the tab is hidden').toBe(m1);
  await page.evaluate(() => { location.hash = 'times' });
  await expect.poll(async () => (await tState(page)).m, { timeout: 20_000 }).toBeGreaterThan(m1 + 0.01);
  expect(await tState(page)).toMatchObject({ playing: true, auto: true });
});

test('times tables: touching the multiplier stops the autoplay, and it stays stopped', async ({ page }) => {
  await go(page, 'times');
  await expect.poll(async () => (await tState(page)).auto, { timeout: 20_000 }).toBe(true);
  await setRange(page, 't-m', 5);
  expect(await tState(page)).toMatchObject({ playing: false, auto: false, m: 5, button: 'Play m' });
  await expect(page.locator('#tplay')).toHaveText('Play m');
  await frames(page);
  expect((await tState(page)).m).toBe(5);
  await page.evaluate(() => { location.hash = 'life' });
  await expect(page.locator('#life')).toHaveClass(/on/);
  await page.evaluate(() => { location.hash = 'times' });
  await expect(page.locator('#times')).toHaveClass(/on/);
  await frames(page);
  expect(await tState(page), 'coming back does not restart what the user stopped').toMatchObject({ playing: false, m: 5 });
  // a preset stops it too
  await page.reload();
  await expect.poll(async () => (await tState(page)).auto, { timeout: 20_000 }).toBe(true);
  await page.click('#t3');
  expect(await tState(page)).toMatchObject({ playing: false, m: 3, button: 'Play m' });
  await expect(page.locator('#tread')).toContainText('nephroid');
});

test('times tables: no autoplay under reduced motion, but pressing Play m still plays', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'times');
  await frames(page);
  expect(await tState(page)).toMatchObject({ playing: false, auto: false, m: 2, button: 'Play m' });
  await page.click('#tplay');
  await expect(page.locator('#tplay')).toHaveText('Pause');
  await expect.poll(async () => (await tState(page)).m, { timeout: 20_000 }).toBeGreaterThan(2.05);
  expect((await tState(page)).auto).toBe(false);
  await page.click('#tplay');
  await expect(page.locator('#tplay')).toHaveText('Play m');
});

const lState = page => page.evaluate(() => window.mathExplorer.life.state());
test('game of life: Pause and Run toggle the autoplay, and running advances generations', async ({ page }) => {
  await go(page, 'life');
  await expect(page.locator('#gol-play')).toHaveText('Pause');
  await page.click('#gol-play');
  await expect(page.locator('#gol-play')).toHaveText('Run');
  const g = (await lState(page)).gen;
  await frames(page);
  expect((await lState(page)).gen).toBe(g);
  await page.click('#gol-play');
  await expect(page.locator('#gol-play')).toHaveText('Pause');
  await expect.poll(async () => (await lState(page)).gen, { timeout: 20_000 }).toBeGreaterThan(g + 3);
  expect((await lState(page)).auto, "the user's Run is not autoplay").toBe(false);
});

test('game of life: opens on a lively random soup on wrapped edges, runs on its own and pauses off-tab', async ({ page }) => {
  await go(page, 'life');
  const s = await lState(page);
  expect(s).toMatchObject({ wrap: true, eng: 'grid', W: 100, mega: false, running: true, auto: true });
  expect(s.density).toBeGreaterThanOrEqual(0.3); expect(s.density).toBeLessThanOrEqual(0.37);
  expect(s.pop / (s.W * s.H), 'a soup, not a single pattern').toBeGreaterThan(0.08);
  await expect(page.locator('#gol-wrap [data-w="1"]')).toHaveClass(/on/);
  await expect(page.locator('#gol-read')).toContainText('edges wrap around');
  await expect.poll(async () => (await lState(page)).gen, { timeout: 20_000 }).toBeGreaterThan(10);
  // off-tab it pauses; Times' autoplay proves frames keep coming
  await page.evaluate(() => { location.hash = 'times' });
  await expect(page.locator('#times')).toHaveClass(/on/);
  const g1 = (await lState(page)).gen, m0 = (await tState(page)).m;
  await expect.poll(async () => (await tState(page)).m, { timeout: 20_000 }).toBeGreaterThan(m0 + 0.01);
  expect((await lState(page)).gen, 'paused while the tab is hidden').toBe(g1);
  await page.evaluate(() => { location.hash = 'life' });
  await expect.poll(async () => (await lState(page)).gen, { timeout: 20_000 }).toBeGreaterThan(g1);
  // still alive 300 generations on (a soup on hard edges burns out sooner)
  const pop = await page.evaluate(() => { window.mathExplorer.life.step(300); return window.mathExplorer.life.state().pop });
  expect(pop).toBeGreaterThan(40);
});

test('game of life: no autoplay under reduced motion, but Run still runs', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'life');
  await expect.poll(async () => (await lState(page)).pop, { timeout: 10_000 }).toBeGreaterThan(100);
  await frames(page);
  expect(await lState(page)).toMatchObject({ gen: 0, running: false, auto: false, wrap: true });
  await expect(page.locator('#gol-play')).toHaveText('Run');
  await page.click('#gol-play');
  await expect.poll(async () => (await lState(page)).gen, { timeout: 20_000 }).toBeGreaterThan(2);
});


test('pendulum: zooming re-simulates a smaller window and Back restores it', async ({ page }) => {
  await go(page, 'pendulum');
  await page.click('#dpzin');
  await expect(page.locator('#dpread')).toContainText('Zoom ×', { timeout: 5000 });
  await page.click('#dpback');
  await expect(page.locator('#dpread')).not.toContainText('Zoom ×', { timeout: 5000 });
});

test('insets: swap exchanges the main view and the inset', async ({ page }) => {
  await go(page, 'polynomials');
  const full = page.locator('#polynomials .pane.full canvas');
  await expect(full).toHaveId('rc');
  await page.click('#polynomials .swap');
  await expect(page.locator('#polynomials .pane.full canvas')).toHaveId('wc');
});

test('mandelbrot: every mode can drift the two parameters the viewer does not sweep, and the labels stay right', async ({ page }) => {
  await go(page, 'mandelbrot');
  const ms = () => page.evaluate(() => window.mathExplorer.mandelbrot.state());
  const frames = n => page.evaluate(n => new Promise(r => { const f = () => (--n > 0 ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); }), n);
  const lab = { c: 'c', z: 'z₀', n: 'n' }, live = { 0: ['z', 'n'], 1: ['c', 'n'], 2: ['c', 'z'] };
  const labels = async (m, on = []) => {
    for (const k of ['c', 'z', 'n']) {
      const b = page.locator('#mdrift-' + k);
      if (!live[m].includes(k)) await expect(b, `viewer = ${lab[['c', 'z', 'n'][m]]} hides Drift ${lab[k]}`).toBeHidden();
      else await expect(b).toHaveText((on.includes(k) ? 'Stop drifting ' : 'Drift ') + lab[k]);
    }
  };
  await setRange(page, 'm-it', 50); // software GL redraws every frame while drifting: keep it light
  await labels(1);
  for (const m of [0, 2, 1]) { await page.click(`#mmode [data-m="${m}"]`); await labels(m); }
  /* the Julia viewer: drift n wanders up from 2 through fractional exponents, on the real axis */
  await page.click('#mdrift-n');
  await labels(1, ['n']);
  await expect.poll(async () => (await ms()).n[0], { timeout: 20_000 }).toBeGreaterThan(2.2);
  let s = await ms();
  expect(s.n[1]).toBe(0);
  expect(Number.isInteger(s.n[0])).toBe(false);
  /* off-tab it holds still */
  await page.evaluate(() => { location.hash = '#home'; });
  await expect(page.locator('#home')).toHaveClass(/on/);
  await frames(3);
  const held = (await ms()).n;
  await frames(20);
  expect((await ms()).n, 'drift pauses off-tab').toEqual(held);
  await page.evaluate(() => { location.hash = '#mandelbrot'; });
  await expect(page.locator('#mandelbrot')).toHaveClass(/on/);
  await expect.poll(async () => (await ms()).n[0], { timeout: 20_000 }).not.toBe(held[0]);
  /* c drifts too, at the same time */
  const c0 = (await ms()).c;
  await page.click('#mdrift-c');
  await labels(1, ['c', 'n']);
  await expect.poll(async () => (await ms()).drift).toEqual(['c', 'n']);
  await expect.poll(async () => (await ms()).c).not.toEqual(c0);
  /* switching to viewer = c stops c (now the viewer's plane) and keeps n going */
  await page.click('#mmode [data-m="0"]');
  await labels(0, ['n']);
  expect((await ms()).drift).toEqual(['n']);
  await page.click('#mdrift-z');
  await labels(0, ['z', 'n']);
  await expect.poll(async () => (await ms()).z).not.toEqual([0, 0]);
  /* viewer = n: n stops, z₀ keeps going, and c can drift */
  await page.click('#mmode [data-m="2"]');
  await labels(2, ['z']);
  await page.click('#mdrift-c');
  await labels(2, ['c', 'z']);
  expect((await ms()).drift).toEqual(['c', 'z']);
  await page.click('#mdrift-c');
  await page.click('#mdrift-z');
  await labels(2);
  s = await ms();
  expect(s.drift).toEqual([]);
  await frames(10);
  expect(await ms(), 'Stop really stops').toEqual(s);
});

test('quaternions: pass S3 sweeps w and can be stopped', async ({ page }) => {
  await go(page, 'quaternions');
  await page.click('#qscene [data-s=slice]');
  await page.click('#qpass');
  await expect(page.locator('#qpass')).toHaveText('Stop');
  const w1 = await page.locator('#q-w').inputValue();
  // slow CI renderers can take a while to tick the sweep; poll instead of a fixed sleep
  await expect.poll(() => page.locator('#q-w').inputValue(), { timeout: 8000 }).not.toBe(w1);
  await page.click('#qpass');
  await expect(page.locator('#qpass')).toContainText('Pass');
});


test('background running is a per-sim option, not a global header toggle', async ({ page }) => {
  await go(page, 'pendulum');
  await expect(page.locator('header .bgopt')).toHaveCount(0);
  for (const k of ['pendulum', 'life', 'times', 'mandelbrot', 'padic', 'zeta', 'hodge', 'rectangle', 'sandpile', 'stokes', 'coloring', 'duality', 'spin', 'backprop']) await expect(page.locator('#bg-' + k)).toHaveCount(1);
  await page.check('#bg-pendulum');
  await page.goto('/index.html#times');
  await go(page, 'pendulum');
  await expect(page.locator('#bg-pendulum')).toBeChecked();
  await page.uncheck('#bg-pendulum');
});


test('zeta: evaluator matches known values', async ({ page }) => {
  await go(page, 'zeta');
  const v = await page.evaluate(() => {
    const z = window.mathExplorer.zeta;
    return { two: z(2, 0), minus1: z(-1, 0), zero: z(0, 0), rho1: z(0.5, 14.134725), hundred: z(0.5, 100), pole: z(1, 0), trivial: z(-4, 0) };
  });
  expect(v.two[0]).toBeCloseTo(Math.PI ** 2 / 6, 9);
  expect(v.minus1[0]).toBeCloseTo(-1 / 12, 9);
  expect(v.zero[0]).toBeCloseTo(-0.5, 9);
  expect(Math.hypot(...v.rho1)).toBeLessThan(1e-5);
  expect(v.hundred[0]).toBeCloseTo(2.69261988568, 6);
  expect(v.pole.pole).toBe(true);
  expect(Math.hypot(...v.trivial)).toBeLessThan(1e-12);
});

test('zeta: jumping to a zero reports it and Play moves t', async ({ page }) => {
  await go(page, 'zeta');
  await page.locator('#z-zeros button').nth(2).click();
  await expect(page.locator('#z-read')).toContainText('nontrivial zero');
  const t1 = Number(await page.locator('#z-t').inputValue());
  await page.click('#z-play');
  await expect.poll(() => page.locator('#z-t').inputValue().then(Number), { timeout: 40_000 }).toBeGreaterThan(t1 + 0.05);
  await page.click('#z-play');
  await expect(page.locator('#z-play')).toHaveText('Play t');
});

const zst = page => page.evaluate(() => window.mathExplorer.zeta.state());

test('zeta: three views behind a switcher, the walk by default, each with only its own controls and plaque section', async ({ page }) => {
  await go(page, 'zeta');
  await expect(page.locator('#z-view button')).toHaveText(['Critical-line walk', 'Plane warp', 'Gamma function']);
  await expect(page.locator('#z-view button.on')).toHaveAttribute('data-v', 'walk');
  await expect(page.locator('#z-view button[data-v=walk]')).toHaveAttribute('aria-pressed', 'true');
  expect((await zst(page)).view).toBe('walk');
  const own = { walk: ['#z-play', '#z-t', '#z-speed', '#z-reset', '#z-t0', '#z-zeros button >> nth=0'], warp: ['#z-warp', '#z-scrub', '#z-wplay'], gamma: ['#g-reset', '#g-spin', '#g-roll', '#zg3'] };
  const check = async v => {
    for (const [k, sels] of Object.entries(own)) for (const q of sels) {
      if (k === v) await expect(page.locator(q), `${q} in ${v}`).toBeVisible(); else await expect(page.locator(q), `${q} not in ${v}`).toBeHidden();
    }
    await expect(page.locator(`#zeta .zpv[data-v=${v}]`)).toBeVisible();
    await expect(page.locator('#zeta .zpv:visible')).toHaveCount(1);
  };
  await check('walk');
  await expect(page.locator('#zov')).toBeVisible();
  for (const v of ['warp', 'gamma', 'walk']) {
    await page.click(`#z-view [data-v=${v}]`);
    await expect(page.locator('#z-view button.on')).toHaveAttribute('data-v', v);
    await check(v);
  }
  /* the Gamma section of the plaque carries its sources and the tie to ζ */
  await expect(page.locator('#zeta .plq a[href="https://en.wikipedia.org/wiki/Gamma_function"]')).toHaveCount(1);
  await expect(page.locator('#zeta .plq a[href="https://dlmf.nist.gov/5"]')).toHaveCount(1);
  await expect(page.locator('#zeta .zpv[data-v=gamma]')).toContainText('ξ(s) = ξ(1 − s)');
  /* a fresh load of the deep link opens on the walk, whatever view was open before */
  await page.click('#z-view [data-v=gamma]');
  await page.reload();
  await expect(page.locator('#zeta')).toHaveClass(/on/);
  await expect(page.locator('#z-view button.on')).toHaveAttribute('data-v', 'walk');
  await expect(page.locator('#z-play')).toBeVisible();
});

test('zeta: the critical-line walk runs on wall-clock time, counts the zeros it passes, and keeps s in the frame', async ({ page }) => {
  test.setTimeout(150_000);
  await go(page, 'zeta');
  const zs = await page.evaluate(() => window.mathExplorer.zeta.zeros(50));
  const want = [14.134725, 21.022040, 25.010858, 30.424876, 32.935062, 37.586178, 40.918719, 43.327073, 48.005151, 49.773832];
  expect(zs.length).toBe(10);
  zs.forEach((z, i) => expect(z).toBeCloseTo(want[i], 4));
  await page.click('#z-t0');
  expect((await zst(page)).walk.t).toBe(0);
  await setRange(page, 'z-speed', 10);
  await page.click('#z-play');
  await expect(page.locator('#z-play')).toHaveText('Pause');
  await expect.poll(async () => (await zst(page)).walk.t, { timeout: 40_000 }).toBeGreaterThan(1);
  const a = await page.evaluate(() => [window.mathExplorer.zeta.state().walk.t, performance.now()]);
  await expect.poll(async () => (await zst(page)).walk.t, { timeout: 40_000 }).toBeGreaterThan(a[0] + 8);
  const b = await page.evaluate(() => [window.mathExplorer.zeta.state().walk.t, performance.now()]);
  /* 10 per second of wall-clock time: slow frames lose some (a frame advances at most half a second), but it never runs ahead */
  const rate = (b[0] - a[0]) / ((b[1] - a[1]) / 1000);
  expect(rate).toBeGreaterThan(0.5);
  expect(rate).toBeLessThan(13);
  await expect.poll(async () => (await zst(page)).walk.passed, { timeout: 40_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator('#z-read')).toContainText('Zeros passed on the way up');
  await expect.poll(async () => (await zst(page)).walk.t, { timeout: 60_000 }).toBeGreaterThan(40);
  await page.click('#z-play');
  await expect(page.locator('#z-play')).toHaveText('Play t');
  const v = await page.evaluate(() => { const z = window.mathExplorer.zeta.state(); return { t: z.walk.t, ...window.mathExplorer.zetaView(0.5, z.walk.t) }; });
  expect(v.onView, `s follows into the frame: ${JSON.stringify(v)}`).toBe(true);
  /* the inset's window has moved up with t */
  expect((await zst(page)).walk.win[1]).toBeGreaterThan(50);
});

test('gallery: strip on playgrounds (desktop), hidden on landing and phones', async ({ page }, info) => {
  await go(page, 'newton');
  const gal = page.locator('#gallery');
  if (info.project.name === 'phone') { await expect(gal).toBeHidden(); return; }
  await expect(gal).toBeVisible();
  await expect(gal.locator('a')).toHaveCount(PUBLIC.length);
  await expect(gal.locator('a.on')).toHaveAttribute('href', '#newton');
  await gal.locator('a[href="#zeta"]').click();
  await expect(page.locator('#zeta')).toHaveClass(/on/);
  await page.goto('/index.html');
  await expect(gal).toBeHidden();
});

test('life: HashLife engine runs a gun and imports RLE', async ({ page }) => {
  await go(page, 'life');
  await page.click('#gol-eng [data-e=hl]');
  await expect(page.locator('#gol-hl')).toBeVisible();
  await page.click('#gol-clear');
  await page.locator('#gol-pats button', { hasText: 'Gosper gun' }).click();
  await setRange(page, 'l-j', 6);
  await page.click('#gol-step'); await page.click('#gol-step');
  await expect(page.locator('#gol-read')).toContainText('generation 128');
  const pop = Number((await page.locator('#gol-read').innerText()).match(/population ([\d,]+)/)[1].replace(/,/g, ''));
  expect(pop).toBeGreaterThan(36);
  await page.fill('#gol-rle', 'x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!');
  await page.click('#gol-rle-load');
  await expect(page.locator('#gol-read')).toContainText('Loaded 5 live cells');
  await page.click('#gol-fit');
  await page.click('#gol-eng [data-e=grid]');
  await expect(page.locator('#gol-read')).toContainText('population 5');
});

test('game of life: Life in Life loads the metapixel galaxy on the fast engine and runs', async ({ page }) => {
  await go(page, 'life');
  await page.click('#gol-mega-life');
  await expect(page.locator('#gol-read')).toContainText('Life in Life', { timeout: 20_000 });
  await expect(page.locator('#gol-eng [data-e=hl]')).toHaveClass(/on/);
  await expect(page.locator('#l-w')).toBeHidden();
  await page.click('#gol-play');
  await expect(page.locator('#gol-read')).not.toContainText('generation 0 ', { timeout: 15_000 });
  await page.click('#gol-play');
});

test('game of life: Mega Lisp in Life loads the Lisp computer and steps', async ({ page }) => {
  await go(page, 'life');
  await expect(page.locator('#gol-mega-lisp')).not.toHaveClass(/pri/);
  await page.click('#gol-mega-lisp');
  await expect(page.locator('#gol-read')).toContainText('Lisp in Life', { timeout: 30_000 });
  await page.click('#gol-step');
  await expect(page.locator('#gol-read')).not.toContainText('generation 0 ', { timeout: 30_000 });
});

test('game of life: a basic pattern after a mega demo returns to the grid engine', async ({ page }) => {
  await go(page, 'life');
  await page.click('#gol-mega-life');
  await expect(page.locator('#gol-read')).toContainText('Life in Life', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Glider', exact: true }).click();
  await expect(page.locator('#gol-eng [data-e=grid]')).toHaveClass(/on/);
  await expect(page.locator('#gol-read')).toContainText('population 5');
});

test('polynomials: the main z-plane actually draws (domain coloring and roots)', async ({ page }) => {
  await go(page, 'polynomials');
  await page.waitForTimeout(800);
  const varied = await page.evaluate(() => {
    const c = document.getElementById('rc'), g = c.getContext('2d');
    const d = g.getImageData(Math.floor(c.width * .2), Math.floor(c.height * .2), Math.floor(c.width * .4), Math.floor(c.height * .4)).data;
    const seen = new Set(); for (let i = 0; i < d.length; i += 4 * 97) seen.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4);
    return seen.size;
  });
  expect(varied, 'z-plane has many colors, not a blank canvas').toBeGreaterThan(20);
});

test('script hygiene: no two top-level functions share a name', async ({ page }) => {
  await page.goto('/index.html');
  const dups = await page.evaluate(() => {
    const js = [...document.scripts].map(s => s.textContent).join('\n');
    const names = [...js.matchAll(/(?<![\w.$])function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]);
    const nestedHelpers = new Set(['rec', 'expand']);
    const c = {}; for (const n of names) c[n] = (c[n] || 0) + 1;
    return Object.keys(c).filter(k => c[k] > 1 && !nestedHelpers.has(k));
  });
  expect(dups, 'a duplicate function declaration silently replaces the earlier one').toEqual([]);
});

test('switching tabs keeps the header and tab row in view', async ({ page }) => {
  await page.goto('/index.html');
  for (const tab of ['padic', 'polynomials', 'pendulum', 'times', 'zeta']) {
    await page.evaluate(t => { location.hash = t }, tab);
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => scrollY), tab).toBe(0);
  }
});

test('zeta: each plane-warp option animates, and the walk view restores the coloring', async ({ page }) => {
  test.setTimeout(150_000);
  await go(page, 'zeta');
  await page.click('#z-view [data-v=warp]');
  await expect(page.locator('#z-warp button.on')).toHaveAttribute('data-w', 'full');
  for (const [w, mode] of [['full', 'full'], ['cont', 'series'], ['sq', 'sq']]) {
    await page.click(`#z-warp [data-w=${w}]`);
    await expect(page.locator('#z-read')).toContainText('Animating');
    expect((await zst(page)).warp.mode).toBe(mode);
    await expect(page.locator('#z-c-cont')).toBeVisible({ visible: w === 'cont' });
    await expect(page.locator('#z-wnote')).not.toBeEmpty();
    const T0 = (await zst(page)).warp.T;
    await expect.poll(async () => (await zst(page)).warp.T, { timeout: 40_000 }).toBeGreaterThan(T0 + 0.1);
  }
  await page.click('#z-view [data-v=walk]');
  await expect(page.locator('#z-scrub')).toBeHidden();
  await expect(page.locator('#z-read')).toContainText('s =');
  await expect(page.locator('#z-cap')).toContainText('colored by argument');
  expect((await zst(page)).warp.mode).toBe(null);
  const v = await page.evaluate(() => window.mathExplorer.zetaView(1, 0));
  expect(v.onView && !v.underInset, 'the default frame comes back').toBe(true);
});

test('zeta: Analytic continuation is a named option; the grid reaches the continuation stage and the colors show the sum failing left of Re s = 1', async ({ page }) => {
  /* phone emulation on a loaded runner can take seconds a frame, and a frame advances the animation at most half a second,
     so this test checks that the animation starts, then sets the time through the scrubber instead of waiting for it */
  test.setTimeout(150_000);
  await go(page, 'zeta');
  await page.click('#z-view [data-v=warp]');
  await expect(page.locator('#z-warp [data-w=cont]')).toHaveText(/Analytic\s*continuation/);
  await page.click('#z-warp [data-w=cont]');
  await expect(page.locator('#z-lens button.on')).toHaveAttribute('data-l', 'series');
  await expect(page.locator('#z-wnote')).toContainText('only makes sense where Re s > 1');
  expect((await zst(page)).warp.mode).toBe('series');
  await expect.poll(async () => (await zst(page)).warp.T, { timeout: 60_000 }).toBeGreaterThan(0.1);
  /* the grid: the Re s > 1 half moves first, then the continuation grows (past T = 0.5 + 4.5 + 0.6, of 9.2) */
  await setRange(page, 'z-scrub-r', 0.7);
  let st = await zst(page);
  expect(st.warp.playing).toBe(false);
  expect(st.warp.T).toBeGreaterThan(5.7);
  expect(st.warp.T).toBeCloseTo(0.7 * st.warp.L, 6);
  await expect(page.locator('#z-wplay')).toHaveText('Play');
  await page.click('#z-lens [data-l=sums]');
  st = await zst(page);
  expect(st.warp.mode).toBe('sums');
  await expect(page.locator('#z-cap')).toContainText('partial sum');
  /* scrub into the sum phase: S_N(2) creeps up to π²/6 from below, S_N(−1) = N(N + 1)/2 runs away */
  await setRange(page, 'z-scrub-r', 0.3);
  await expect(page.locator('#z-wplay')).toHaveText('Play');
  const read = async () => { const t = await page.locator('#z-read').textContent(); const m = t.match(/N = (\d+) terms?\. At s = 2 the partial sum is ([\d.]+).* = (\d+), which never settles/); return m && m.slice(1).map(Number); };
  /* the readout redraws on the next frame, so wait for it to show the sum */
  expect((await zst(page)).warp.playing).toBe(false);
  await expect.poll(read, { timeout: 60_000 }).not.toBe(null);
  const r1 = await read();
  await setRange(page, 'z-scrub-r', 0.55);
  await expect.poll(async () => { const r = await read(); return r && r[0]; }, { timeout: 60_000 }).toBeGreaterThan(r1[0]);
  const r2 = await read();
  expect(r2[0]).toBeGreaterThan(r1[0]);
  expect(r2[1]).toBeGreaterThan(r1[1]);
  expect(r2[1]).toBeLessThan(Math.PI ** 2 / 6);
  expect(r2[2]).toBe(r2[0] * (r2[0] + 1) / 2);
  await expect(page.locator('#z-read')).toContainText('ζ(−1) = −1/12');
  /* then the continued ζ takes over from the line leftward */
  await setRange(page, 'z-scrub-r', 0.8);
  await expect(page.locator('#z-read')).toContainText('The continued ζ now reaches Re s =', { timeout: 60_000 });
  /* both lenses are under one option; the plaque explains it */
  await expect(page.locator('#zeta .zpv[data-v=warp]')).toContainText('Analytic continuation');
  await page.click('#z-wplay');
  await expect.poll(async () => (await zst(page)).warp.playing, { timeout: 30_000 }).toBe(true);
});

test('zeta: under reduced motion the plane warp opens on its finished picture and waits; a click still animates', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'zeta');
  await page.click('#z-view [data-v=warp]');
  let st = await zst(page);
  expect(st.warp.playing).toBe(false);
  expect(st.warp.T).toBeCloseTo(st.warp.L, 6);
  await expect(page.locator('#z-wplay')).toHaveText('Play');
  await page.click('#z-warp [data-w=sq]');
  await expect.poll(async () => (await zst(page)).warp.T, { timeout: 40_000 }).toBeGreaterThan(0.1);
  await page.click('#z-view [data-v=gamma]');
  expect((await zst(page)).gamma.spin).toBe(false);
  await expect(page.locator('#g-spin')).toHaveText('Spin');
});

test('zeta: Gamma values (Lanczos plus reflection) are right and finite', async ({ page }) => {
  await go(page, 'zeta');
  const v = await page.evaluate(() => {
    const G = window.mathExplorer.zeta.gamma, cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
    const refl = [[0.3, 0.7], [-2.5, 0.4], [0.1, -1.3], [-3.7, 0]].map(([x, y]) => {
      const p = cm(G(x, y), G(1 - x, -y)), sn = [Math.sin(Math.PI * x) * Math.cosh(Math.PI * y), Math.cos(Math.PI * x) * Math.sinh(Math.PI * y)], d = sn[0] ** 2 + sn[1] ** 2;
      const want = [Math.PI * sn[0] / d, -Math.PI * sn[1] / d]; return Math.hypot(p[0] - want[0], p[1] - want[1]) / Math.hypot(...want);
    });
    const grid = []; for (let x = -4.45; x <= 5; x += 0.37) for (let y = -3; y <= 3; y += 0.41) grid.push(G(x, y));
    return { five: G(5, 0), half: G(0.5, 0), one: G(1, 0), nearm1: G(-1 + 1e-3, 0), pole: G(-2, 0), rec: [G(2.3, 0.4), G(1.3, 0.4)], refl, grid, bad: [G(NaN, 0), G(1e9, 0)] };
  });
  expect(v.five[0]).toBeCloseTo(24, 9);
  expect(Math.abs(v.five[1])).toBeLessThan(1e-12);
  expect(v.half[0]).toBeCloseTo(Math.sqrt(Math.PI), 10);
  expect(v.one[0]).toBeCloseTo(1, 12);
  expect(Math.hypot(...v.nearm1)).toBeGreaterThan(900);
  expect(v.pole.pole).toBe(true);
  /* Γ(z + 1) = z Γ(z) */
  const zg = [1.3 * v.rec[1][0] - 0.4 * v.rec[1][1], 1.3 * v.rec[1][1] + 0.4 * v.rec[1][0]];
  expect(Math.hypot(zg[0] - v.rec[0][0], zg[1] - v.rec[0][1])).toBeLessThan(1e-11);
  for (const e of v.refl) expect(e).toBeLessThan(1e-11);
  for (const g of v.grid) { expect(Array.isArray(g)).toBe(true); expect(Number.isFinite(g[0]) && Number.isFinite(g[1])).toBe(true); }
  for (const b of v.bad) expect(b.out).toBe(true);
});

test('zeta: the Gamma landscape orbits, rolls, pans and zooms, reads Γ(z) on tap, and Reset restores the view', async ({ page }) => {
  await go(page, 'zeta');
  await page.click('#z-view [data-v=gamma]');
  await expect(page.locator('#z-read')).toContainText('Γ(5) = 4! = 24.000000');
  await expect(page.locator('#z-read')).toContainText('ξ(s) = ξ(1 − s)');
  await expect(page.locator('#z-icapf')).toHaveText('Γ(x) for real x');
  /* the idle spin turns it; Pause stops it */
  const y0 = (await zst(page)).gamma.cam.yaw;
  await expect.poll(async () => (await zst(page)).gamma.cam.yaw, { timeout: 40_000 }).toBeGreaterThan(y0 + 0.02);
  await page.click('#g-spin');
  await expect(page.locator('#g-spin')).toHaveText('Spin');
  const cam0 = (await zst(page)).gamma.cam;
  /* on a phone the buttons sit below the viewer, so bring it back into view before each gesture */
  const view = async () => { await page.locator('#zg3').scrollIntoViewIfNeeded(); return page.locator('#zg3').boundingBox(); };
  let box = await view(), cx = box.x + box.width * 0.4, cy = box.y + box.height * 0.45;
  const drag = async (dx, dy, mod) => { box = await view(); cx = box.x + box.width * 0.4; cy = box.y + box.height * 0.45; if (mod) await page.keyboard.down(mod); await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + dx / 2, cy + dy / 2); await page.mouse.move(cx + dx, cy + dy); await page.mouse.up(); if (mod) await page.keyboard.up(mod); };
  await drag(60, 25);
  let c = (await zst(page)).gamma.cam;
  expect(c.yaw).toBeCloseTo(cam0.yaw + 0.6, 1);
  expect(c.pitch).toBeGreaterThan(cam0.pitch + 0.1);
  await drag(50, 0, 'Shift');
  const c2 = (await zst(page)).gamma.cam;
  expect(Math.hypot(c2.T[0] - c.T[0], c2.T[1] - c.T[1], c2.T[2] - c.T[2])).toBeGreaterThan(0.05);
  expect(c2.yaw).toBeCloseTo(c.yaw, 6);
  await drag(40, 0, 'Alt');
  const c3 = (await zst(page)).gamma.cam;
  expect(c3.roll).toBeCloseTo(0.4, 1);
  await expect(page.locator('#g-roll')).toHaveValue(/^2[23]$/);
  await setRange(page, 'g-roll', -30);
  expect((await zst(page)).gamma.cam.roll).toBeCloseTo(-Math.PI / 6, 6);
  await page.locator('#zg3').dispatchEvent('wheel', { deltaY: -300, clientX: cx, clientY: cy });
  expect((await zst(page)).gamma.cam.zoom).toBeGreaterThan(1.2);
  await page.click('#g-reset');
  const r = (await zst(page)).gamma.cam;
  expect(r.yaw).toBeCloseTo(-0.42, 9); expect(r.pitch).toBeCloseTo(0.52, 9); expect(r.roll).toBe(0); expect(r.zoom).toBe(1); expect(r.T).toEqual([0, 0, 0.14]);
  await expect(page.locator('#g-roll')).toHaveValue('0');
  /* tap the surface over z = 2 + 0.5i and read Γ there */
  box = await view();
  const p = await page.evaluate(() => window.mathExplorer.zeta.gammaScreen(2, 0.5));
  expect(p.visible).toBe(true);
  await page.mouse.click(box.x + p.x, box.y + p.y);
  await expect.poll(async () => (await zst(page)).gamma.hover).not.toBe(null);
  const h = (await zst(page)).gamma.hover;
  expect(Math.hypot(h.x - 2, h.y - 0.5)).toBeLessThan(0.1);
  await expect(page.locator('#z-read')).toContainText(/z = (1\.9|2\.0)/);
  await expect(page.locator('#z-read')).toContainText('Γ(z) =');
  await expect(page.locator('#z-read')).toContainText('|Γ(z)| =');
});

test('no caret exponents in visible text anywhere', async ({ page }) => {
  await page.goto('/index.html');
  const tabs = ['home', ...TABS];
  const bad = [];
  for (const t of tabs) {
    await page.evaluate(x => { location.hash = x }, t);
    await page.waitForTimeout(200);
    const txt = await page.evaluate(x => (document.getElementById(x) || document.body).innerText, t);
    if (txt.includes('^')) bad.push(t + ': ' + txt.split('\n').filter(l => l.includes('^')).join(' | '));
  }
  expect(bad).toEqual([]);
});


test('order: tiles, tab row and gallery share the curated order', async ({ page }, info) => {
  await page.goto('/index.html');
  const want = PUBLIC.map(t => '#' + t);
  expect(await page.locator('.tile').evaluateAll(a => a.map(e => e.getAttribute('href')))).toEqual(want);
  expect(await page.locator('header nav a').evaluateAll(a => a.map(e => e.getAttribute('href')).filter(h => h !== '#home'))).toEqual(want);
  expect(await page.locator('#gallery a').evaluateAll(a => a.map(e => e.getAttribute('href')))).toEqual(want);
  await expect(page.locator('.tile[href="#zeta"] img')).toHaveAttribute('src', /^thumbs\/zeta\.jpg\?v=[0-9a-f]{10}$/);
  await expect(page.locator('#home .lede')).toContainText('Eighteen playgrounds');
});

test('hodge: tau = i lights (1, 0, 1) with rho 4; a generic tau gives rho 3', async ({ page }) => {
  await go(page, 'hodge');
  const read = page.locator('#hg-read');
  await page.click('#hg-jump [data-j="i"]');
  await expect(read).toContainText('ρ(E × E) = 4');
  await expect(read).toContainText('Hodge class (1, 0, 1)');
  for (const [j, cls] of [['w', '(1, 1, 1)'], ['s2', '(1, 0, 2)'], ['s7', '(1, −1, 2)']]) {
    await page.click(`#hg-jump [data-j="${j}"]`);
    await expect(read).toContainText('Hodge class ' + cls);
  }
  await page.click('#hg-jump [data-j="gen"]');
  await expect(read).toContainText('ρ(E × E) = 3');
  await expect(read).toContainText('Nothing lit up');
  const st = await page.evaluate(() => window.mathExplorer.hodge.state());
  expect(st.rho).toBe(3);
  expect(st.cls).toBeNull();
  const png = await page.locator('#hodge .fig.strip').screenshot();
  expect(png.length, 'period-lattice strip is not blank').toBeGreaterThan(4000);
});

test('hodge: Wander moves tau and Stop freezes it; swap exchanges the views', async ({ page }) => {
  await go(page, 'hodge');
  await page.click('#hg-wander');
  await expect(page.locator('#hg-wander')).toHaveText('Stop');
  const a = await page.evaluate(() => window.mathExplorer.hodge.state());
  await expect.poll(async () => { const b = await page.evaluate(() => window.mathExplorer.hodge.state()); return Math.hypot(a.x - b.x, a.y - b.y); }, { timeout: 15_000 }).toBeGreaterThan(1e-3);
  await page.click('#hg-wander');
  await expect(page.locator('#hg-wander')).toHaveText('Wander τ');
  const c = await page.evaluate(() => window.mathExplorer.hodge.state());
  await page.waitForTimeout(500);
  const d = await page.evaluate(() => window.mathExplorer.hodge.state());
  expect([d.x, d.y]).toEqual([c.x, c.y]);
  await expect(page.locator('#hodge .pane.full canvas')).toHaveId('hg3d');
  await page.click('#hodge .swap');
  await expect(page.locator('#hodge .pane.full canvas')).toHaveId('hgtau');
  const box = await page.locator('#hgtau').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.2);
  await expect.poll(() => page.evaluate(() => { const e = window.mathExplorer.hodge.state(); return Number.isFinite(e.x) && e.y > 0; })).toBe(true);
});

test('plaque credits: each inspired exhibit credits its creator, none elsewhere', async ({ page }) => {
  await page.goto('/index.html');
  const b3 = ['https://www.youtube.com/@3blue1brown', 'https://www.patreon.com/3blue1brown'];
  const sw = ['https://www.youtube.com/@twoswap', 'https://www.patreon.com/2swap'];
  const want = { quaternions: b3, zeta: b3, newton: b3, rectangle: b3, mandelbrot: sw, polynomials: sw, pendulum: sw,
    sandpile: ['https://www.youtube.com/@numberphile', 'https://www.patreon.com/numberphile'],
    times: ['https://www.youtube.com/@Mathologer', 'https://www.patreon.com/mathologer'],
    life: ['https://www.youtube.com/@RationalAnimations', 'https://www.rationalanimations.com/donate'],
    backprop: ['https://colah.github.io/posts/2014-03-NN-Manifolds-Topology/', 'https://github.com/colah/NN-Topology-Post'] };
  for (const [tab, hrefs] of Object.entries(want)) {
    const got = await page.locator(`#${tab} .plq .credit a`).evaluateAll(a => a.map(e => e.getAttribute('href')));
    expect(got, tab).toEqual(hrefs);
  }
  for (const tab of ['hodge', 'padic', 'coloring', 'stokes', 'spin', 'duality', 'collatz'])
    await expect(page.locator(`#${tab} .plq .credit`), tab).toHaveCount(0);
});


/* ---------- inscribed rectangle ---------- */
const irState = page => page.evaluate(() => window.mathExplorer.rectangle.state());
function expectRectangle(r) {
  expect(r).not.toBeNull();
  expect(Math.hypot(r.mid[0] - r.mid2[0], r.mid[1] - r.mid2[1]), 'diagonals share a midpoint').toBeLessThan(1e-9);
  expect(Math.abs(r.len - r.len2), 'diagonals have equal length').toBeLessThan(1e-9);
  expect(Math.min(...r.sides), 'a real rectangle, not two copies of one chord').toBeGreaterThan(1e-3);
  const [A, C, B] = [r.A, r.C, r.B];
  const dot = (A[0] - C[0]) * (B[0] - C[0]) + (A[1] - C[1]) * (B[1] - C[1]);
  expect(Math.abs(dot), 'right angle at C').toBeLessThan(1e-8);
}

test('rectangle: Find locates an inscribed rectangle on every preset loop', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no auto-spin: keeps the slow CI main thread free
  await go(page, 'rectangle');
  await expect(page.locator('#ir-slide')).toBeDisabled();
  for (const p of ['blob', 'bean', 'heart', 'squiggle']) {
    await page.click(`#ir-pre [data-p=${p}]`);
    await page.click('#ir-find');
    await expect(page.locator('#ir-read')).toContainText('Rectangle ACBD found');
    const s = await irState(page);
    expectRectangle(s.rect);
    expect(s.found).toBeGreaterThan(0);
    expect(s.a).toBeCloseTo(s.rect.x[0], 9);
  }
  await expect(page.locator('#ir-slide')).toBeEnabled();
});

test('rectangle: Slide keeps a true rectangle while its shape changes; Walk moves A and B', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no auto-spin: keeps the slow CI main thread free
  await go(page, 'rectangle');
  await page.click('#ir-find');
  const r0 = (await irState(page)).rect;
  await page.click('#ir-slide');
  await expect(page.locator('#ir-slide')).toHaveText('Stop sliding');
  await expect.poll(async () => Math.abs((await irState(page)).rect.aspect - r0.aspect), { timeout: 15_000 }).toBeGreaterThan(0.02);
  await page.click('#ir-slide');
  expectRectangle((await irState(page)).rect);
  await page.click('#ir-walk');
  await expect(page.locator('#ir-walk')).toHaveText('Stop walking');
  const a0 = (await irState(page)).a;
  await expect.poll(async () => (await irState(page)).a, { timeout: 15_000 }).not.toBeCloseTo(a0, 3);
  await page.click('#ir-walk');
  await expect(page.locator('#ir-walk')).toHaveText('Walk A and B');
});

test('rectangle: the Möbius strip animation plays, scrubs and hands back the surface', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no auto-spin: keeps the slow CI main thread free
  await go(page, 'rectangle');
  await expect(page.locator('#rectangle .pane.full canvas')).toHaveId('ir-surf'); // the surface is the default main view
  await page.click('#ir-mob');
  await expect(page.locator('#ir-scrub')).toBeVisible();
  await expect(page.locator('#rectangle .pane.full canvas')).toHaveId('ir-surf');
  await expect.poll(() => page.locator('#ir-scrub-r').inputValue().then(Number), { timeout: 10_000 }).toBeGreaterThan(0.02);
  await setRange(page, 'ir-scrub-r', 1);
  await expect(page.locator('#ir-mplay')).toHaveText('Play');
  const png = await page.locator('#rectangle .fig').first().screenshot();
  expect(png.length, 'Möbius strip is drawn').toBeGreaterThan(6000);
  await page.click('#ir-mob-off');
  await expect(page.locator('#ir-scrub')).toBeHidden();
  await expect(page.locator('#rectangle .pane.full canvas')).toHaveId('ir-surf');
  await page.click('#rectangle .swap');
  await expect(page.locator('#rectangle .pane.full canvas')).toHaveId('ir-loop');
});

test('rectangle: dragging A along the loop and a freehand loop both work', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no auto-spin: each synthetic mouse step waits a frame on slow CI
  await go(page, 'rectangle');
  await page.click('#rectangle .swap'); // bring the loop to the main view for drawing
  await expect(page.locator('#rectangle .pane.full canvas')).toHaveId('ir-loop');
  // wait for the swapped loop view to settle at its new size before aiming at A (on a busy runner the first frames lag)
  let prev = null;
  await expect.poll(async () => { const q = await page.evaluate(() => { const r = window.mathExplorer.rectangle; return r.screen(r.state().a); }); const same = prev && Math.hypot(q[0] - prev[0], q[1] - prev[1]) < 0.5; prev = q; return same; }, { timeout: 15000, intervals: [250] }).toBe(true);
  const s0 = await irState(page);
  const box = await page.locator('#ir-loop').boundingBox();
  const from = await page.evaluate(a => window.mathExplorer.rectangle.screen(a), s0.a);
  const to = await page.evaluate(a => window.mathExplorer.rectangle.screen(a), s0.a + 0.2);
  // what is under the pointer where A is drawn (reported if the drag misses)
  const under = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}#${e.id}.${e.className}` : 'nothing'; }, from);
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 5 });
  await page.mouse.move(to[0], to[1], { steps: 5 });
  await page.mouse.up();
  const s1a = await irState(page);
  expect(Math.abs(s1a.a - (s0.a + 0.2)), `A followed the pointer along the loop (from ${from.map(Math.round)} to ${to.map(Math.round)}, under the pointer: ${under}, box ${[box.x, box.y, box.width, box.height].map(Math.round)}, scrollY ${await page.evaluate(() => scrollY)})`).toBeLessThan(0.02);
  expect(s1a.b).toBeCloseTo(s0.b, 9);
  await page.click('#ir-mode [data-m=draw]');
  const pts = [[.3, .5], [.42, .22], [.6, .2], [.72, .45], [.66, .75], [.45, .78], [.32, .66], [.3, .52]];
  await page.mouse.move(box.x + pts[0][0] * box.width, box.y + pts[0][1] * box.height);
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(box.x + p[0] * box.width, box.y + p[1] * box.height, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#ir-mode [data-m=move]')).toHaveClass(/on/);
  await expect(page.locator('#ir-read')).toContainText('New loop');
  const s1 = await irState(page);
  expect(s1.loop).not.toEqual(s0.loop);
  await page.click('#ir-find');
  expectRectangle((await irState(page)).rect);
});

const spState = page => page.evaluate(() => window.mathExplorer.sandpile.state());
async function spSettle(page) {
  await page.click('#sp-stab');
  await expect.poll(async () => { const s = await spState(page); return !!s && s.stable; }, { timeout: 30_000 }).toBe(true);
  return spState(page);
}

test('sandpile: opens on the zero e; e + a recurrent pile gives the same pile back', async ({ page }) => {
  await go(page, 'sandpile');
  await expect.poll(async () => { const s = await spState(page); return !!s && s.isZero; }, { timeout: 30_000 }).toBe(true);
  await setRange(page, 'sp-n', 40);
  await page.click('#sp-ops [data-op=three]');
  const s = await spSettle(page);
  expect(s.recurrent, 'anything + all 3s settles into a recurrent pile').toBe(true);
  const before = await page.evaluate(() => window.mathExplorer.sandpile.grid());
  await page.click('#sp-zero');
  await expect(page.locator('#sp-read')).toContainText('came back exactly', { timeout: 30_000 });
  expect(await page.evaluate(() => window.mathExplorer.sandpile.grid())).toEqual(before);
  const e = await page.evaluate(() => window.mathExplorer.sandpile.zero());
  expect(e.length).toBe(1600);
  expect(e.every(v => v >= 0 && v <= 3)).toBe(true);
  expect(e.some(v => v !== 3), 'e is not the all-3 pile').toBe(true);
});

test('sandpile: Watch e form animates (6 − (6)°)° into the same zero', async ({ page }) => {
  await go(page, 'sandpile');
  await setRange(page, 'sp-n', 24);
  await setRange(page, 'sp-v', 6); // 8 waves a frame: slow enough that the steps stay on the readout for a while on a fast machine
  await page.click('#sp-find');
  await expect(page.locator('#sp-read')).toContainText('Step', { timeout: 10_000 });
  await expect(page.locator('#sp-read')).toContainText('acts as zero', { timeout: 30_000 });
  const s = await spState(page);
  expect(s.isZero).toBe(true);
  expect(s.recurrent).toBe(true);
  expect(await page.evaluate(() => window.mathExplorer.sandpile.grid())).toEqual(await page.evaluate(() => window.mathExplorer.sandpile.zero()));
});

test('sandpile: stabilizing keeps every grain except those lost off the edge', async ({ page }) => {
  await go(page, 'sandpile');
  await setRange(page, 'sp-n', 32);
  await setRange(page, 'sp-k', 14);
  await page.click('#sp-center');
  await expect(page.locator('#sp-read')).toContainText('fall off the edge');
  let s = await spSettle(page);
  expect(s.added).toBe(16384);
  expect(s.lost).toBeGreaterThan(0);
  expect(s.grains + s.lost).toBe(s.added);
  expect((await page.evaluate(() => window.mathExplorer.sandpile.grid())).every(v => v >= 0 && v <= 3)).toBe(true);
  await page.click('#sp-ops [data-op=rand]');
  await page.click('#sp-ops [data-op=double]');
  s = await spSettle(page);
  expect(s.grains + s.lost).toBe(s.added);
  await setRange(page, 'sp-n', 121);
  await setRange(page, 'sp-k', 13);
  await page.click('#sp-center');
  s = await spSettle(page);
  expect(s.lost, 'a pile that fits loses nothing').toBe(0);
  expect(s.grains).toBe(8192);
  const g = await page.evaluate(() => window.mathExplorer.sandpile.grid()), n = 121, at = (x, y) => g[y * n + x];
  let sym = true;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (at(x, y) !== at(n - 1 - x, y) || at(x, y) !== at(y, x)) sym = false;
  expect(sym, 'the center pile has the symmetry of the square').toBe(true);
});

test('sandpile: rain records avalanches in the inset', async ({ page }) => {
  await go(page, 'sandpile');
  await setRange(page, 'sp-n', 48);
  await page.click('#sp-ops [data-op=three]');
  await spSettle(page);
  await setRange(page, 'sp-v', 12);
  await page.click('#sp-rain');
  await expect(page.locator('#sp-rain')).toHaveText('Stop rain');
  await expect.poll(async () => (await spState(page)).avalanches, { timeout: 15_000 }).toBeGreaterThan(200);
  await page.click('#sp-rain');
  const s = await spState(page);
  expect(s.grains + s.lost).toBe(s.added);
  await expect(page.locator('#sp-read')).toContainText('biggest');
});

test('stokes: both sides agree for every field, and rotation gives 2 x area(D)', async ({ page }) => {
  await go(page, 'stokes');
  const read = page.locator('#sk-read');
  await expect(read).toContainText('∮');
  for (const f of ['rot', 'whirl', 'grad']) {
    await page.click(`#sk-field [data-f=${f}]`);
    await expect(page.locator(`#sk-field [data-f=${f}]`)).toHaveClass(/on/);
    const s = await page.evaluate(() => window.mathExplorer.stokes.state());
    expect(s.field).toBe(f);
    expect(Math.abs(s.flux - s.circ), f).toBeLessThan(1e-6 * Math.max(1, Math.abs(s.circ)));
    if (f === 'rot') expect(s.circ).toBeCloseTo(2 * s.area, 6);
    if (f === 'whirl') expect(Math.abs(s.circ)).toBeGreaterThan(0.1);
  }
  await expect(read).toContainText('φ');
});

test('stokes: reshaping the cap leaves the flux unchanged; moving C changes it', async ({ page }) => {
  await go(page, 'stokes');
  for (const field of ['rot', 'whirl']) {
    const a = await page.evaluate(f => window.mathExplorer.stokes.set({ field: f, bulge: 1, ax: 0, ay: 0 }), field);
    const shapes = [{ bulge: -0.7 }, { bulge: 2.6 }, { ax: 0.5, ay: -0.3 }, { bulge: 0.2, ax: -0.4, ay: 0.4 }];
    for (const o of shapes) {
      const b = await page.evaluate(x => window.mathExplorer.stokes.set(x), o);
      expect(Math.abs(b.flux - a.flux), field + ' ' + JSON.stringify(o)).toBeLessThan(1e-6 * Math.max(1, Math.abs(a.flux)));
      expect(Math.abs(b.circ - a.circ)).toBeLessThan(1e-9 * Math.max(1, Math.abs(a.circ)));
    }
  }
  await setRange(page, 'sk-bulge', 2.2);
  await expect(page.locator('#sk-read')).toContainText('the flux moved by');
  const c = await page.evaluate(() => window.mathExplorer.stokes.state());
  await setRange(page, 'sk-size', 0.6);
  const d = await page.evaluate(() => window.mathExplorer.stokes.state());
  expect(Math.abs(d.flux - c.flux)).toBeGreaterThan(0.01);
  expect(Math.abs(d.flux - d.circ)).toBeLessThan(1e-6 * Math.max(1, Math.abs(d.circ)));
});

test('stokes: a gradient field gives zero on both sides', async ({ page }) => {
  await go(page, 'stokes');
  await page.click('#sk-field [data-f=grad]');
  for (const bulge of [-0.8, 1, 2.6]) {
    const s = await page.evaluate(b => window.mathExplorer.stokes.set({ bulge: b }), bulge);
    expect(Math.abs(s.circ)).toBeLessThan(1e-6);
    expect(Math.abs(s.flux)).toBeLessThan(1e-6);
  }
});

test('stokes: tile area is |n| du dv, cells and morph animate, inset drags the point, swap works', async ({ page }) => {
  await go(page, 'stokes');
  const s = await page.evaluate(() => window.mathExplorer.stokes.state());
  expect(s.tileA).toBeCloseTo(s.tileN, 9);
  expect(Math.abs(s.patch - s.tileA) / s.tileA).toBeLessThan(0.2);
  await page.click('#sk-cells');
  await expect(page.locator('#sk-cells')).toHaveText('Hide the cells');
  await page.click('#sk-morph');
  await expect(page.locator('#sk-morph')).toHaveText('Stop morphing');
  const b0 = s.bulge;
  await expect.poll(() => page.evaluate(() => window.mathExplorer.stokes.state().bulge), { timeout: 10_000 }).not.toBe(b0);
  const m = await page.evaluate(() => window.mathExplorer.stokes.state());
  expect(Math.abs(m.flux - m.circ)).toBeLessThan(1e-6 * Math.max(1, Math.abs(m.circ)));
  await page.click('#sk-morph');
  await expect(page.locator('#sk-morph')).toHaveText('Morph the cap');
  await page.click('#sk-arrows');
  await expect(page.locator('#sk-arrows')).toHaveText('Field arrows: off');
  await expect(page.locator('#stokes .pane.full canvas')).toHaveId('sk3d');
  await page.click('#stokes .swap');
  await expect(page.locator('#stokes .pane.full canvas')).toHaveId('skuv');
  await expect.poll(async () => (await page.locator('#skuv').boundingBox()).width).toBeGreaterThan(300);
  const box = await page.locator('#skuv').boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect.poll(() => page.evaluate(() => { const t = window.mathExplorer.stokes.state(); return t.u > 0.3 && t.u < 0.7 && t.v > 2 && t.v < 4.3; })).toBe(true);
  const png = await page.locator('#stokes .fig').screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('stokes: the cells start at the finest grid; every level cancels its inside edges and keeps the rim', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // keeps the canvas drag below cheap on slow CI
  await go(page, 'stokes');
  await page.click('#sk-cells');
  await expect(page.locator('#sk-scrub')).toBeVisible();
  await expect(page.locator('#sk-cread')).toBeVisible();
  // pressing the button plays it right away, even under reduced motion (user-initiated)
  expect((await page.evaluate(() => window.mathExplorer.stokes.cellState())).playing).toBe(true);
  await expect(page.locator('#sk-cplay')).toHaveText('Pause');
  const c0 = await page.evaluate(() => window.mathExplorer.stokes.cells({ play: false, t: 0 }));
  const lv0 = await page.evaluate(() => window.mathExplorer.stokes.levels());
  expect(c0.t).toBe(0);
  expect(c0.level).toBe(0);
  expect(c0.playing).toBe(false);
  expect(c0.cells).toBe(Math.max(...lv0.map(l => l.cells)));
  expect(c0.pairsLeft).toBe(c0.pairs);
  expect(c0.pairs).toBeGreaterThan(100);
  await expect(page.locator('#sk-cread')).toContainText('8 × 16 = 128 cells');
  await expect(page.locator('#sk-scrub label')).toContainText('8 × 16');
  for (const f of ['rot', 'whirl', 'grad']) {
    const L = await page.evaluate(f => { const k = window.mathExplorer.stokes; k.set({ field: f }); return k.levels(); }, f);
    expect(L.map(l => l.cells)).toEqual([128, 32, 8, 2, 1]);
    for (const l of L) {
      const tol = 1e-6 * Math.max(1, Math.abs(l.circ));
      expect(Math.abs(l.inside), f + ' inside ' + l.cells).toBeLessThan(1e-9 * Math.max(1, l.insidePlus));
      expect(Math.abs(l.rim - l.circ), f + ' rim ' + l.cells).toBeLessThan(tol);
      expect(Math.abs(l.rim - l.flux), f + ' flux ' + l.cells).toBeLessThan(tol);
      expect(Math.abs(l.cellSum - l.rim)).toBeLessThan(1e-9 * Math.max(1, l.insidePlus));
    }
    expect(L[0].insidePlus).toBeGreaterThan(1);
    expect(L[4].pairs).toBe(0);
  }
  await page.evaluate(() => window.mathExplorer.stokes.set({ field: 'whirl' }));
  const frames = await page.evaluate(() => { const k = window.mathExplorer.stokes, T = k.cellState().T, out = []; for (let i = 0; i <= 80; i++) out.push(k.cells({ t: T * i / 80 })); return out; });
  for (let i = 0; i < frames.length; i++) {
    const c = frames[i];
    for (const k of ['t', 'inside', 'insidePlus', 'rim', 'cellSum']) expect(Number.isFinite(c[k]), k).toBe(true);
    expect(Math.abs(c.inside)).toBeLessThan(1e-9 * Math.max(1, c.insidePlus));
    expect(Math.abs(c.rim - c.circ)).toBeLessThan(1e-6 * Math.max(1, Math.abs(c.circ)));
    if (i) { expect(c.pairsLeft).toBeLessThanOrEqual(frames[i - 1].pairsLeft); expect(c.level).toBeGreaterThanOrEqual(frames[i - 1].level); }
  }
  const end = frames[frames.length - 1];
  expect(end.phase).toBe('final');
  expect(end.pairsLeft).toBe(0);
  await expect(page.locator('#sk-cread')).toContainText('Only the rim C is left');
  const mid = await page.evaluate(() => window.mathExplorer.stokes.cells({ t: 3 }));
  expect(mid.pairsLeft).toBeLessThan(c0.pairs);
  expect(mid.pairsLeft).toBeGreaterThan(0);
  const box = await page.locator('#sk3d').boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.8);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.7, { steps: 4 }); await page.mouse.up();
  const png = await page.locator('#stokes .fig').screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('stokes: the field-arrow slider thins and thickens the field within its cap', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // draws on demand only, so the dense field stays cheap on slow CI
  await go(page, 'stokes');
  const s0 = await page.evaluate(() => window.mathExplorer.stokes.state());
  expect(s0.fieldArrows).toBeGreaterThan(150);
  expect(s0.fieldGrid).toBeLessThanOrEqual(s0.fieldCap);
  await expect(page.locator('label[for=sk-dens]')).toContainText('arrows');
  await setRange(page, 'sk-dens', 1);
  const lo = await page.evaluate(() => window.mathExplorer.stokes.state());
  await setRange(page, 'sk-dens', 10);
  const hi = await page.evaluate(() => window.mathExplorer.stokes.state());
  expect(lo.fieldGrid).toBeLessThan(s0.fieldGrid);
  expect(hi.fieldGrid).toBeGreaterThan(s0.fieldGrid);
  expect(hi.fieldGrid).toBeLessThanOrEqual(hi.fieldCap);
  expect(hi.fieldArrows).toBeLessThanOrEqual(hi.fieldCap);
  await expect(page.locator('label[for=sk-dens]')).toContainText(String(hi.fieldGrid));
  const junk = await page.evaluate(() => { const k = window.mathExplorer.stokes; return [k.set({ density: 1e9 }), k.set({ density: -1e9 }), k.set({ density: NaN }), k.set({ density: 'lots' })]; });
  expect(junk[0].fieldGrid).toBe(hi.fieldGrid);
  expect(junk[1].fieldGrid).toBe(lo.fieldGrid);
  expect(junk[2].fieldGrid).toBe(lo.fieldGrid);
  expect(junk[3].fieldGrid).toBe(lo.fieldGrid);
  await page.click('#sk-field [data-f=whirl]');
  await setRange(page, 'sk-dens', 10);
  const w = await page.evaluate(() => window.mathExplorer.stokes.state());
  expect(w.fieldArrows).toBeGreaterThan(0);
  expect(w.fieldArrows).toBeLessThanOrEqual(w.fieldCap);
  const png = await page.locator('#stokes .fig').screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('stokes: scrubbing during play, stepping, swapping views and reshaping mid-animation stay finite', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // frames are drawn only while the cells play or the cap morphs
  await go(page, 'stokes');
  const api = (o) => page.evaluate(o => window.mathExplorer.stokes.cells(o), o);
  const st = () => page.evaluate(() => window.mathExplorer.stokes.cellState());
  await page.click('#sk-cells');
  await page.evaluate(() => window.mathExplorer.stokes.cells({ play: true }));
  await expect.poll(async () => (await st()).t, { timeout: 15_000 }).toBeGreaterThan(0);
  await setRange(page, 'sk-scrub-r', 0.5);
  let c = await st();
  expect(c.playing).toBe(false);
  expect(c.t).toBeCloseTo(c.T / 2, 6);
  await page.click('#sk-cplay');
  await expect(page.locator('#sk-cplay')).toHaveText('Pause');
  await page.click('#stokes .swap');
  await expect(page.locator('#stokes .pane.full canvas')).toHaveId('skuv');
  await expect.poll(async () => (await st()).t, { timeout: 15_000 }).toBeGreaterThan(c.t);
  await setRange(page, 'sk-scrub-r', 0.01);
  c = await st();
  expect(c.playing).toBe(false);
  await page.click('#sk-cstep');
  c = await st();
  expect(c.playing).toBe(true);
  await page.click('#sk-cstep');
  c = await st();
  expect(c.playing).toBe(false);
  expect(c.keys).toContain(c.t);
  await setRange(page, 'sk-scrub-r', 1);
  c = await st();
  expect(c.phase).toBe('final');
  await page.click('#sk-cplay');
  c = await st();
  expect(c.t).toBeLessThan(c.T / 2);
  await page.click('#stokes .swap');
  await expect(page.locator('#stokes .pane.full canvas')).toHaveId('sk3d');
  for (const o of [{ t: NaN }, { t: 1e12 }, { t: -1e12 }, { frac: Infinity }, { frac: 0.37, step: true }, { play: 'yes' }, {}]) {
    const r = await api(o);
    for (const k of ['t', 'inside', 'rim', 'cellSum', 'pairsLeft', 'arrows']) expect(Number.isFinite(r[k]), JSON.stringify(o) + ' ' + k).toBe(true);
    expect(r.t).toBeGreaterThanOrEqual(0);
    expect(r.t).toBeLessThanOrEqual(r.T);
  }
  expect((await api({ play: false })).playing).toBe(false); // the rest reshapes a paused frame
  await page.click('#sk-field [data-f=whirl]');
  await page.click('#sk-morph');
  const b0 = (await page.evaluate(() => window.mathExplorer.stokes.state())).bulge;
  await expect.poll(() => page.evaluate(() => window.mathExplorer.stokes.state().bulge), { timeout: 10_000 }).not.toBe(b0);
  c = await st();
  expect(Math.abs(c.rim - c.circ)).toBeLessThan(1e-6 * Math.max(1, Math.abs(c.circ)));
  expect(Math.abs(c.inside)).toBeLessThan(1e-9 * Math.max(1, c.insidePlus));
  await page.click('#sk-morph');
  await setRange(page, 'sk-size', 0.05);
  await setRange(page, 'sk-bulge', 2.6);
  await setRange(page, 'sk-dens', 10);
  c = await st();
  expect(Math.abs(c.rim - c.circ)).toBeLessThan(1e-6 * Math.max(1, Math.abs(c.circ)));
  await page.click('#sk-cells');
  await expect(page.locator('#sk-scrub')).toBeHidden();
  await expect(page.locator('#sk-cread')).toBeHidden();
  await expect(page.locator('#sk-cells')).toHaveText('Watch the cells cancel');
  expect((await st()).on).toBe(false);
});

/* ---------- map coloring ---------- */
const clApi = (page, js, arg) => page.evaluate(([js, arg]) => new Function('m', 'arg', 'return ' + js)(window.mathExplorer.coloring, arg), [js, arg]);
function clProper(st) {
  for (let i = 0; i < st.n; i++) { if (st.colors[i] < 0) return `country ${i} uncolored`; for (const j of st.adj[i]) if (st.colors[j] === st.colors[i]) return `${i} and ${j} share color ${st.colors[i]}`; }
  return 'ok';
}
/* a country whose center is in the open (upper left), away from the inset */
const clOpen = page => page.evaluate(() => { const m = window.mathExplorer.coloring, r = document.getElementById('cl-c').getBoundingClientRect(), st = m.state();
  let best = 0, bd = Infinity; for (let i = 0; i < st.n; i++) { const q = m.screen(i), d = Math.hypot(q[0] - r.left - r.width * 0.3, q[1] - r.top - r.height * 0.35); if (d < bd) { bd = d; best = i; } } return best; });
async function clTap(page, xy) { await page.locator('#cl-c').scrollIntoViewIfNeeded(); const q = await xy(); await page.mouse.click(q[0], q[1]); }

test('coloring: Kempe chains and backtracking 4-color many maps; greedy and DSATUR are proper too', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  for (const [n, seed] of [[12, 1], [40, 2], [90, 3], [160, 4], [200, 5]]) {
    expect(await clApi(page, 'm.newMap(arg[0], arg[1], false)', [n, seed])).toBe(n);
    for (const alg of ['kempe', 'backtrack', 'dsatur', 'greedy']) {
      await clApi(page, 'm.solve(arg)', alg);
      const st = await clApi(page, 'm.state()');
      expect(clProper(st), `${alg} on ${n} countries`).toBe('ok');
      if (alg === 'kempe' || alg === 'backtrack') expect(st.used, `${alg} on ${n} countries`).toBeLessThanOrEqual(4);
    }
  }
  await clApi(page, 'm.newMap(60, 9, true)');
  await clApi(page, 'm.solve("backtrack")');
  const st = await clApi(page, 'm.state()');
  expect(st.torus).toBe(true);
  expect(clProper(st)).toBe('ok');
});

test('coloring: every control sits in the side panel; Flat map / Torus and New map recolor by themselves; methods have plain names', async ({ page }) => {
  await go(page, 'coloring');
  // nothing under the viewer: the controls, the run row and the readout are all in the control panel
  for (const sel of ['#cl-mode', '#cl-algs', '#cl-read', '#cl-spd', '#cl-clear', '#cl-surf', '#cl-new'])
    expect(await page.locator(sel).evaluate(e => !!e.closest('aside.ctl')), `${sel} is in the control panel`).toBe(true);
  await expect(page.locator('#cl-bar')).toHaveCount(0);
  await expect(page.locator('#cl-k7')).toHaveCount(0);
  await expect(page.locator('#cl-algs button b')).toHaveText(['Greedy', 'Busiest first', 'Kempe chains', 'Backtracking']);
  await expect(page.locator('#cl-algs [data-a=dsatur] small')).toHaveText('most crowded next');
  // the first load colors itself; switching surface recolors the same capitals with no extra tap
  await expect.poll(async () => (await clApi(page, 'm.state()')).uncolored, { timeout: 20000 }).toBe(0);
  await clApi(page, 'm.skip()');
  await page.click('#cl-surf [data-s=torus]');
  let st = await clApi(page, 'm.state()');
  expect(st.torus).toBe(true);
  expect(st.playing || st.uncolored === 0, 'the torus map starts coloring at once').toBe(true);
  await expect.poll(async () => { const s = await clApi(page, 'm.state()'); return s.uncolored === 0 && !s.playing; }, { timeout: 30000 }).toBe(true);
  st = await clApi(page, 'm.state()');
  expect(st.conflicts).toBe(0);
  // the method you picked last is the one a new map uses
  await page.click('#cl-algs [data-a=dsatur]');
  await clApi(page, 'm.skip()');
  await page.click('#cl-new');
  expect((await clApi(page, 'm.state()')).alg).toBe('dsatur');
  await expect(page.locator('#cl-read')).toContainText('Busiest first', { timeout: 20000 });
  await clApi(page, 'm.skip()');
  await page.click('#cl-surf [data-s=plane]');
  expect((await clApi(page, 'm.state()')).torus).toBe(false);
  expect((await clApi(page, 'm.state()')).alg).toBe('dsatur');
  // painting: a new map stays blank for you to paint
  await page.click('#cl-mode [data-m=paint]');
  await page.click('#cl-new');
  st = await clApi(page, 'm.state()');
  expect(st.playing).toBe(false);
  expect(st.uncolored).toBe(st.n);
});

test('coloring: the seven-country torus needs, and gets, seven colors', async ({ page }) => {
  await go(page, 'coloring');
  await clApi(page, 'm.k7()');
  let st = await clApi(page, 'm.state()');
  expect(st.torus).toBe(true);
  expect(st.n).toBe(7);
  expect(st.borders).toBe(21);
  expect(st.adj.every(a => a.length === 6), 'every country borders all six others').toBe(true);
  await page.click('#cl-algs [data-a=backtrack]');
  await expect.poll(async () => (await clApi(page, 'm.state()')).playing, { timeout: 30_000 }).toBe(false);
  st = await clApi(page, 'm.state()');
  expect(st.used).toBe(7);
  expect(clProper(st)).toBe('ok');
  await expect(page.locator('#cl-read')).toContainText('Ruled out first: 4 (impossible), 5 (impossible), 6 (impossible)');
  await clApi(page, 'm.solve("dsatur")');
  expect((await clApi(page, 'm.state()')).used).toBe(7);
});

test('coloring: the Kempe animation swaps chains and ends on a proper 4-coloring', async ({ page }) => {
  await go(page, 'coloring');
  await clApi(page, 'm.newMap(70, 12, false)');
  await page.click('#cl-algs [data-a=kempe]');
  await expect(page.locator('#cl-read')).toContainText('step', { timeout: 10_000 });
  await expect.poll(async () => (await clApi(page, 'm.state()')).playing, { timeout: 40_000 }).toBe(false);
  const st = await clApi(page, 'm.state()');
  expect(clProper(st)).toBe('ok');
  expect(st.used).toBeLessThanOrEqual(4);
  await expect(page.locator('#cl-read')).toContainText('Kempe chains: 4 colors');
  await page.click('#cl-dual');
  await expect(page.locator('#cl-dual')).toHaveText('Dual graph: on');
});

test('coloring: painting counts colors and flags conflicts; tapping adds and removes countries', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  await clApi(page, 'm.newMap(30, 21, false)');
  await page.click('#cl-clear');
  await page.click('#cl-mode [data-m=paint]');
  const st0 = await clApi(page, 'm.state()');
  const a = await clOpen(page), nb = st0.adj[a];
  for (const [i, c] of [[a, 0], [nb[0], 0], [nb[1], 2]]) {
    await page.click(`#cl-pal [data-c="${c}"]`);
    await clTap(page, () => clApi(page, 'm.screen(arg)', i));
  }
  let st = await clApi(page, 'm.state()');
  expect(st.colors[a]).toBe(0);
  expect(st.used).toBe(2);
  expect(st.conflicts).toBe(1);
  await expect(page.locator('#cl-read')).toContainText('conflicts: 1');
  await page.click('#cl-pal [data-c="-1"]');
  await clTap(page, () => clApi(page, 'm.screen(arg)', nb[0]));
  st = await clApi(page, 'm.state()');
  expect(st.conflicts).toBe(0);
  expect(st.colors[nb[0]]).toBe(-1);
  await page.click('#cl-mode [data-m=seeds]');
  await clApi(page, 'm.newMap(2, 5, false)');
  await page.locator('#cl-c').scrollIntoViewIfNeeded();
  const box = await page.locator('#cl-c').boundingBox();
  const far = await clApi(page, '[0, 1].map(i => m.screen(i, true))');
  const spot = [[0.08, 0.1], [0.92, 0.1], [0.08, 0.9], [0.92, 0.9]].map(([u, v]) => [box.x + u * box.width, box.y + v * box.height])
    .sort((p, q) => Math.min(...far.map(f => Math.hypot(f[0] - q[0], f[1] - q[1]))) - Math.min(...far.map(f => Math.hypot(f[0] - p[0], f[1] - p[1]))))[0];
  await clTap(page, async () => spot);
  expect((await clApi(page, 'm.state()')).n).toBe(3);
  await clTap(page, () => clApi(page, 'm.screen(2, true)'));
  expect((await clApi(page, 'm.state()')).n).toBe(2);
});

test('coloring: grid BFS reaches every square, a maze is a spanning tree, and the route walks it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  await page.click('#cl-view [data-v=grid]');
  await expect(page.locator('#cl-gridctl')).toBeVisible();
  await expect(page.locator('#cl-gridctl')).toBeVisible();
  await expect(page.locator('#cl-mapctl')).toBeHidden();
  await expect(page.locator('#cl-clear')).toBeHidden();
  /* entering the view shows a finished search at once when motion is reduced */
  await expect.poll(async () => { const g = await clApi(page, 'm.grid()'); return g.C > 0 && g.reached === g.C * g.R && !g.running; }).toBe(true);
  await page.click('#cl-maze');
  let g = await clApi(page, 'm.grid()');
  expect(g.mazed).toBe(true);
  expect(g.carving).toBe(false);
  expect(g.passages).toBe(g.C * g.R - 1);
  expect(g.running, 'a search the reader asked for still runs step by step').toBe(true);
  await expect(page.locator('#cl-skip')).toBeVisible();
  await page.click('#cl-skip');
  await expect(page.locator('#cl-skip')).toBeHidden();
  g = await clApi(page, 'm.grid()');
  expect(g.running).toBe(false);
  expect(g.reached).toBe(g.C * g.R);
  expect(g.path[0]).toBe(g.src);
  expect(g.path[g.path.length - 1]).toBe(g.dst);
  for (let k = 1; k < g.path.length; k++) { const a = g.path[k - 1], b = g.path[k]; expect(Math.abs(a - b) === 1 || Math.abs(a - b) === g.C).toBe(true); }
  await expect(page.locator('#cl-read')).toContainText('Route to the goal');
  await page.click('#cl-open');
  await page.click('#cl-floods [data-f=dij]');
  await expect(page.locator('#cl-legend')).toContainText('costs 1 to 9');
  await clApi(page, 'm.skip()');
  g = await clApi(page, 'm.grid()');
  expect(g.kind).toBe('dij');
  expect(g.reached).toBe(g.C * g.R);
  await page.click('#cl-view [data-v=map]');
  await expect(page.locator('#cl-mapctl')).toBeVisible();
  await expect(page.locator('#cl-mapctl')).toBeVisible();
});

/* what the viewer shows: for each country, the palette color whose hue the pixels at its center match (majority of 5 samples),
   or -1 for a gray, uncolored country, or null when the country is hidden under the inset or off the canvas */
const clSeen = page => page.evaluate(() => {
  const m = window.mathExplorer.coloring, cv = document.getElementById('cl-c'), r = cv.getBoundingClientRect(), k = cv.width / r.width, g = cv.getContext('2d');
  const ins = document.querySelector('#coloring .pane.mini').getBoundingClientRect(), pal = m.palette().slice(0, 7).map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
  /* a country's wash is about half its color over the dark sea: compare with those blends; gray (low chroma) is uncolored */
  const P = pal.map(c => c.map((x, j) => (x + [37, 43, 59][j]) / 2)), chroma = c => { const mu = (c[0] + c[1] + c[2]) / 3; return Math.hypot(c[0] - mu, c[1] - mu, c[2] - mu); };
  const cls = (x, y) => { const d = g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data; if (chroma(d) < 40) return -1;
    let b = -2, bd = Infinity; P.forEach((p, i) => { const e = Math.hypot(p[0] - d[0], p[1] - d[1], p[2] - d[2]); if (e < bd) { bd = e; b = i; } }); return b; };
  return m.state().colors.map((_, i) => { const q = m.screen(i); if (!q) return null; const x = q[0] - r.left, y = q[1] - r.top;
    if (x < 10 || y < 10 || x > r.width - 10 || y > r.height - 10 || (q[0] > ins.left - 10 && q[1] > ins.top - 10)) return null;
    const v = [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].map(([a, b]) => cls(x + a, y + b)), c = {}; for (const w of v) c[w] = (c[w] || 0) + 1;
    return +Object.keys(c).sort((a, b) => c[b] - c[a])[0]; });
});
/* the share of visible countries whose drawn color is what the state says */
async function clMatch(page) { const st = await clApi(page, 'm.state()'), seen = await clSeen(page); let n = 0, ok = 0;
  seen.forEach((c, i) => { if (c === null) return; n++; if (c === (st.colors[i] < 0 ? -1 : st.colors[i])) ok++; }); return n ? ok / n : 0; }

test('coloring: Clear colors clears the map on the viewer, with and without reduced motion', async ({ page }) => {
  for (const motion of ['reduce', 'no-preference']) {
    await page.emulateMedia({ reducedMotion: motion });
    await go(page, 'coloring');
    await clApi(page, 'm.newMap(24, 21, false)');
    await clApi(page, 'm.solve("kempe")');
    await expect.poll(() => clMatch(page), { message: motion + ': the solved map is drawn' }).toBeGreaterThan(0.9);
    await page.waitForTimeout(800);
    await page.click('#cl-clear');
    expect((await clApi(page, 'm.state()')).uncolored).toBe(24);
    await expect.poll(async () => (await clSeen(page)).filter(c => c !== null && c !== -1).length, { message: motion + ': no colored country is left on the viewer' }).toBe(0);
    await expect(page.locator('#cl-read')).toContainText('24 uncolored');
  }
});

for (const motion of ['reduce', 'no-preference']) test(`coloring: every algorithm colors the flat map and the torus after editing or painting (${motion} motion)`, async ({ page }) => {
  test.setTimeout(150_000);
  {
    await page.emulateMedia({ reducedMotion: motion });
    await go(page, 'coloring');
    await setRange(page, 'cl-v', 1);
    for (const torus of [false, true]) {
      await page.click(`#cl-surf [data-s=${torus ? 'torus' : 'plane'}]`);
      for (const [k, alg] of ['greedy', 'dsatur', 'kempe', 'backtrack'].entries()) {
        await clApi(page, 'm.newMap(arg[0], arg[1], arg[2])', [20, 30 + k, torus]);
        const prior = k % 2 ? 'seeds' : 'paint';
        await page.click(`#cl-mode [data-m=${prior}]`);
        await expect(page.locator('#cl-algs')).toBeHidden();
        if (prior === 'paint') { await page.click('#cl-pal [data-c="4"]'); await clTap(page, () => clApi(page, 'm.screen(0)')); }
        await page.click('#cl-clear');
        await page.click('#cl-mode [data-m=auto]');
        await expect(page.locator('#cl-algs')).toBeVisible();
        await page.click(`#cl-algs [data-a=${alg}]`);
        const tag = `${alg} on the ${torus ? 'torus' : 'flat map'} after ${prior} (${motion})`;
        expect((await clApi(page, 'm.state()')).playing, tag + ': runs step by step').toBe(true);
        await expect(page.locator('#cl-read'), tag).toContainText('step');
        /* tapping the map while it runs (or a finger scrolling past it) must not stop it */
        await clTap(page, () => clApi(page, 'm.screen(1)'));
        expect((await clApi(page, 'm.state()')).playing, tag + ': a tap does not stop the run').toBe(true);
        await page.click('#cl-skip');
        const st = await clApi(page, 'm.state()');
        expect(st.playing, tag).toBe(false);
        expect(clProper(st), tag).toBe('ok');
        await expect.poll(() => clMatch(page), { message: tag + ': the viewer shows the coloring' }).toBeGreaterThan(0.9);
        await expect(page.locator('#cl-read'), tag).toContainText('Done');
      }
    }
  }
});

test('coloring: the speed slider is honest: N steps a second on the map and on the grid, with and without reduced motion', async ({ page }) => {
  test.setTimeout(90_000);
  /* at most rate × elapsed + 2 steps (a step already under way, and frame rounding: never instant), and at least half that (not much slower) */
  const within = (step, ms, rate) => step <= rate * ms / 1000 + 2.01 && step >= rate * ms / 1000 * 0.5 - 1;
  for (const motion of ['reduce', 'no-preference']) {
    await page.emulateMedia({ reducedMotion: motion });
    await go(page, 'coloring');
    await clApi(page, 'm.newMap(80, 5, false)');
    await setRange(page, 'cl-v', 2);
    await expect(page.locator('label[for=cl-v]')).toContainText('2 steps a second');
    const runMap = () => page.evaluate(() => { window.__t0 = performance.now(); document.querySelector('#cl-algs [data-a=greedy]').click(); });
    const mapAt = () => page.evaluate(() => [performance.now() - window.__t0, window.mathExplorer.coloring.state()]);
    await runMap();
    await page.waitForTimeout(2200);
    let [ms, st] = await mapAt();
    expect(st.playing).toBe(true);
    expect(st.rate).toBe(2);
    expect(within(st.step, ms, 2), `${motion}: map at 2 steps/s: step ${st.step} after ${Math.round(ms)} ms`).toBe(true);
    /* change the speed mid-run and restart the clock in the same task, so no step slips in between */
    const s0 = await page.evaluate(() => { const e = document.getElementById('cl-v'); e.value = '7'; e.dispatchEvent(new Event('input')); window.__t0 = performance.now(); return window.mathExplorer.coloring.state().step; });
    await page.waitForTimeout(1500);
    [ms, st] = await mapAt();
    expect(st.playing).toBe(true);
    expect(within(st.step - s0, ms, 20), `${motion}: map at 20 steps/s: ${st.step - s0} steps in ${Math.round(ms)} ms`).toBe(true);
    await clApi(page, 'm.skip()');
    await page.click('#cl-view [data-v=grid]');
    await expect.poll(async () => (await clApi(page, 'm.grid()')).C).toBeGreaterThan(0);
    await clApi(page, 'm.skip()');
    await setRange(page, 'cl-v', 2);
    const runGrid = () => page.evaluate(() => { window.__t0 = performance.now(); document.querySelector('#cl-floods [data-f=bfs]').click(); });
    const gridAt = () => page.evaluate(() => [performance.now() - window.__t0, window.mathExplorer.coloring.grid()]);
    await runGrid();
    await page.waitForTimeout(1800);
    let [gms, g] = await gridAt();
    expect(g.running, `${motion}: BFS at 2 steps/s is still running`).toBe(true);
    expect(g.max).toBeGreaterThan(8);
    expect(within(g.step, gms, 2), `${motion}: BFS at 2 steps/s: step ${g.step} after ${Math.round(gms)} ms`).toBe(true);
    expect(g.frontier).toBeGreaterThan(0);
    await expect(page.locator('#cl-read')).toContainText(new RegExp(`step \\d+ of ${g.max}`));
    await expect(page.locator('#cl-read')).toContainText('frontier');
    await clApi(page, 'm.skip()');
    expect((await clApi(page, 'm.grid()')).running).toBe(false);
    /* the map keeps its own speed */
    await page.click('#cl-view [data-v=map]');
    await expect(page.locator('label[for=cl-v]')).toContainText('20 steps a second');
  }
});

test('coloring: on a phone the controls follow the map like every other tab, coloring controls first, with no overflow', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'phone layout');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  const vh = page.viewportSize().height;
  const bottom = async sel => { const b = await page.locator(sel).boundingBox(); return b.y + b.height; };
  const below = async sel => (await bottom(sel)) - (await bottom('#cl-stage'));
  // the panel opens with the view switch and then the coloring controls, within a short scroll of the map
  const order = await page.$$eval('#coloring aside.ctl h3', a => a.filter(e => e.offsetParent).map(e => e.textContent));
  expect(order.slice(0, 2)).toEqual(['Color it', 'The map']);
  expect(await below('#cl-algs'), 'the methods sit within one screen below the map').toBeLessThan(vh * 0.75);
  await page.click('#cl-mode [data-m=paint]');
  expect(await below('#cl-pal'), 'the swatches too').toBeLessThan(vh * 0.75);
  await expect(page.locator('#cl-spd')).toBeHidden();
  await expect(page.locator('#cl-help')).toContainText('Tap a country to paint it');
  await page.click('#cl-mode [data-m=seeds]');
  await expect(page.locator('#cl-help')).toContainText('Tap empty ground to add a country');
  for (const v of ['map', 'grid']) {
    await page.click(`#cl-view [data-v=${v}]`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), v).toBeLessThanOrEqual(page.viewportSize().width);
  }
  expect(await below('#cl-floods'), 'Run BFS is within one screen below the grid').toBeLessThan(vh * 0.75);
});

/* checks on the drawn (irregular) map, run in the page: shared borders match from both sides, the geometric
   adjacency is the Voronoi adjacency, outlines are simple, the countries tile the map, and everything is finite */
const clGeomCheck = page => page.evaluate(() => {
  const m = window.mathExplorer.coloring, st = m.state(), G = m.geom(), out = { n: st.n, mismatch: 0, missing: 0, jagged: 0, shared: 0, finite: true, selfX: 0, cover: [], pick: 0, adjSame: true, area: 0 };
  const geoAdj = G.map(() => new Set());
  G.forEach((c, i) => {
    for (const p of c.W) if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) out.finite = false;
    for (const e of c.E) {
      if (e.lab < 0) continue; out.shared++; if (e.pts.length > 2) out.jagged++;
      const len = Math.hypot(e.pts[e.pts.length - 1][0] - e.pts[0][0], e.pts[e.pts.length - 1][1] - e.pts[0][1]);
      if (e.j !== i && len > 1e-9) geoAdj[i].add(e.j);
      const back = G[e.j].E.find(f => f.j === i && f.o[0] === -e.o[0] && f.o[1] === -e.o[1]);
      if (!back) { out.missing++; continue; }
      if (back.pts.length !== e.pts.length) { out.mismatch++; continue; }
      for (let k = 0; k < e.pts.length; k++) { const p = e.pts[k], q = back.pts[e.pts.length - 1 - k]; if (Math.hypot(p[0] - q[0] - e.o[0], p[1] - q[1] - e.o[1]) > 1e-9) { out.mismatch++; break; } }
    }
    /* an outline is simple: no two non-neighboring segments cross */
    const W = c.W, L = W.length, cr = (a, b, c2) => (b[0] - a[0]) * (c2[1] - a[1]) - (b[1] - a[1]) * (c2[0] - a[0]);
    for (let a = 0; a < L; a++) for (let b = a + 2; b < L; b++) { if (a === 0 && b === L - 1) continue;
      const p = W[a], q = W[(a + 1) % L], r = W[b], s = W[(b + 1) % L];
      if (Math.max(p[0], q[0]) < Math.min(r[0], s[0]) || Math.max(r[0], s[0]) < Math.min(p[0], q[0]) || Math.max(p[1], q[1]) < Math.min(r[1], s[1]) || Math.max(r[1], s[1]) < Math.min(p[1], q[1])) continue;
      if (cr(p, q, r) * cr(p, q, s) < 0 && cr(r, s, p) * cr(r, s, q) < 0) out.selfX++; }
  });
  out.adjSame = geoAdj.every((s, i) => s.size === st.adj[i].length && st.adj[i].every(j => s.has(j)));
  out.area = st.areas.reduce((s, a) => s + a, 0);
  let z = 7; const R = () => { z = (z * 16807) % 2147483647; return z / 2147483647; };
  const w = st.torus ? 1 : out.area;
  for (let k = 0; k < 300; k++) { const x = R() * w, y = R(); out.cover.push(m.cover(x, y)); const i = m.pick(x, y); if (i >= 0 && i < st.n) out.pick++; }
  return out;
});

test('coloring: irregular borders are shared exactly, keep the Voronoi adjacency, tile the map, and toggle off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  await expect(page.locator('#cl-irr')).toHaveText('Irregular borders: on');
  expect((await clApi(page, 'm.state()')).irregular).toBe(true);
  for (const [n, seed, torus] of [[80, 3, false], [50, 4, true], [160, 8, false]]) {
    await clApi(page, 'm.newMap(arg[0], arg[1], arg[2])', [n, seed, torus]);
    const plain = (await clApi(page, 'm.state()')).adj;
    const g = await clGeomCheck(page);
    const tag = `${n} countries${torus ? ' on a torus' : ''}`;
    expect(g.finite, tag).toBe(true);
    expect(g.missing, tag).toBe(0);
    expect(g.mismatch, tag + ': each border is the same polyline from both sides').toBe(0);
    expect(g.jagged / g.shared, tag).toBeGreaterThan(0.9);
    expect(g.adjSame, tag + ': drawn borders give the Voronoi adjacency').toBe(true);
    expect(g.selfX, tag + ': outlines are simple').toBe(0);
    expect(g.cover.every(c => c === 1), tag + ': every point lies in exactly one country').toBe(true);
    expect(g.pick).toBe(300);
    if (torus) expect(g.area).toBeCloseTo(1, 6);
    await page.click('#cl-irr');
    await expect(page.locator('#cl-irr')).toHaveText('Irregular borders: off');
    const off = await clApi(page, 'm.state()');
    expect(off.irregular).toBe(false);
    expect(off.adj, tag + ': same neighbors as plain Voronoi').toEqual(plain);
    const g0 = await clGeomCheck(page);
    expect(g0.jagged).toBe(0);
    expect(g0.mismatch + g0.missing).toBe(0);
    expect(g0.cover.every(c => c === 1)).toBe(true);
    expect(off.areas.reduce((s, a) => s + a, 0)).toBeCloseTo(off.voronoiAreas.reduce((s, a) => s + a, 0), 9);
    await page.click('#cl-irr');
    await expect(page.locator('#cl-irr')).toHaveText('Irregular borders: on');
  }
  await clApi(page, 'm.k7()');
  const k7 = await clApi(page, 'm.state()');
  expect(k7.irregular).toBe(true);
  expect(k7.adj.every(a => a.length === 6)).toBe(true);
  const gk = await clGeomCheck(page);
  expect(gk.mismatch + gk.missing + gk.selfX).toBe(0);
  expect(gk.cover.every(c => c === 1)).toBe(true);
  expect(clProper(await clApi(page, '(m.solve("backtrack"), m.state())'))).toBe('ok');
  expect((await clApi(page, 'm.state()')).used).toBe(7);
});

test('coloring: tapping screen(i) paints country i on the irregular map, flat and torus', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  await page.click('#cl-mode [data-m=paint]');
  for (const torus of [false, true]) {
    await clApi(page, 'm.newMap(arg[0], arg[1], arg[2])', [torus ? 30 : 60, 17, torus]);
    await page.click('#cl-clear');
    const n = (await clApi(page, 'm.state()')).n, picks = [0, 5, 11, 17, 23, n - 1];
    let tested = 0;
    for (const [k, i] of picks.entries()) {
      const c = k % 4;
      await page.click(`#cl-pal [data-c="${c}"]`);
      await page.locator('#cl-c').scrollIntoViewIfNeeded();
      const q = await clApi(page, 'm.screen(arg)', i), box = await page.locator('#cl-c').boundingBox();
      if (q[0] < box.x + 4 || q[1] < box.y + 4 || q[0] > box.x + box.width - 4 || q[1] > box.y + box.height - 4) continue;
      const ins = await page.locator('#coloring .pane.mini').boundingBox();
      if (q[0] > ins.x - 4 && q[1] > ins.y - 4) continue;
      const before = (await clApi(page, 'm.state()')).colors;
      await clTap(page, () => clApi(page, 'm.screen(arg)', i));
      const after = (await clApi(page, 'm.state()')).colors;
      expect(after[i], `country ${i}${torus ? ' on the torus' : ''}`).toBe(c);
      expect(after.filter((v, j) => j !== i && v !== before[j]).length).toBe(0);
      tested++;
    }
    expect(tested).toBeGreaterThanOrEqual(3);
  }
});

test('coloring: irregular sad paths (2, collinear, duplicate seeds, 1 and 400 countries) stay finite', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  const cases = [['m.setSeeds(arg, false)', [[0.2, 0.5], [0.8, 0.5]]], ['m.setSeeds(arg, true)', [[0.2, 0.5], [0.8, 0.5]]],
    ['m.setSeeds(arg, false)', [0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map(t => [t, t])], ['m.setSeeds(arg, true)', [0.1, 0.3, 0.5, 0.7, 0.9].map(t => [t, 0.5])],
    ['m.setSeeds(arg, true)', [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5]]], ['m.setSeeds(arg, false)', [[0.3, 0.3], [0.3, 0.3 + 1e-5], [0.7, 0.7]]],
    ['m.newMap(1, 3, false)'], ['m.newMap(1, 3, true)'], ['m.newMap(400, 3, false)'], ['m.newMap(400, 3, true)']];
  for (const [js, arg] of cases) {
    await clApi(page, js, arg);
    const g = await clGeomCheck(page);
    expect(g.finite, js).toBe(true);
    expect(g.mismatch + g.missing, js).toBe(0);
    expect(g.cover.every(c => c === 1), js).toBe(true);
    await clApi(page, 'm.solve("kempe")');
    const st = await clApi(page, 'm.state()');
    expect(clProper(st), js).toBe('ok');
    expect(st.areas.every(Number.isFinite)).toBe(true);
    const s = await clApi(page, '[...Array(m.state().n).keys()].map(i => m.screen(i)).flat()');
    expect(s.every(Number.isFinite)).toBe(true);
    await expect(page.locator('#cl-read')).not.toContainText(/NaN|undefined|Infinity/);
  }
});

test('duality: Delaunay circles are empty and match the Voronoi neighbors for random seeds', async ({ page }) => {
  await go(page, 'duality');
  await expect(page.locator('#du-read')).toContainText('Voronoi cell');
  const r = await page.evaluate(() => {
    const D = window.mathExplorer.duality, out = [];
    let s = 12345; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let trial = 0; trial < 12; trial++) {
      const P = []; const n = 5 + trial * 6; for (let i = 0; i < n; i++) P.push([R() * 2 - 1, R() * 2 - 1]);
      const g = D.delaunay(P); let worst = -Infinity;
      for (const t of g.tris) g.points.forEach((p, i) => { if (!t.v.includes(i)) worst = Math.max(worst, (t.r2 - ((p[0] - t.x) ** 2 + (p[1] - t.y) ** 2)) / t.r2); });
      const de = new Set(); for (const t of g.tris) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const i = t.v[a], j = t.v[b]; de.add(Math.min(i, j) + ',' + Math.max(i, j)); }
      const ve = new Set(g.vedges.map(([i, j]) => i + ',' + j));
      const same = de.size === ve.size && [...de].every(k => ve.has(k));
      out.push({ n, tris: g.tris.length, worst, same, euler: g.tris.length });
    }
    return out;
  });
  for (const x of r) {
    expect(x.tris).toBeGreaterThan(0);
    expect(x.worst, 'no seed strictly inside any circumcircle').toBeLessThan(1e-9);
    expect(x.same, 'Delaunay edges are exactly the Voronoi neighbor pairs').toBe(true);
  }
  /* the glossy Voronoi cells are four-colored, neighbors never sharing a color, and colors stay put as one seed moves */
  const cc = await page.evaluate(() => {
    const D = window.mathExplorer.duality, out = [];
    let s = 777; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (const n of [3, 15, 40, 90]) {
      const P = []; for (let i = 0; i < n; i++) P.push([R() * 1.6 - 0.8, R() * 1.6 - 0.8]);
      D.seeds(P); const st = D.state(), g = D.delaunay(P), col = st.cellColors;
      const bad = g.vedges.filter(([i, j]) => col[i] === col[j]).length;
      P[0] = [P[0][0] + 0.004, P[0][1] - 0.003]; D.seeds(P); const col2 = D.state().cellColors;
      out.push({ n, len: col.length, max: Math.max(...col), min: Math.min(...col), bad, kept: col.filter((c, i) => c === col2[i]).length });
    }
    return out;
  });
  for (const x of cc) {
    expect(x.len, `${x.n} seeds`).toBe(x.n);
    expect(x.min).toBeGreaterThanOrEqual(0);
    expect(x.max).toBeLessThanOrEqual(3);
    expect(x.bad, `${x.n} seeds: neighboring cells differ`).toBe(0);
    expect(x.kept, `${x.n} seeds: colors are steady`).toBeGreaterThanOrEqual(x.n - 3);
  }
  await page.evaluate(() => window.mathExplorer.duality.seeds([[0.5, 0.5], [-0.5, -0.5], [0.5, -0.5], [-0.4, 0.3], [0.1, 0.6]]));
  await page.click('#du-tap [data-t=circle]');
  const box = await page.locator('#du-a').boundingBox();
  await page.locator('#du-a').click({ position: { x: box.width * 0.5, y: box.height * 0.5 } });
  await expect(page.locator('#du-read')).toContainText('0 other seeds inside');
  await page.click('#du-tap [data-t=add]');
  const n0 = await page.evaluate(() => window.mathExplorer.duality.state().n);
  await page.locator('#du-a').click({ position: { x: box.width * 0.13, y: box.height * 0.2 } });
  await expect.poll(() => page.evaluate(() => window.mathExplorer.duality.state().n)).toBe(n0 + 1);
  await page.click('#du-drift');
  await expect(page.locator('#du-drift')).toHaveText('Stop drifting');
  await page.click('#du-drift');
});

test('duality: stereographic round trip is the identity and the Möbius formula matches the moved ball', async ({ page }) => {
  await go(page, 'duality');
  await page.click('#du-view [data-v=globe]');
  await expect(page.locator('#du-read')).toContainText('w = (az + b) / (cz + d)');
  const r = await page.evaluate(() => {
    const D = window.mathExplorer.duality, out = { trip: 0, sphere: 0, mob: 0 };
    let s = 777; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 200; i++) {
      const z = [(R() - .5) * 20, (R() - .5) * 20], S = D.stereo(z[0], z[1]), b = D.unstereo(...S);
      out.trip = Math.max(out.trip, Math.hypot(b[0] - z[0], b[1] - z[1]) / (1 + Math.hypot(...z)));
      out.sphere = Math.max(out.sphere, Math.abs(Math.hypot(...S) - 1));
    }
    for (let k = 0; k < 8; k++) {
      D.sphere({ q: [R() - .5, R() - .5, R() - .5, R() - .5], h: R() * 1.5 - .5, sx: R() * 2 - 1, sy: R() * 2 - 1 });
      for (let i = 0; i < 25; i++) { const z = [(R() - .5) * 6, (R() - .5) * 6], a = D.mobius(z), b = D.project(z); if (a && b) out.mob = Math.max(out.mob, Math.hypot(a[0] - b[0], a[1] - b[1]) / (1 + Math.hypot(...a))); }
    }
    return out;
  });
  expect(r.trip).toBeLessThan(1e-12);
  expect(r.sphere).toBeLessThan(1e-12);
  expect(r.mob).toBeLessThan(1e-9);
  await page.click('#du-spin');
  await expect(page.locator('#du-spin')).toHaveText('Stop');
  const q0 = await page.evaluate(() => window.mathExplorer.duality.sphere({}).q);
  await expect.poll(async () => { const q = await page.evaluate(() => window.mathExplorer.duality.sphere({}).q); return Math.hypot(...q.map((v, i) => v - q0[i])); }, { timeout: 10_000 }).toBeGreaterThan(1e-3);
  await page.click('#du-spin');
  await page.click('#du-flip');
  await expect(page.locator('#duality .pane.full canvas')).toHaveId('du-a');
  await page.click('#duality .swap');
  await expect(page.locator('#duality .pane.full canvas')).toHaveId('du-b');
});


test('duality: tangent ↔ normal: df kills tangent vectors, normals move by the inverse transpose, a × b is the normal', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'duality');
  await page.click('#du-view [data-v=tan]');
  await expect(page.locator('#du-read')).toContainText('df(v)');
  await expect(page.locator('#du-c-tan')).toBeVisible();
  const r = await page.evaluate(() => {
    const D = window.mathExplorer.duality; let s = 4242; const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a), cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const sinAng = (a, b) => len(cr(a, b)) / (len(a) * len(b)), cosAng = (a, b) => Math.abs(dot(a, b)) / (len(a) * len(b));
    const o = { onS: 0, tanDf: 0, tanVn: 0, normDf: 0, corrPerp: 0, naiveMax: 0, pairing: 0, axbPar: 0, area: 0, cof: 0, cofPar: 0, corrAngle: 0, naiveAngleMin: 90, frame: 0 };
    for (let k = 0; k < 40; k++) {
      const p = [(R() - .5) * 5, (R() - .5) * 5, (R() - .5) * 5];
      const M = k % 4 === 0 ? [[1, 0, 1.2 * R()], [0, 1, 0], [0, 0, 1]] : [[.6 + R(), R() - .5, R() - .5], [R() - .5, .6 + R(), R() - .5], [R() - .5, R() - .5, (k % 2 ? 1 : -1) * (.6 + R())]];
      let t = D.tangent({ p, M, a: [R() - .5, R() - .5], b: [R() - .5, R() - .5] });
      o.onS = Math.max(o.onS, Math.abs(t.f - 1));
      o.frame = Math.max(o.frame, Math.abs(dot(t.e1, t.n)), Math.abs(dot(t.e2, t.n)), Math.abs(len(t.n) - 1));
      const tv = [0, 1, 2].map(i => .6 * t.e1[i] - .3 * t.e2[i]);
      t = D.tangent({ v: tv });
      o.tanDf = Math.max(o.tanDf, Math.abs(t.dfv)); o.tanVn = Math.max(o.tanVn, Math.abs(t.vn));
      if (!t.tangent) o.tanDf = 1;
      const nv = t.n.map(x => .4 * x); const u = D.tangent({ v: nv });
      o.normDf = Math.max(o.normDf, Math.abs(u.dfv - u.gradLen * .4), Math.abs(u.dfv - u.gradLen * u.vn));
      o.pairing = Math.max(o.pairing, Math.abs(u.dfvM - u.dfv) / (1 + Math.abs(u.dfv)));
      for (const w of [t.Mt1, t.Mt2]) { o.corrPerp = Math.max(o.corrPerp, cosAng(t.correct, w)); o.naiveMax = Math.max(o.naiveMax, cosAng(t.naive, w)); }
      o.corrAngle = Math.max(o.corrAngle, Math.abs(t.correctAngle - 90)); o.naiveAngleMin = Math.min(o.naiveAngleMin, t.naiveAngle);
      o.axbPar = Math.max(o.axbPar, sinAng(t.axb, t.n));
      const A = t.a, B = t.b, para = Math.sqrt(Math.max(0, dot(A, A) * dot(B, B) - dot(A, B) ** 2));
      o.area = Math.max(o.area, Math.abs(t.area - para), Math.abs(t.area - len(t.axb)));
      o.cof = Math.max(o.cof, len(t.MaxMb.map((x, i) => x - t.cof[i])) / (1 + len(t.cof)));
      o.cofPar = Math.max(o.cofPar, sinAng(t.MaxMb, t.correct));
    }
    return o;
  });
  expect(r.onS, 'p stays on f = 1').toBeLessThan(1e-12);
  expect(r.frame).toBeLessThan(1e-12);
  expect(r.tanDf, 'df(v) = 0 for tangent v').toBeLessThan(1e-12);
  expect(r.tanVn).toBeLessThan(1e-12);
  expect(r.normDf, 'df(v) = |∇f| (v · n)').toBeLessThan(1e-12);
  expect(r.pairing, '(df ∘ M⁻¹)(Mv) = df(v)').toBeLessThan(1e-12);
  expect(r.corrPerp, '(M⁻¹)ᵀ n is perpendicular to the pushed tangent vectors').toBeLessThan(1e-12);
  expect(r.corrAngle).toBeLessThan(1e-6);
  expect(r.naiveMax, 'the naive M n is generally not perpendicular').toBeGreaterThan(0.1);
  expect(r.naiveAngleMin).toBeLessThan(80);
  expect(r.axbPar, 'a × b is parallel to n').toBeLessThan(1e-12);
  expect(r.area, '|a × b| is the parallelogram area').toBeLessThan(1e-12);
  expect(r.cof, 'Ma × Mb = det M (M⁻¹)ᵀ (a × b)').toBeLessThan(1e-12);
  expect(r.cofPar).toBeLessThan(1e-9);
  /* the UI: presets, the squash slider, the readout */
  await page.evaluate(() => window.mathExplorer.duality.tangent({ M: null, p: [0.956, 0.147, 0.656], v: [0.2, 0.1, 0.4] }));
  await page.click('#du-tmap [data-m=shear]');
  await setRange(page, 'du-tamt', 0.8);
  await expect(page.locator('#du-read')).toContainText('meets it at 90.0°');
  const sh = await page.evaluate(() => window.mathExplorer.duality.tangent({}));
  expect(sh.M[0][2]).toBeCloseTo(0.96, 9);
  expect(sh.naiveAngle).toBeLessThan(85);
  await page.click('#du-tsnap');
  await expect(page.locator('#du-read')).toContainText('kernel of df');
  expect(Math.abs(await page.evaluate(() => window.mathExplorer.duality.tangent({}).dfv))).toBeLessThan(1e-12);
  /* drag p across the potato, then the tip of v; p stays on the surface */
  await page.locator('#du-a').scrollIntoViewIfNeeded();
  const box = await page.locator('#du-a').boundingBox();
  const scr = () => page.evaluate(() => window.mathExplorer.duality.tangentScreen());
  let s0 = await scr();
  const p0 = sh.p;
  await page.mouse.move(box.x + s0.p[0], box.y + s0.p[1]);
  await page.mouse.down(); await page.mouse.move(box.x + s0.p[0] - box.width * 0.18, box.y + s0.p[1] + box.height * 0.08, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => { const t = await page.evaluate(() => window.mathExplorer.duality.tangent({})); return Math.hypot(...t.p.map((x, i) => x - p0[i])); }).toBeGreaterThan(0.1);
  const t1 = await page.evaluate(() => window.mathExplorer.duality.tangent({}));
  expect(Math.abs(t1.f - 1)).toBeLessThan(1e-12);
  s0 = await scr();
  const v0 = t1.v;
  await page.mouse.move(box.x + s0.v[0], box.y + s0.v[1]);
  await page.mouse.down(); await page.mouse.move(box.x + s0.v[0] + 30, box.y + s0.v[1] - 40, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => { const t = await page.evaluate(() => window.mathExplorer.duality.tangent({})); return Math.hypot(...t.v.map((x, i) => x - v0[i])); }).toBeGreaterThan(0.02);
  /* the inset: swap it to the front and drag the tip of a */
  await page.click('#duality .swap');
  await expect(page.locator('#duality .pane.full canvas')).toHaveId('du-b');
  await page.locator('#du-b').scrollIntoViewIfNeeded();
  const bb = await page.locator('#du-b').boundingBox(); s0 = await scr();
  const a0 = t1.a;
  await page.mouse.move(bb.x + s0.a[0], bb.y + s0.a[1]);
  await page.mouse.down(); await page.mouse.move(bb.x + s0.a[0] - 25, bb.y + s0.a[1] + 20, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => { const t = await page.evaluate(() => window.mathExplorer.duality.tangent({})); return Math.hypot(...t.a.map((x, i) => x - a0[i])); }).toBeGreaterThan(0.02);
  const t2 = await page.evaluate(() => window.mathExplorer.duality.tangent({}));
  const c = t2.axb, n = t2.n; expect(Math.hypot(c[1] * n[2] - c[2] * n[1], c[2] * n[0] - c[0] * n[2], c[0] * n[1] - c[1] * n[0]) / Math.hypot(...c)).toBeLessThan(1e-12);
  await page.click('#duality .swap');
  await page.click('#du-tsheet');
  await expect(page.locator('#du-tsheet')).toHaveText('Sheets of df: off');
  await page.click('#du-treset');
  const png = await page.locator('#duality .fig').screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('duality: tangent ↔ normal: the squash animates and stops', async ({ page }) => {
  await go(page, 'duality');
  await page.click('#du-view [data-v=tan]');
  await page.click('#du-tplay');
  await expect(page.locator('#du-tplay')).toHaveText('Stop');
  await expect.poll(() => page.evaluate(() => +document.getElementById('du-tamt').value), { timeout: 10_000 }).toBeGreaterThan(0.02);
  await page.click('#du-tplay');
  await expect(page.locator('#du-tplay')).toHaveText('Animate the squash');
  const a = await page.evaluate(() => +document.getElementById('du-tamt').value);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => +document.getElementById('du-tamt').value)).toBe(a);
});

/* ---------- sad paths ---------- */
test('duality: one, two, duplicate and collinear seeds, and degenerate poles, stay finite', async ({ page }) => {
  await go(page, 'duality');
  const D = 'window.mathExplorer.duality';
  for (const P of [[], [[0, 0]], [[0, 0], [0.5, 0.2]], [[0.1, 0.1], [0.1, 0.1], [0.1, 0.1]], [[-0.8, -0.4], [-0.4, -0.2], [0, 0], [0.4, 0.2], [0.8, 0.4]], [[0, 0], [NaN, 1], [Infinity, 2], [0, 0], [0.3, 0.3], [0.3, 0.3]]]) {
    const s = await page.evaluate(([d, P]) => { const D = eval(d); D.seeds(P); return D.state(); }, [D, P]);
    expect(Number.isFinite(s.n) && Number.isFinite(s.tris) && Number.isFinite(s.edges)).toBe(true);
    await expect(page.locator('#du-read')).toContainText('seed');
  }
  const line = await page.evaluate(d => { const D = eval(d); D.seeds([[-0.8, -0.4], [-0.4, -0.2], [0, 0], [0.4, 0.2], [0.8, 0.4]]); return D.state(); }, D);
  expect(line.tris).toBe(0);
  expect(line.edges).toBe(4);
  const dup = await page.evaluate(d => { const D = eval(d); return D.seeds([[0, 0], [0, 0], [0.2, 0.1], [NaN, 0]]); }, D);
  expect(dup).toEqual({ n: 2, dup: 2 });
  for (const b of ['#du-grid', '#du-line', '#du-clear', '#du-rand']) await page.click(b);
  const box = await page.locator('#du-a').boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 2, box.y - 50, { steps: 4 }); await page.mouse.up();
  await page.click('#du-view [data-v=globe]');
  const g = await page.evaluate(d => { const D = eval(d); const o = []; o.push(D.sphere({ q: [0, 0, 0, 0], h: NaN, probe: [1e9, -1e9] })); o.push(D.sphere({ h: 99, sx: -99, sy: 99 })); o.push(D.mobius([0, 0]), D.project([1e300, 0]), D.unstereo(0, 0, 1), D.stereo(NaN, 1)); return o; }, D);
  expect(g[0].q.every(Number.isFinite)).toBe(true);
  expect(g[1].h).toBeLessThanOrEqual(1.5);
  const png = await page.locator('#duality .fig').screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('duality: tangent ↔ normal survives junk input, near-singular maps and extreme drags', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'duality');
  await page.click('#du-view [data-v=tan]');
  const out = await page.evaluate(() => {
    const D = window.mathExplorer.duality, res = [];
    const finite = x => Array.isArray(x) ? x.every(finite) : typeof x === 'number' ? Number.isFinite(x) : true;
    const inputs = [undefined, null, 'x', {}, { p: [NaN, 1, 2] }, { p: [0, 0, 0] }, { p: [1e300, -1e300, 1] }, { p: 'x' }, { p: [1, 2] }, { p: [Infinity, 0, 0] },
      { v: [1e9, -1e9, 1e9] }, { v: [NaN, 0, 0] }, { v: [0, 0, 0] }, { a: [0, 0], b: [0, 0] }, { a: [1e9, 1e9], b: [NaN, 1] }, { a: [1, 2, 3], b: [3, 2, 1] }, { a: [1, 0], b: [2, 0] },
      { M: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] }, { M: [[1, 0, 0], [0, 1, 0], [0, 0, 1e-9]] }, { M: [[1, 2, 3], [2, 4, 6], [3, 6, 9]] }, { M: [[NaN]] }, { M: [[1e9, 0, 0], [0, -1e9, 0], [0, 0, 1e-12]] }, { M: 'junk' },
      { preset: 'nope', amount: 1e9 }, { preset: 'squash', amount: -5 }, { preset: 'stretch', amount: NaN }, { preset: 'squash', amount: 1 }];
    for (const o of inputs) {
      const t = D.tangent(o);
      const bad = Object.entries(t).filter(([, v]) => !finite(v)).map(([k]) => k);
      res.push({ o: JSON.stringify(o) || String(o), bad, f: Math.abs(t.f - 1), det: Math.abs(t.det), clamped: t.clamped, corr: t.correctAngle });
    }
    return res;
  });
  for (const x of out) {
    expect(x.bad, x.o).toEqual([]);
    expect(x.f, x.o).toBeLessThan(1e-12);
    expect(x.det, x.o + ': the map is clamped away from singular').toBeGreaterThan(1e-3);
    expect(Math.abs(x.corr - 90), x.o).toBeLessThan(1e-6);
  }
  expect(out.find(x => x.o.startsWith('{"M":[[0,0,0]')).clamped).toBe(true);
  expect(out.find(x => x.o.includes('1e-9')).clamped).toBe(true);
  await page.locator('#du-a').scrollIntoViewIfNeeded();
  const box = await page.locator('#du-a').boundingBox();
  const scr = () => page.evaluate(() => window.mathExplorer.duality.tangentScreen());
  for (const [dx, dy] of [[3000, -2000], [-4000, 4000], [0, 9000]]) {
    let s = await scr();
    await page.mouse.move(box.x + s.p[0], box.y + s.p[1]); await page.mouse.down(); await page.mouse.move(box.x + s.p[0] + dx, box.y + s.p[1] + dy, { steps: 5 }); await page.mouse.up();
    s = await scr();
    await page.mouse.move(box.x + s.v[0], box.y + s.v[1]); await page.mouse.down(); await page.mouse.move(box.x + s.v[0] - dx, box.y + s.v[1] - dy, { steps: 5 }); await page.mouse.up();
    await page.mouse.move(box.x + 8, box.y + 8); await page.mouse.down(); await page.mouse.move(box.x + 8 + dx / 10, box.y + 8 + dy / 10, { steps: 4 }); await page.mouse.up();
  }
  for (let k = 0; k < 6; k++) await page.mouse.wheel(0, k % 2 ? 3000 : -3000);
  const t = await page.evaluate(() => window.mathExplorer.duality.tangent({}));
  expect(Math.abs(t.f - 1)).toBeLessThan(1e-12);
  expect([...t.p, ...t.v, ...t.n].every(Number.isFinite)).toBe(true);
  expect(Math.hypot(...t.v)).toBeLessThanOrEqual(1.1 + 1e-9);
  await expect(page.locator('#du-read')).toContainText('on the surface f = 1');
  const png = await page.locator('#duality .fig').screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

/* ---------- spinning bodies ---------- */
const sbState = page => page.evaluate(() => window.mathExplorer.spin.state());
const sbRun = (page, fn, arg) => page.evaluate(fn, arg);

test('spin: only the middle axis flips, and RK4 keeps energy and |L|', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  await expect(page.locator('#sb-read')).toContainText('flips so far');
  const { rank } = await sbState(page);
  const flips = [];
  for (let r = 0; r < 3; r++) {
    await page.click(`#sb-axis [data-a="${rank[r]}"]`);
    const st = await sbRun(page, () => { const S = window.mathExplorer.spin; S.pause(); S.restart(); for (let i = 0; i < 20; i++) S.advance(1); return S.state().racket; });
    expect(st.axis).toBe(rank[r]);
    expect(st.drift, 'energy and |L| conserved').toBeLessThan(1e-9);
    flips.push(st.flips);
  }
  expect(flips[0], 'smallest axis is stable').toBe(0);
  expect(flips[1], 'middle axis flips again and again').toBeGreaterThanOrEqual(3);
  expect(flips[2], 'largest axis is stable').toBe(0);
  await expect(page.locator('#sb-read')).toContainText('largest I');
});

test("spin: Euler's disk obeys the rolling law and speeds up as a power of t0 - t", async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  await page.click('#sb-view [data-v=disk]');
  for (const [law, slope] of [['roll', -1 / 3], ['air', -1 / 6]]) {
    await page.click(`#sb-law [data-l=${law}]`);
    const r = await sbRun(page, () => {
      const S = window.mathExplorer.spin; S.pause(); S.restart();
      const d0 = S.state().disk, out = { d0 };
      const at = left => { const d = S.state().disk; S.advance(d.tsing - left - d.t); return S.state().disk; };
      out.a = at(1); out.b = at(Math.max(0.02, (d0.tsing - d0.tend) * 3));
      out.c = (S.advance(120), S.state().disk);
      return out;
    });
    for (const d of [r.d0, r.a, r.b]) expect(d.omega ** 2 * Math.sin(d.alpha) / (4 * 9.81 / 0.04)).toBeCloseTo(1, 9);
    expect(r.a.alpha).toBeLessThan(r.d0.alpha);
    expect(r.b.omega).toBeGreaterThan(r.a.omega);
    const fit = Math.log(r.b.omega / r.a.omega) / Math.log((r.b.tsing - r.b.t) / (r.a.tsing - r.a.t));
    expect(Math.abs(fit - slope), `${law}: measured slope ${fit}`).toBeLessThan(0.03);
    expect(r.c.settled).toBe(true);
    expect(r.c.t).toBeLessThan(r.c.tsing);
  }
  await expect(page.locator('#sb-read')).toContainText('Settled');
});

test("spin: the disk's normal traces a glowing wire that grows, tightens toward the vertical and drops", async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  await page.click('#sb-view [data-v=disk]');
  await expect(page.locator('#sb-ntr')).toBeChecked();
  const r = await sbRun(page, () => {
    const S = window.mathExplorer.spin; S.pause(); S.restart();
    const snap = () => S.state().disk, out = [snap()];
    for (const T of [0.05, 0.3, 1, 4]) { S.advance(T); out.push(snap()); }
    const d = snap(); S.advance(d.tend - d.t - 0.05); out.push(snap());
    return out;
  });
  for (let i = 1; i < r.length; i++) {
    const d = r[i], p = r[i - 1];
    expect(d.trace.total, 'the wire keeps growing').toBeGreaterThan(p.trace.total);
    expect(d.trace.n).toBeGreaterThanOrEqual(Math.min(p.trace.n, 2400));
    expect(d.trace.n).toBeLessThanOrEqual(2400);
    for (const v of [...d.trace.tip, ...d.trace.last]) expect(Number.isFinite(v)).toBe(true);
    const L = d.trace.len, rad = Math.hypot(d.trace.tip[0], d.trace.tip[1]);
    expect(rad).toBeCloseTo(L * Math.sin(d.alpha), 9);
    expect(d.trace.tip[2]).toBeCloseTo(Math.sin(d.alpha) + L * Math.cos(d.alpha), 9);
    expect(Math.hypot(d.trace.last[0], d.trace.last[1]), 'the newest wire sample sits on the current circle').toBeCloseTo(L * Math.sin(d.alpha), 1);
    expect(rad, 'the circle tightens').toBeLessThan(Math.hypot(p.trace.tip[0], p.trace.tip[1]));
    expect(d.trace.tip[2], 'and drops').toBeLessThan(p.trace.tip[2]);
  }
  /* the toggle really hides the wire (paused, so the frame is otherwise identical) */
  await page.locator('#sb-main').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const on = await page.locator('#sb-main').screenshot();
  await page.click('#sb-ntr');
  await expect.poll(async () => (await sbState(page)).disk.trace.on).toBe(false);
  await page.waitForTimeout(200);
  const off = await page.locator('#sb-main').screenshot();
  expect(Buffer.compare(on, off), 'turning the trace off changes the picture').not.toBe(0);
  await page.click('#sb-ntr');
  await expect.poll(async () => (await sbState(page)).disk.trace.on).toBe(true);
});

test('spin: the energy landscape ball sits at E(alpha) and only ever goes down; the inset selector works', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  await page.click('#sb-view [data-v=disk]');
  expect((await sbState(page)).disk.inset).toBe('land');
  await expect(page.locator('#sb-icapm')).toHaveText('energy');
  await expect(page.locator('#sb-lnote')).toBeVisible();
  const r = await sbRun(page, () => {
    const S = window.mathExplorer.spin; S.pause(); S.restart(); const out = [S.state().disk];
    for (let i = 0; i < 40 && !out[out.length - 1].settled; i++) { S.advance(0.4); out.push(S.state().disk); }
    return out;
  });
  expect(r[r.length - 1].settled).toBe(true);
  expect(r[0].energy.E).toBeCloseTo(r[0].energy.E0, 12);
  for (let i = 0; i < r.length; i++) {
    const d = r[i], e = d.energy, E = 1.5 * e.M * e.g * e.a * Math.sin(d.alpha);
    expect(e.ball[2], 'the ball height is the model energy').toBeCloseTo(E, 12);
    expect(e.E).toBeCloseTo(E, 12);
    expect(e.ball[0]).toBeCloseTo(d.alpha * Math.cos(d.phi), 9);
    expect(e.ball[1]).toBeCloseTo(d.alpha * Math.sin(d.phi), 9);
    expect(e.drawn[2], 'the drawn height is E to scale').toBeCloseTo(E * e.zPerJ, 9);
    if (i) expect(e.E, 'energy only drains').toBeLessThan(r[i - 1].energy.E);
  }
  await expect(page.locator('#sb-read')).toContainText('mJ');
  await expect(page.locator('#sb-read')).toContainText('% left');
  /* orbit the landscape inset */
  const l0 = (await sbState(page)).cam;
  await page.locator('#sb-inset').scrollIntoViewIfNeeded();
  const box = await page.locator('#sb-inset').boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.45, { steps: 2 });
  await page.mouse.up();
  const l1 = (await sbState(page)).cam;
  expect(l1.lyaw).not.toBeCloseTo(l0.lyaw, 3);
  expect(l1.lpitch).toBeGreaterThanOrEqual(0.62);
  expect(l1.yaw, 'the main view did not move').toBeCloseTo(l0.yaw, 9);
  /* switch to the log-log plot and back */
  await page.click('#sb-ins [data-i=loglog]');
  await expect(page.locator('#sb-icapm')).toHaveText('log–log');
  await expect(page.locator('#sb-lnote')).toBeHidden();
  expect((await sbState(page)).disk.inset).toBe('loglog');
  await page.click('#sb-ins [data-i=land]');
  await expect(page.locator('#sb-icapm')).toHaveText('energy');
  expect(await sbRun(page, () => window.mathExplorer.spin.inset('nope'))).toBe(false);
  /* the landscape also works as the big view */
  await page.click('#spin .swap');
  await expect(page.locator('#spin .pane.full canvas')).toHaveId('sb-inset');
  const png = await page.locator('#spin .fig').first().screenshot();
  expect(png.length).toBeGreaterThan(6000);
  await page.click('#spin .swap');
  await page.click('#sb-reset');
  expect((await sbState(page)).cam.lyaw).toBeCloseTo(-0.6, 9);
});

test('spin: the top nutates between its turning circles in the pattern its launch predicts', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  await page.click('#sb-view [data-v=top]');
  for (const [p, kind] of [['-1', 'loops'], ['0', 'cusps'], ['0.4', 'waves'], ['1', 'steady']]) {
    await page.click(`#sb-tpre [data-p="${p}"]`);
    const r = await sbRun(page, () => {
      const S = window.mathExplorer.spin; S.pause(); let lo = 9, hi = -9;
      for (let i = 0; i < 300; i++) { S.advance(0.01); const t = S.state().top; lo = Math.min(lo, t.theta); hi = Math.max(hi, t.theta); }
      return { lo, hi, top: S.state().top };
    });
    expect(r.top.kind).toBe(kind);
    expect(r.top.fell).toBe(false);
    expect(r.lo).toBeGreaterThan(r.top.bounds[0] - 1e-3);
    expect(r.hi).toBeLessThan(r.top.bounds[1] + 1e-3);
    if (kind === 'steady') { expect(r.hi - r.lo).toBeLessThan(1e-3); expect(r.top.phi / r.top.t / r.top.slow).toBeCloseTo(1, 3); }
    else expect(r.hi - r.lo, 'it really bobs through its range').toBeGreaterThan(0.9 * (r.top.bounds[1] - r.top.bounds[0]));
    await expect(page.locator('#sb-read')).toContainText('pattern: ' + kind);
  }
});

test('spin: views switch, the sims run on their own, drag orbits and swap works', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  for (const v of ['racket', 'disk', 'top']) {
    await page.click(`#sb-view [data-v=${v}]`);
    await expect(page.locator(`#sb-c-${v}`)).toBeVisible();
    const key = v === 'racket' ? 'racket' : v === 'disk' ? 'disk' : 'top';
    await expect.poll(async () => (await sbState(page))[key].t, { timeout: 20_000 }).toBeGreaterThan(0.05);
  }
  await page.click('#sb-pause');
  await expect(page.locator('#sb-pause')).toHaveText('Play');
  const c0 = (await sbState(page)).cam;
  await page.locator('#sb-main').scrollIntoViewIfNeeded();
  const box = await page.locator('#sb-main').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 2 });
  await page.mouse.up();
  expect((await sbState(page)).cam.yaw).not.toBeCloseTo(c0.yaw, 3);
  await expect(page.locator('#spin .pane.full canvas')).toHaveId('sb-main');
  await page.click('#spin .swap');
  await expect(page.locator('#spin .pane.full canvas')).toHaveId('sb-inset');
});

test('spin: the first view is the Dzhanibekov effect and opens on its polhodes, with the T-handle in the inset', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  /* the label */
  await expect(page.locator('#sb-view [data-v=racket]')).toHaveText('Dzhanibekov effect');
  await expect(page.locator('#sb-view [data-v=racket]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#sb-view')).not.toContainText(/tennis/i);
  await expect(page.locator('#sb-help')).toContainText('Dzhanibekov effect');
  /* the polhodes fill the viewer; the 3D T-handle is the inset */
  await expect(page.locator('#spin .pane.full canvas')).toHaveId('sb-inset');
  await expect(page.locator('#spin .pane.mini canvas')).toHaveId('sb-main');
  await expect(page.locator('#sb-icapf')).toBeVisible();
  await expect(page.locator('#sb-icapf')).toContainText('Dzhanibekov effect');
  await expect(page.locator('#sb-icapf')).toContainText('polhodes');
  await expect(page.locator('#sb-capm')).toBeVisible();
  await expect(page.locator('#sb-capm')).toHaveText('T-handle');
  await expect(page.locator('#sb-capf')).toContainText('Dzhanibekov effect');
  const fig = await page.locator('#spin .fig').first().boundingBox();
  await expect.poll(async () => (await page.locator('#sb-inset').boundingBox()).width / fig.width, { timeout: 20_000 }).toBeGreaterThan(0.9);
  await expect.poll(async () => (await page.locator('#sb-main').boundingBox()).width / fig.width, { timeout: 20_000 }).toBeLessThan(0.5);
  const s = await sbState(page);
  expect(s.view).toBe('racket');
  expect(s.running, 'reduced motion: the opening sim waits for Play').toBe(false);
  expect(s.layout).toEqual({ big: 'sb-inset', small: 'sb-main', main: 'T-handle', inset: 'polhodes' });
  /* the sphere is turned so the labeled ends of 1, 2 and 3 face the viewer, and the glowing L starts at 2 (the middle axis) */
  expect(s.cam.iyaw).toBeCloseTo(-2.75, 9);
  expect(s.cam.ipitch).toBeCloseTo(0.42, 9);
  expect(s.racket.axis).toBe(s.rank[1]);
  const front = await sbRun(page, () => { const s = window.mathExplorer.spin.state(), cy = Math.cos(s.cam.iyaw), sy = Math.sin(s.cam.iyaw), cp = Math.cos(s.cam.ipitch), sp = Math.sin(s.cam.ipitch);
    return [0, 1, 2].map(ax => { const v = [0, 0, 0]; v[ax] = 1; return (v[0] * sy + v[1] * cy) * cp - v[2] * sp < 0; }); });
  expect(front, 'the +1, +2 and +3 poles are on the near side').toEqual([true, true, true]);
  /* dragging the big view turns the sphere, not the T-handle's camera */
  const box = await page.locator('#sb-inset').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 2 });
  await page.mouse.up();
  await expect.poll(async () => (await sbState(page)).cam.iyaw, { timeout: 20_000 }).not.toBeCloseTo(-2.75, 3);
  expect((await sbState(page)).cam.yaw).toBeCloseTo(-0.75, 9);
  await page.click('#sb-reset');
  await expect.poll(async () => (await sbState(page)).cam.iyaw, { timeout: 20_000 }).toBeCloseTo(-2.75, 9);
  /* Play runs it, and the point leaves 2 */
  await page.click('#sb-pause');
  await expect.poll(async () => (await sbState(page)).racket.t, { timeout: 20_000 }).toBeGreaterThan(0.05);
  const png = await page.locator('#spin .fig').first().screenshot();
  expect(png.length).toBeGreaterThan(6000);
  /* the plaque keeps the other name */
  const txt = await page.locator('#spin .plq').innerText();
  expect(txt).toContain('The Dzhanibekov effect');
  expect(txt).toContain('tennis racket theorem');
});

test('spin: swap still works in the Dzhanibekov view, and each view remembers its own way around', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  const big = () => page.locator('#spin .pane.full canvas');
  await expect(big()).toHaveId('sb-inset');
  await page.click('#spin .swap');
  await expect(big()).toHaveId('sb-main');
  await expect(page.locator('#sb-capf')).toBeVisible();
  await expect(page.locator('#sb-capf')).toContainText('a T-handle spinning in free fall');
  await expect(page.locator('#sb-icapm')).toBeVisible();
  await expect(page.locator('#sb-icapm')).toHaveText('polhodes');
  await expect.poll(async () => (await sbState(page)).layout.big, { timeout: 20_000 }).toBe('sb-main');
  /* the other views open with their 3D view big */
  await page.click('#sb-view [data-v=disk]');
  await expect(big()).toHaveId('sb-main');
  await page.click('#sb-view [data-v=top]');
  await expect(big()).toHaveId('sb-main');
  /* coming back keeps the Dzhanibekov view the way it was left */
  await page.click('#sb-view [data-v=racket]');
  await expect(big()).toHaveId('sb-main');
  await page.click('#spin .swap');
  await expect(big()).toHaveId('sb-inset');
  await page.click('#sb-view [data-v=top]');
  await expect(big()).toHaveId('sb-main');
  await page.click('#spin .swap');
  await expect(big()).toHaveId('sb-inset');
  await expect(page.locator('#sb-capm')).toHaveText('the top');
  await page.click('#sb-view [data-v=racket]');
  await expect(big()).toHaveId('sb-inset');
  await page.click('#sb-view [data-v=top]');
  await expect(big()).toHaveId('sb-inset');
  await page.click('#spin .swap');
  await expect(big()).toHaveId('sb-main');
  const png = await page.locator('#spin .fig').first().screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('spin: the top opens tilted well over, seen from the side, its tip drawing a crown of about seven loops', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  await page.click('#sb-view [data-v=top]');
  await expect(page.locator('#sb-c-top')).toBeVisible();
  await expect.poll(async () => (await sbState(page)).running, { timeout: 20_000 }).toBe(true);
  await page.evaluate(() => window.mathExplorer.spin.pause());
  const s = await sbState(page);
  /* the 3D top is the big view, the path from above the inset */
  await expect(page.locator('#spin .pane.full canvas')).toHaveId('sb-main');
  expect(s.layout).toEqual({ big: 'sb-main', small: 'sb-inset', main: 'top', inset: 'from above' });
  await expect(page.locator('#sb-icapm')).toHaveText('from above');
  /* the camera: from the side, a little above */
  expect(s.cam).toMatchObject({ zoom: 1 });
  expect(s.cam.yaw).toBeCloseTo(-0.6, 9);
  expect(s.cam.pitch).toBeCloseTo(0.34, 9);
  expect(s.camDefault).toEqual({ yaw: -0.6, pitch: 0.34 });
  /* the launch: 7.3 rev/s, tilted 50 degrees, pushed backward (Loops), in slow motion */
  expect(s.top).toMatchObject({ w3: 7.3, th0: 50, pre: -1, kind: 'loops', fell: false });
  expect(s.top.g).toBeCloseTo(9.81, 9);
  expect(s.timeScale).toBeCloseTo(0.35, 9);
  await expect(page.locator('#sb-w3')).toHaveValue('7.3');
  await expect(page.locator('#sb-th0')).toHaveValue('50');
  await expect(page.locator('#sb-pre')).toHaveValue('-1');
  const deg = x => x * 180 / Math.PI;
  expect(deg(s.top.bounds[0])).toBeCloseTo(50, 6);
  expect(deg(s.top.bounds[1]), 'tilted well over, but the tip stays above the floor').toBeGreaterThan(70);
  expect(deg(s.top.bounds[1])).toBeLessThan(82);
  await expect(page.locator('#sb-read')).toContainText('pattern: loops');
  /* count the loops: one per bob of the tilt; a crown is how many fit in one turn of the axis */
  const r = await sbRun(page, () => {
    const S = window.mathExplorer.spin; S.restart(); const mins = []; let a = S.state().top.theta, b = a;
    for (let i = 0; i < 3000; i++) { S.advance(0.002); const t = S.state().top; if (b < a && b < t.theta) mins.push(t.phi); a = b; b = t.theta; }
    return { mins, top: S.state().top };
  });
  expect(r.top.fell).toBe(false);
  expect(r.mins.length).toBeGreaterThan(10);
  const n = r.mins.length - 1, perLoop = Math.abs(r.mins[n] - r.mins[0]) / n, loops = 2 * Math.PI / perLoop;
  expect(loops, 'loops in one turn of the crown').toBeGreaterThan(6);
  expect(loops).toBeLessThan(8);
  expect(Math.abs(loops - Math.round(loops)), 'whole number of loops, so each turn retraces the crown').toBeLessThan(0.1);
  /* orbit, then Reset view brings the opening camera back */
  await page.locator('#sb-main').scrollIntoViewIfNeeded();
  const box = await page.locator('#sb-main').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 2 });
  await page.mouse.up();
  await expect.poll(async () => (await sbState(page)).cam.pitch, { timeout: 20_000 }).not.toBeCloseTo(0.34, 3);
  await page.click('#sb-reset');
  await expect.poll(async () => { const c = (await sbState(page)).cam; return [c.yaw, c.pitch, c.zoom]; }, { timeout: 20_000 }).toEqual([-0.6, 0.34, 1]);
  const png = await page.locator('#spin .fig').first().screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

/* ---------- sad paths ---------- */
test('spin: no spin, no gravity, extreme settings and junk input stay finite', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  const api = await sbRun(page, () => { const S = window.mathExplorer.spin; return [S.advance(NaN), S.advance(-1), S.advance(1e9), S.view('nope')]; });
  expect(api).toEqual([false, false, false, false]);
  await page.evaluate(() => window.mathExplorer.spin.pause());
  await setRange(page, 'sb-eps', -4); await setRange(page, 'sb-rate', 2);
  await sbRun(page, () => window.mathExplorer.spin.advance(30));
  await setRange(page, 'sb-eps', -0.7); await setRange(page, 'sb-rate', 0.2);
  await sbRun(page, () => window.mathExplorer.spin.advance(30));
  expect((await sbState(page)).racket.drift).toBeLessThan(1e-8);
  await page.click('#sb-view [data-v=disk]');
  await page.click('#sb-pause');
  await setRange(page, 'sb-tilt', 3); await setRange(page, 'sb-diss', 0.6);
  await sbRun(page, () => window.mathExplorer.spin.advance(200));
  expect((await sbState(page)).disk.settled).toBe(true);
  await setRange(page, 'sb-tilt', 40); await setRange(page, 'sb-diss', -0.6);
  await sbRun(page, () => window.mathExplorer.spin.advance(5));
  await page.click('#sb-view [data-v=top]');
  await page.click('#sb-pause');
  await setRange(page, 'sb-w3', 0);
  await expect(page.locator('#sb-read')).toContainText('No steady precession');
  await sbRun(page, () => window.mathExplorer.spin.advance(5));
  expect((await sbState(page)).top.fell).toBe(true);
  await expect(page.locator('#sb-read')).toContainText('It fell over');
  await setRange(page, 'sb-w3', 20); await setRange(page, 'sb-g', 0);
  await expect(page.locator('#sb-read')).toContainText('No gravity');
  await sbRun(page, () => window.mathExplorer.spin.advance(5));
  await setRange(page, 'sb-g', 25); await setRange(page, 'sb-th0', 80); await setRange(page, 'sb-pre', -1.5);
  await sbRun(page, () => window.mathExplorer.spin.advance(5));
  await setRange(page, 'sb-th0', 3); await setRange(page, 'sb-pre', 2);
  await sbRun(page, () => window.mathExplorer.spin.advance(5));
  const t = (await sbState(page)).top;
  expect(Number.isFinite(t.theta) && Number.isFinite(t.phi)).toBe(true);
  const png = await page.locator('#spin .fig').first().screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test("spin: the disk's wire and landscape stay finite through extreme sliders, pause and resume, and view switches mid-run", async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  await page.click('#sb-view [data-v=disk]');
  const finite = d => [d.alpha, d.phi, d.omega, ...d.trace.tip, ...(d.trace.last || []), d.energy.E, ...d.energy.ball, ...d.energy.drawn].every(Number.isFinite);
  for (const [tilt, diss] of [[3, 0.6], [3, -0.6], [40, 0.6], [40, -0.6]]) {
    await setRange(page, 'sb-tilt', tilt); await setRange(page, 'sb-diss', diss);
    for (const ins of ['land', 'loglog']) {
      await page.click(`#sb-ins [data-i=${ins}]`);
      const d = await sbRun(page, () => { const S = window.mathExplorer.spin; S.advance(0.37); S.advance(600); return S.state().disk; });
      expect(finite(d), `tilt ${tilt}, strength ${diss}, ${ins}`).toBe(true);
      expect(d.settled).toBe(true);
      expect(d.trace.n).toBeLessThanOrEqual(2400);
      expect(d.energy.E).toBeGreaterThan(0);
      await expect(page.locator('#sb-read')).not.toContainText(/NaN|undefined|Infinity/);
    }
  }
  await setRange(page, 'sb-tilt', 20); await setRange(page, 'sb-diss', 0);
  await page.click('#sb-ins [data-i=land]');
  /* pause, resume */
  await page.click('#sb-go');
  await expect.poll(async () => (await sbState(page)).disk.t, { timeout: 20_000 }).toBeGreaterThan(0.05);
  await page.click('#sb-pause');
  await expect(page.locator('#sb-pause')).toHaveText('Play');
  const t0 = (await sbState(page)).disk.t;
  await page.waitForTimeout(300);
  expect((await sbState(page)).disk.t).toBe(t0);
  await page.click('#sb-pause');
  await expect.poll(async () => (await sbState(page)).disk.t, { timeout: 20_000 }).toBeGreaterThan(t0);
  /* switch away and back mid-run: the disk starts over cleanly */
  await page.click('#sb-view [data-v=top]');
  await page.click('#sb-view [data-v=disk]');
  const d = await sbState(page);
  expect(finite(d.disk)).toBe(true);
  expect(d.disk.trace.on).toBe(true);
  await page.click('#spin .swap');
  await page.click('#sb-view [data-v=racket]');
  await page.click('#sb-view [data-v=disk]');
  await page.click('#sb-ntr');
  await sbRun(page, () => window.mathExplorer.spin.advance(3));
  expect(finite((await sbState(page)).disk)).toBe(true);
  await expect(page.locator('#sb-read')).not.toContainText(/NaN|undefined|Infinity/);
  await page.click('#sb-ntr');
  const png = await page.locator('#spin .fig').first().screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('rectangle: tiny, self-crossing and junk loops are rejected; degenerate pairs stay finite', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no auto-spin: each synthetic mouse step waits a frame on slow CI
  await go(page, 'rectangle');
  await page.click('#rectangle .swap'); // bring the loop to the main view for drawing
  await expect(page.locator('#rectangle .pane.full canvas')).toHaveId('ir-loop');
  const before = (await irState(page)).loop;
  const r = await page.evaluate(() => {
    const R = window.mathExplorer.rectangle, ring = (k, f) => Array.from({ length: 64 }, (_, i) => f(2 * Math.PI * i / 64));
    const out = {};
    out.tiny = [R.setLoop(ring(64, t => [1e-4 * Math.cos(t), 1e-4 * Math.sin(t)])), R.state().msg];
    out.eight = [R.setLoop(ring(64, t => [Math.sin(t), Math.sin(2 * t) / 2])), R.state().msg];
    out.flat = [R.setLoop(ring(64, t => [Math.cos(t), 0])), R.state().msg];
    out.nan = [R.setLoop(ring(64, t => [Math.cos(t), NaN])), R.state().msg];
    out.junk = [R.setLoop('hello'), R.setLoop(null), R.setLoop([[0, 0], [1, 1]])];
    out.pairNaN = R.setPair(NaN, 0.2);
    out.same = R.setPair(0.3, 0.3);
    out.state = R.state();
    return out;
  });
  expect(r.tiny).toEqual([false, expect.stringContaining('too small')]);
  expect(r.eight).toEqual([false, expect.stringContaining('crosses itself')]);
  expect(r.flat[0]).toBe(false);
  expect(r.nan).toEqual([false, expect.stringContaining('not numbers')]);
  expect(r.junk).toEqual([false, false, false]);
  expect(r.pairNaN).toBe(false);
  expect(r.same).toBe(true);
  expect(r.state.len).toBe(0);
  expect(r.state.loop, 'rejected loops leave the old one in place').toEqual(before);
  await expect(page.locator('#ir-read')).toContainText('|AB| = 0.000');
  // a freehand figure eight is refused, a dot is refused, and Find still works afterwards
  const box = await page.locator('#ir-loop').boundingBox();
  await page.click('#ir-mode [data-m=draw]');
  const draw = async pts => { await page.mouse.move(box.x + pts[0][0] * box.width, box.y + pts[0][1] * box.height); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(box.x + p[0] * box.width, box.y + p[1] * box.height, { steps: 3 }); await page.mouse.up(); };
  await draw([[.3, .3], [.7, .7], [.7, .3], [.3, .7], [.3, .32]]);
  await expect(page.locator('#ir-read')).toContainText('crosses itself');
  await draw([[.5, .5], [.502, .5]]);
  await expect(page.locator('#ir-read')).toContainText('too small');
  expect((await irState(page)).loop).toEqual(before);
  await page.click('#ir-mode [data-m=move]');
  await page.click('#ir-find');
  expectRectangle((await irState(page)).rect);
  await expect(page.locator('#toast')).toBeHidden();
});

test('stokes: extreme bulge, a tiny domain and junk input stay finite', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // no cells autoplay: its changing button labels can keep the button row from settling on a slow runner
  await go(page, 'stokes');
  await setRange(page, 'sk-bulge', 2.6); await setRange(page, 'sk-size', 0.05); await setRange(page, 'sk-wob', 0.8); await setRange(page, 'sk-mesh', 16);
  const r = await page.evaluate(() => {
    const k = window.mathExplorer.stokes, out = [k.state()];
    out.push(k.set({ bulge: 1e9, size: 0, u: -5, v: 1e12 }));
    out.push(k.set({ bulge: NaN, size: Infinity, ax: NaN, ay: 1e300, u: NaN, v: -Infinity, nu: NaN, field: 'nope' }));
    out.push(k.set({ bulge: -1e9, size: 1e9, ax: 50, ay: -50, nu: 99 }));
    for (const f of ['whirl', 'grad', 'rot']) out.push(k.set({ field: f, size: 0.02, bulge: 2.6 }));
    return out;
  });
  for (const s of r) {
    for (const k of ['circ', 'flux', 'area', 'tileA', 'tileN', 'patch', 'u', 'v', 'bulge', 'size', 'ax', 'ay']) expect(Number.isFinite(s[k]), k).toBe(true);
    expect(Math.abs(s.flux - s.circ)).toBeLessThan(1e-6 * Math.max(1, Math.abs(s.circ)));
    expect(Math.hypot(s.ax, s.ay)).toBeLessThanOrEqual(0.6 + 1e-9);
  }
  expect(r[1].size).toBeGreaterThan(0);
  const box = await page.locator('#sk3d').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.3, { steps: 5 }); await page.mouse.up();
  await page.mouse.wheel(0, -400);
  await page.click('#sk-view'); await page.click('#sk-reset');
  const png = await page.locator('#stokes .fig').screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('zeta and HashLife: bad inputs are reported, not thrown', async ({ page }) => {
  await go(page, 'zeta');
  const r = await page.evaluate(() => [window.mathExplorer.zeta(NaN, 0), window.mathExplorer.zeta(0.5, 1e6), window.mathExplorer.zeta(-1e9, 3)]);
  for (const x of r) expect(x.out).toBe(true);
  await go(page, 'life');
  await page.click('#gol-eng [data-e=hl]');
  await page.click('#gol-clear');
  await page.locator('#gol-pats button', { hasText: 'Gosper gun' }).click();
  for (const [txt, msg] of [['hello world', 'Could not load'], ['x = 3, y = 3, rule = B36/S23\nbo$2bo$3o!', 'not supported'], ['', 'Could not load'], ['bbb$!', 'no live cells']]) {
    await page.fill('#gol-rle', txt);
    await page.click('#gol-rle-load');
    await expect(page.locator('#gol-read')).toContainText(msg);
  }
  await setRange(page, 'l-j', 24);
  await page.click('#gol-step');
  const pop = async () => Number(((await page.locator('#gol-read').innerText()).match(/population ([\d,]+)/) || [0, '0'])[1].replace(/,/g, ''));
  await expect.poll(pop, { message: 'failed imports keep the gun; 2^24 generations later it has millions of cells', timeout: 15000 }).toBeGreaterThan(1e6);
  await page.click('#gol-clear');
  await page.click('#gol-step');
  await expect(page.locator('#gol-read')).toContainText('population 0');
});


test('hodge: tau on the real axis, huge or non-finite stays clamped and finite', async ({ page }) => {
  await go(page, 'hodge');
  const r = await page.evaluate(() => {
    const h = window.mathExplorer.hodge, out = [];
    out.push(h.set(0.3, 0), h.state());
    out.push(h.set(1e308, -1e308), h.state());
    out.push(h.set(-1e300, 1e300), h.state());
    out.push(h.set(NaN, 1), h.set(1, Infinity), h.state());
    return out;
  });
  for (const s of r.filter(v => typeof v === 'object')) {
    expect(Number.isFinite(s.x) && Number.isFinite(s.y)).toBe(true);
    expect(s.y).toBeGreaterThan(0);
  }
  expect(r[6]).toBe(false);
  expect(r[7]).toBe(false);
  const box = await page.locator('#hgtau').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 3);
  await page.waitForTimeout(300);
  const png = await page.locator('#hodge .fig').first().screenshot();
  expect(png.length).toBeGreaterThan(6000);
});

test('unknown route falls back to the landing page', async ({ page }) => {
  await page.goto('/index.html#no-such-tab');
  await expect(page.locator('#home')).toHaveClass(/on/);
});

test('p-adic: junk, divide-by-zero, huge and non-integral inputs are handled', async ({ page }) => {
  await go(page, 'padic');
  await page.fill('#px', 'abc');
  await expect(page.locator('#pread')).toContainText('write an integer');
  await page.fill('#px', '1/0');
  await expect(page.locator('#pread')).toContainText('write an integer');
  await page.fill('#px', '9'.repeat(150));
  await page.fill('#py', '5/3');
  await expect(page.locator('#pread')).toContainText('outside');
});

test('collatz: junk trace values and an all-escaping setting do not break', async ({ page }) => {
  await go(page, 'collatz');
  for (const v of ['-5', '0', 'abc', '1e30', '']) await page.fill('#zn', v);
  await setRange(page, 'z-d', 3);
  await page.waitForTimeout(1500);
  await expect(page.locator('#zread')).toContainText('passed 10');
});

test('quaternions: all-zero components fall back to the identity', async ({ page }) => {
  await go(page, 'quaternions');
  await page.click('#qmode [data-m=raw]');
  for (let i = 0; i < 4; i++) await setRange(page, 'q-r' + i, 0);
  await expect(page.locator('#qread')).toContainText('q = 1.000');
});

test('newton and pendulum: extreme slider settings stay finite', async ({ page }) => {
  await go(page, 'newton');
  await setRange(page, 'n-k', 8); await setRange(page, 'n-i', 80); await setRange(page, 'n-ar', 2.5); await setRange(page, 'n-ai', -1.5);
  await page.click('#npre2');
  await go(page, 'pendulum');
  await setRange(page, 'dp-m', 4); await setRange(page, 'dp-l', 0.3); await setRange(page, 'dp-s', 12);
  await page.waitForTimeout(2500);
  await expect(page.locator('#dpread')).toContainText('θ₁');
});

test('game of life: a broken macrocell paste is rejected cleanly', async ({ page }) => {
  await go(page, 'life');
  await page.click('#gol-eng [data-e=hl]');
  await page.fill('#gol-rle', '[M2] (test)\n#R B3/S23\n4 9 9 9 9');
  await page.click('#gol-rle-load');
  await expect(page.locator('#gol-read')).toContainText('Could not load that pattern');
});

test('times tables and life: degenerate inputs', async ({ page }) => {
  await go(page, 'times');
  await setRange(page, 't-n', 10); await setRange(page, 't-m', 0);
  await expect(page.locator('#tread')).toContainText('N = 10');
  await go(page, 'life');
  await page.click('#gol-clear');
  await expect(page.locator('#gol-play')).toHaveText('Pause');
  const g = (await page.evaluate(() => window.mathExplorer.life.state())).gen;
  await expect.poll(() => page.evaluate(() => window.mathExplorer.life.state().gen), { timeout: 20_000 }).toBeGreaterThan(g + 3);
  await expect(page.locator('#gol-read')).toContainText('population 0');
  await setRange(page, 'l-w', 240);
});

test('zeta: the warp scrubber auto-plays, can be grabbed and scrubbed both ways, and resumes', async ({ page }) => {
  test.setTimeout(120_000);
  await go(page, 'zeta');
  await expect(page.locator('#z-scrub')).toBeHidden();
  await page.click('#z-view [data-v=warp]');
  await expect(page.locator('#z-scrub')).toBeVisible();
  await expect(page.locator('#z-wplay')).toHaveText('Pause');
  await expect.poll(() => page.locator('#z-scrub-r').inputValue().then(Number), { timeout: 40_000 }).toBeGreaterThan(0.03);
  await setRange(page, 'z-scrub-r', 0.8);
  await expect(page.locator('#z-wplay')).toHaveText('Play');
  expect((await zst(page)).warp.playing).toBe(false);
  expect(Number(await page.locator('#z-scrub-r').inputValue())).toBeCloseTo(0.8, 2);
  await setRange(page, 'z-scrub-r', 0.2);
  expect(Number(await page.locator('#z-scrub-r').inputValue())).toBeCloseTo(0.2, 2);
  await page.click('#z-wplay');
  await expect(page.locator('#z-wplay')).toHaveText('Pause');
  await expect.poll(() => page.locator('#z-scrub-r').inputValue().then(Number), { timeout: 40_000 }).toBeGreaterThan(0.21);
  await page.click('#z-view [data-v=walk]');
  await expect(page.locator('#z-scrub')).toBeHidden();
});

test('double-tap on a viewer zooms in one step (touch)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch gesture');
  await go(page, 'mandelbrot');
  const box = await page.locator('#mov').boundingBox();
  const x = box.x + box.width * 0.7, y = box.y + box.height * 0.35;
  const s0 = await page.locator('#mread').textContent();
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(x, y);
  await expect(page.locator('#mread')).not.toHaveText(s0);
});

test('sandpile: size extremes, rapid taps and drags stay finite', async ({ page }) => {
  await go(page, 'sandpile');
  for (const n of [16, 256, 16, 255, 17]) await setRange(page, 'sp-n', n);
  await setRange(page, 'sp-g', 14);
  await setRange(page, 'sp-v', 0);
  const box = await page.locator('#sp-c').boundingBox();
  for (let i = 0; i < 30; i++) await page.mouse.click(box.x + box.width * (0.05 + 0.03 * i), box.y + box.height * (0.9 - 0.025 * i));
  await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down();
  await page.mouse.move(box.x + box.width - 5, box.y + box.height - 5, { steps: 12 }); await page.mouse.up();
  await page.click('#sp-ops [data-op=double]');
  await setRange(page, 'sp-v', 12);
  const s = await spSettle(page);
  expect(s.grains + s.lost).toBe(s.added);
  expect(Number.isFinite(s.topples)).toBe(true);
  await page.click('#sp-stab');
  await expect(page.locator('#sp-read')).toContainText('Already stable');
  await page.click('#sp-rain'); await page.click('#sp-rain');
  await page.click('#sp-clear');
  await expect(page.locator('#sp-read')).toContainText(/grid · 0 grains/);
  await page.click('#sandpile .swap');
  await expect(page.locator('#sandpile .pane.full canvas')).toHaveId('sp-h');
  await page.click('#sandpile .swap');
});

test('sandpile: a quick double tap drops sand twice instead of zooming (touch)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch gesture');
  await go(page, 'sandpile');
  await setRange(page, 'sp-n', 40);
  await page.click('#sp-clear');
  await setRange(page, 'sp-g', 3);
  const box = await page.locator('#sp-c').boundingBox();
  const x = box.x + box.width * 0.4, y = box.y + box.width * 0.4;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(x, y);
  await expect.poll(async () => (await spState(page)).added).toBe(16);
  expect((await spState(page)).zoom).toBe(1);
});

test('coloring: 2 seeds, collinear, duplicate and junk seeds, and slider extremes stay finite', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  const sumA = st => st.areas.reduce((s, a) => s + a, 0);
  expect(await clApi(page, 'm.setSeeds(arg, false)', [[0.2, 0.5], [0.8, 0.5]])).toBe(2);
  let st = await clApi(page, 'm.state()');
  expect(st.borders).toBe(1);
  await clApi(page, 'm.solve("kempe")');
  expect(clProper(await clApi(page, 'm.state()'))).toBe('ok');
  expect(await clApi(page, 'm.setSeeds(arg, false)', [0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map(t => [t, t]))).toBe(6);
  st = await clApi(page, 'm.state()');
  expect(st.borders).toBe(5);
  expect(st.areas.every(Number.isFinite)).toBe(true);
  await clApi(page, 'm.solve("backtrack")');
  expect((await clApi(page, 'm.state()')).used).toBe(2);
  expect(await clApi(page, 'm.setSeeds(arg, true)', [[0.5, 0.5], [0.5, 0.5], [0.5, 0.5]])).toBe(1);
  await expect(page.locator('#cl-read')).toContainText('merged');
  st = await clApi(page, 'm.state()');
  expect(sumA(st)).toBeCloseTo(1, 9);
  expect(await clApi(page, 'm.setSeeds(arg, true)', [[0.25, 0.5], [0.75, 0.5]])).toBe(2);
  st = await clApi(page, 'm.state()');
  expect(sumA(st)).toBeCloseTo(1, 9);
  await clApi(page, 'm.solve("kempe")');
  expect(clProper(await clApi(page, 'm.state()'))).toBe('ok');
  expect(await clApi(page, 'm.setSeeds(arg)', [[NaN, 1], [2, 3], null])).toBe(false);
  expect(await clApi(page, 'm.setSeeds(arg)', 'junk')).toBe(false);
  expect(await clApi(page, 'm.paint(0, 99)')).toBe(false);
  await page.click('#cl-surf [data-s=plane]');
  for (const v of [2, 200, 2]) await setRange(page, 'cl-n', v);
  st = await clApi(page, 'm.state()');
  expect(st.n).toBe(2);
  await page.click('#cl-algs [data-a=greedy]');
  await page.click('#cl-view [data-v=grid]');
  for (const v of [6, 64, 6]) await setRange(page, 'cl-gc', v);
  await page.click('#cl-floods [data-f=dij]');
  await clApi(page, 'm.skip()');
  const g = await clApi(page, 'm.grid()');
  expect(g.path && g.path.length).toBeGreaterThan(1);
  expect(g.C).toBe(6);
  expect(Number.isFinite(g.max)).toBe(true);
});

test('coloring: a quick double tap paints, and nothing zooms (touch)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch gesture');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'coloring');
  await page.click('#cl-clear');
  await page.click('#cl-mode [data-m=paint]');
  await page.click('#cl-pal [data-c="3"]');
  await page.locator('#cl-c').scrollIntoViewIfNeeded();
  const i = await clOpen(page), q = await clApi(page, 'm.screen(arg)', i);
  await page.touchscreen.tap(q[0], q[1]);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(q[0], q[1]);
  const st = await clApi(page, 'm.state()');
  expect(st.colors[i]).toBe(3);
  expect(st.used).toBe(1);
  expect(await clApi(page, 'm.screen(arg)', i), 'the map did not move or zoom').toEqual(q);
});

test('duality: a quick double tap plants a seed and pulls it out again, instead of zooming (touch)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch gesture');
  await go(page, 'duality');
  await page.evaluate(() => window.mathExplorer.duality.seeds([[0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]]));
  const box = await page.locator('#du-a').boundingBox();
  await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await expect.poll(() => page.evaluate(() => window.mathExplorer.duality.state().n)).toBe(3);
  expect(await page.evaluate(() => window.mathExplorer.duality.state().zoom)).toBeCloseTo(1.08, 9);
});

test('the tab row keeps the active tab in view', async ({ page }) => {
  for (const tab of ['times', 'stokes', 'hodge']) {
    await go(page, tab);
    await expect.poll(async () => page.evaluate(t => { const n = document.querySelector('header nav').getBoundingClientRect(), a = document.getElementById('tab-' + t).getBoundingClientRect(); return a.left >= n.left - 1 && a.right <= n.right + 1 }, tab), { timeout: 5000 }).toBe(true);
  }
});

test('homage footer: per exhibit, only where the exhibit is inspired by someone', async ({ page }) => {
  const f = page.locator('footer.homage');
  await page.goto('/index.html#pendulum');
  await expect(f).toBeVisible();
  await expect(f).toContainText('2swap');
  await expect(f).toContainText('Not affiliated with or endorsed by 2swap');
  await expect(f.locator('a[href="https://www.patreon.com/2swap"]')).toHaveCount(1);
  await expect(f).not.toContainText('3Blue1Brown');
  await page.goto('/index.html#times');
  await expect(f).toContainText('Mathologer');
  await expect(f).not.toContainText('2swap');
  await page.goto('/index.html#life');
  await expect(f.locator('a[href="https://www.rationalanimations.com/donate"]')).toHaveCount(1);
  await page.goto('/index.html#backprop');
  await expect(f).toContainText('Chris Olah');
  for (const tab of ['hodge', 'stokes', 'collatz']) { await page.goto('/index.html#' + tab); await expect(f).toBeHidden(); }
  await page.goto('/index.html');
  await expect(f).toBeVisible();
  await expect(f).toContainText('independent project');
});

/* ---------- backpropagation ---------- */
const bpState = page => page.evaluate(() => window.mathExplorer.backprop.state());

test('backprop: marbles roll into minima (gradient ≈ 0) on every terrain', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const known = { pot: 6, ros: 1, sad: 2, nn: 2 };
  for (const [preset, steps] of [['pot', 3000], ['ros', 40000], ['sad', 3000], ['nn', 8000]]) {
    const st = await page.evaluate(([p, n]) => { const m = window.mathExplorer.backprop; m.set({ preset: p, running: false }); m.rain(30, 11); return m.step(n); }, [preset, steps]);
    expect(st.preset).toBe(preset);
    expect(st.minima.length, preset + ' minima').toBe(known[preset]);
    const live = st.marbles.filter(m => m.st !== 'div');
    expect(live.length, preset + ': most marbles survive the default step size').toBeGreaterThanOrEqual(24);
    for (const m of live) {
      expect(m.st, preset).toBe('set');
      expect(m.gn, preset + ': the slope under a settled marble is about 0').toBeLessThan(1e-4);
      const mn = st.minima.find(q => q.lab === m.basin);
      expect(mn, preset + ': settled in a known minimum').toBeTruthy();
      expect(Math.hypot(m.w[0] - mn.w[0], m.w[1] - mn.w[1])).toBeLessThan(1e-3);
    }
    expect(st.counts.reduce((s, c) => s + c.n, 0)).toBe(live.length);
    expect(st.best.L).toBeCloseTo(Math.min(...live.map(m => m.L)), 12);
    if (preset === 'ros') { expect(st.minima[0].w[0]).toBeCloseTo(1, 6); expect(st.minima[0].w[1]).toBeCloseTo(1, 6); }
    if (preset === 'nn') { // flipping both signs gives the same network
      const [a, b] = st.minima;
      expect(a.L).toBeCloseTo(b.L, 9); expect(a.w[0]).toBeCloseTo(-b.w[0], 5); expect(a.w[1]).toBeCloseTo(-b.w[1], 5);
      expect(st.saddles.some(s => Math.hypot(s.w[0], s.w[1]) < 1e-6)).toBe(true);
    }
  }
  await expect(page.locator('#bp-read')).toContainText('(global)');
});

test('backprop: Flatten gives a flat top-down map whose arrows point downhill; both views stay live', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await page.evaluate(() => window.mathExplorer.backprop.set({ preset: 'pot', running: false, yaw: 0.9, pitch: 0.5 }));
  let v = (await bpState(page)).view;
  expect(v.heightScale).toBeGreaterThan(0.3);
  await page.click('#bp-flat');
  await expect(page.locator('#bp-flat')).toHaveText('Back to 3D');
  await expect.poll(async () => (await bpState(page)).view.flatten, { timeout: 30000 }).toBe(1);
  v = (await bpState(page)).view;
  expect(v.heightScale).toBe(0);
  expect(v.pitch).toBeCloseTo(Math.PI / 2, 9);
  expect(Math.cos(v.yaw)).toBeCloseTo(1, 9);
  expect(v.userYaw).toBe(0.9);
  for (const preset of ['pot', 'ros', 'sad', 'nn']) {
    await page.evaluate(p => window.mathExplorer.backprop.set({ preset: p, flatten: 1 }), preset);
    await expect.poll(() => page.evaluate(() => window.mathExplorer.backprop.arrows().length)).toBeGreaterThan(100);
    const bad = await page.evaluate(() => {
      const m = window.mathExplorer.backprop, R = m.state().preset === 'ros' ? 1.4 : 3, out = [];
      for (const a of m.arrows()) {
        const g = m.grad(a.w[0], a.w[1]), dot = -(g[0] * a.d[0] + g[1] * a.d[1]), e = 1e-4 * R;
        if (!(dot > 0) || !(m.loss(a.w[0] + e * a.d[0], a.w[1] + e * a.d[1]) < m.loss(a.w[0], a.w[1]))) out.push(a);
      }
      return out;
    });
    expect(bad, preset + ': every arrow points downhill').toEqual([]);
  }
  const png = await page.locator('#backprop .fig').screenshot();
  expect(png.length, 'flat map is not blank').toBeGreaterThan(6000);
  // both views stay live: marbles keep rolling while flat, and the slider brings the terrain back
  await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ preset: 'pot', running: true, speed: 2 }); m.rain(10, 4); });
  const s0 = (await bpState(page)).steps;
  await expect.poll(async () => (await bpState(page)).steps, { timeout: 15000 }).toBeGreaterThan(s0);
  await setRange(page, 'bp-f', 0.4);
  v = (await bpState(page)).view;
  expect(v.flatten).toBeCloseTo(0.4, 9);
  expect(v.heightScale).toBeGreaterThan(0);
  await setRange(page, 'bp-f', 0);
  await expect(page.locator('#bp-flat')).toHaveText('Flatten to 2D');
});

test('backprop: the tiny net gradients from the chain rule match finite differences', async ({ page }) => {
  await go(page, 'backprop');
  const r = await page.evaluate(() => {
    const m = window.mathExplorer.backprop, out = { worst: 0, rows: 0, grads: {} };
    m.set({ preset: 'nn', running: false });
    for (let i = 0; i < 60; i++) {
      const a = -3 + 6 * ((i * 0.6180339) % 1), b = -3 + 6 * ((i * 0.3819660 + 0.1) % 1), bp = m.backprop(a, b), h = 1e-6;
      const fd = [(m.loss(a + h, b) - m.loss(a - h, b)) / (2 * h), (m.loss(a, b + h) - m.loss(a, b - h)) / (2 * h)];
      out.worst = Math.max(out.worst, ...[0, 1].map(k => Math.abs(bp.g[k] - fd[k]) / (1 + Math.abs(fd[k]))));
      // each example's backward pass is the chain rule: dl/dw1 = dl/dyhat * dyhat/dh * dh/dw1
      const n = bp.rows.length; let s1 = 0, s2 = 0;
      for (const q of bp.rows) {
        out.rows = Math.max(out.rows, Math.abs(q.dw1 - 2 * (q.yh - q.y) * b * (1 - q.h * q.h) * q.x), Math.abs(q.dw2 - 2 * (q.yh - q.y) * q.h));
        s1 += q.dw1 / n; s2 += q.dw2 / n;
      }
      out.rows = Math.max(out.rows, Math.abs(s1 - bp.g[0]), Math.abs(s2 - bp.g[1]));
    }
    for (const p of ['pot', 'ros', 'sad', 'nn']) { // the analytic slopes of every terrain
      m.set({ preset: p }); let w = 0; const st = m.state(), R = p === 'ros' ? 1.4 : 3, c = p === 'ros' ? 0.7 : 0;
      for (let i = 0; i < 40; i++) {
        const a = R * (2 * ((i * 0.7548776) % 1) - 1), b = c + R * (2 * ((i * 0.5698403) % 1) - 1), g = m.grad(a, b), h = 1e-6;
        const fd = [(m.loss(a + h, b) - m.loss(a - h, b)) / (2 * h), (m.loss(a, b + h) - m.loss(a, b - h)) / (2 * h)];
        w = Math.max(w, ...[0, 1].map(k => Math.abs(g[k] - fd[k]) / (1 + Math.abs(fd[k]))));
      }
      out.grads[p] = w;
    }
    return out;
  });
  expect(r.worst).toBeLessThan(1e-7);
  expect(r.rows).toBeLessThan(1e-12);
  for (const [p, w] of Object.entries(r.grads)) expect(w, p).toBeLessThan(1e-6);
  await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ preset: 'nn' }); m.drop(0.5, -0.8); });
  await expect(page.locator('#bp-read')).toContainText('Backprop there');
  await expect(page.locator('#bp-read')).toContainText('agrees to within');
  await expect(page.locator('#bp-icapf')).toContainText('tiny net');
  await page.click('#backprop .swap');
  await expect(page.locator('#backprop .pane.full canvas')).toHaveId('bp-i');
  const png = await page.locator('#backprop .fig').screenshot();
  expect(png.length, 'network diagram is not blank').toBeGreaterThan(6000);
});

test('backprop: Rain, tap to drop, drag to orbit, presets, pause and swap', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await page.click('#bp-mode [data-m=ter]');
  await expect(page.locator('#bp-c-ter')).toBeVisible();
  await expect.poll(async () => (await bpState(page)).n).toBeGreaterThan(0);
  await page.click('#bp-clear');
  expect((await bpState(page)).n).toBe(0);
  await page.click('#bp-rain');
  const per = +(await page.locator('#bp-n').inputValue());
  expect((await bpState(page)).n).toBe(per);
  await page.click('#bp-clear');
  await page.click('#bp-pause');
  await expect(page.locator('#bp-pause')).toHaveText('Play');
  await page.locator('#bp-c').scrollIntoViewIfNeeded();
  const box = await page.locator('#bp-c').boundingBox();
  const x = box.x + box.width * 0.5, y = box.y + box.height * 0.55;
  await page.mouse.click(x, y);
  await expect.poll(async () => (await bpState(page)).n).toBe(1);
  const st = await bpState(page);
  expect(st.sel).toBe(0);
  const q = await page.evaluate(w => window.mathExplorer.backprop.screen(w[0], w[1]), st.marbles[0].w);
  expect(Math.hypot(q[0] - x, q[1] - y), 'the marble lands under the pointer').toBeLessThan(12);
  const yaw0 = st.view.userYaw;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.35, { steps: 2 });
  await page.mouse.up();
  const st2 = await bpState(page);
  expect(st2.view.userYaw).not.toBeCloseTo(yaw0, 3);
  expect(st2.n, 'a drag orbits, it does not drop').toBe(1);
  const s0 = st2.steps;
  await page.waitForTimeout(300);
  expect((await bpState(page)).steps, 'paused').toBe(s0);
  await page.click('#bp-pause');
  await expect.poll(async () => (await bpState(page)).steps, { timeout: 15000 }).toBeGreaterThan(s0);
  for (const [p, name] of [['ros', 'Rosenbrock'], ['sad', 'Saddle'], ['nn', 'Tiny neural net'], ['pot', 'Potholes']]) {
    await page.click(`#bp-pre [data-p=${p}]`);
    const s = await bpState(page);
    expect(s.preset).toBe(p);
    expect(s.n).toBe(per);
    await expect(page.locator('#bp-read')).toContainText(name);
  }
  await expect(page.locator('#backprop .pane.full canvas')).toHaveId('bp-c');
  await page.click('#backprop .swap');
  await expect(page.locator('#backprop .pane.full canvas')).toHaveId('bp-i');
  await page.click('#backprop .swap');
  await expect(page.locator('#backprop .pane.full canvas')).toHaveId('bp-c');
});

test('backprop: huge, zero and junk steps, off-map drops and slider extremes stay finite', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const finite = s => s.marbles.every(m => [...m.w, ...m.v, m.L, ...m.g, m.gn].every(Number.isFinite));
  let st = await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ preset: 'pot', running: false, lr: 10, momentum: 0.9 }); m.clear(); m.rain(40, 3); return m.step(300); });
  expect(st.lr).toBe(10);
  expect(st.diverged, 'a huge learning rate throws marbles off the map').toBeGreaterThan(0);
  expect(finite(st)).toBe(true);
  for (const m of st.marbles.filter(q => q.st === 'div')) expect(Math.max(Math.abs(m.w[0]), Math.abs(m.w[1]))).toBeLessThanOrEqual(3 * 1.06 + 1e-9);
  await expect(page.locator('#bp-read')).toContainText('flew off');
  await page.evaluate(() => window.mathExplorer.backprop.set({ running: true }));
  await page.waitForTimeout(400);
  // zero learning rate: nothing moves
  st = await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ lr: 0, running: false }); m.clear(); m.rain(10, 5); return m.state(); });
  const st2 = await page.evaluate(() => window.mathExplorer.backprop.step(500));
  expect(st2.marbles.map(m => m.w)).toEqual(st.marbles.map(m => m.w));
  await expect(page.locator('#bp-read')).toContainText('η = 0');
  await setRange(page, 'bp-lr', 0.5);
  await setRange(page, 'bp-lr', -4.5);
  expect((await bpState(page)).lr).toBe(0);
  await expect(page.locator('label[for=bp-lr]')).toContainText('frozen');
  // dropped off the edge, and junk
  const r = await page.evaluate(() => {
    const m = window.mathExplorer.backprop; m.set({ lr: 0.03, momentum: 0.8 }); m.clear();
    const i = m.drop(1e9, -1e9), bad = [m.drop(NaN, 1), m.drop('junk', 0), m.drop(), m.rain('x'), m.rain(-5), m.rain(0), m.select(999), m.select('x'), m.backprop(NaN, 1), m.loss('a', 1), m.grad(1, Infinity)];
    m.step('junk'); m.step(-3); m.set('junk'); m.set(null); m.set({ preset: 'nope', lr: NaN, momentum: 'x', flatten: Infinity, zoom: -1, pitch: 1e9, speed: 99 });
    return { i, bad, st: m.step(2000) };
  });
  expect(r.i).toBe(0);
  expect(r.bad).toEqual([false, false, false, 0, 0, 0, false, false, null, null, null]);
  expect(r.st.preset).toBe('pot');
  expect(r.st.n).toBe(1);
  expect(Math.max(...r.st.marbles[0].w.map(Math.abs))).toBeLessThanOrEqual(3);
  expect(r.st.marbles[0].st).toBe('set');
  expect(r.st.view.zoom).toBe(0.5);
  expect(r.st.view.userPitch).toBe(1.5);
  expect(r.st.speed).toBe(12);
  expect(finite(r.st)).toBe(true);
  // the banana with too much of everything, and every slider at its ends
  st = await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ preset: 'ros', lr: 10, momentum: 0.99 }); m.rain(30, 9); return m.step(2000); });
  expect(finite(st)).toBe(true);
  expect(st.diverged).toBeGreaterThan(0);
  await page.evaluate(() => window.mathExplorer.backprop.set({ running: true }));
  for (const [id, a, b] of [['bp-mom', 0.99, 0], ['bp-spd', 12, 0], ['bp-np', 24, 1], ['bp-n', 150, 1], ['bp-f', 1, 0], ['bp-lr', 1, -2]]) { await setRange(page, id, a); await setRange(page, id, b); }
  await page.click('#bp-rain');
  await page.waitForTimeout(500);
  expect(finite(await bpState(page))).toBe(true);
});

test('backprop: a quick double tap drops two marbles instead of zooming (touch)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch gesture');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ preset: 'pot', running: false }); m.clear(); });
  await page.locator('#bp-c').scrollIntoViewIfNeeded();
  const box = await page.locator('#bp-c').boundingBox();
  const x = box.x + box.width * 0.5, y = box.y + box.height * 0.55;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(x + 28, y);
  await expect.poll(async () => (await bpState(page)).n).toBe(2);
  expect((await bpState(page)).view.zoom).toBe(1);
  await page.touchscreen.tap(x, y);
  await expect.poll(async () => (await bpState(page)).sel, 'tapping a marble follows it').toBe(0);
  expect((await bpState(page)).n).toBe(2);
});

test('backprop: the default animation is paced: settling takes many steps, played a few per second', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const r = await page.evaluate(() => {
    const m = window.mathExplorer.backprop, out = {};
    for (const [p, chunk] of [['pot', 1], ['sad', 1], ['nn', 4], ['ros', 50]]) {
      let st = m.set({ preset: p, running: false }); m.rain(30, 11);
      const rate = st.stepsPerSecond, at = new Array(30).fill(-1);let s = 0;
      while (s < 60000) { st = m.step(chunk); s += chunk; st.marbles.forEach((q, i) => { if (q.st !== 'roll' && at[i] < 0) at[i] = s; }); if (!st.rolling) break; }
      const a = at.filter(x => x >= 0).sort((x, y) => x - y);
      out[p] = { rate, lr: st.lr, med: a[a.length >> 1], secs: a[a.length >> 1] / rate, set: st.settled };
    }
    return out;
  });
  expect(r.pot.lr, 'the learning rate keeps its usual default').toBeCloseTo(0.03, 9);
  expect(r.pot.med, 'a marble takes many steps to settle').toBeGreaterThanOrEqual(60);
  expect(r.pot.secs, 'and about 8 to 15 seconds at the default animation speed').toBeGreaterThanOrEqual(8);
  expect(r.pot.secs).toBeLessThanOrEqual(15);
  for (const p of ['sad', 'nn', 'ros']) { expect(r[p].secs, p).toBeGreaterThanOrEqual(5); expect(r[p].secs, p).toBeLessThanOrEqual(20); }
  // playback is frame-rate independent: never more steps than the clock allows
  await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ preset: 'pot' }); m.rain(10, 2); m.set({ running: true }); });
  const t0 = await page.evaluate(() => ({ s: window.mathExplorer.backprop.state().steps, t: performance.now() }));
  await expect.poll(async () => (await bpState(page)).steps, { timeout: 15000 }).toBeGreaterThanOrEqual(t0.s + 8);
  const t1 = await page.evaluate(() => ({ s: window.mathExplorer.backprop.state().steps, t: performance.now(), r: window.mathExplorer.backprop.state().stepsPerSecond }));
  expect(t1.s - t0.s, 'steps played match the clock').toBeLessThanOrEqual(t1.r * (t1.t - t0.t) / 1000 + 2);
  await expect(page.locator('label[for=bp-spd]')).toContainText('steps per second');
  // Untangle trains at a watchable rate too
  const u0 = await utApi(page, u => { u.set({ data: 'xor', seed: 1 }); return Object.assign(u.state(), { t: performance.now() }); });
  expect(u0.stepsPerSecond).toBeLessThanOrEqual(64);
  expect(u0.stepsPerSecond).toBeGreaterThan(0);
  await expect.poll(async () => (await utApi(page, u => u.state())).steps, { timeout: 15000 }).toBeGreaterThanOrEqual(u0.steps + 10);
  const u1 = await utApi(page, u => Object.assign(u.state(), { t: performance.now() }));
  expect(u1.steps - u0.steps).toBeLessThanOrEqual(u1.stepsPerSecond * (u1.t - u0.t) / 1000 + 2);
  await expect(page.locator('label[for=bp-ts]')).toContainText('per second');
});

test('backprop: random terrain and the Potholes count: n wells give n minima, marbles settle, junk stays finite', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const r = await page.evaluate(() => {
    const m = window.mathExplorer.backprop, out = [];
    for (const [seed, n] of [[3, 1], [5, 6], [17, 12], [29, 24], [101, 20]]) {
      let st = m.randomTerrain(seed, n);
      const o = { seed, n, preset: st.preset, wells: st.wells, potholes: st.potholes, mins: st.minima.length, marbles: st.n, steps: st.steps, sep: Infinity };
      st.minima.forEach((a, i) => st.minima.forEach((b, j) => { if (i < j) o.sep = Math.min(o.sep, Math.hypot(a.w[0] - b.w[0], a.w[1] - b.w[1])); }));
      m.rain(30, seed); st = m.step(5000);
      const live = st.marbles.filter(q => q.st !== 'div');
      o.live = live.length; o.allSet = live.every(q => q.st === 'set'); o.maxG = Math.max(...live.map(q => q.gn)); o.counted = st.counts.reduce((s, c) => s + c.n, 0);
      o.finite = st.minima.every(q => Number.isFinite(q.L) && q.w.every(Number.isFinite));
      out.push(o);
    }
    const a = m.randomTerrain(17, 12).minima, b = m.randomTerrain(17, 12).minima, c = m.randomTerrain(18, 12).minima;
    const same = JSON.stringify(a) === JSON.stringify(b), differ = JSON.stringify(a) !== JSON.stringify(c);
    m.set({ preset: 'pot' });
    const pot = [1, 24, 6].map(n => { const st = m.potholes(n); return { n, preset: st.preset, mins: st.minima.length, wells: st.wells, name: st.name }; });
    return { out, same, differ, pot };
  });
  for (const o of r.out) {
    expect(o.preset).toBe('rnd');
    expect(o.wells, `seed ${o.seed}: ${o.n} wells`).toBe(o.n);
    expect(o.potholes).toBe(o.n);
    expect(o.mins, `seed ${o.seed}: every well holds its own minimum`).toBe(o.n);
    expect(o.sep, 'no two minima on top of each other').toBeGreaterThan(0.3);
    expect(o.marbles, 'a new terrain clears the marbles').toBe(0);
    expect(o.steps).toBe(0);
    expect(o.live).toBeGreaterThanOrEqual(24);
    expect(o.allSet, `seed ${o.seed}: marbles settle`).toBe(true);
    expect(o.maxG, 'the slope under a settled marble is about 0').toBeLessThan(1e-4);
    expect(o.counted).toBe(o.live);
    expect(o.finite).toBe(true);
  }
  expect(r.same, 'the same seed gives the same terrain').toBe(true);
  expect(r.differ, 'another seed gives another terrain').toBe(true);
  for (const q of r.pot) { expect(q.preset).toBe('pot'); expect(q.name).toBe('Potholes'); expect(q.wells).toBe(q.n); expect(q.mins, 'Potholes with ' + q.n).toBe(q.n); }
  // the button and the slider
  const per = +(await page.locator('#bp-n').inputValue());
  await page.click('#bp-rand');
  let st = await bpState(page);
  expect(st.preset).toBe('rnd');
  expect(st.n).toBe(per);
  expect(st.minima.length).toBe(6);
  await expect(page.locator('#bp-read')).toContainText('Random potholes');
  await expect(page.locator('#bp-read')).toContainText('(global)');
  await setRange(page, 'bp-np', 20);
  await expect.poll(async () => (await bpState(page)).wells).toBe(20);
  st = await bpState(page);
  expect(st.minima.length).toBe(20);
  expect(st.preset).toBe('rnd');
  await expect(page.locator('#bp-read')).toContainText('20 Gaussian potholes');
  await page.evaluate(() => window.mathExplorer.backprop.set({ flatten: 1 }));
  await expect.poll(() => page.evaluate(() => window.mathExplorer.backprop.arrows().length)).toBeGreaterThan(100);
  const bad = await page.evaluate(() => {
    const m = window.mathExplorer.backprop, out = [];
    for (const a of m.arrows()) { const g = m.grad(a.w[0], a.w[1]); if (!(-(g[0] * a.d[0] + g[1] * a.d[1]) > 0)) out.push(a); }
    return out;
  });
  expect(bad, 'random terrain arrows point downhill').toEqual([]);
  const png = await page.locator('#backprop .fig').screenshot();
  expect(png.length, 'the random map is not blank').toBeGreaterThan(6000);
  await page.evaluate(() => window.mathExplorer.backprop.set({ flatten: 0 }));
  await page.click('#bp-pre [data-p=pot]');
  st = await bpState(page);
  expect(st.preset).toBe('pot');
  expect(st.minima.length, 'the count carries over to Potholes').toBe(20);
  await page.click('#bp-pre [data-p=ros]');
  await expect(page.locator('#bp-np')).toBeDisabled();
  await page.click('#bp-pre [data-p=pot]');
  await expect(page.locator('#bp-np')).toBeEnabled();
  // junk
  const j = await page.evaluate(() => {
    const m = window.mathExplorer.backprop, bad = [m.randomTerrain('x'), m.randomTerrain(NaN, 3), m.randomTerrain(5, 'junk'), m.randomTerrain(Infinity), m.potholes('x'), m.potholes(NaN)];
    const lo = m.randomTerrain(5, 0), hi = m.randomTerrain(5, 1e9), neg = m.randomTerrain(-7, 3.6), p0 = m.potholes(-3);
    m.set({ preset: 'sad' }); const other = m.potholes(9), back = m.set({ preset: 'pot' });
    return { bad, lo: [lo.potholes, lo.minima.length], hi: [hi.potholes, hi.minima.length], neg: [neg.seed, neg.potholes, neg.minima.length], p0: p0.potholes, other: [other.preset, other.potholes, other.minima.length], back: [back.preset, back.minima.length] };
  });
  expect(j.bad).toEqual([false, false, false, false, false, false]);
  expect(j.lo).toEqual([1, 1]);
  expect(j.hi).toEqual([24, 24]);
  expect(j.neg).toEqual([7, 4, 4]);
  expect(j.p0).toBe(1);
  expect(j.other, 'the count waits for a pothole terrain').toEqual(['sad', 9, 2]);
  expect(j.back).toEqual(['pot', 9]);
  await page.evaluate(() => { const m = window.mathExplorer.backprop; m.rain(20, 1); m.set({ running: true }); });
  await expect.poll(async () => (await bpState(page)).steps, { timeout: 15000 }).toBeGreaterThan(0);
});

/* ---------- backpropagation: the Network view ---------- */
const ntApi = (page, f, arg) => page.evaluate(([src, a]) => (0, eval)(src)(window.mathExplorer.backprop.net, a), [f.toString(), arg]);

test('network: the default view; backprop matches finite differences; one animated step is exactly w − η·grad', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await expect(page.locator('#bp-mode [data-m=net]')).toHaveClass(/on/);
  await expect(page.locator('#bp-mode button').first()).toHaveText('Network');
  await expect(page.locator('#bp-c-net')).toBeVisible();
  await expect(page.locator('#bp-c-ter')).toBeHidden();
  expect((await bpState(page)).mode).toBe('net');
  await expect(page.locator('#bp-read')).toContainText('examples seen');
  await expect(page.locator('#bp-icapf')).toContainText('the data');
  // defaults: 4 hidden layers of 4 at the η that depth picks, playing at 4x; Untangle also opens with 4 layers
  const d0 = await ntApi(page, n => n.state());
  expect(d0.layers).toBe(4);
  expect(d0.sizes).toEqual([2, 4, 4, 4, 4, 1]);
  expect(d0.lr).toBeCloseTo(0.05, 9);
  expect(d0.speed).toBe(2);
  await expect(page.locator('label[for=bp-nspd]')).toContainText('4×');
  await expect(page.locator('label[for=bp-nk] b')).toHaveText('4');
  await expect(page.locator('#bp-nh')).toHaveAttribute('max', '6');
  expect(+(await page.locator('#bp-nlr').inputValue())).toBeCloseTo(Math.log10(0.05), 2);
  expect((await page.evaluate(() => window.mathExplorer.backprop.untangle.state())).layers).toBe(4);
  for (const d of ['spiral', 'rings', 'xor']) expect((await page.evaluate(k => window.mathExplorer.backprop.untangle.set({ data: k }).layers, d))).toBe(4);
  await page.evaluate(() => window.mathExplorer.backprop.mode('net'));
  const g = await ntApi(page, n => {
    const out = [];
    for (const [h, k] of [[2, 1], [4, 1], [8, 2], [3, 2]]) { const st = n.set({ data: 'circle', hidden: h, layers: k, seed: 2 }); out.push({ h, k, params: st.params, sizes: st.sizes, err: n.gradCheck() }); }
    return out;
  });
  for (const q of g) {
    expect(q.err, `${q.h}×${q.k}: backprop agrees with finite differences`).toBeLessThan(1e-6);
    expect(q.sizes).toEqual([2, ...Array(q.k).fill(q.h), 1]);
    expect(q.params).toBe(q.k === 1 ? 3 * q.h + q.h + 1 : 3 * q.h + q.h * (q.h + 1) + q.h + 1);
  }
  const r = await ntApi(page, n => {
    const s0 = n.set({ data: 'xor', hidden: 4, layers: 1, seed: 3, running: false, speed: 0, lr: 0.3 }), ph = [];
    for (const t of [0.5, 1, 0.7, 1.2]) ph.push(n.advance(t).phase);
    const s1 = n.advance(0.6);
    // the chain rule on one edge: dl/dw = delta * a
    const p = n.pin(1, 2, 1);
    return { s0, s1, ph, p, after: n.state() };
  });
  expect(r.s0.phase).toBe('fwd');
  expect(r.s0.sample).not.toBeNull();
  expect(r.ph, 'forward, error, backward, update').toEqual(['fwd', 'err', 'bwd', 'upd']);
  expect(r.s1.steps).toBe(r.s0.steps + 1);
  expect(r.s0.lr).toBe(0.3);
  let worst = 0;
  r.s0.weights.forEach((w, i) => { worst = Math.max(worst, Math.abs(r.s1.weights[i] - (w - r.s0.lr * r.s0.grad[i]))); });
  expect(worst, 'the update is w − η ∂ℓ/∂w').toBeLessThan(1e-15);
  expect(r.s0.grad.some(v => v !== 0)).toBe(true);
  expect(r.p.g).toBeCloseTo(r.p.delta * r.p.a, 14);
  expect(r.p.g).toBe(r.after.grad[r.p.k]);
  await expect(page.locator('#bp-read')).toContainText('∂ℓ/∂w = δ · a');
});

test('network: XOR and the circle are learned; Fast-forward trains, then goes back to one example at a time', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const r = await ntApi(page, n => {
    const out = {};
    n.set({ data: 'xor', hidden: 4, layers: 1, seed: 1, lr: 0.3, running: false }); out.xor = n.train(3000);
    n.set({ data: 'circle', hidden: 6, layers: 1, seed: 1, lr: 0.3 }); out.circle = n.train(4000);
    n.set({ data: 'blobs', hidden: 2, layers: 1, seed: 1, lr: 0.3 }); out.blobs = n.train(600);
    n.set({ data: 'spiral', hidden: 8, layers: 2, seed: 1, lr: 0.1 }); out.spiral = n.train(8000);
    return out;
  });
  expect(r.xor.acc, 'XOR').toBeGreaterThanOrEqual(0.95);
  expect(r.circle.acc, 'circle').toBeGreaterThanOrEqual(0.95);
  expect(r.blobs.acc, 'blobs').toBeGreaterThanOrEqual(0.95);
  expect(r.spiral.acc, 'spiral, with room').toBeGreaterThanOrEqual(0.9);
  expect(r.xor.loss).toBeLessThan(0.3);
  expect(r.xor.hist).toBeGreaterThan(10);
  await ntApi(page, n => n.set({ data: 'xor', hidden: 4, layers: 1, seed: 4, running: true, speed: 0 }));
  const s0 = (await ntApi(page, n => n.state())).steps;
  await page.click('#bp-nff');
  await expect(page.locator('#bp-nff')).toHaveText('Stop fast-forward');
  await expect.poll(async () => (await ntApi(page, n => n.state())).steps, { timeout: 20000 }).toBeGreaterThanOrEqual(s0 + 600);
  await expect.poll(async () => (await ntApi(page, n => n.state())).ff, { timeout: 20000 }).toBe(0);
  await expect(page.locator('#bp-nff')).toHaveText('Fast-forward');
  const st = await ntApi(page, n => n.state());
  expect(st.steps, 'Fast-forward runs a fixed batch').toBeLessThan(s0 + 620);
  expect(st.sample, 'and hands back to one example at a time').not.toBeNull();
  expect(st.running).toBe(true);
  // the animation is paced by the clock
  const a = await ntApi(page, n => Object.assign(n.set({ speed: 3 }), { t: performance.now() }));
  await expect.poll(async () => (await ntApi(page, n => n.state())).steps, { timeout: 20000 }).toBeGreaterThanOrEqual(a.steps + 2);
  const b = await ntApi(page, n => Object.assign(n.state(), { t: performance.now() }));
  expect(b.steps - a.steps, 'never more examples than the clock allows').toBeLessThanOrEqual(8 * (b.t - a.t) / 1000 / 3.9 + 1);
  const png = await page.locator('#backprop .fig').screenshot();
  expect(png.length, 'the network is not blank').toBeGreaterThan(6000);
});

test('network: tapping an edge pins its chain rule; tapping the plane adds points; controls and swap', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await ntApi(page, n => n.set({ data: 'xor', hidden: 4, layers: 1, seed: 2, running: false }));
  await page.locator('#bp-c').scrollIntoViewIfNeeded();
  await expect.poll(async () => (await ntApi(page, n => n.state())).edges).toBe(12);
  const q = await ntApi(page, n => n.edgeScreen(1, 2, 0, 0.3));
  await page.mouse.click(q[0], q[1]);
  await expect.poll(async () => (await ntApi(page, n => n.state())).pin).not.toBeNull();
  const st = await ntApi(page, n => n.state());
  expect([st.pin.l, st.pin.j, st.pin.i]).toEqual([1, 2, 0]);
  expect(st.pin.g).toBeCloseTo(st.pin.delta * st.pin.a, 14);
  await expect(page.locator('#bp-read')).toContainText('Pinned edge x₁ → h₃');
  await expect(page.locator('#bp-read')).toContainText('∂ℓ/∂w = δ · a');
  // tap empty space to unpin
  const box = await page.locator('#bp-c').boundingBox();
  await page.mouse.click(box.x + 8, box.y + box.height * 0.5);
  await expect.poll(async () => (await ntApi(page, n => n.state())).pin).toBeNull();
  // tap the plane to add points, in either class
  const n0 = st.n, p = await ntApi(page, n => n.planeScreen(0.2, -0.3));
  await page.locator('#bp-i').scrollIntoViewIfNeeded();
  const p2 = await ntApi(page, n => n.planeScreen(0.2, -0.3));
  await page.mouse.click(p2[0], p2[1]);
  await expect.poll(async () => (await ntApi(page, n => n.state())).n).toBe(n0 + 1);
  await page.click('#bp-ncls');
  await expect(page.locator('#bp-ncls')).toHaveText('Adding: blue');
  await page.locator('#bp-i').scrollIntoViewIfNeeded();
  const p3 = await ntApi(page, n => n.planeScreen(-0.6, 0.7));
  await page.mouse.click(p3[0], p3[1]);
  await expect.poll(async () => (await ntApi(page, n => n.state())).n).toBe(n0 + 2);
  const c = await ntApi(page, n => n.state());
  expect(c.classes).toEqual([33, 33]);
  expect(p).not.toBeNull();
  // swap: the plane fills the viewer and still takes taps
  await page.click('#backprop .swap');
  await expect(page.locator('#backprop .pane.full canvas')).toHaveId('bp-i');
  await page.locator('#bp-i').scrollIntoViewIfNeeded();
  const p4 = await ntApi(page, n => n.planeScreen(0.9, 0.9));
  await page.mouse.click(p4[0], p4[1]);
  await expect.poll(async () => (await ntApi(page, n => n.state())).n).toBe(n0 + 3);
  await page.click('#backprop .swap');
  await expect(page.locator('#backprop .pane.full canvas')).toHaveId('bp-c');
  // controls
  for (const [d, name] of [['blobs', 'Two blobs'], ['circle', 'Circle'], ['spiral', 'Spiral'], ['xor', 'XOR']]) {
    await page.click(`#bp-nd [data-d=${d}]`);
    expect((await ntApi(page, n => n.state())).data).toBe(d);
    await expect(page.locator('#bp-read')).toContainText(name);
  }
  await setRange(page, 'bp-nh', 8); await setRange(page, 'bp-nk', 2);
  expect((await ntApi(page, n => n.state())).sizes).toEqual([2, 8, 8, 1]);
  await setRange(page, 'bp-nlr', -1);
  expect((await ntApi(page, n => n.state())).lr).toBe(0.1);
  await setRange(page, 'bp-nspd', 2);
  await expect(page.locator('label[for=bp-nspd]')).toContainText('4×');
  const w0 = (await ntApi(page, n => n.state())).weights;
  await page.click('#bp-nshuf');
  expect((await ntApi(page, n => n.state())).weights).not.toEqual(w0);
  await expect(page.locator('#bp-npause')).toHaveText('Play');
  await page.click('#bp-npause');
  await expect(page.locator('#bp-npause')).toHaveText('Pause');
  await page.click('#bp-npause');
  await expect(page.locator('#bp-npause')).toHaveText('Play');
  const ph0 = (await ntApi(page, n => n.state())).phase;
  await page.click('#bp-nstep');
  expect((await ntApi(page, n => n.state())).phase).not.toBe(ph0);
  await page.click('#bp-npause');
  await expect(page.locator('#bp-npause')).toHaveText('Pause');
  // the other views still work and come back
  await page.click('#bp-mode [data-m=ter]');
  await expect(page.locator('#bp-flat')).toHaveText('Flatten to 2D');
  await page.click('#bp-mode [data-m=net]');
  await expect(page.locator('#bp-c-net')).toBeVisible();
});

test('network: no points, one class, extreme learning rates and junk input stay finite', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const r = await ntApi(page, n => {
    const out = {};
    n.set({ running: false }); n.clear();
    out.empty = n.state(); out.emptyTrain = n.train(100).steps; out.emptyAdv = n.advance(10).steps; out.emptyPhase = n.phase().steps;
    [[0.1, 0.2], [-0.5, 0.4], [0.9, -0.9]].forEach(([x, y]) => n.add(x, y, 1));
    out.one = n.train(300);
    n.set({ data: 'circle', lr: 10 }); out.hot = n.train(3000); out.hotAdv = n.advance(20);
    out.low = n.set({ lr: 1e-9 }).lr; out.high = n.set({ lr: 1e9 }).lr;
    const bad = [n.add(NaN, 1), n.add('x', 0), n.add(), n.pin(9, 9, 9), n.pin('a'), n.pin(0, 0, 0), n.advance(-1), n.advance('x'), n.advance(Infinity), n.predict(NaN, 0), n.predict('a', 1)];
    n.set('junk'); n.set(null); n.train('x'); n.train(-4);
    out.junk = n.set({ data: 'nope', hidden: 'x', layers: 99, lr: NaN, speed: Infinity, seed: 'q', cls: 'z' });
    out.small = n.set({ hidden: 0, layers: 0, speed: -99 });
    out.far = n.add(1e9, -1e9, 1); out.farSt = n.state();
    out.bad = bad; out.end = n.train(200);
    return out;
  });
  const finite = s => [...s.weights, ...(s.grad || [])].every(Number.isFinite);
  expect(r.empty.n).toBe(0);
  expect(r.empty.sample).toBeNull();
  expect([r.emptyTrain, r.emptyAdv, r.emptyPhase]).toEqual([r.empty.steps, r.empty.steps, r.empty.steps]);
  expect(r.one.acc, 'one class only').toBe(1);
  expect(finite(r.one)).toBe(true);
  expect(finite(r.hot) && finite(r.hotAdv), 'η = 10 stays finite').toBe(true);
  expect(Number.isFinite(r.hot.loss)).toBe(true);
  expect(r.low).toBe(0.001);
  expect(r.high).toBe(10);
  expect(r.bad).toEqual([false, false, false, false, false, false, false, false, false, null, null]);
  expect(r.junk.data).toBe('circle');
  expect(r.junk.layers, 'at most 5 hidden layers').toBe(5);
  expect(r.junk.hidden, 'and at most 24 hidden units in all').toBe(4);
  expect(r.junk.speed, 'a junk speed keeps the default 4x').toBe(2);
  expect(r.small.hidden).toBe(2);
  expect(r.small.layers).toBe(1);
  expect(r.small.speed).toBe(-2);
  expect(r.farSt.n).toBe(71);
  expect(finite(r.end)).toBe(true);
  await expect(page.locator('#bp-read')).toContainText('accuracy');
});

test('network: the Hidden layers slider takes 1 to 5 (taps and drags), units shrink to fit, deep backprop matches finite differences', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await ntApi(page, n => n.set({ data: 'xor', layers: 1, hidden: 4, seed: 1, running: false }));
  await expect(page.locator('#bp-nk')).toHaveAttribute('max', '5');
  // the slider answers to real taps along its track, not only at its far end
  const el = page.locator('#bp-nk');
  await el.scrollIntoViewIfNeeded();
  const bx = await el.boundingBox();
  for (const [f, want] of [[0.27, 2], [0.5, 3], [0.75, 4], [0.99, 5], [0.02, 1]]) {
    const x = bx.x + bx.width * f, y = bx.y + bx.height / 2;
    if (test.info().project.name === 'phone') await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
    await expect.poll(async () => (await ntApi(page, n => n.state())).layers, `a tap at ${Math.round(f * 100)}% of the track`).toBe(want);
  }
  for (const k of [1, 2, 3, 4, 5]) {
    await setRange(page, 'bp-nk', k);
    const st = await ntApi(page, n => n.state());
    expect(st.layers).toBe(k);
    expect(st.sizes.length, `${k} hidden layers`).toBe(k + 2);
    expect(st.sizes.slice(1, -1).reduce((a, b) => a + b, 0), 'at most 24 hidden units').toBeLessThanOrEqual(24);
    await expect(page.locator('label[for=bp-nk] b')).toHaveText(String(k));
    expect(+(await page.locator('#bp-nh').getAttribute('max'))).toBe(Math.min(8, Math.floor(24 / k)));
  }
  // at 5 layers the units slider ends at 4: asking for 8 gives 4
  await setRange(page, 'bp-nh', 8);
  expect((await ntApi(page, n => n.state())).sizes).toEqual([2, 4, 4, 4, 4, 4, 1]);
  await expect(page.locator('label[for=bp-nh]')).toContainText('at most 4');
  const g = await ntApi(page, n => {
    const out = [];
    for (const [h, k] of [[4, 5], [6, 4], [8, 3], [3, 5]]) {
      const st = n.set({ data: 'circle', layers: k, hidden: h, seed: 3, running: false }), ph = [];
      for (let i = 0; i < 3; i++) ph.push(n.phase().phase);
      const s = n.state();
      out.push({ h, k, sizes: st.sizes, err: n.gradCheck(), lr: st.lr, fwd: st.phases.fwd, ph, deltas: s.deltas, grad: s.grad });
    }
    return out;
  });
  for (const q of g) {
    expect(q.sizes).toEqual([2, ...Array(q.k).fill(q.h), 1]);
    expect(q.err, `${q.h}×${q.k}: backprop agrees with finite differences`).toBeLessThan(1e-6);
    expect(q.ph, 'forward, error, backward, update').toEqual(['err', 'bwd', 'upd']);
    expect(q.deltas.length, 'a δ for every layer').toBe(q.k + 1);
    for (const d of q.deltas) { expect(d.every(Number.isFinite)).toBe(true); expect(d.some(v => v !== 0), 'the blame reaches every layer').toBe(true); }
    expect(q.grad.every(Number.isFinite)).toBe(true);
    expect(q.lr, 'deeper nets get a gentler η').toBeLessThanOrEqual(q.k >= 4 ? 0.05 : 0.1);
    expect(q.fwd, 'the pulses take longer through a deeper net').toBeCloseTo(Math.min(2.4, 0.6 * (q.k + 1)), 9);
  }
  // the pin's chain rule for a deep hidden edge: δ = (Σ w δ)(1 − h²)
  const p = await ntApi(page, n => { n.set({ data: 'xor', layers: 5, hidden: 4, seed: 2, running: false }); n.phase(); n.phase(); return n.pin(2, 1, 3); });
  expect(p.g).toBeCloseTo(p.delta * p.a, 14);
  expect(p.delta).toBeCloseTo(p.back.sum * p.back.slope, 14);
  await expect(page.locator('#bp-read')).toContainText('came back through 4 layers');
  await expect(page.locator('#bp-read')).toContainText('Pinned edge h₄ of layer 1 → h₂ of layer 2');
});

test('network: deep nets learn XOR, the circle and the spiral at the η their depth picks', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const r = await ntApi(page, n => {
    const out = {};
    n.set({ data: 'xor', layers: 3, hidden: 4, seed: 1, running: false }); out.xor3 = n.train(3000);
    n.set({ data: 'xor', layers: 5, hidden: 4, seed: 2 }); out.xor5 = n.train(5000);
    n.set({ data: 'circle', layers: 5, hidden: 4, seed: 1 }); out.circle5 = n.train(6000);
    n.set({ data: 'spiral', layers: 3, hidden: 8, seed: 1, lr: 0.05 }); out.spiral3 = n.train(12000);
    return out;
  });
  expect(r.xor3.lr).toBe(0.1);
  expect(r.xor5.lr).toBe(0.05);
  expect(r.xor3.acc, 'XOR, 3 hidden layers').toBeGreaterThanOrEqual(0.95);
  expect(r.xor5.acc, 'XOR, 5 hidden layers').toBeGreaterThanOrEqual(0.95);
  expect(r.circle5.acc, 'circle, 5 hidden layers').toBeGreaterThanOrEqual(0.95);
  expect(r.spiral3.acc, 'spiral, 3 layers of 8').toBeGreaterThanOrEqual(0.9);
  for (const s of Object.values(r)) expect(s.weights.every(Number.isFinite)).toBe(true);
  // Fast-forward runs 600 examples per hidden layer
  await ntApi(page, n => n.set({ data: 'xor', layers: 3, hidden: 4, seed: 4, running: false }));
  await page.click('#bp-nff');
  await expect.poll(async () => (await ntApi(page, n => n.state())).ff, { timeout: 20000 }).toBe(0);
  expect((await ntApi(page, n => n.state())).steps).toBe(1800);
  // one example is "1 example seen"
  await ntApi(page, n => { n.set({ seed: 5 }); n.train(1); });
  await expect(page.locator('#bp-read')).toContainText('1 example seen');
  await expect(page.locator('#bp-read')).not.toContainText('1 examples');
});

test('network: the loss slice is an honest, finite slice whose marble rolls as the net trains, and it never covers the network', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await ntApi(page, n => n.set({ data: 'xor', layers: 3, hidden: 4, seed: 2, running: false }));
  const mt = page.locator('#bp-slp');
  await expect(mt).toBeVisible();
  await expect(mt).toHaveClass(/top/);
  await expect(page.locator('#bp-mtc')).toHaveAttribute('aria-label', /2D slice of the network's loss landscape/);
  const r = await ntApi(page, n => { const s0 = n.slice(true); n.train(400); const s1 = n.slice(true); n.train(1500); const s2 = n.slice(true); return { s0, s1, s2 }; });
  for (const s of [r.s0, r.s1, r.s2]) {
    expect(s.n).toBe(21);
    expect(s.L.length).toBe(441);
    expect(s.finite, 'every loss on the slice is finite').toBe(true);
    expect(s.marble.every(Number.isFinite)).toBe(true);
    expect(Math.abs(s.lossOnPlane - s.loss), 'the marble is the current weights, at their true loss').toBeLessThan(1e-9);
    expect(s.marble[0]).toBeGreaterThanOrEqual(s.a[0]);
    expect(s.marble[0]).toBeLessThanOrEqual(s.a[1]);
  }
  expect(r.s0.marble).toEqual([0, 0]);
  expect(r.s1.marble[0], 'the marble moves away from the start as the net trains').toBeGreaterThan(0.1);
  expect(r.s2.marble[0]).toBeGreaterThan(r.s1.marble[0]);
  expect(r.s2.loss, 'downhill').toBeLessThan(r.s1.loss);
  expect(r.s2.trail).toBeGreaterThan(5);
  // it never covers the network, the inset or the swap button, at any depth
  for (const [k, h] of [[1, 8], [3, 8], [5, 4]]) {
    const st = await ntApi(page, (n, a) => n.set({ layers: a[0], hidden: a[1], running: false }), [k, h]);
    await page.locator('#bp-c').scrollIntoViewIfNeeded();
    await expect(mt).toBeVisible();
    await page.waitForTimeout(150);
    const box = await mt.boundingBox(), fig = await page.locator('#bp-stage').boundingBox(), ins = await page.locator('#backprop .pane.mini').boundingBox(), sw = await page.locator('#backprop .swap').boundingBox();
    const hit = (b, x, y, m) => x > b.x - m && x < b.x + b.width + m && y > b.y - m && y < b.y + b.height + m;
    const over = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(box.x >= fig.x && box.y >= fig.y && box.x + box.width <= fig.x + fig.width + 0.5 && box.y + box.height <= fig.y + fig.height + 0.5, 'inside the viewer').toBe(true);
    expect(over(box, ins), 'clear of the inset').toBe(false);
    expect(over(box, sw), 'clear of the bottom swap button').toBe(false);
    const pts = await ntApi(page, n => { const S = n.state().sizes, out = []; for (let l = 1; l < S.length; l++) for (let j = 0; j < S[l]; j++) for (let i = 0; i < S[l - 1]; i++) out.push(n.edgeScreen(l, j, i, 0), n.edgeScreen(l, j, i, 1)); return out; });
    expect(pts.length).toBe(2 * st.params - 2 * st.sizes.slice(1).reduce((a, b) => a + b, 0));
    for (const q of pts) expect(hit(box, q[0], q[1], 12), `${k}×${h}: no node under the mini terrain`).toBe(false);
  }
});

test('network: three views in three places: each swap trades the main view with its inset, the slice stays live wherever it is, and Terrain keeps its own marbles', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const slots = () => ntApi(page, n => n.slots());
  const ids = () => page.$$eval('#bp-ngrps > .bp-grp', a => a.map(e => e.id));
  await ntApi(page, n => n.set({ data: 'xor', layers: 2, hidden: 4, seed: 3, running: false }));
  expect(await slots()).toEqual({ main: 'net', bottom: 'data', top: 'slice' });
  await expect(page.locator('#bp-stage .swap-t:visible')).toHaveCount(1);
  // top ⇄: the slice becomes the main view, the network the top inset
  await page.locator('#bp-stage .pane.top .swap-t').click();
  await expect.poll(slots).toEqual({ main: 'slice', bottom: 'data', top: 'net' });
  await expect.poll(ids).toEqual(['bp-g-sl', 'bp-g-tr', 'bp-g-net', 'bp-g-data']);
  await expect(page.locator('#bp-g-sl h3')).toContainText('main view');
  await expect(page.locator('#bp-g-net h3')).toContainText('top inset');
  await expect(page.locator('#bp-g-data h3')).toContainText('bottom inset');
  for (const p of await page.$$('#bp-stage > .pane')) {
    const st = await p.evaluate(e => [e.className, e.style.left, e.style.width]);
    if (!/top/.test(st[0])) expect(st.slice(1), 'only the top inset keeps a placed position').toEqual(['', '']);
  }
  // the big slice is the finer grid and stays in lockstep: training moves its marble and re-slices
  await expect.poll(async () => (await ntApi(page, n => n.slice())).n, { timeout: 10000 }).toBe(33);
  const k0 = await ntApi(page, n => n.slice());
  await ntApi(page, n => { n.train(600); return true; });
  await expect.poll(async () => (await ntApi(page, n => n.slice())).key, { timeout: 10000 }).not.toBe(k0.key);
  const k1 = await ntApi(page, n => n.slice());
  expect(k1.finite).toBe(true);
  expect(Math.hypot(k1.marble[0] - k0.marble[0], k1.marble[1] - k0.marble[1]), 'the marble moved with the weights').toBeGreaterThan(1e-3);
  // drag orbits it and Reset view restores it
  const cb = await page.locator('#bp-mtc').boundingBox(), v0 = await ntApi(page, n => n.sliceView());
  await page.mouse.move(cb.x + cb.width * .4, cb.y + cb.height * .5); await page.mouse.down(); await page.mouse.move(cb.x + cb.width * .4 + 90, cb.y + cb.height * .5 + 30, { steps: 6 }); await page.mouse.up();
  const v1 = await ntApi(page, n => n.sliceView());
  expect(v1.yaw).not.toBeCloseTo(v0.yaw, 3);
  await page.click('#bp-slreset');
  expect((await ntApi(page, n => n.sliceView())).yaw).toBeCloseTo(v0.yaw, 9);
  // bottom ⇄ then trades the slice with the data; top ⇄ brings the network back over the data
  await page.click('#bp-stage > .swap');
  await expect.poll(slots).toEqual({ main: 'data', bottom: 'slice', top: 'net' });
  await expect.poll(ids).toEqual(['bp-g-data', 'bp-g-tr', 'bp-g-net', 'bp-g-sl']);
  await expect.poll(async () => (await ntApi(page, n => n.slice())).n, { timeout: 10000 }).toBe(21);
  await page.locator('#bp-stage .pane.top .swap-t').click();
  await expect.poll(slots).toEqual({ main: 'net', bottom: 'slice', top: 'data' });
  // the data in the main view keeps clear of both insets
  await page.click('#bp-stage > .swap');
  await expect.poll(slots).toEqual({ main: 'slice', bottom: 'net', top: 'data' });
  await page.locator('#bp-stage .pane.top .swap-t').click();
  await expect.poll(slots).toEqual({ main: 'data', bottom: 'net', top: 'slice' });
  await page.waitForTimeout(300);
  const pl = await ntApi(page, n => [n.planeScreen(-1.45, 1.45), n.planeScreen(1.45, 1.45), n.planeScreen(1.45, -1.45), n.planeScreen(-1.45, -1.45)]);
  for (const sel of ['#bp-stage > .pane.top', '#bp-stage > .pane.mini']) {
    const r = await page.locator(sel).boundingBox();
    for (const q of pl) expect(q[0] > r.x && q[0] < r.x + r.width && q[1] > r.y && q[1] < r.y + r.height, `${sel} covers a corner of the data plane`).toBe(false);
  }
  // the slice belongs to the Network view: Terrain opens on its own marbles, the slice hidden, and coming back restores the layout
  await page.click('#bp-mode [data-m=ter]');
  const ts = await bpState(page);
  expect(ts.preset).toBe('pot');
  expect(ts.n).toBeGreaterThan(1);
  await expect(page.locator('#bp-pre button')).toHaveCount(5);
  await expect(page.locator('#bp-slp')).toBeHidden();
  await expect(page.locator('#bp-c-ter')).toBeVisible();
  await page.click('#bp-mode [data-m=net]');
  await expect.poll(slots).toEqual({ main: 'data', bottom: 'net', top: 'slice' });
  await expect(page.locator('#bp-slp')).toBeVisible();
  // 'mar' still works as an old name for the Terrain view
  expect(await page.evaluate(() => { const m = window.mathExplorer.backprop; m.mode('net'); m.mode('mar'); return m.state().mode; })).toBe('ter');
});

test('network: rapid slider changes, the deepest and widest nets, and extreme η never give NaN', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await ntApi(page, n => n.set({ data: 'spiral', running: true, speed: 6 }));
  await page.evaluate(() => {
    const fire = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); };
    for (let i = 0; i < 60; i++) { fire('bp-nk', 1 + (i * 7) % 5); fire('bp-nh', 2 + (i * 5) % 7); if (i % 3 === 0) fire('bp-nlr', -3 + (i % 9) / 2); }
  });
  await page.waitForTimeout(500);
  let st = await ntApi(page, n => n.state());
  expect(st.sizes.slice(1, -1).every(v => v === st.hidden)).toBe(true);
  expect(st.hidden).toBeLessThanOrEqual(st.maxHidden);
  expect(+(await page.locator('#bp-nk').inputValue())).toBe(st.layers);
  expect(+(await page.locator('#bp-nh').inputValue())).toBe(st.hidden);
  expect(st.weights.every(Number.isFinite)).toBe(true);
  const r = await ntApi(page, n => {
    const out = [];
    for (const [k, h] of [[5, 8], [4, 8], [3, 8]]) for (const lr of [10, 1e-3]) {
      n.set({ layers: k, hidden: h, lr, running: false }); const s = n.train(2000); n.advance(20); const sl = n.slice(true);
      out.push({ k, h, lr, sizes: s.sizes, ok: [...n.state().weights, s.loss, ...(n.state().grad || [])].every(Number.isFinite), slice: sl.finite && sl.marble.every(Number.isFinite) });
    }
    return out;
  });
  for (const q of r) {
    expect(q.sizes.slice(1, -1).reduce((a, b) => a + b, 0), `${q.k}×${q.h} fits 24 units`).toBeLessThanOrEqual(24);
    expect(q.ok, `${q.k} layers, η = ${q.lr}: finite`).toBe(true);
    expect(q.slice, 'the slice stays finite').toBe(true);
  }
  expect(r[0].sizes).toEqual([2, 4, 4, 4, 4, 4, 1]);
  expect(r[4].sizes).toEqual([2, 8, 8, 8, 1]);
  await ntApi(page, n => n.set({ running: true, speed: 8 }));
  await page.waitForTimeout(600);
  const txt = await page.locator('#bp-read').innerText();
  expect(txt).not.toMatch(/NaN|undefined|Infinity/);
  await expect(page.locator('label[for=bp-nlr] b')).not.toContainText('NaN');
  // the η slider grays out what is too hot for 5 layers
  await setRange(page, 'bp-nk', 5);
  expect(await page.locator('#bp-nlr').evaluate(e => e.style.getPropertyValue('--trk'))).toContain('#25282e');
  // the wheel over the Network view scrolls the page and leaves the Terrain zoom alone
  const z0 = (await page.evaluate(() => window.mathExplorer.backprop.state().view.zoom));
  const prevented = await page.evaluate(() => { const e = new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true }); document.getElementById('bp-c').dispatchEvent(e); return e.defaultPrevented; });
  expect(prevented, 'the page may scroll').toBe(false);
  expect((await page.evaluate(() => window.mathExplorer.backprop.state().view.zoom))).toBe(z0);
});

test('terrain: η label matches the readout after presets; a stale "flew off" note clears; Random is highlighted; disabled Potholes looks disabled; the flat map clears the inset', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await page.click('#bp-mode [data-m=ter]');
  for (const p of ['pot', 'ros', 'sad', 'nn']) {
    await page.click(`#bp-pre [data-p=${p}]`);
    const lab = (await page.locator('label[for=bp-lr] b').innerText()).trim();
    await expect(page.locator('#bp-read'), `${p}: the slider and the readout agree`).toContainText(`η = ${lab}`);
  }
  await page.evaluate(() => { const m = window.mathExplorer.backprop; m.set({ preset: 'pot', lr: 10, momentum: 0.9, running: false }); m.clear(); m.rain(30, 3); m.step(200); });
  await expect(page.locator('#bp-read')).toContainText('overshot');
  await setRange(page, 'bp-lr', -4.5);
  await expect(page.locator('#bp-read')).toContainText('η = 0');
  await expect(page.locator('#bp-read')).not.toContainText('overshot');
  await page.click('#bp-rand');
  await expect(page.locator('#bp-rand')).toHaveClass(/on/);
  await expect(page.locator('#bp-pre button.on')).toHaveCount(1);
  expect((await page.evaluate(() => window.mathExplorer.backprop.state().preset))).toBe('rnd');
  await page.click('#bp-pre [data-p=ros]');
  await expect(page.locator('#bp-np')).toBeDisabled();
  expect(+(await page.locator('#bp-np').evaluate(e => getComputedStyle(e).opacity))).toBeLessThan(0.6);
  await page.click('#bp-pre [data-p=pot]');
  expect(+(await page.locator('#bp-np').evaluate(e => getComputedStyle(e).opacity))).toBe(1);
  // flattened, no minimum hides under the loss inset
  await page.evaluate(() => window.mathExplorer.backprop.set({ preset: 'pot', flatten: 1 }));
  await page.locator('#bp-c').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const ins = await page.locator('#backprop .pane.mini').boundingBox();
  const mins = await page.evaluate(() => { const m = window.mathExplorer.backprop; return m.state().minima.map(q => ({ lab: q.lab, s: m.screen(q.w[0], q.w[1]) })); });
  for (const q of mins) expect(q.s[0] > ins.x - 6 && q.s[0] < ins.x + ins.width + 6 && q.s[1] > ins.y - 6 && q.s[1] < ins.y + ins.height + 6, `minimum ${q.lab} is not under the inset`).toBe(false);
});

test('network: the controls come in Network, Training, Loss slice and Data groups that follow the swaps', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const ids = () => page.$$eval('#bp-ngrps > .bp-grp', a => a.map(e => e.id));
  const heads = () => page.$$eval('#bp-ngrps > .bp-grp h3 .gn', a => a.map(e => e.textContent));
  expect(await ids(), 'the network fills the viewer, so its group comes first; then the top inset, then the bottom one').toEqual(['bp-g-net', 'bp-g-tr', 'bp-g-sl', 'bp-g-data']);
  expect(await heads()).toEqual(['Network', 'Training', 'Loss slice', 'Data']);
  await expect(page.locator('#bp-g-net h3')).toContainText('main view');
  await expect(page.locator('#bp-g-data h3')).toContainText('bottom inset');
  await expect(page.locator('#bp-g-sl h3')).toContainText('top inset');
  for (const [g, sel] of [['net', '#bp-nk'], ['net', '#bp-nh'], ['net', '#bp-nlr'], ['net', '#bp-nshuf'], ['tr', '#bp-nff'], ['tr', '#bp-npause'], ['tr', '#bp-nstep'], ['tr', '#bp-nspd'], ['data', '#bp-nd'], ['data', '#bp-ncls'], ['data', '#bp-nclr'], ['sl', '#bp-slreset']])
    await expect(page.locator(`#bp-g-${g} ${sel}`), `${sel} belongs to ${g}`).toHaveCount(1);
  await page.click('#backprop .swap');
  await expect.poll(ids, 'the data plane fills the viewer, so Data comes first').toEqual(['bp-g-data', 'bp-g-tr', 'bp-g-sl', 'bp-g-net']);
  expect(await heads()).toEqual(['Data', 'Training', 'Loss slice', 'Network']);
  await expect(page.locator('#bp-g-data h3')).toContainText('main view');
  await expect(page.locator('#bp-g-net h3')).toContainText('bottom inset');
  for (const id of ['bp-nk', 'bp-nh', 'bp-nd', 'bp-nff', 'bp-nspd', 'bp-ncls']) await expect(page.locator('#' + id), 'moved, not copied').toHaveCount(1);
  await page.click('#bp-nd [data-d=circle]');
  expect((await ntApi(page, n => n.state())).data).toBe('circle');
  await setRange(page, 'bp-nk', 3);
  expect((await ntApi(page, n => n.state())).layers).toBe(3);
  await page.click('#backprop .swap');
  await expect.poll(ids).toEqual(['bp-g-net', 'bp-g-tr', 'bp-g-sl', 'bp-g-data']);
  await expect(page.locator('#bp-g-net h3')).toContainText('main view');
});

/* ---------- backpropagation: the Untangle view ---------- */
const utApi = (page, f, arg) => page.evaluate(([src, a]) => (0, eval)(src)(window.mathExplorer.backprop.untangle, a), [f.toString(), arg]);

test('untangle: the movie starts at the identity and slides points in straight lines; backprop matches finite differences', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await page.click('#bp-mode [data-m=unt]');
  await expect(page.locator('#bp-c-unt')).toBeVisible();
  await expect(page.locator('#bp-c-ter')).toBeHidden();
  for (const width of [2, 3]) {
    const r = await utApi(page, (u, w) => {
      u.set({ data: 'spiral', width: w, seed: 2, training: false, movie: false }); u.train(300);
      const pts = [[0.3, -0.7], [-1.1, 0.4], [0, 0], [0.9, 0.9]], T = u.state().tauMax, out = { id: 0, mid: 0, T };
      for (const [x, y] of pts) {
        const a = u.map(x, y, 0), want = w === 3 ? [x, y, 0] : [x, y];
        out.id = Math.max(out.id, ...a.map((v, i) => Math.abs(v - want[i])));
        for (let s = 0; s < T; s++) { const p = u.map(x, y, s), q = u.map(x, y, s + 1), m = u.map(x, y, s + 0.5); out.mid = Math.max(out.mid, ...m.map((v, i) => Math.abs(v - (p[i] + q[i]) / 2))); }
      }
      out.len = u.map(0.1, 0.2).length; out.grad = u.gradCheck(); return out;
    }, width);
    expect(r.id, 'tau = 0 is the identity').toBe(0);
    expect(r.mid, 'each step is a straight-line slide').toBeLessThan(1e-12);
    expect(r.len).toBe(width);
    expect(r.grad, 'backprop agrees with finite differences').toBeLessThan(1e-5);
  }
});

test('untangle: XOR and spirals separate; rings stay stuck in the plane and come apart in 3D', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  const run = (data, width, n) => utApi(page, (u, a) => { u.set({ data: a[0], width: a[1], seed: 2, training: false, movie: false }); return u.train(a[2]); }, [data, width, n]);
  let s = await run('xor', 2, 2000);
  expect(s.width).toBe(2);
  expect(s.acc, 'XOR in the plane').toBeGreaterThanOrEqual(0.97);
  s = await run('spiral', 3, 4000);
  expect(s.acc, 'spirals with 3 neurons per layer').toBeGreaterThanOrEqual(0.97);
  s = await run('rings', 2, 3000);
  expect(s.acc, 'rings in the plane can never reach 100%').toBeLessThan(1);
  expect(s.dets.every(d => Math.abs(d) > 1e-3), 'and every layer is invertible').toBe(true);
  await expect(page.locator('#bp-read')).toContainText('Stuck below 100%');
  s = await run('rings', 3, 3000);
  expect(s.acc, 'lifted into 3D, the rings separate').toBe(1);
  await expect(page.locator('#bp-read')).toContainText('Separated');
  await expect(page.locator('#bp-lift')).toHaveText('Width 2 (plane)');
  const png = await page.locator('#backprop .fig').screenshot();
  expect(png.length, 'the 3D sheet is not blank').toBeGreaterThan(6000);
});

test('untangle: controls, the movie, drag-orbit in 3D, and junk input stay finite', async ({ page }) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'backprop');
  await page.click('#bp-mode [data-m=unt]');
  await expect(page.locator('#bp-icapf')).toContainText('accuracy');
  await page.click('#bp-data [data-d=rings]');
  expect((await utApi(page, u => u.state())).data).toBe('rings');
  await setRange(page, 'bp-tau', 0);
  await expect(page.locator('#bp-lplay')).toHaveText('Play the movie');
  expect((await utApi(page, u => u.state())).tau).toBe(0);
  await expect(page.locator('#bp-read')).toContainText('the input');
  await setRange(page, 'bp-tau', 0.5);
  expect((await utApi(page, u => u.state())).tau, 'halfway through 4 layers').toBeCloseTo(4, 9);
  await page.click('#bp-lplay');
  await expect(page.locator('#bp-lplay')).toHaveText('Pause the movie');
  expect((await utApi(page, u => u.state())).width, 'Untangle opens in 3D').toBe(3);
  await expect(page.locator('#bp-lift')).toHaveText('Width 2 (plane)');
  await page.click('#bp-lift');
  expect((await utApi(page, u => u.state())).width).toBe(2);
  await expect(page.locator('#bp-lift')).toHaveText('Width 3 (lift)');
  await expect(page.locator('#bp-icapf')).toContainText('accuracy');
  await page.click('#bp-lift');
  expect((await utApi(page, u => u.state())).width).toBe(3);
  const s0 = (await utApi(page, u => u.state())).steps;
  await expect.poll(async () => (await utApi(page, u => u.state())).steps, { timeout: 15000 }).toBeGreaterThan(s0);
  await page.locator('#bp-c').scrollIntoViewIfNeeded();
  const box = await page.locator('#bp-c').boundingBox(), y0 = (await utApi(page, u => u.state())).yaw;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.45, { steps: 2 });
  await page.mouse.up();
  expect((await utApi(page, u => u.state())).yaw).not.toBeCloseTo(y0, 3);
  await page.click('#bp-tpause');
  await expect(page.locator('#bp-tpause')).toHaveText('Resume training');
  await page.click('#bp-retrain');
  for (const [id, a, b] of [['bp-k', 6, 1], ['bp-ts', 5, 0], ['bp-tau', 1, 0], ['bp-k', 3, 3]]) { await setRange(page, id, a); await setRange(page, id, b); }
  const r = await utApi(page, u => {
    const bad = [u.map(NaN, 1), u.map('x', 0), u.map(0, 0, Infinity)];
    u.set('junk'); u.set(null); u.set({ data: 'nope', width: 7, layers: 99, tau: NaN, speed: -4, seed: 'x', zoom: 1e9 });
    const big = u.state(); u.set({ layers: 0 }); const one = u.state(); u.set({ layers: 6, width: 3 }); u.train('junk'); u.train(-1);
    return { bad, big, one, st: u.train(300) };
  });
  expect(r.bad).toEqual([null, null, null]);
  expect(r.big.layers).toBe(6);
  expect(r.big.width).toBe(3);
  expect(r.big.data).toBe('rings');
  expect(r.big.zoom).toBe(4);
  expect(r.one.layers).toBe(1);
  expect([r.st.loss, r.st.acc, ...r.st.dets].every(Number.isFinite)).toBe(true);
  await page.click('#bp-mode [data-m=ter]');
  await expect(page.locator('#bp-c-ter')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.mathExplorer.backprop.state().mode)).toBe('ter');
});

test('thumbnail URLs carry a fresh content stamp (run scripts/stamp-thumbs.py after changing a thumbnail)', async () => {
  const fs = require('fs'), path = require('path'), crypto = require('crypto');
  const site = path.join(__dirname, '..', 'site'), html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
  const refs = [...html.matchAll(/thumbs\/([a-z0-9_-]+\.jpg)(\?v=([0-9a-f]+))?/g)];
  expect(refs.length).toBeGreaterThanOrEqual(18);
  for (const [, name, , v] of refs) {
    const h = crypto.createHash('sha1').update(fs.readFileSync(path.join(site, 'thumbs', name))).digest('hex').slice(0, 10);
    expect(v, name + ' stamp').toBe(h);
  }
});

test('a deep link opens at the top with the header and tabs visible', async ({ page }) => {
  for (const tab of ['zeta', 'pendulum', 'stokes']) {
    await page.goto('/index.html#' + tab);
    await page.waitForLoadState('load');
    await expect.poll(() => page.evaluate(() => scrollY), { timeout: 4000 }).toBe(0);
    await expect(page.locator('header')).toBeInViewport();
  }
});

test('favicon: static icons resolve and the tab icon rotates through exhibit icons', async ({ page, request }) => {
  for (const f of ['/favicon.ico', '/favicon-32.png', '/apple-touch-icon.png', '/icons/zeta.png', '/icons/backprop.png']) expect((await request.get(f)).status(), f).toBe(200);
  await page.goto('/index.html');
  const h0 = await page.locator('#favicon').getAttribute('href');
  expect(h0).toMatch(/^icons\/[a-z]+\.png$/);
  await expect.poll(() => page.locator('#favicon').getAttribute('href'), { timeout: 12000 }).not.toBe(h0);
  expect(await page.locator('#favicon').getAttribute('href')).toMatch(/^icons\/[a-z]+\.png$/);
});

test('duality: three views (point/line was retired), no stray view button', async ({ page }) => {
  await go(page, 'duality');
  expect(await page.locator('#du-view button').evaluateAll(b => b.map(x => x.dataset.v))).toEqual(['vor', 'globe', 'tan']);
  await expect(page.locator('#duality .plq')).not.toContainText('Pascal');
});

/* ---------- site-wide hardening: viewer sizes, share image, accessibility, routing ---------- */
const mainFig = tab => `#${tab} .figs>.fig:not(.strip)`;

test('viewer sizes: one rule; at 1400 x 900 every main viewer is the same height (within 10%) and fits the window', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'desktop layout');
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/index.html');
  const rows = [];
  for (const tab of TABS) {
    await page.evaluate(t => { location.hash = t }, tab);
    await expect(page.locator('#' + tab)).toHaveClass(/on/);
    await expect.poll(async () => (await page.locator(mainFig(tab)).boundingBox() || { height: 0 }).height, { timeout: 10_000 }).toBeGreaterThan(200);
    const r = await page.evaluate(t => { const f = document.querySelector(`#${t} .figs>.fig:not(.strip)`), col = f.parentElement.getBoundingClientRect(), b = f.getBoundingClientRect(), cv = [...f.querySelectorAll('canvas')].map(c => c.getBoundingClientRect()).sort((p, q) => q.height - p.height)[0];
      return { t, w: b.width, h: b.height, col: col.width, bottom: b.bottom, cvh: cv.height, sw: document.documentElement.scrollWidth }; }, tab);
    rows.push(r);
  }
  const hs = rows.map(r => r.h).sort((a, b) => a - b), med = hs[Math.floor(hs.length / 2)];
  for (const r of rows) {
    expect(Math.abs(r.h - med) / med, `${r.t} height ${r.h} vs median ${med}`).toBeLessThan(0.1);
    expect(Math.abs(r.w - r.col), `${r.t} fills its column`).toBeLessThan(2);
    expect(r.bottom, `${r.t} fits in the window`).toBeLessThanOrEqual(900);
    expect(r.cvh, `${r.t} canvas follows its viewer`).toBeGreaterThan(200);
    expect(r.sw, `${r.t} no sideways overflow`).toBeLessThanOrEqual(1400);
  }
});

test('viewer sizes: on a phone every main viewer spans the column with no sideways overflow', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'phone layout');
  test.setTimeout(120_000);
  await page.goto('/index.html');
  const vw = page.viewportSize().width;
  for (const tab of TABS) {
    await page.evaluate(t => { location.hash = t }, tab);
    await expect(page.locator('#' + tab)).toHaveClass(/on/);
    const r = await page.evaluate(t => { const f = document.querySelector(`#${t} .figs>.fig:not(.strip)`), b = f.getBoundingClientRect(); return { w: b.width, h: b.height, col: f.parentElement.getBoundingClientRect().width, sw: document.documentElement.scrollWidth }; }, tab);
    expect(Math.abs(r.w - r.col), tab).toBeLessThan(2);
    expect(r.h / r.w, tab).toBeGreaterThan(0.9);
    expect(r.sw, tab).toBeLessThanOrEqual(vw);
  }
});

test('share image: og.jpg is 1200 x 630 and its meta stamp matches the file', async ({ page }) => {
  await page.goto('/index.html');
  const r = await page.request.get('/og.jpg');
  expect(r.ok()).toBe(true);
  const b = await r.body();
  let i = 2, size = null;
  while (i < b.length) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1], len = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { size = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; break; } i += 2 + len; }
  expect(size).toEqual([1200, 630]);
  const h = require('crypto').createHash('sha1').update(b).digest('hex').slice(0, 10);
  for (const sel of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) await expect(page.locator(sel)).toHaveAttribute('content', new RegExp(`og\\.jpg\\?v=${h}$`));
  await expect(page.locator('#home .lede')).toContainText('Eighteen playgrounds');
  await expect(page.locator('.tile')).toHaveCount(18);
});

test('accessibility: labeled nav with aria-current, aria-pressed toggles, named viewers, polite readouts', async ({ page }) => {
  await go(page, 'times');
  await expect(page.locator('header nav')).toHaveAttribute('aria-label', /\S/);
  await expect(page.locator('#tab-times')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('header nav a[aria-current]')).toHaveCount(1);
  await expect(page.locator('#tdisc [data-d="0"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#tdisc [data-d="1"]');
  await expect(page.locator('#tdisc [data-d="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tdisc [data-d="0"]')).toHaveAttribute('aria-pressed', 'false');
  const bad = await page.evaluate(() => ({
    seg: [...document.querySelectorAll('.seg button')].filter(b => b.getAttribute('aria-pressed') !== String(b.classList.contains('on'))).map(b => b.textContent),
    cv: [...document.querySelectorAll('main canvas')].filter(c => c.getAttribute('aria-hidden') !== 'true' && !(c.getAttribute('role') === 'img' && /\S/.test(c.getAttribute('aria-label') || ''))).map(c => c.id || c.parentElement.id),
    read: [...document.querySelectorAll('.read')].filter(r => r.getAttribute('aria-live') !== 'polite').map(r => r.id) }));
  expect(bad).toEqual({ seg: [], cv: [], read: [] });
  await page.click('#tab-life');
  await expect(page.locator('#tab-life')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#tab-times')).not.toHaveAttribute('aria-current', /./);
});

test('routing: a miscased hash opens its tab, an unknown hash is dropped, and Back restores the landing scroll', async ({ page }) => {
  await page.goto('/index.html#Times');
  await expect(page.locator('#times')).toHaveClass(/on/);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#times');
  await page.goto('/index.html#no-such-tab');
  await expect(page.locator('#home')).toHaveClass(/on/);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('');
  await page.goto('/index.html');
  await page.evaluate(() => scrollTo(0, 600));
  await expect.poll(() => page.evaluate(() => Math.round(scrollY)), { timeout: 5000 }).toBe(600);
  await page.waitForTimeout(150);
  await page.evaluate(() => { location.hash = 'collatz' });
  await expect(page.locator('#collatz')).toHaveClass(/on/);
  await expect.poll(() => page.evaluate(() => scrollY), { timeout: 5000 }).toBe(0);
  await page.goBack();
  await expect(page.locator('#home')).toHaveClass(/on/);
  await expect.poll(() => page.evaluate(() => Math.round(scrollY)), { timeout: 5000 }).toBe(600);
  await page.goForward();
  await expect(page.locator('#collatz')).toHaveClass(/on/);
  await expect.poll(() => page.evaluate(() => scrollY), { timeout: 5000 }).toBe(0);
});

test('times tables: the cusp claim is made only when m is small compared with N', async ({ page }) => {
  await go(page, 'times');
  const claim = (m, N) => page.evaluate(([m, N]) => window.mathExplorer.times.claim(m, N), [m, N]);
  expect(await claim(2, 200)).toContain('cardioid');
  expect(await claim(3, 200)).toContain('nephroid');
  expect(await claim(10, 200)).toContain('epicycloid with 9 cusps');
  for (const [m, N] of [[99, 200], [100, 200], [51, 200], [40.5, 200], [198, 200], [199, 200], [0, 200], [1, 200], [0.5, 200], [2, 10], [60, 61]])
    expect(await claim(m, N), `m = ${m}, N = ${N}`).not.toMatch(/outline (an epicycloid|a cardioid|a nephroid)/);
  expect(await claim(1, 200)).toContain('no chords');
  expect(await claim(0, 200)).toContain('fan');
  expect(await claim(99, 200)).toContain('moiré');
  expect(await claim(12, 10)).toContain('same picture as m = 2');
  await page.click('#t99');
  await expect(page.locator('#tread')).toContainText('moiré');
  await expect(page.locator('#tread')).not.toContainText('epicycloid with 98');
  await page.click('#t2');
  await expect(page.locator('#tread')).toContainText('cardioid');
});

test('collatz: the chart counts 27 to 1 in 111 steps, like the plaque, and step-limit messages are honest', async ({ page }) => {
  await go(page, 'collatz');
  await expect(page.locator('#collatz .plq')).toContainText('111 steps');
  await expect.poll(() => page.evaluate(() => window.mathExplorer.collatz.title()), { timeout: 15_000 }).toContain('27: reaches 1 after 111 steps');
  expect(await page.evaluate(() => window.mathExplorer.collatz.orbit(27))).toEqual({ steps: 111, cycle: [1, 4, 2], esc: null, peak: 9232 });
  expect((await page.evaluate(() => window.mathExplorer.collatz.orbit(1))).steps).toBe(0);
  await expect(page.locator('#collatz .plq')).toContainText('2⁷¹');
  await expect(page.locator('#collatz .ctl h2')).toHaveText('Collatz family');
  await expect(page.locator('#collatz .plq h2')).toHaveText('Collatz family');
  await expect(page.locator('#z-ae').locator('xpath=..')).toContainText('Turn angle on division step');
  await page.getByRole('button', { name: '5n+1', exact: true }).click();
  await setRange(page, 'z-mx', 100);
  await page.fill('#zn', '7');
  await expect.poll(() => page.evaluate(() => window.mathExplorer.collatz.title()), { timeout: 15_000 }).toMatch(/^7: (passes 10¹⁵ at step \d+|no repeat within the step limit of 100 steps)/);
  expect(await page.evaluate(() => window.mathExplorer.collatz.title())).not.toContain('still climbing');
});

const zState = page => page.evaluate(() => window.mathExplorer.collatz.state());
const zTreeDone = page => expect.poll(async () => { const s = await zState(page); return s.maxLen > 0 && s.depth === s.maxLen && !s.growing; }, { timeout: 20_000 }).toBe(true);
test('collatz: the tree zooms about the cursor, pans by dragging, and Reset view or a double-click restores it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the tree is drawn at once
  await go(page, 'collatz');
  await zTreeDone(page);
  // like the other zoomable viewers: the main viewer owns its gestures, the chart strip under it scrolls the page
  expect(await page.evaluate(() => [...document.querySelectorAll('#collatz .figs>.fig')].map(f => getComputedStyle(f).touchAction))).toEqual(['none', 'auto']);
  expect((await zState(page)).view).toEqual({ k: 1, px: 0, py: 0 });
  const box = await page.locator('#zo').boundingBox(), X = box.width * 0.6, Y = box.height * 0.55;
  await page.mouse.move(box.x + X, box.y + Y);
  await page.mouse.wheel(0, -1200); // phones scale wheel deltas down by the pixel ratio
  await expect.poll(async () => (await zState(page)).view.k, { timeout: 10_000 }).toBeGreaterThan(1.4);
  const v1 = (await zState(page)).view;
  // the point under the cursor stays put: (X − p) / k is the same before and after (the mouse lands on whole pixels)
  expect(Math.abs((X - v1.px) / v1.k - X)).toBeLessThan(1);
  expect(Math.abs((Y - v1.py) / v1.k - Y)).toBeLessThan(1);
  const f1 = (await zState(page)).fit;
  await page.mouse.down();
  await page.mouse.move(box.x + X + 60, box.y + Y + 30, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await zState(page)).view.px - (v1.px + 60)), { timeout: 10_000 }).toBeLessThan(1);
  const v2 = (await zState(page)).view;
  expect(Math.abs(v2.py - (v1.py + 30))).toBeLessThan(1);
  expect(v2.k).toBe(v1.k);
  expect(Math.abs((await zState(page)).fit.tx - (v2.px - v1.px) - f1.tx)).toBeLessThan(1e-6);
  await page.click('#zreset');
  await expect.poll(async () => (await zState(page)).view).toEqual({ k: 1, px: 0, py: 0 });
  // clicking the button may have scrolled the page: find the viewer again
  await page.locator('#zo').scrollIntoViewIfNeeded();
  const b2 = await page.locator('#zo').boundingBox();
  await page.mouse.move(b2.x + X, b2.y + Y);
  await page.mouse.wheel(0, -1200); // phones scale wheel deltas down by the pixel ratio
  await expect.poll(async () => (await zState(page)).view.k, { timeout: 10_000 }).toBeGreaterThan(1.4);
  await page.mouse.dblclick(b2.x + X, b2.y + Y);
  await expect.poll(async () => (await zState(page)).view).toEqual({ k: 1, px: 0, py: 0 });
});

test('collatz: pinch zooms the tree and a double-tap resets it (touch)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'touch gesture');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'collatz');
  await zTreeDone(page);
  const box = await page.locator('#zo').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] });
  await touch('touchStart', 30);
  for (let d = 40; d <= 120; d += 10) await touch('touchMove', d);
  await touch('touchEnd', 0);
  await expect.poll(async () => (await zState(page)).view.k, { timeout: 10_000 }).toBeGreaterThan(2);
  // a slow runner can stretch two taps past the double-tap window, so allow another try
  await expect(async () => {
    await page.touchscreen.tap(cx, cy);
    await page.waitForTimeout(60);
    await page.touchscreen.tap(cx, cy);
    await expect.poll(async () => (await zState(page)).view, { timeout: 2000 }).toEqual({ k: 1, px: 0, py: 0 });
  }).toPass({ timeout: 30_000 });
});

test('collatz: Regrow replays the growth in place, keeping the zoom and pan', async ({ page }) => {
  await go(page, 'collatz');
  await zTreeDone(page);
  const box = await page.locator('#zo').boundingBox();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.8);
  await page.mouse.wheel(0, -1200); // phones scale wheel deltas down by the pixel ratio
  await expect.poll(async () => (await zState(page)).view.k, { timeout: 10_000 }).toBeGreaterThan(1.4);
  const v0 = (await zState(page)).view, f0 = (await zState(page)).fit;
  await page.click('#zgrow');
  let sawGrowing = false;
  for (let i = 0; i < 2000; i++) {
    const s = await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(window.mathExplorer.collatz.state()))));
    expect(s.view, 'Regrow keeps the view').toEqual(v0);
    expect(s.fit).toEqual(f0);
    if (s.growing && s.depth < s.maxLen) sawGrowing = true;
    if (!s.growing && s.depth === s.maxLen) break;
  }
  expect(sawGrowing, 'the growth animated').toBe(true);
  expect(await zState(page)).toMatchObject({ growing: false, view: v0 });
});

test('collatz: picking a number tumbles its orbit step by step and ends on the chart summary', async ({ page }) => {
  await go(page, 'collatz');
  await expect.poll(() => page.evaluate(() => window.mathExplorer.collatz.title()), { timeout: 15_000 }).toContain('27: reaches 1 after 111 steps');
  let s = await zState(page);
  expect(s.tumble).toMatchObject({ n: 27, done: true, playing: false, step: 111, button: 'Play' });
  await page.click('#zpicks [data-n="27"]');
  await expect(page.locator('#ztb')).toHaveText('Pause');
  await expect.poll(async () => (await zState(page)).tumble.step, { timeout: 20_000 }).toBeGreaterThan(5);
  s = await zState(page);
  expect(s.tumble.text).toMatch(/^27 under 3n \+ 1 · step \d+: [\d,]+$/);
  expect(s.tumble.done).toBe(false);
  // pause holds the step; Play resumes
  await page.click('#ztb');
  await expect(page.locator('#ztb')).toHaveText('Play');
  const held = (await zState(page)).tumble.step;
  await frames(page);
  expect((await zState(page)).tumble.step).toBe(held);
  await page.click('#ztb');
  await setRange(page, 'z-tr', 60);
  await expect.poll(async () => (await zState(page)).tumble.done, { timeout: 30_000 }).toBe(true);
  s = await zState(page);
  expect(s.tumble).toMatchObject({ n: 27, step: 111, steps: 111, value: 1, playing: false, button: 'Replay' });
  expect(await page.evaluate(() => window.mathExplorer.collatz.title())).toBe('27: reaches 1 after 111 steps, peak 9,232, then loops in the cycle {1, 4, 2}');
  // a new number from the field or the slider starts its own tumble
  await page.fill('#zn', '97');
  await expect.poll(async () => (await zState(page)).tumble.n).toBe(97);
  expect((await zState(page)).tumble.playing).toBe(true);
  await expect(page.locator('#z-n0')).toHaveValue('97');
  await setRange(page, 'z-n0', 871);
  await expect(page.locator('#zn')).toHaveValue('871');
  await expect.poll(async () => (await zState(page)).tumble.done, { timeout: 30_000 }).toBe(true);
  expect(await page.evaluate(() => window.mathExplorer.collatz.title())).toMatch(/^871: reaches 1 after 178 steps/);
  // it pauses while the tab is hidden
  await page.click('#zpicks [data-n="871"]');
  await setRange(page, 'z-tr', 2);
  await page.evaluate(() => { location.hash = 'times' });
  await expect(page.locator('#times')).toHaveClass(/on/);
  const off = (await zState(page)).tumble.step;
  await frames(page, 60);
  expect((await zState(page)).tumble.step).toBe(off);
  await page.evaluate(() => { location.hash = 'collatz' });
  await expect.poll(async () => (await zState(page)).tumble.step, { timeout: 20_000 }).toBeGreaterThan(off);
});

test('collatz: the tumble follows q·n + c: under 5n + 1, 7 climbs past 10¹⁵ and 13 is already in a cycle', async ({ page }) => {
  await go(page, 'collatz');
  await expect.poll(() => page.evaluate(() => window.mathExplorer.collatz.title()), { timeout: 15_000 }).toContain('27: reaches 1');
  await page.getByRole('button', { name: '5n+1', exact: true }).click();
  await expect.poll(async () => (await zState(page)).rule).toBe('5n + 1');
  expect(await page.evaluate(() => window.mathExplorer.collatz.orbit(7))).toMatchObject({ steps: null, cycle: null, esc: 'big' });
  expect(await page.evaluate(() => window.mathExplorer.collatz.orbit(13))).toEqual({ steps: 0, cycle: [13, 66, 33, 166, 83, 416, 208, 104, 52, 26], esc: null, peak: 416 });
  await setRange(page, 'z-tr', 60);
  await page.fill('#zn', '7');
  await expect.poll(async () => (await zState(page)).tumble.text, { timeout: 20_000 }).toMatch(/^7 under 5n \+ 1 · step \d+/);
  await expect.poll(async () => (await zState(page)).tumble.done, { timeout: 30_000 }).toBe(true);
  const s = await zState(page);
  expect(s.tumble.steps).toBe(303);
  expect(s.tumble.value).toBeGreaterThan(1e14);
  expect(await page.evaluate(() => window.mathExplorer.collatz.title())).toBe('7: passes 10¹⁵ at step 304, where the trace stops');
  await setRange(page, 'z-tr', 1);
  await page.fill('#zn', '13');
  await expect.poll(async () => (await zState(page)).tumble.text, { timeout: 20_000 }).toContain('in the cycle {13, 66, 33, 166, …}');
  await setRange(page, 'z-tr', 60);
  await expect.poll(async () => (await zState(page)).tumble.done, { timeout: 30_000 }).toBe(true);
  expect(await page.evaluate(() => window.mathExplorer.collatz.title())).toBe('13: reaches 13 after 0 steps, peak 416, then loops in the cycle {13, 66, 33, 166, …}');
});

test('collatz: the tumble is user-started, so it plays under reduced motion too', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'collatz');
  await expect.poll(() => page.evaluate(() => window.mathExplorer.collatz.title()), { timeout: 15_000 }).toContain('27: reaches 1');
  await frames(page);
  expect((await zState(page)).tumble).toMatchObject({ playing: false, done: true });
  await page.click('#zpicks [data-n="97"]');
  await expect.poll(async () => (await zState(page)).tumble.step, { timeout: 20_000 }).toBeGreaterThan(3);
  await expect.poll(async () => (await zState(page)).tumble.done, { timeout: 30_000 }).toBe(true);
  expect(await page.evaluate(() => window.mathExplorer.collatz.title())).toMatch(/^97: reaches 1 after 118 steps/);
});

test('game of life: the Gosper gun, stamped on hard edges, survives 600 generations', async ({ page }) => {
  await go(page, 'life');
  await page.click('#gol-play');
  await expect(page.locator('#gol-play')).toHaveText('Run');
  await page.click('#gol-clear');
  await page.click('#gol-wrap [data-w="0"]');
  await expect(page.locator('#gol-read')).toContainText('hard edges');
  await page.locator('#gol-pats button', { hasText: 'Gosper gun' }).click();
  const r = await page.evaluate(() => {
    const L = window.mathExplorer.life, b = L.box(), reg = () => L.region(b[0] - 1, b[1] - 1, b[2] - b[0] + 3, b[3] - b[1] + 3);
    const s0 = L.state(); L.step(570); const a = reg(); L.step(30); const c = reg();
    return { wrap: s0.wrap, pop0: s0.pop, gen: L.state().gen, same: a === c, cells: (c.match(/O/g) || []).length };
  });
  expect(r.wrap).toBe(false);
  expect(r.pop0).toBe(36);
  expect(r.gen).toBe(600);
  expect(r.same, 'the gun repeats every 30 generations at generation 600').toBe(true);
  expect(r.cells).toBeGreaterThanOrEqual(36);
});

test('game of life: mega demo messages: Lisp loads as Lisp, Run updates the status, a pattern says what it unloaded', async ({ page }) => {
  test.setTimeout(120_000);
  await go(page, 'life');
  await page.click('#gol-mega-lisp');
  await expect(page.locator('#gol-read')).not.toContainText('Loading Life in Life', { timeout: 30_000 });
  await expect(page.locator('#gol-read')).toContainText('Lisp in Life', { timeout: 30_000 });
  await page.click('#gol-mega-life');
  await expect(page.locator('#gol-read')).toContainText('Press Run', { timeout: 30_000 });
  await page.click('#gol-play');
  await expect(page.locator('#gol-read')).toContainText(/running|Computing/, { timeout: 15_000 });
  await expect(page.locator('#gol-read')).not.toContainText('Press Run');
  await expect(page.locator('#gol-read')).not.toContainText('generation 0 ', { timeout: 60_000 });
  await page.click('#gol-play');
  await page.getByRole('button', { name: 'Glider', exact: true }).click();
  await expect(page.locator('#gol-eng [data-e=grid]')).toHaveClass(/on/);
  await expect(page.locator('#gol-read')).toContainText('was unloaded');
});

/* ---------- hardening: quaternions, spin, hodge, p-adic, zeta, mandelbrot ---------- */
test('quaternions: Spin has a Stop, stops when the tab is left, and θ stays put across modes', async ({ page }) => {
  await go(page, 'quaternions');
  const qs = () => page.evaluate(() => window.mathExplorer.quaternions.state());
  await page.click('#qspin');
  await expect(page.locator('#qspin')).toHaveText('Stop');
  await expect.poll(async () => (await qs()).theta, { timeout: 15_000 }).toBeGreaterThan(5);
  await page.click('#qspin');
  await expect(page.locator('#qspin')).toHaveText('Spin 0° → 720°');
  expect((await qs()).spinning).toBe(false);
  await page.click('#qspin');
  await expect.poll(async () => (await qs()).spinning).toBe(true);
  await page.evaluate(() => { location.hash = 'zeta'; });
  await expect(page.locator('#zeta')).toHaveClass(/on/);
  await expect.poll(async () => (await qs()).spinning, { timeout: 10_000 }).toBe(false);
  await page.evaluate(() => { location.hash = 'quaternions'; });
  await expect(page.locator('#qspin')).toHaveText('Spin 0° → 720°');
  /* q → −q takes θ = 90° to 450°; Components and back must not turn that into 270° */
  await setRange(page, 'q-th', 90);
  await page.click('#qneg');
  await expect.poll(async () => Math.round((await qs()).theta)).toBe(450);
  await page.click('#qmode [data-m=raw]');
  await expect.poll(async () => Math.round((await qs()).theta)).toBe(450);
  await page.click('#qmode [data-m=axis]');
  await expect(page.locator('#q-th')).toHaveValue('450');
  await page.click('#qscene [data-s=multiply]');
  await expect(page.locator('#qread')).toContainText('moves every point p by θ/2');
  await page.click('#qact [data-a=conj]');
  await expect(page.locator('#qread')).toContainText('keeps 1 and −1 fixed');
  await page.click('#qmode [data-m=raw]');
  for (let i = 0; i < 4; i++) await setRange(page, 'q-r' + i, 0);
  await expect(page.locator('#qread')).toContainText('0 has no direction');
  await expect(page.locator('#qread')).not.toContainText('normalized');
  await expect(page.locator('#qhelp')).not.toContainText(/\b(Left|Right):/);
});

test('spin: readouts and plaque read correctly; reduced motion waits for Play but a pressed view still runs', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'spin');
  expect((await sbState(page)).running).toBe(false);
  await expect(page.locator('#sb-pause')).toHaveText('Play');
  await page.evaluate(() => window.mathExplorer.spin.pause());
  const { rank } = await sbState(page);
  const across = rank.indexOf(2);
  await page.click(`#sb-axis [data-a="2"]`);
  await expect(page.locator('#sb-read')).toContainText('spinning about the axis across both');
  await expect(page.locator('#sb-read')).not.toContainText('the across both');
  expect(across).toBeGreaterThanOrEqual(0);
  await page.click('#sb-view [data-v=top]');
  await expect.poll(async () => (await sbState(page)).running).toBe(true);
  await setRange(page, 'sb-g', 0);
  await expect(page.locator('#sb-read')).toContainText('No gravity');
  await expect(page.locator('#sb-read')).not.toContainText('pattern: loops');
  await expect(page.locator('#sb-read')).toContainText('around a cone');
  const txt = await page.locator('#spin').innerText();
  expect(txt).toContain('the same product comes out negative');
  expect(txt).not.toMatch(/\bround\b/);
});

test('hodge: Im τ is clamped at 0.25 and the readout says so; the readout names the nearest drawn CM point', async ({ page }) => {
  await go(page, 'hodge');
  const st = await page.evaluate(() => { const h = window.mathExplorer.hodge; h.set(0.3, 0.02); return h.state(); });
  expect(st.y).toBeCloseTo(0.25, 9);
  await expect(page.locator('#hg-read')).toContainText('Im τ stops at 0.25');
  await page.evaluate(() => window.mathExplorer.hodge.set(0.31, 1.27));
  await expect(page.locator('#hg-read')).toContainText('nearest drawn CM point');
  await page.click('#hg-jump [data-j="i"]');
  await expect(page.locator('#hg-read')).toContainText('τ is a CM point');
});

test('p-adic: zoomed-in labels show the digits that tell the balls apart; depth, messages and wording', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'padic');
  const ps = () => page.evaluate(() => window.mathExplorer.padic.state());
  for (let i = 0; i < 10 && (await ps()).L0 < 16; i++) {
    const before = (await ps()).L0;
    await page.click('#pz-x');
    await expect.poll(async () => { const s = await ps(); return !s.gliding && s.L0 > before; }, { timeout: 15_000 }).toBe(true);
  }
  await expect.poll(async () => (await ps()).labels.length, { timeout: 10_000 }).toBeGreaterThan(2);
  const s = await ps();
  expect(s.L0).toBeGreaterThanOrEqual(16);
  expect(s.labels.some(l => l.startsWith('…')), 'deep labels are base-p digit strings').toBe(true);
  expect(new Set(s.labels).size, 'no two balls share a label: ' + s.labels.join(' ')).toBe(s.labels.length);
  /* a big prime caps the tree depth; going back restores it */
  await setRange(page, 'p-p', 5);
  await expect.poll(async () => (await ps()).k).toBe(3);
  await setRange(page, 'p-p', 1);
  await expect.poll(async () => (await ps()).k).toBe(5);
  /* x outside Z_p: glide says why instead of silently resetting */
  await page.fill('#px', '1/3');
  await page.click('#pz-x');
  await expect(page.locator('#pread')).toContainText('not a 3-adic integer');
  await page.fill('#px', '1'); await page.fill('#py', '2');
  await expect(page.locator('#pread')).toContainText('last digits already differ');
  await expect(page.locator('#pread')).not.toContainText('last 0 digits');
  await expect(page.locator('#padic .plq')).not.toContainText('cubes inside cubes');
});

test('zeta: the default frame shows the pole at 1, the trivial zero −2 and the first zero, clear of the inset; off-line taps update the t slider', async ({ page }) => {
  await go(page, 'zeta');
  for (const [re, im] of [[1, 0], [-2, 0], [0.5, 14.134725]]) {
    const v = await page.evaluate(([a, b]) => window.mathExplorer.zetaView(a, b), [re, im]);
    expect(v.onView, `${re} + ${im}i is on the viewer`).toBe(true);
    expect(v.underInset, `${re} + ${im}i is not under the inset`).toBe(false);
  }
  const p = await page.evaluate(() => window.mathExplorer.zetaView(-4, 9));
  const box = await page.locator('#zov').boundingBox();
  await page.mouse.click(box.x + p.x, box.y + p.y);
  await expect(page.locator('label[for=z-t] b')).toHaveText('s is off the line');
  await expect(page.locator('#z-t')).toHaveValue(/^9(\.|$)/);
  await page.click('#z-reset');
  const v = await page.evaluate(() => window.mathExplorer.zetaView(1, 0));
  expect(v.onView && !v.underInset).toBe(true);
});

test('mandelbrot: dragging a picker stops only its own drift, Reset restores the defaults, captions and zoom read right', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'mandelbrot');
  const ms = () => page.evaluate(() => window.mathExplorer.mandelbrot.state());
  await setRange(page, 'm-it', 50); // software GL redraws every frame while drifting: keep it light
  await page.click('#mmode [data-m="0"]');
  await page.click('#mdrift-z');
  await page.click('#mdrift-n');
  await expect.poll(async () => (await ms()).drift).toEqual(['z', 'n']);
  const pk = page.locator('#pk-n canvas');
  await pk.scrollIntoViewIfNeeded();
  const b = await pk.boundingBox();
  await page.mouse.click(b.x + b.width * 0.8, b.y + b.height * 0.3);
  await expect(page.locator('#mdrift-n')).toHaveText('Drift n');
  await expect(page.locator('#mdrift-z')).toHaveText('Stop drifting z₀');
  expect((await ms()).drift).toEqual(['z']);
  await page.click('#mdrift-z');
  await expect(page.locator('#mdrift-z')).toHaveText('Drift z₀');
  await page.evaluate(() => window.mathExplorer.mandelbrot.set('z', [0.3, 0.1]));
  await expect(page.locator('#mcap')).toContainText('escape map for z₀ = 0.3000 + 0.1000i');
  await page.click('#mreset');
  const s = await ms();
  expect(s.z).toEqual([0, 0]);
  expect(s.n).toEqual([2, 0]);
  expect(s.c).toEqual([-0.7269, 0.1889]);
  expect(s.mode).toBe(1);
  expect(s.iter).toBe(300);
  await expect(page.locator('#mcap')).toHaveText('viewer = z₀: the Julia set for this c');
  await page.click('#mmode [data-m="0"]');
  await expect(page.locator('#mcap')).toHaveText('viewer = c: the Mandelbrot set');
  await expect(page.locator('#mandelbrot .plq')).toContainText('(n − 1)-fold');
  /* zoom all the way in: the readout uses a power of ten, never e+ */
  await page.evaluate(() => { const c = document.getElementById('mov'), r = c.getBoundingClientRect();
    for (let i = 0; i < 80; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -600, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true })); });
  await expect.poll(async () => (await ms()).zoom, { timeout: 10_000 }).toContain('× 10⁴');
  expect((await ms()).zoom).not.toContain('e+');
});

test('mandelbrot: Reset is indistinguishable from a fresh load', async ({ page }) => {
  await go(page, 'mandelbrot');
  const ms = () => page.evaluate(() => window.mathExplorer.mandelbrot.state());
  await expect.poll(async () => (await ms()).zoom).toBe('zoom ×1.00');
  const fresh = await ms();
  expect(fresh).toMatchObject({ mode: 1, drift: [], z: [0, 0], n: [2, 0], grid: false, cap: 'viewer = z₀: the Julia set for this c' });
  /* change everything: mode, c, z₀, n, pan, zoom, iterations, palette, lattice, drift */
  await page.click('#mmode [data-m="0"]');
  await page.evaluate(() => { const m = window.mathExplorer.mandelbrot; m.set('c', [0.12, 0.34]); m.set('z', [0.3, -0.1]); m.set('n', [3, 0]); });
  const mov = page.locator('#mov');
  await mov.scrollIntoViewIfNeeded();
  const r = await mov.boundingBox();
  await page.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.6, { steps: 6 });
  await page.mouse.up();
  await page.evaluate(() => { const c = document.getElementById('mov'), b = c.getBoundingClientRect();
    for (let i = 0; i < 4; i++) c.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, clientX: b.left + b.width * 0.7, clientY: b.top + b.height * 0.4, bubbles: true, cancelable: true })); });
  await setRange(page, 'm-it', 100); // fewer, not more: software GL redraws every frame while drifting
  await page.click('#mpal [data-p="1"]');
  await page.click('#mgrid');
  await page.click('#mdrift-z');
  await page.click('#mdrift-n');
  await expect.poll(async () => (await ms()).drift).toEqual(['z', 'n']);
  const changed = await ms();
  for (const k of ['mode', 'drift', 'c', 'z', 'n', 'view', 'iter', 'pal', 'grid', 'zoom', 'cap', 'ui']) expect(changed[k], k + ' was changed').not.toEqual(fresh[k]);
  expect(changed.view.cx).not.toBe(-0.6);
  await page.click('#mreset');
  await expect.poll(ms).toEqual(fresh);
  await page.evaluate(() => new Promise(r => { let n = 10; const f = () => (--n > 0 ? requestAnimationFrame(f) : r()); requestAnimationFrame(f); }));
  expect(await ms(), 'all drift stopped: nothing moves after Reset').toEqual(fresh);
  await expect(page.locator('#mmode [data-m="1"]')).toHaveClass(/on/);
});

/* ---------- hardening pass (tabs B): regressions ---------- */

test('pendulum: dragging a bob while paused keeps the map paused; while running it keeps running', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'pendulum');
  const st = () => page.evaluate(() => window.mathExplorer.pendulum.state());
  const drag = async () => {
    await page.locator('#dpc').scrollIntoViewIfNeeded(); // the buttons sit below the viewer on a phone
    const b = await page.evaluate(() => window.mathExplorer.pendulum.bob(2));
    await page.mouse.move(b[0], b[1]); await page.mouse.down();
    await page.mouse.move(b[0] + 18, b[1] + 12, { steps: 4 }); await page.mouse.up();
  };
  await page.click('#dpplay');
  await expect(page.locator('#dpplay')).toHaveText('Play');
  await page.click('#dpreset'); // from rest at the start angles, so the bob is in a known spot, clear of the swap button
  const init0 = (await st()).init;
  await drag();
  let s = await st();
  expect(s.run, 'still paused after the drag').toBe(false);
  expect(s.init[1], 'the drag moved the lower bob').not.toBeCloseTo(init0[1], 6);
  await expect(page.locator('#dpplay')).toHaveText('Play');
  await page.waitForTimeout(900);
  expect((await st()).t, 'the clock stays at 0 while paused').toBe(0);
  await page.click('#dpplay');
  await page.click('#dpreset');
  await drag();
  expect((await st()).run, 'a running map keeps running after a drag').toBe(true);
  await expect.poll(async () => (await st()).t, { timeout: 15_000 }).toBeGreaterThan(0.2);
});

test('pendulum: Count flips counts every pass over the top, so counts never go down and the calm middle stays at 0', async ({ page }) => {
  test.setTimeout(90_000);
  await go(page, 'pendulum');
  /* a start whose arms go over the top and back: the net winding undercounts it */
  const c = await page.evaluate(() => window.mathExplorer.pendulum.count(-2.9, 0.5, 20));
  expect(c.flips).toBeGreaterThan(c.net);
  await page.click('#dpcol [data-c="1"]');
  await expect(page.locator('#dpleg')).toBeVisible();
  await expect(page.locator('#dpleg')).toContainText('0 (never)');
  await page.click('#dpreset');
  const st = () => page.evaluate(() => window.mathExplorer.pendulum.state());
  await expect.poll(async () => (await st()).t, { timeout: 30_000 }).toBeGreaterThan(1.5);
  const t1 = await page.evaluate(() => { window.__f1 = window.mathExplorer.pendulum.flips(); return window.mathExplorer.pendulum.state().t; });
  await expect.poll(async () => (await st()).t, { timeout: 40_000 }).toBeGreaterThan(t1 + 1.5);
  const r = await page.evaluate(() => {
    const f2 = window.mathExplorer.pendulum.flips(), f1 = window.__f1, N = window.mathExplorer.pendulum.state().N;
    let down = 0, max = 0, grew = 0; for (let i = 0; i < f2.length; i++) { if (f2[i] < f1[i]) down++; if (f2[i] > f1[i]) grew++; max = Math.max(max, f2[i]); }
    return { down, max, grew, center: f2[(N / 2) * N + N / 2] };
  });
  expect(r.down, 'no pixel loses flips').toBe(0);
  expect(r.grew, 'some pixels flip in the meantime').toBeGreaterThan(0);
  expect(r.max).toBeGreaterThan(0);
  expect(r.center, 'the start (0, 0) never flips').toBe(0);
});

test('newton: tick labels never overlap or clip, down to the deepest zoom', async ({ page }) => {
  test.setTimeout(90_000);
  await go(page, 'newton');
  const box = await page.locator('#nov').boundingBox();
  const check = async tag => {
    await expect.poll(async () => (await page.evaluate(() => window.mathExplorer.ticks('nov'))).length, { message: tag + ': some labels' }).toBeGreaterThan(2);
    const T = await page.evaluate(() => window.mathExplorer.ticks('nov'));
    for (const a of T) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= box.width + 0.5 && a.y + a.h <= box.height + 0.5, `${tag}: "${a.t}" inside the viewer`).toBe(true);
      for (const b of T) if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${tag}: "${a.t}" and "${b.t}" overlap`).toBe(false);
    }
    expect(new Set(T.map(a => a.t)).size, `${tag}: no repeated label`).toBe(T.length);
  };
  await check('whole view');
  await page.mouse.move(box.x + box.width * 0.63, box.y + box.height * 0.41);
  for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, -500); await page.waitForTimeout(40); if (i % 5 === 4) await check('zoom step ' + i); }
  await check('deepest zoom');
});

test('newton: Animate steps stops and restarts; the Trap preset resets a; roots are named on the viewer', async ({ page }) => {
  await go(page, 'newton');
  await setRange(page, 'n-ar', 1.4);
  await page.click('#npre2');
  await expect(page.locator('label[for=n-ar] b')).toHaveText('1.00');
  await expect(page.locator('#nread')).toContainText('a = 1.00 + 0.00i');
  await page.click('#nanim');
  await expect(page.locator('#nanim')).toHaveText('Stop');
  await page.waitForTimeout(1200);
  await page.click('#nanim');
  await expect(page.locator('#nanim')).toHaveText('Animate steps');
  const k = Number(await page.locator('#n-i').inputValue());
  expect(k).toBeLessThan(30);
  await page.waitForTimeout(900);
  expect(Number(await page.locator('#n-i').inputValue()), 'stays stopped').toBe(k);
  await page.click('#nanim');
  await expect.poll(() => page.locator('#n-i').inputValue().then(Number)).toBeLessThan(k + 1);
  await page.click('#nanim');
});

test('sandpile: the 2ᵏ slider returns on a bigger grid; size changes reset the avalanche stats; Clear stops rain; rain clears the message', async ({ page }) => {
  test.setTimeout(90_000);
  await go(page, 'sandpile');
  const st = () => page.evaluate(() => window.mathExplorer.sandpile.state());
  await expect.poll(async () => !!(await st())).toBe(true);
  await setRange(page, 'sp-n', 256);
  await setRange(page, 'sp-k', 16);
  expect((await st()).k).toBe(16);
  await setRange(page, 'sp-n', 40);
  const small = (await st()).k;
  expect(small).toBeLessThan(16);
  await setRange(page, 'sp-n', 256);
  expect((await st()).k, 'k comes back once the grid can hold it').toBe(16);
  await setRange(page, 'sp-n', 60);
  await page.click('#sp-ops [data-op=three]');
  await expect(page.locator('#sp-read')).toContainText('Added 3 grains');
  await page.click('#sp-rain');
  await expect(page.locator('#sp-read')).not.toContainText('Added 3 grains');
  await expect.poll(async () => (await st()).avalanches, { timeout: 20_000 }).toBeGreaterThan(20);
  await setRange(page, 'sp-n', 64);
  let s = await st();
  expect(s.avalanches, 'a new size starts a fresh record').toBe(0);
  expect(s.raining).toBe(false);
  await page.click('#sp-rain');
  await expect.poll(async () => (await st()).avalanches, { timeout: 20_000 }).toBeGreaterThan(0);
  await page.click('#sp-clear');
  s = await st();
  expect(s.raining, 'Clear stops the rain').toBe(false);
  expect(s.avalanches).toBe(0);
  await expect(page.locator('#sp-rain')).toHaveText('Rain grains');
});

test('stokes: Reset cap puts back every shape slider, and the camera fits an extreme cap', async ({ page }) => {
  await go(page, 'stokes');
  await setRange(page, 'sk-bulge', 2.6); await setRange(page, 'sk-size', 1.3); await setRange(page, 'sk-wob', 0.8);
  const st = () => page.evaluate(() => window.mathExplorer.stokes.state());
  const b = (await st()).bounds;
  expect(b.x0 >= 0 && b.y0 >= 0 && b.x1 <= b.w && b.y1 <= b.h, 'the whole cap is on the viewer ' + JSON.stringify(b)).toBe(true);
  await page.click('#sk-reset');
  const s = await st();
  expect([s.bulge, s.size, s.wob, s.ax, s.ay]).toEqual([1, 1, 0.35, 0.22, -0.14]);
  for (const [id, v] of [['sk-bulge', '1.00'], ['sk-size', '1.00'], ['sk-wob', '0.35']]) await expect(page.locator(`label[for=${id}] b`)).toHaveText(v);
  await page.click('#stokes .swap');
  await expect(page.locator('#stokes .pane.full canvas')).toHaveId('skuv');
});

test('rectangle: after Find, moving A or walking hides the found rectangle and the readout agrees', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'rectangle');
  await page.click('#rectangle .swap'); // the loop as the main view, so A is easy to grab
  await expect(page.locator('#rectangle .pane.full canvas')).toHaveId('ir-loop');
  await page.click('#ir-find');
  const s0 = await irState(page);
  expectRectangle(s0.rect);
  await expect(page.locator('#ir-read')).toContainText('Rectangle ACBD found');
  await page.locator('#ir-loop').scrollIntoViewIfNeeded();
  const from = await page.evaluate(a => window.mathExplorer.rectangle.screen(a), s0.a);
  const to = await page.evaluate(a => window.mathExplorer.rectangle.screen(a), s0.a + 0.08);
  await page.mouse.move(from[0], from[1]); await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 }); await page.mouse.move(to[0], to[1], { steps: 4 }); await page.mouse.up();
  await expect.poll(async () => (await irState(page)).rect).toBe(null);
  await expect(page.locator('#ir-read')).not.toContainText('Rectangle ACBD found');
  await expect(page.locator('#ir-read')).toContainText('not a diagonal');
  await expect(page.locator('#ir-slide')).toBeDisabled();
  await page.click('#ir-find');
  expectRectangle((await irState(page)).rect);
  await page.click('#ir-walk');
  expect((await irState(page)).rect, 'walking leaves the rectangle behind').toBe(null);
  await page.click('#ir-walk');
  await expect(page.locator('#ir-reset')).toHaveText('Reset camera');
});

test('duality: the cocircular grid is counted honestly; tap-circle mode never deletes; the map pans and resets', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'duality');
  const st = () => page.evaluate(() => window.mathExplorer.duality.state());
  await page.click('#du-grid');
  let s = await st();
  expect([s.n, s.edges, s.corners, s.tris]).toEqual([25, 40, 16, 32]);
  await expect(page.locator('#du-read')).toContainText('16 Voronoi corners ↔ 16 Delaunay faces');
  await expect(page.locator('#du-read')).toContainText('32 triangles and 56 edges');
  await expect(page.locator('#du-read')).toContainText('not unique');
  await page.click('#du-rand');
  s = await st();
  expect(s.corners, 'random seeds: one corner per triangle').toBe(s.tris);
  await page.click('#du-line');
  s = await st();
  expect([s.n, s.dup]).toEqual([7, 0]);
  await page.click('#du-grid');
  await page.click('#du-tap [data-t=circle]');
  await page.locator('#du-a').scrollIntoViewIfNeeded();
  let at = (await st()).seedAt[12];
  await page.mouse.click(at[0], at[1]);
  s = await st();
  expect(s.n, 'tapping a seed in circle mode keeps it').toBe(25);
  expect(s.sel).toBeGreaterThanOrEqual(0);
  await page.click('#du-tap [data-t=add]');
  await page.locator('#du-a').scrollIntoViewIfNeeded();
  at = (await st()).seedAt[12];
  await page.mouse.click(at[0], at[1]);
  expect((await st()).n, 'in add mode a tap pulls the seed out').toBe(24);
  await page.locator('#du-a').scrollIntoViewIfNeeded();
  const box = await page.locator('#du-a').boundingBox();
  await page.mouse.move(box.x + 14, box.y + 14); await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 50, { steps: 5 }); await page.mouse.up();
  s = await st();
  expect(Math.hypot(...s.center), 'dragging empty space pans').toBeGreaterThan(0.05);
  expect(s.n, 'a pan plants nothing').toBe(24);
  await page.click('#du-vreset');
  expect((await st()).center).toEqual([0, 0]);
  await page.click('#du-view [data-v=globe]');
  await page.evaluate(() => window.mathExplorer.duality.sphere({ h: 1 }));
  await page.locator('#du-a').scrollIntoViewIfNeeded();
  const cv = await page.locator('#du-a').boundingBox();
  await page.mouse.move(cv.x + 10, cv.y + 10); await page.mouse.wheel(0, -400);
  await page.click('#du-greset');
  s = await st();
  expect([s.globe.yaw, s.globe.pitch, s.globe.zoom, s.globe.plane]).toEqual([0.6, 0.38, 1, 3.4]);
});

/* ---------- draft tabs and the hidden ?lab path ---------- */
test('lab: draft tabs are hidden from the tiles, tab row, strip and lede count without ?lab', async ({ page }, info) => {
  await page.goto('/index.html');
  await expect(page.locator('.tile')).toHaveCount(PUBLIC.length);
  for (const t of DRAFT) {
    await expect(page.locator(`.tile[href="#${t}"]`)).toHaveCount(0);
    await expect(page.locator(`header nav a[href="#${t}"]`)).toHaveCount(0);
    await expect(page.locator(`#gallery a[href="#${t}"]`)).toHaveCount(0);
  }
  await expect(page.locator('#home .lede')).toContainText('Eighteen playgrounds');
  await expect(page.locator('.labb')).toHaveCount(0);
});

test('lab: ?lab shows the draft tiles last, badged, and in the tab row and strip; the lede still counts published tiles', async ({ page }, info) => {
  await page.goto('/index.html?lab');
  const want = [...PUBLIC, ...DRAFT].map(t => '#' + t);
  expect(await page.locator('.tile').evaluateAll(a => a.map(e => e.getAttribute('href')))).toEqual(want);
  expect(await page.locator('header nav a').evaluateAll(a => a.map(e => e.getAttribute('href')).filter(h => h !== '#home'))).toEqual(want);
  expect(await page.locator('#gallery a').evaluateAll(a => a.map(e => e.getAttribute('href')))).toEqual(want);
  for (const t of DRAFT) {
    await expect(page.locator(`.tile[href="#${t}"] .labb`)).toBeVisible();
    await expect(page.locator(`.tile[href="#${t}"] .labb`)).toHaveText('lab');
    await expect(page.locator(`#tab-${t} .labb`)).toHaveCount(1);
  }
  await expect(page.locator(`.tile:not([data-draft]) .labb`)).toHaveCount(0);
  await expect(page.locator('#home .lede')).toContainText('Eighteen playgrounds');
  await page.locator(`.tile[href="#${DRAFT[0]}"]`).click();
  await expect(page.locator('#' + DRAFT[0])).toHaveClass(/on/);
  expect(await page.evaluate(() => location.search + location.hash)).toBe('?lab#' + DRAFT[0]);
  await expect(page.locator(`#tab-${DRAFT[0]}`)).toHaveAttribute('aria-current', 'page');
  if (info.project.name === 'desktop') await expect(page.locator(`#gallery a[href="#${DRAFT[0]}"]`)).toHaveClass(/on/);
});

test('lab: a deep link opens a draft tab directly, with or without ?lab', async ({ page }) => {
  for (const url of ['/index.html#neuralese', '/index.html?lab#neuralese', '/index.html#Neuralese']) {
    await page.goto(url);
    await expect(page.locator('#neuralese')).toHaveClass(/on/);
    await expect(page.locator('#home')).not.toHaveClass(/on/);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#neuralese');
    await expect.poll(() => page.evaluate(() => scrollY), { timeout: 4000 }).toBe(0);
    await expect(page.locator('header')).toBeInViewport();
    await expect(page.locator('footer.homage')).toBeHidden();
  }
  await page.goto('/index.html#neuralese');
  await expect(page.locator('header nav a[aria-current]')).toHaveCount(0);
  await page.goto('/index.html');
  await page.evaluate(() => { location.hash = 'neuralese' });
  await expect(page.locator('#neuralese')).toHaveClass(/on/);
});

/* ---------- neuralese ---------- */
const nlS = page => page.evaluate(() => window.mathExplorer.neuralese.state());
const nlApi = (page, fn, ...a) => page.evaluate(([fn, a]) => window.mathExplorer.neuralese[fn](...a), [fn, a]);

test('neuralese: the plaque, the switcher and the exact-terrain labels', async ({ page }) => {
  await go(page, 'neuralese');
  await expect(page.locator('#neuralese .plq h2')).toHaveText('Neuralese');
  await expect(page.locator('#neuralese .ctl h2')).toHaveText('Neuralese');
  const plq = page.locator('#neuralese .plq');
  await expect(plq).toContainText('How a private language forms between two networks that were never given one');
  for (const t of ['neuralese', 'symmetry breaking', "It's a magnet, not entanglement", '½(1 + m', 'Potts', 'Fine print', 'saddles and wide flat regions'])
    await expect(plq).toContainText(t);
  const hrefs = await plq.locator('a').evaluateAll(a => a.map(e => e.getAttribute('href')));
  for (const h of ['arxiv.org/abs/1903.05168', 'arxiv.org/abs/1710.04087', 'arxiv.org/abs/1805.03620', 'arxiv.org/abs/2405.07987', 'arxiv.org/abs/1712.09913', 'arxiv.org/abs/2106.07682', 'jphyscol:1981202', 'Ising_model', 'Spontaneous_symmetry_breaking'])
    expect(hrefs.some(x => x.includes(h)), h).toBe(true);
  await expect(page.locator('#neuralese .plq .credit')).toHaveCount(0);
  expect(await page.locator('#nl-view button').evaluateAll(b => b.map(x => x.dataset.v))).toEqual(['forms', 'stuck', 'talk']);
  await expect(page.locator('#nl-view [data-v=forms]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#nl-note')).toContainText('The terrain is exact');
});

test('neuralese: the gradient formulas match finite differences of the success', async ({ page }) => {
  await go(page, 'neuralese');
  const worst = await page.evaluate(() => { const n = window.mathExplorer.neuralese, e = 1e-5; let w = 0;
    for (const [a, b] of [[0, 0], [0.3, -0.7], [-2, 1.5], [4, 4], [-5.5, 3], [1e-3, -2e-3], [6, -6]]) {
      const g = n.grad(a, b), fa = (n.success(a + e, b) - n.success(a - e, b)) / (2 * e), fb = (n.success(a, b + e) - n.success(a, b - e)) / (2 * e);
      w = Math.max(w, Math.abs(g[0] - fa), Math.abs(g[1] - fb)); }
    return w; });
  expect(worst).toBeLessThan(1e-8);
  const s = await page.evaluate(() => { const n = window.mathExplorer.neuralese, sg = x => 1 / (1 + Math.exp(-x)); return [n.success(1.3, -0.4), sg(1.3) * sg(-0.4) + (1 - sg(1.3)) * (1 - sg(-0.4)), n.grad(0, 0)]; });
  expect(s[0]).toBeCloseTo(s[1], 12);
  expect(s[2]).toEqual([0, 0]);
});

test('neuralese: a ball exactly on the saddle stays put at Shake 0 and leaves once Shake is raised', async ({ page }) => {
  await go(page, 'neuralese');
  await page.click('#nl-saddle');
  await expect(page.locator('#nl-read')).toContainText('stays here forever');
  let st = await nlS(page);
  expect(st).toMatchObject({ n: 1, shake: 0, running: true, auto: false });
  expect([st.followed.a, st.followed.b]).toEqual([0, 0]);
  await expect.poll(async () => (await nlS(page)).steps, { timeout: 20_000 }).toBeGreaterThan(30);
  st = await nlApi(page, 'step', 3000);
  expect([st.balls[0].a, st.balls[0].b, st.balls[0].s]).toEqual([0, 0, 0.5]);
  await setRange(page, 'nl-shake', 0.5);
  await expect(page.locator('#nl-read')).not.toContainText('stays here forever');
  await nlApi(page, 'set', { running: false });
  st = await nlApi(page, 'step', 600);
  expect(Math.abs(st.balls[0].a) + Math.abs(st.balls[0].b)).toBeGreaterThan(2);
  expect(st.balls[0].valley).not.toBe(null);
});

test('neuralese: from the saddle cluster both valleys fill, and every ball ends winning over 99% of rounds', async ({ page }) => {
  await go(page, 'neuralese');
  let A = 0, B = 0;
  for (const seed of [3, 11]) {
    const st = await page.evaluate(seed => { const n = window.mathExplorer.neuralese; n.set({ running: false, shake: 0.5, n: 40, seed }); return n.step(4000); }, seed);
    expect(st.n).toBe(40);
    expect(st.tally.undecided).toBe(0);
    A += st.tally.A; B += st.tally.B;
    for (const m of st.balls) { expect(m.s).toBeGreaterThan(0.99); expect(m.settled).toBe(true); expect(m.a * m.b).toBeGreaterThan(0); }
  }
  expect(A).toBeGreaterThan(10);
  expect(B).toBeGreaterThan(10);
  await expect(page.locator('#nl-read')).toContainText('Convention A:');
});

test('neuralese: the conversation samples rounds from p and q, so its success tracks pq + (1 − p)(1 − q)', async ({ page }) => {
  await go(page, 'neuralese');
  await nlApi(page, 'set', { running: false });
  for (const [a, b] of [[0, 0], [1.2, -0.4], [-2.5, -1], [3, 0.5]]) {
    const i = await nlApi(page, 'drop', a, b);
    expect(await nlApi(page, 'follow', i)).toBe(true);
    const r = await nlApi(page, 'sample', 40000);
    expect(Math.abs(r.rate - r.expected), JSON.stringify(r)).toBeLessThan(0.012);
  }
  // the live inset keeps a running tally of real rounds
  await nlApi(page, 'set', { running: true });
  await expect.poll(async () => (await nlS(page)).conv.window, { timeout: 20_000 }).toBeGreaterThan(2);
  const c = (await nlS(page)).conv;
  expect(c.rate).toBeGreaterThanOrEqual(0); expect(c.rate).toBeLessThanOrEqual(1);
  expect(Number.isFinite(c.expected)).toBe(true);
});

test('neuralese: autoplays on open, and the balls leave the saddle cluster', async ({ page }) => {
  await go(page, 'neuralese');
  const s0 = await nlS(page);
  expect(s0).toMatchObject({ running: true, auto: true, n: 12, view: 'forms' });
  await expect(page.locator('#nl-play')).toHaveText('Pause');
  await expect.poll(async () => (await nlS(page)).steps, { timeout: 20_000 }).toBeGreaterThan(20);
  await expect.poll(async () => { const s = await nlS(page); return s.tally.A + s.tally.B; }, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.click('#nl-play');
  await expect(page.locator('#nl-play')).toHaveText('Play');
  const k = (await nlS(page)).steps;
  await frames(page);
  expect((await nlS(page)).steps).toBe(k);
});

test('neuralese: under reduced motion it opens on a still frame and waits for Play; a pressed Play runs', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'neuralese');
  await frames(page);
  expect(await nlS(page)).toMatchObject({ running: false, auto: false, steps: 0, n: 12 });
  await expect(page.locator('#nl-play')).toHaveText('Play');
  await expect(page.locator('#nl-read')).toContainText('press Play');
  expect((await nlS(page)).jitter).toEqual([0, 0]);
  await page.click('#nl-play');
  await expect(page.locator('#nl-play')).toHaveText('Pause');
  await expect.poll(async () => (await nlS(page)).steps, { timeout: 20_000 }).toBeGreaterThan(20);
  expect((await nlS(page)).auto).toBe(false);
});

test('neuralese: it pauses when you leave the tab and resumes when you come back', async ({ page }) => {
  await go(page, 'neuralese');
  await expect.poll(async () => (await nlS(page)).steps, { timeout: 20_000 }).toBeGreaterThan(5);
  await page.evaluate(() => { location.hash = 'times' });
  await expect(page.locator('#times')).toHaveClass(/on/);
  const k = (await nlS(page)).steps, m0 = (await tState(page)).m;
  await expect.poll(async () => (await tState(page)).m, { timeout: 20_000 }).toBeGreaterThan(m0 + 0.01);
  expect((await nlS(page)).steps, 'paused while the tab is hidden').toBe(k);
  await page.evaluate(() => { location.hash = 'neuralese' });
  await expect.poll(async () => (await nlS(page)).steps, { timeout: 20_000 }).toBeGreaterThan(k);
});

test('neuralese: ⇄ swaps the terrain and the conversation', async ({ page }) => {
  await go(page, 'neuralese');
  expect((await nlS(page)).big).toBe('terrain');
  await expect(page.locator('#neuralese .pane.full canvas')).toHaveId('nl-c');
  await page.click('#neuralese .swap');
  await expect(page.locator('#neuralese .pane.full canvas')).toHaveId('nl-i');
  expect((await nlS(page)).big).toBe('conversation');
  await frames(page, 10);
  const png = await page.locator('#neuralese .pane.full').screenshot();
  expect(png.length, 'the big conversation is drawn').toBeGreaterThan(6000);
  await page.click('#neuralese .swap');
  await expect(page.locator('#neuralese .pane.full canvas')).toHaveId('nl-c');
});

test('neuralese: drag orbits, the wheel zooms, Reset view restores, and a tap drops a ball where it lands', async ({ page }) => {
  await go(page, 'neuralese');
  await nlApi(page, 'set', { running: false });
  const d = (await nlS(page)).camDefault;
  const box = await page.locator('#nl-c').boundingBox();
  const x0 = box.x + box.width * 0.3, y0 = box.y + box.height * 0.45;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 80, y0 + 30, { steps: 6 });
  await page.mouse.up();
  let c = (await nlS(page)).cam;
  expect(Math.abs(c.yaw - d.yaw)).toBeGreaterThan(0.3);
  expect(Math.abs(c.pitch - d.pitch)).toBeGreaterThan(0.1);
  await page.mouse.move(x0, y0);
  await page.mouse.wheel(0, -800);
  await expect.poll(async () => (await nlS(page)).cam.zoom).toBeGreaterThan(1.2);
  await page.click('#nl-reset');
  await expect.poll(async () => (await nlS(page)).cam).toEqual(d);
  // tap the terrain where (a, b) = (-2.5, 2) is drawn: a new ball appears there, and is followed
  // (clicking the button may have scrolled the page: bring the viewer back first)
  await page.evaluate(() => document.getElementById('nl-c').scrollIntoView({ block: 'center' }));
  await frames(page, 5);
  const n0 = (await nlS(page)).n;
  const sp = await nlApi(page, 'screen', -2.5, 2);
  await page.mouse.click(sp[0], sp[1]);
  await expect.poll(async () => (await nlS(page)).n).toBe(n0 + 1);
  const st = await nlS(page);
  expect(Math.hypot(st.followed.a + 2.5, st.followed.b - 2)).toBeLessThan(0.4);
  expect(st.custom).toBe(true);
  expect(st.auto).toBe(false);
});

test('neuralese: readouts and API values stay finite', async ({ page }) => {
  await go(page, 'neuralese');
  for (const v of ['', 'abc', 'NaN', '1e400', '-5'])
    await page.evaluate(v => window.mathExplorer.neuralese.set({ shake: v, speed: v, n: v, yaw: v, zoom: v }), v);
  await nlApi(page, 'drop', 'x', 1);
  await nlApi(page, 'drop', 99, -99);
  const st = await nlApi(page, 'step', 50);
  const nums = [st.shake, st.speed, st.cam.yaw, st.cam.zoom, ...st.balls.flatMap(m => [m.a, m.b, m.s])];
  expect(nums.every(Number.isFinite)).toBe(true);
  for (const m of st.balls) { expect(Math.abs(m.a)).toBeLessThanOrEqual(6); expect(Math.abs(m.b)).toBeLessThanOrEqual(6); }
  await expect(page.locator('#nl-read')).toContainText('off the map');
  await frames(page, 10);
});

/* ---------- neuralese views 2 and 3 ---------- */
const nlStuck = (page, fn, ...a) => page.evaluate(([fn, a]) => window.mathExplorer.neuralese.stuck[fn](...a), [fn, a]);
const nlTalk = (page, fn, ...a) => page.evaluate(([fn, a]) => window.mathExplorer.neuralese.talk[fn](...a), [fn, a]);

test('neuralese: the view switcher shows each view with its own controls, captions and plaque links', async ({ page }) => {
  await go(page, 'neuralese');
  await expect(page.locator('#nl-view button[disabled]')).toHaveCount(0);
  for (const [v, ctl, note, cap] of [['stuck', '#nl2-play', '#nl2-note', 'the 3 × 3 game'], ['talk', '#nl3-swap', '#nl3-note', 'ten signals'], ['forms', '#nl-play', '#nl-note', 'the conversation']]) {
    await page.click(`#nl-view [data-v=${v}]`);
    await expect(page.locator(`#nl-view [data-v=${v}]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(ctl)).toBeVisible();
    await expect(page.locator(note)).toBeVisible();
    await expect(page.locator('#nl-icm')).toHaveText(cap);
    expect((await nlS(page)).view).toBe(v);
  }
  await expect(page.locator('#nl2-play')).toBeHidden();
  await expect(page.locator('#nl3-swap')).toBeHidden();
  expect(await nlApi(page, 'view', 'translate')).toBe(true);
  expect((await nlS(page)).view).toBe('talk');
  expect(await nlApi(page, 'view', 'nope')).toBe(false);
  await expect(page.locator('#nl3-note')).toContainText('iterative closest point');
  await expect(page.locator('#nl2-note')).toContainText('projection');
  const hrefs = await page.locator('#neuralese .plq a').evaluateAll(a => a.map(e => e.getAttribute('href')));
  for (const h of ['academic.oup.com/book/3092', '10.1007/s11229-009-9477-0', 'arxiv.org/abs/1903.05168', 'arxiv.org/abs/1710.04087', 'arxiv.org/abs/1805.03620'])
    expect(hrefs.some(x => x.includes(h)), h).toBe(true);
  for (const t of ['It gets stuck', 'Partial pooling', 'Procrustes', 'iterative closest point'])
    await expect(page.locator('#neuralese .plq')).toContainText(t);
});

test('neuralese stuck: the 4-knob success, its slopes, the exact projection at π = ½ and the best-response ground', async ({ page }) => {
  await go(page, 'neuralese');
  const r = await page.evaluate(() => { const S = window.mathExplorer.neuralese.stuck, sg = x => 1 / (1 + Math.exp(-x)); let w = 0, wid = 0, wg = 0, lo = 0;
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let t = 0; t < 200; t++) {
      const x = [0, 0, 0, 0].map(() => 8 * rnd() - 4), pi = 0.5 + 0.45 * rnd(), c = 0.3 * rnd(), e = 1e-6, g = S.grad(x, pi, c);
      for (let i = 0; i < 4; i++) { const a = x.slice(), b = x.slice(); a[i] += e; b[i] -= e; wg = Math.max(wg, Math.abs((S.objective(a, pi, c) - S.objective(b, pi, c)) / (2 * e) - g[i])); }
      const [s1, s2, r1, r2] = x.map(sg);
      wid = Math.max(wid, Math.abs(S.success(s1, s2, r1, r2, 0.5) - 0.5 * (1 + (s1 - s2) * (r1 - r2))));
      // the ground is never beaten by any pair with the same informativeness, and is reached
      const ms = s1 - s2, mr = r1 - r2, best = S.best(ms, mr, pi); lo = Math.min(lo, best - S.success(s1, s2, r1, r2, pi));
      let top = -1; for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) { const sb = Math.abs(ms) / 2 + (1 - Math.abs(ms)) * i / 40, rb = Math.abs(mr) / 2 + (1 - Math.abs(mr)) * j / 40; top = Math.max(top, S.success(sb + ms / 2, sb - ms / 2, rb + mr / 2, rb - mr / 2, pi)); }
      w = Math.max(w, Math.abs(top - best));
    }
    // babbling: zero slope at c = 0 and π = ½; a saddle (one direction climbs) at c = 0; strictly lower all around at c > 0
    const z = S.grad([0.7, 0.7, -1.2, -1.2], 0.5, 0), up = S.objective([0.3, -0.3, 0.3, -0.3], 0.5, 0) - S.objective([0, 0, 0, 0], 0.5, 0);
    let worst = -1; for (let t = 0; t < 300; t++) { const d = [0, 0, 0, 0].map(() => 0.4 * (rnd() - 0.5)); worst = Math.max(worst, S.objective(d, 0.5, 0.1) - S.objective([0, 0, 0, 0], 0.5, 0.1)); }
    return { w, wid, wg, lo, z, up, worst }; });
  expect(r.wid).toBeLessThan(1e-12);
  expect(r.wg).toBeLessThan(1e-6);
  expect(r.lo).toBeGreaterThan(-1e-12);
  expect(r.w).toBeLessThan(2e-3);
  expect(r.z.every(v => Math.abs(v) < 1e-15)).toBe(true);
  expect(r.up).toBeGreaterThan(0);
  expect(r.worst).toBeLessThan(0);
});

test('neuralese stuck: a cost makes babbling a pit, Shake carries balls over its rim, and an uneven prior lets receivers ignore the signal', async ({ page }) => {
  await go(page, 'neuralese');
  await nlApi(page, 'view', 'stuck');
  await nlStuck(page, 'set', { running: false, c: 0.1, shake: 0, n: 1, seed: 1 });
  // just off babble, inside the rim: with a cost it slides back to exact babbling; with no cost it rolls out to a code
  await nlStuck(page, 'drop', 0.15, 0.15);
  let st = await nlStuck(page, 'step', 3000);
  expect(Math.abs(st.followed.ms) + Math.abs(st.followed.mr)).toBeLessThan(1e-3);
  expect(st.followed.stuck).toBe(true);
  expect(st.rim.pass).toBeCloseTo(0.2, 1);
  await nlStuck(page, 'set', { c: 0 });
  await nlStuck(page, 'drop', 0.15, 0.15);
  st = await nlStuck(page, 'step', 3000);
  expect(st.followed.talking).toBe(true);
  expect(st.followed.s).toBeGreaterThan(0.99);
  // a crowd exactly at babbling stays there with no shake, and Shake 1.5 frees some of them
  st = await nlStuck(page, 'set', { c: 0.1, shake: 0, init: 0, n: 24, seed: 3 });
  st = await nlStuck(page, 'step', 1500);
  expect(st.tally.stuck).toBe(24);
  await setRange(page, 'nl2-shake', 1.5);
  st = await nlStuck(page, 'step', 1500);
  expect(st.shake).toBe(1.5);
  expect(st.tally.talking).toBeGreaterThan(3);
  for (const m of st.balls.filter(m => m.talking)) expect(m.ms * m.mr).toBeGreaterThan(0.5);
  // every ball sits on or above the ground (exact at π = ½)
  for (const m of st.balls) expect(Math.abs(m.height - m.ground)).toBeLessThan(1e-9);
  // the common-color shortcut: at π = 0.9 some receivers settle on always guessing the common color
  st = await nlStuck(page, 'set', { c: 0, pi: 0.9, shake: 0.5, init: 0.5, n: 40, seed: 5 });
  st = await nlStuck(page, 'step', 3000);
  const ign = st.balls.filter(m => m.stuck);
  expect(ign.length).toBeGreaterThan(0);
  for (const m of ign) { expect(m.s).toBeCloseTo(0.9, 1); expect(Math.abs(m.mr)).toBeLessThan(0.1); expect(m.r1 + m.r2).toBeGreaterThan(1.8); }
  expect(st.tally.talking).toBeGreaterThan(0);
  for (const m of st.balls) expect(m.height).toBeGreaterThanOrEqual(m.ground - 1e-9);
  await expect(page.locator('#nl-read')).toContainText('Ignoring the signal');
});

test('neuralese stuck: the 3 × 3 basin run is chunked across frames, counts every seed and finds perfect codes', async ({ page }) => {
  await go(page, 'neuralese');
  await nlApi(page, 'view', 'stuck');
  const one = await nlStuck(page, 'run33', 5, 0.5, 4, 2000);
  expect(one.succ).toBeGreaterThan(0.99);
  let b = await nlStuck(page, 'basin', { init: 2, eta: 4 });
  expect(b.running).toBe(true);
  expect(b.done).toBeLessThan(b.n);
  await expect.poll(async () => (await nlStuck(page, 'basinState')).finished, { timeout: 30_000 }).toBe(true);
  b = await nlStuck(page, 'basinState');
  const k = b.counts;
  expect(b.n).toBe(1000);
  expect(k.perfect + k.partial + k.babbling + k.between).toBe(1000);
  expect(k.perfect).toBeGreaterThan(500);
  expect(k.partial).toBeGreaterThan(0);
  await expect(page.locator('#nl-read')).toContainText(`perfect ${k.perfect}`);
  // a wider start pools more often (computed, not stored)
  await setRange(page, 'nl2-binit', 4);
  await expect.poll(async () => (await nlStuck(page, 'basinState')).finished, { timeout: 30_000 }).toBe(true);
  const k4 = (await nlStuck(page, 'basinState')).counts;
  expect(k4.perfect + k4.partial + k4.babbling + k4.between).toBe(1000);
  expect(k4.partial).toBeGreaterThan(k.partial);
});

test('neuralese talk: swapping receivers lands on the high corner, and Translate (a → −a) fixes it', async ({ page }) => {
  await go(page, 'neuralese');
  await nlApi(page, 'view', 'talk');
  await nlTalk(page, 'set', { seed: 1 });
  let st = await nlTalk(page, 'train');
  const [p1, p2] = st.pairs;
  expect(st.trained).toBe(true);
  for (const p of st.pairs) expect(p.s).toBeGreaterThan(0.99);
  expect(p1.valley).not.toBe(p2.valley);
  await page.click('#nl3-swap');
  await expect.poll(async () => (await nlTalk(page, 'state')).mixed?.moving, { timeout: 20_000 }).toBe(false);
  st = await nlTalk(page, 'state');
  expect(st.mixed.a).toBeCloseTo(p1.a, 9);
  expect(st.mixed.b).toBeCloseTo(p2.b, 9);
  expect(st.mixed.a * st.mixed.b).toBeLessThan(0);
  expect(st.mixed.s).toBeLessThan(0.02);
  const hi = await nlApi(page, 'success', p1.a, p2.b);
  expect(st.mixed.s).toBeCloseTo(hi, 12);
  await expect(page.locator('#nl-read')).toContainText('high corner');
  await page.click('#nl3-tr');
  await expect.poll(async () => (await nlTalk(page, 'state')).mixed.moving, { timeout: 20_000 }).toBe(false);
  st = await nlTalk(page, 'state');
  expect(st.mixed.kind).toBe('translate');
  expect(st.mixed.a).toBeCloseTo(-p1.a, 9);
  expect(st.mixed.s).toBeGreaterThan(0.98);
  // the mirror: success(−a, b) = 1 − success(a, b)
  expect(st.mixed.s + hi).toBeCloseTo(1, 12);
});

test('neuralese talk: ten signals, raw numbers score about 1/N, anchors climb to 1, and shape alone works only on a lopsided shape', async ({ page }) => {
  await go(page, 'neuralese');
  await nlApi(page, 'view', 'talk');
  let st = await nlTalk(page, 'set', { N: 10, noise: 0.05, sym: false, codeSeed: 1 });
  const cu = st.clouds.curve;
  expect(cu.length).toBe(11);
  expect(cu[10]).toBe(1);
  expect(cu[2]).toBeGreaterThan(cu[0]);
  expect(cu[3]).toBeGreaterThan(0.9);
  for (let k = 1; k <= 10; k++) expect(cu[k]).toBeGreaterThanOrEqual(cu[k - 1] - 0.03);
  // over many codes the raw score averages 1/N
  const mean = await page.evaluate(() => { const t = window.mathExplorer.neuralese.talk; let s = 0; for (let i = 1; i <= 300; i++) s += t.set({ codeSeed: i }).clouds.raw; t.set({ codeSeed: 1 }); return s / 300; });
  expect(Math.abs(mean - 0.1)).toBeLessThan(0.04);
  await page.click('#nl3-icp');
  await expect.poll(async () => (await nlTalk(page, 'state')).clouds.moving, { timeout: 20_000 }).toBe(false);
  st = await nlTalk(page, 'state');
  expect(st.clouds.mode).toBe('shape');
  expect(st.clouds.shape.score).toBe(1);
  expect(st.clouds.shape.ambiguous).toBe(false);
  await page.click('#nl3-shape [data-s=sym]');
  const sym = await nlTalk(page, 'align', 'shape', true);
  expect(sym.shape.ambiguous).toBe(true);
  expect(sym.text).toContain('several maps fit');
  await setRange(page, 'nl3-k', 4);
  st = await nlTalk(page, 'state');
  expect(st.clouds.mode).toBe('anchors');
  expect(st.clouds.k).toBe(4);
});

test('neuralese views 2 and 3: autoplay on open, stay finite under junk input, and pause off-tab', async ({ page }) => {
  await go(page, 'neuralese');
  await page.click('#nl-view [data-v=stuck]');
  await expect.poll(async () => (await nlStuck(page, 'state')).steps, { timeout: 20_000 }).toBeGreaterThan(20);
  expect((await nlStuck(page, 'state')).auto).toBe(true);
  for (const v of ['', 'abc', 'NaN', '1e400', '-5']) {
    await page.evaluate(v => window.mathExplorer.neuralese.stuck.set({ shake: v, c: v, pi: v, n: v, init: v, speed: v }), v);
    await page.evaluate(v => window.mathExplorer.neuralese.talk.set({ N: v, k: v, noise: v, codeSeed: v }), v);
  }
  await nlStuck(page, 'drop', 'x', 1);
  await nlStuck(page, 'drop', 9, -9);
  let st = await nlStuck(page, 'step', 50);
  expect(st.balls.flatMap(m => [m.ms, m.mr, m.s, m.J, m.ground]).every(Number.isFinite)).toBe(true);
  await frames(page, 10);
  expect(await page.locator('#nl-read').textContent()).not.toMatch(/NaN|undefined|Infinity/);
  await page.click('#nl-view [data-v=talk]');
  await expect.poll(async () => (await nlTalk(page, 'state')).steps, { timeout: 20_000 }).toBeGreaterThan(20);
  await frames(page, 10);
  expect(await page.locator('#nl-read').textContent()).not.toMatch(/NaN|undefined|Infinity/);
  await page.evaluate(() => { location.hash = 'times' });
  await expect(page.locator('#times')).toHaveClass(/on/);
  const k = (await nlTalk(page, 'state')).steps;
  await frames(page, 20);
  expect((await nlTalk(page, 'state')).steps).toBe(k);
  await page.evaluate(() => { location.hash = 'neuralese' });
  await expect.poll(async () => (await nlS(page)).view).toBe('talk');
});

test('neuralese views 2 and 3: under reduced motion nothing autoplays, but pressed buttons still animate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, 'neuralese');
  await page.click('#nl-view [data-v=stuck]');
  await frames(page);
  expect(await nlStuck(page, 'state')).toMatchObject({ running: false, auto: false, steps: 0 });
  await page.click('#nl2-play');
  await expect.poll(async () => (await nlStuck(page, 'state')).steps, { timeout: 20_000 }).toBeGreaterThan(20);
  await page.click('#nl-view [data-v=talk]');
  let st = await nlTalk(page, 'state');
  expect(st).toMatchObject({ running: false, auto: false, trained: true });
  await page.click('#nl3-swap');
  await expect.poll(async () => (await nlTalk(page, 'state')).mixed?.moving, { timeout: 20_000 }).toBe(false);
  st = await nlTalk(page, 'state');
  expect(st.mixed.kind).toBe('swap');
});
