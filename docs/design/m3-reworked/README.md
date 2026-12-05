# M3 reworked: "Instrument", in POSTL's own colours

Proposal for the human to pick. Nothing here is built; `src/` and `COMPANY.md` are unchanged.

Open the mocks with the dev server running (the Google Fonts need the network, so file:// renders in fallback fonts):
- `http://localhost:3005/docs/design/m3-reworked/landing.html` (add `?theme=dark` for Velvet)
- `http://localhost:3005/docs/design/m3-reworked/studio.html` (add `?theme=dark` for Velvet)

The button in the header switches between Harbour (light) and Velvet (dark). On the landing page, "Generic AI draft" shows the "Off voice" state.

## Which direction and why

**Direction B, "Instrument", reworked.** The striped logo is three equal colour bands. B's half-gauge with marks at 60 and 80 is also a three-band scale, so the logo and the Voice Match dial now share one structure. B is built for one accent plus a scale, so two of each palette's three colours get a fixed job (score states) without breaking "one accent". A only has room for one colour on a thin ring, so the other two would have been decoration. B's cool paper also suits Harbour, and its readout feel suits Meridian, which already draws ruler marks and a mono readout in these same six colours.

What changed from the B you saw: ultramarine is gone, the display face is lighter in width and weight, the gauge track is a thin line under a thick fill, and the score states are coloured chips instead of more ink.

## Colour roles

The roles depend on position, not on the colour, so they are the same in both themes. They line up with today's `--c1/--c2/--c3` in `src/index.css`, which keeps the engineer's mapping simple:

| Slot | Harbour (light) | Velvet (dark) | Job |
|---|---|---|---|
| **c2: the signature accent** | sea green `#2fa58a` | tangerine `#ff8f45` | Voice Match dial fill and primary actions. Nothing else. |
| **c3: "you"** | lime `#d6f04c` | gold `#e6b84e` | "Sounds like you" chip (80+) and the highlight on "like you" in the hero |
| **c1: "close"** | sky `#8cc8ee` | crimson `#a3213f` | "Close" chip (60–79) and text selection |
| All three | | | The logo's stripes, the 4 px stripe along the top of the Voice Match card (and nowhere else), Meridian |

**Rule: the six palette colours are only ever fills.** Text is always ink or muted. "Off voice" (under 60) is a neutral outline chip. Platform Fit and every other score stay ink-only.

## Tokens and contrast

Contrast is WCAG 2.x, worked out from sRGB relative luminance. Text needs 4.5:1. Controls, focus and the dial fill need 3:1.

### Harbour (light)

| Role | Hex | Contrast |
|---|---|---|
| Background (paper) | `#ffffff` | |
| Sunken (inputs, alternate sections) | `#f4f6f5` | |
| Card surface | `#ffffff` | |
| Ink (text) | `#0e1a1f` | 17.7 on bg · 16.3 on sunken |
| Muted text | `#4a5a60` | 7.2 on bg · 6.6 on sunken |
| Control border | `#7a8a8f` | 3.6 on bg · 3.3 on sunken |
| Hairline / dial track (decorative) | `#d5dedc` | carries no meaning |
| Focus ring (2 px, 2 px offset) | `#0e1a1f` | 17.7 |
| **Accent** sea green | `#2fa58a` | dial fill 3.05 on white cards (the dial goes on white only; it is 2.8 on sunken) · ink label on accent button **5.8** |
| "You" lime | `#d6f04c` | ink on lime 13.9 (1.3 against white, so it is a fill only) |
| "Close" sky | `#8cc8ee` | ink on sky 9.8 (1.8 against white, so it is a fill only) |

### Velvet (dark)

| Role | Hex | Contrast |
|---|---|---|
| Background (near-black, warm) | `#120c0e` | |
| Sunken | `#170f12` | |
| Card surface | `#1c1316` | |
| Ink (text) | `#f7eee3` | 16.9 on bg · 15.9 on surface · 16.4 on sunken |
| Muted text | `#b8a89d` | 8.4 on bg · 7.9 on surface · 8.2 on sunken |
| Control border | `#7a6a64` | 3.8 on bg · 3.5 on surface · 3.7 on sunken |
| Hairline / dial track (decorative) | `#3a2a2f` | carries no meaning |
| Focus ring | `#f7eee3` | 16.9 / 15.9 |
| **Accent** tangerine | `#ff8f45` | dial fill 8.0 on surface · near-black `#120c0e` label on accent button **8.5** |
| "You" gold | `#e6b84e` | near-black on gold 10.5 |
| "Close" crimson | `#a3213f` | paper `#f7eee3` on crimson 6.4 (2.6 against the background, so never a thin line) |

The derived tints in today's CSS (`--cN-soft`, `--cN-ink`) are no longer used by the UI. Meridian keeps its own ink array (`src/lib/meridian.js:272-273`).

## Type

- **Display: Bricolage Grotesque** 700, `wdth` 88, tracking −0.035em. Used for headlines (84 / 44 / 36 px; 44 px at 375) and the Voice Match number (`wdth` 80, 56–68 px).
- **UI: Geist**, 15/1.55 body, 13 small, 12.5 for the "what this measures" lines.
- **Geist Mono 12** for the kicker, the dial's 60/80 labels, the score bands and the draft-tab scores. This echoes Meridian's mono readout.
- The build will self-host the fonts for the Content Security Policy. The mocks load them from Google.

## Spacing and shape

The scale uses steps of 4: 4, 8, 12, 16, 20, 24, 32, 40, 56, 72/80. Corner radius is 8 for inputs, 10 for buttons, 12 for cards and fully round for chips. Lines are 1 px hairlines with no shadows, blur or gradients. Minimum tap height is 44 px for buttons and 36 px for header controls.

## The Voice Match dial

It is a half gauge from 0 to 100. A 4 px track runs under a 16 px accent fill, with ink marks and mono labels at 60 and 80. The number sits inside the arc, and a coloured state chip sits under it. The Studio card adds a band legend: Off voice 0–59, Close 60–79, Sounds like you 80+. Every card says what Voice Match measures and that it doesn't predict reach or engagement. The state is always written out, so colour is never the only signal.

## The logo and Meridian

- **Logo: unchanged.** It is the 28 px rounded square in three vertical stripes with the mono "P" chip, next to the Geist "POSTL" wordmark, as in `src/components/Navbar.tsx:66-74`. It takes Harbour's or Velvet's stripes from the theme, as it does today.
- **Meridian: unchanged in behaviour and look** (spec 023). Its colour arrays are already exactly these six colours. With the mesh gone, its ruler and marks sit on a plain background and read more cleanly. The landing mock shows only where its ruler sits (right margin, 1280 px and up). The real canvas isn't drawn in the mock.

## What changes from today

1. The drifting gradient mesh, grain and frosted glass go (`.mesh`, `.frost`, `backdrop-filter`). Surfaces become solid paper-white or near-black.
2. Colour weighting changes from three equal colours (3:3:3) to one accent plus two colours with fixed jobs.
3. Harbour's primary action changes from the derived `#0b6e59` with white text to the exact sea green `#2fa58a` with ink text.
4. Velvet's highlight moves from crimson to gold. Crimson now marks "Close" and text selection.
5. Headlines and the dial number change from Geist to Bricolage Grotesque.
6. Voice Match becomes the half gauge everywhere a voice score appears.

These stay the same: the logo, both palettes, the Harbour light / Velvet dark pairing, Meridian, and all copy rules.

## Screenshots

Full-page captures at real size (headless Electron, fonts loaded), in `screens/`:

| File | What |
|---|---|
| `landing-harbour-1280.png` / `landing-velvet-1280.png` | Landing, light / dark, desktop |
| `landing-harbour-375.png` / `landing-velvet-375.png` | Landing, light / dark, phone |
| `studio-harbour-1280.png` / `studio-velvet-1280.png` | Studio with a draft and Voice Match, light / dark, desktop |
| `studio-harbour-375.png` / `studio-velvet-375.png` | Studio, light / dark, phone |

The mocks themselves open on the dev server at `/docs/design/m3-reworked/landing.html` and `studio.html` (add `?theme=dark` for Velvet).

## Open questions for the human

1. **Accent per theme.** Is sea green (Harbour) and tangerine (Velvet) the right signature? Lime is the most striking Harbour colour, but it is only 1.3:1 on white, so a lime dial would need a dark dial face in light mode.
2. **The "like you" highlight** in the hero (lime / gold). It is the only palette colour outside Voice Match and the logo. Keep it or drop it?
3. **Crimson for "Close" in Velvet.** It can read as a warning. The alternative is to colour only "Sounds like you" and show Close and Off voice as neutral outlines.
4. **Wordmark.** Keep "POSTL" in Geist next to the striped mark, as now, or set it in Bricolage to match the headlines? The stripes stay either way.
5. **On phones, Voice Match sits under the draft.** The draft tab shows the number (for example "Draft 1 81"). Should the dial move above the draft at 375 px instead?
