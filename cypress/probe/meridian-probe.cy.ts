// Spec 023: runs scripts/meridian-probe.js in headless Electron, where requestAnimationFrame runs at
// full rate whether or not a window is on screen. Use it when the browser pane can't give a valid run.
// Needs the emulated stack (npm run dev:emulated) on port 3005. It lives outside cypress/e2e so
// `npm run test:e2e` never picks it up. It asserts nothing: it measures and writes JSON, and an invalid
// run is recorded with its reasons.
//
//   npx cypress run --browser electron --spec cypress/probe/meridian-probe.cy.ts \
//     --config specPattern=cypress/probe/**/*.cy.ts,baseUrl=http://localhost:3005,video=false \
//     --env PROBE_OUT=<absolute path to a .json file>,PROBE_LABEL=before
//
// The seed password is read from scripts/emulator-seed.json and typed into the form; it is never logged
// (cy.type with { log: false }).

type Size = { name: string; w: number; h: number };
const SIZES: Size[] = [
  { name: '1280', w: 1280, h: 800 },
  { name: '375', w: 375, h: 812 },
];
const RULER_SIZES: Size[] = [
  { name: '620', w: 620, h: 800 },
  { name: '1024', w: 1024, h: 768 },
  { name: '1440', w: 1440, h: 900 },
];

const results: Record<string, unknown> = {};

function runProbe(key: string, path: string) {
  cy.visit(path);
  cy.wait(2500);
  cy.window().then({ timeout: 60000 }, async (win) => {
    win.scrollTo(0, 0);
    const src = await (await win.fetch('/scripts/meridian-probe.js', { cache: 'no-store' })).text();
    (win as any).eval(src);
    const probe = (win as any).meridianProbe;
    // The first scroll after a load pays one-off costs (module transforms after a file swap, first
    // paints) on any version; run twice and keep the second, warm run. The cold run is kept for reference.
    const cold = await probe.all();
    win.scrollTo(0, 0);
    await new Promise((res) => win.setTimeout(res, 800));
    const r = await probe.all();
    const out: any = { valid: r.valid, reasons: r.reasons, vw: r.vw, vh: r.vh, coldDroppedPct: cold.valid ? cold.scroll.frames.droppedPct : null };
    if (r.valid) {
      out.frames = r.scroll.frames;
      out.longTasks = r.scroll.longTasks;
      out.legible = r.scroll.arrivalToLegible;
      out.decode = r.scroll.decode;
      // paintedInBand shows whether the ruler drew at all (its mode); pixels counts what landed on text
      out.ruler = { pixels: r.ruler.pixels, onRevealing: r.ruler.pixelsOnRevealing, hits: r.ruler.hits, paintedInBand: r.ruler.paintedPixelsInBand };
    }
    // An invalid run is recorded with its reasons and never compared; it does not stop the others.
    results[key] = out;
  });
}

// Settle after real wheel input: `notches` wheel events of 100 px, 30 ms apart, sent through the
// browser's debugger protocol (trusted input, so native and smooth modes both move), from near the top.
// Use a page with no endless animations (the Studio): Landing's marquee and floating cards never rest.
function settle(key: string, path: string, notches = 1) {
  cy.visit(path);
  cy.wait(2500);
  cy.window().then({ timeout: 30000 }, async (win) => {
    const src = await (await win.fetch('/scripts/meridian-probe.js', { cache: 'no-store' })).text();
    (win as any).eval(src);
    win.scrollTo(0, 100);
    await new Promise((r) => win.setTimeout(r, 1200));
    (win as any).meridianProbe.settleRun();
    // Per-frame scroll positions while the wheel input plays out: how even the motion is.
    const ys: number[] = [];
    (win as any).__settleYs = ys;
    const rec = () => { ys.push(win.scrollY); if (ys.length < 120) win.requestAnimationFrame(rec); };
    win.requestAnimationFrame(rec);
  });
  cy.window().then((win) => {
    // The app runs in an iframe of the Cypress runner, possibly scaled; convert to top-level pixels.
    const frame = (cy as any).state('$autIframe')[0] as HTMLIFrameElement;
    const fr = frame.getBoundingClientRect();
    const scale = fr.width / win.innerWidth;
    const x = fr.left + (win.innerWidth / 2) * scale;
    const y = fr.top + (win.innerHeight / 2) * scale;
    const startY = win.scrollY;
    cy.wrap(startY, { log: false }).as('startY');
    for (let i = 0; i < notches; i++) {
      cy.wrap(null, { log: false }).then(() =>
        Cypress.automation('remote:debugger:protocol', {
          command: 'Input.dispatchMouseEvent',
          params: { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 100 },
        }),
      );
      cy.wait(30, { log: false });
    }
  });
  cy.get<number>('@startY').then((startY) => {
    cy.window().then({ timeout: 30000 }, async (win) => {
      const r = await (win as any).meridianProbe.result();
      const ys: number[] = (win as any).__settleYs || [];
      const steps = ys.slice(1).map((y, i) => Math.abs(y - ys[i])).filter((d) => d > 0.5);
      results[key] = {
        ...r,
        scrolledPx: Math.round(win.scrollY - startY),
        framesMoving: steps.length,
        maxStepPx: Math.round(Math.max(0, ...steps)),
      };
    });
  });
}

function hidden(key: string, path: string, action: (win: Window) => void) {
  cy.visit(path);
  cy.wait(2500);
  cy.window().then({ timeout: 30000 }, async (win) => {
    const src = await (await win.fetch('/scripts/meridian-probe.js', { cache: 'no-store' })).text();
    (win as any).eval(src);
    const probe = (win as any).meridianProbe;
    probe.hiddenOnScreen({ ms: 4000, action: key });
    action(win);
    results[key] = await probe.result();
  });
}

describe('Meridian probe (spec 023)', () => {
  const label = Cypress.env('PROBE_LABEL') || 'run';

  it('Landing, signed out', () => {
    for (const s of [...SIZES, ...RULER_SIZES]) {
      cy.viewport(s.w, s.h);
      runProbe(`landing-${s.name}`, '/');
    }
  });

  it('Studio and Library, signed in as the seed user', () => {
    cy.readFile('scripts/emulator-seed.json', { log: false }).then((seed) => {
      cy.viewport(1280, 800);
      cy.visit('/login');
      cy.get('#login-email').type(seed.email, { log: false });
      cy.get('#login-password').type(seed.password, { log: false });
      cy.get('button[type=submit]').click();
      cy.location('pathname', { timeout: 20000 }).should('include', '/dashboard');
    });
    for (const s of SIZES) {
      cy.viewport(s.w, s.h);
      runProbe(`studio-${s.name}`, '/dashboard');
      cy.viewport(s.w, s.h);
      cy.visit('/dashboard');
      cy.contains('[role=tab]', 'Library', { timeout: 20000 }).click();
      cy.wait(1500);
      cy.window().then({ timeout: 60000 }, async (win) => {
        win.scrollTo(0, 0);
        const src = await (await win.fetch('/scripts/meridian-probe.js', { cache: 'no-store' })).text();
        (win as any).eval(src);
        const r = await (win as any).meridianProbe.all();
        results[`library-${s.name}`] = r.valid
          ? { valid: true, frames: r.scroll.frames, longTasks: r.scroll.longTasks, legible: r.scroll.arrivalToLegible, decode: r.scroll.decode, ruler: { pixels: r.ruler.pixels, hits: r.ruler.hits } }
          : { valid: false, reasons: r.reasons };
      });
    }
    // Ruler widths on the Studio (spec 023 criterion 6).
    for (const s of RULER_SIZES) {
      cy.viewport(s.w, s.h);
      runProbe(`studio-${s.name}`, '/dashboard');
    }
    for (const s of SIZES) {
      cy.viewport(s.w, s.h);
      settle(`settle-studio-${s.name}`, '/dashboard');
      settle(`settle3-studio-${s.name}`, '/dashboard', 3);
    }
    cy.viewport(1280, 800);
    // Hidden on screen: a tab switch Studio -> Library -> Studio, and a route change.
    hidden('hidden-tab-switch-1280', '/dashboard', (win) => {
      const tabs = () => Array.from(win.document.querySelectorAll<HTMLElement>('[role=tab]'));
      tabs().find((t) => t.textContent?.includes('Library'))?.click();
      win.setTimeout(() => tabs().find((t) => t.textContent?.trim() === 'Studio')?.click(), 1200);
    });
    hidden('hidden-route-change-1280', '/dashboard', (win) => {
      const link = win.document.querySelector<HTMLAnchorElement>('a[href="/"]');
      link?.click();
    });
  });

  after(() => {
    const out = Cypress.env('PROBE_OUT');
    if (out) cy.writeFile(out, { label, at: new Date().toISOString(), results });
  });
});
