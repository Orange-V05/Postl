// Spec 023 criterion 8: with prefers-reduced-motion, everything is visible at once and Meridian draws
// nothing. Emulates the media feature through the browser's debugger protocol (headless Electron).
// Lives outside cypress/e2e so `npm run test:e2e` never runs it.
//
//   npx cypress run --browser electron --spec cypress/probe/meridian-reduced.cy.ts \
//     --config specPattern=cypress/probe/**/*.cy.ts,baseUrl=http://localhost:3005,video=false

function reduceMotion(on: boolean) {
  return Cypress.automation('remote:debugger:protocol', {
    command: 'Emulation.setEmulatedMedia',
    params: { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] },
  });
}

/** Text-bearing elements in the viewport whose effective opacity is below 0.8. */
function hiddenText(win: Window) {
  const out: string[] = [];
  for (const el of Array.from(win.document.querySelectorAll<HTMLElement>('h1,h2,h3,p,li,label,button'))) {
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > win.innerHeight || r.width === 0 || !el.textContent?.trim()) continue;
    // Meridian leaves [data-meridian-ignore] alone; anything faded there is the app's own animation.
    if (el.closest('[data-meridian-ignore]')) continue;
    // A disabled control is dimmed on purpose (the Generate button while the prompt is empty).
    if (el.closest(':disabled')) continue;
    let op = 1;
    for (let n: HTMLElement | null = el; n; n = n.parentElement) op *= Number(win.getComputedStyle(n).opacity);
    if (op < 0.8) out.push(`${el.tagName} "${el.textContent.trim().slice(0, 30)}" ${op.toFixed(2)}`);
  }
  return out;
}

describe('Meridian with prefers-reduced-motion (spec 023)', () => {
  after(() => reduceMotion(false));

  const pages: Array<[string, string]> = [['Landing', '/'], ['Studio', '/dashboard']];
  for (const [w, h] of [[1280, 800], [375, 812]] as const) for (const [name, path] of pages) {
    it(`${name} at ${w}: no canvas, no decode, text visible while scrolling`, () => {
      cy.wrap(null).then(() => reduceMotion(true));
      cy.viewport(w, h);
      if (path === '/dashboard') {
        cy.readFile('scripts/emulator-seed.json', { log: false }).then((seed) => {
          cy.visit('/login');
          cy.get('#login-email').type(seed.email, { log: false });
          cy.get('#login-password').type(seed.password, { log: false });
          cy.get('button[type=submit]').click();
          cy.location('pathname', { timeout: 20000 }).should('include', '/dashboard');
        });
      }
      cy.visit(path);
      cy.window().then((win) => expect(win.matchMedia('(prefers-reduced-motion: reduce)').matches).to.equal(true));
      cy.wait(1500);
      cy.window().then({ timeout: 30000 }, async (win) => {
        const max = win.document.scrollingElement!.scrollHeight - win.innerHeight;
        const problems: string[] = [];
        for (let y = 0; y <= max; y += Math.round(win.innerHeight * 0.6)) {
          win.scrollTo(0, y);
          // one frame later: anything Meridian hid would still be hidden
          await new Promise((r) => win.requestAnimationFrame(() => win.requestAnimationFrame(r)));
          if (win.document.querySelector('canvas.mrd-cv')) problems.push(`canvas at y=${y}`);
          if (win.document.querySelector('.mrd-c')) problems.push(`decode spans at y=${y}`);
          for (const t of hiddenText(win)) problems.push(`y=${y}: ${t}`);
        }
        expect(problems, problems.join('\n')).to.have.length(0);
      });
    });
  }
});
