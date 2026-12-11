# Brand: RoundPath.tech

Carried over from the original RoundPath.tech site. Tokens live in `src/app/globals.css`.

## Voice

Confident, fast, plain. A work tool for founders and investors: state what happens and
what it costs, never hype. Sentence case everywhere. No claims the product cannot back.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `--brand-navy` | #0F172A | #0F172A | Hero and dark bands, ink |
| `--brand-blue` / `--acc` | #0052FF | #5B8CFF | Actions, links, focus |
| `--brand-cyan` | #00C6FF | #00C6FF | Accent on dark bands |
| `--brand-purple` | #8A2BE2 | #A66BFF | End of the gradient |
| `--brand-gradient` | cyan → blue → purple, 135° | | Primary buttons, progress, highlights |
| `--bg` / `--zone` / `--card` | #FFFFFF / #F8FAFC / #FFFFFF | #0B1020 / #111A2E / #0E1526 | Grounds |
| `--ink` / `--mute` | #0F172A / #475569 | #E8ECF6 / #A3ADC4 | Text (both pass WCAG AA) |

## Type

Montserrat 700–800 for display (matches the wordmark), Inter 400–600 for text, both via
`next/font`. Numbers use tabular figures (`.num`).

## Shape

Cards 14–18px radius, 1px `--line` borders, soft navy shadows. Dark bands end with a 4px
brand-gradient rule. One purposeful motion per view, off under `prefers-reduced-motion`.
