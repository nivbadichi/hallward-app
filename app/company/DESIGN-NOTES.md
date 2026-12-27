# Design notes: the company's screens

**The idea.** The project is a line, and the line stops at you. The company moves along it alone; at a gate it stops until the person lets it through. The two posts of a gate with the line running between them are also the mark of HallWard, and the two eyes of Douglas.

## Colour (all in `styles.css`, `:root`)

- **Yellow `--you` means "yours", and only that.** One yellow field on a screen at most: the thing waiting for the person. Small marks for the rest.
- **Green `--shell`, `--work`** is the company: the side bar, what is done, what is moving. `--bad` is for a fault only. `--guess` marks something the company assumed.
- `--ground`, `--surface`, `--ink`, `--ink-2`, `--rule`, `--edge` are the neutrals. Every token has a light and a dark value (`light-dark()`), and `data-theme` on `<html>` can fix one.
- A state is always a shape and a word, never a colour alone.

## Type, space, shape, motion

- One family, the system's (Segoe UI). 30 for the page title, 22 for the yellow field, 19 for a section, 16 for text, 15 for notes, 13 only in the phone's bar. Weights 400, 600, 700. Numbers are tabular.
- Steps of 4: 8 and 12 inside a thing, 28 to 32 between things, 40 between columns. Lines of reading stay under 65 characters.
- Corners: 10 for a surface, 6 for a control. No shadow on anything at rest, only on the passing note.
- Two movements: a light runs along the stretch being worked on, and a control gives a little when pressed. With reduced motion, neither moves.

## Parts

- `.path`: the eight steps. `.gate` is a step of the person, `.run` a step of the company; `done`, `now`, `turn`, `rest`, `todo`.
- `.yours`: the yellow field. It holds one thing and one main button.
- `.where`: where we are, why, what is next, what you will have.
- `.q`: one question with its reason, choices, the recommended one with its reason, "I don't know, choose for me", and free words.
- `.decide`: the five answers. Approve is a button; the others open first, and stopping asks once more.
- `.mark`, `.rows`, `.spec`, `.ref`, `.sheet`: a state, a list, the specification, an example that was read, something to read slowly.

## Words

- Everything the screens say is in `strings.js`, Hebrew and English with the same keys. A test compares them.
- Short whole sentences, second person without gender where Hebrew allows. No internal codes, no long dashes, no emoji. A button says what will happen.
- Only Douglas has a name. Everyone else is a role, with the plain name in `strings.js` (`roles`).
- No number that was not measured, and no percentage of progress.

## Rules for whoever changes this

- Words from agents go in as text. Documents pass through `doc.js`, which builds elements. No `innerHTML`.
- An address of a reference is shown, never opened. A colour from a reference must match `COLOUR` before it reaches a style.
- Use logical properties (`inline-start`), and give each text its own direction with `t()` or `say()`.
- Anything pressed has `data-act`, and `data-id` where there is more than one.
- After any change: `node app/company/build.mjs --preview`, then `node --test app/company/test/screens.test.mjs`.
