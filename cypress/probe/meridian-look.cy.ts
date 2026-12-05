// Spec 023: "the look is kept". Scrolls each page slowly in headless Electron, samples the Meridian
// canvas (canvas.mrd-hud) every few frames and records how many samples had anything drawn, plus a few
// mid-scroll screenshots. Lives outside cypress/e2e so `npm run test:e2e` never runs it.
//
//   npx cypress run --browser electron --spec cypress/probe/meridian-look.cy.ts \
//     --config specPattern=cypress/probe/**/*.cy.ts,baseUrl=http://localhost:3005,video=false \
//     --env PROBE_OUT=<absolute path to a .json file>
//
// Screenshots land in cypress/screenshots (git-ignored).

const results: Record<string, unknown> = {};

function sampleScroll(key: string) {
  cy.wait(2000);
  cy.window().then({ timeout: 60000 }, (win) => {
    return new Cypress.Promise<void>((resolve) => {
      const canvas = win.document.querySelector<HTMLCanvasElement>('canvas.mrd-hud');
      const ctx = canvas?.getContext('2d');
      const max = win.document.scrollingElement!.scrollHeight - win.innerHeight;
      let frame = 0, samples = 0, drawn = 0, maxPainted = 0;
      const started = win.performance.now();
      win.scrollTo(0, 0);
      const step = () => {
        frame++;
        win.scrollBy(0, 6);
        if (ctx && canvas && frame % 6 === 0) {
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let painted = 0;
          for (let i = 3; i < data.length; i += 16) if (data[i] > 20) painted++;
          samples++;
          if (painted > 0) drawn++;
          maxPainted = Math.max(maxPainted, painted);
        }
        if (win.scrollY >= max - 1 || frame > 1500 || win.performance.now() - started > 40000) {
          results[key] = { canvas: !!canvas, samples, samplesWithDrawing: drawn, maxPaintedPerSample: maxPainted, scrollMax: max, reachedY: Math.round(win.scrollY), frames: frame };
          resolve();
        } else win.requestAnimationFrame(step);
      };
      win.requestAnimationFrame(step);
    });
  });
}

function shots(key: string) {
  for (const frac of [0.3, 0.6]) {
    cy.window().then({ timeout: 20000 }, (win) => {
      const max = win.document.scrollingElement!.scrollHeight - win.innerHeight;
      win.scrollTo(0, Math.round(max * frac) - 200);
      return new Cypress.Promise<void>((resolve) => {
        let n = 0;
        const step = () => { win.scrollBy(0, 5); if (++n < 40) win.requestAnimationFrame(step); else resolve(); };
        win.requestAnimationFrame(step);
        win.setTimeout(resolve, 5000); // rAF can pause while Cypress takes a screenshot
      });
    });
    cy.screenshot(`${key}-mid-${Math.round(frac * 100)}`, { capture: 'viewport' });
  }
}

describe('Meridian look (spec 023)', () => {
  for (const [w, h] of [[1280, 800], [375, 812]] as const) {
    it(`Landing and dashboard at ${w}`, () => {
      cy.viewport(w, h);
      cy.visit('/');
      sampleScroll(`landing-${w}`);
      shots(`landing-${w}`);
      cy.readFile('scripts/emulator-seed.json', { log: false }).then((seed) => {
        cy.visit('/login');
        cy.get('#login-email').type(seed.email, { log: false });
        cy.get('#login-password').type(seed.password, { log: false });
        cy.get('button[type=submit]').click();
        cy.location('pathname', { timeout: 20000 }).should('include', '/dashboard');
      });
      sampleScroll(`studio-${w}`);
      shots(`studio-${w}`);
      cy.contains('[role=tab]', 'Library').click();
      sampleScroll(`library-${w}`);
      shots(`library-${w}`);
      cy.contains('[role=tab]', 'Your Voice').click();
      sampleScroll(`voice-${w}`);
    });
  }

  after(() => {
    const out = Cypress.env('PROBE_OUT');
    if (out) cy.writeFile(out, { at: new Date().toISOString(), results });
  });
});
