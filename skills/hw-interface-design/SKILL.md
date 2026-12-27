---
name: hw-interface-design
description: How the UI role designs a screen that is clear, has a character of its own, works in every state, is accessible and is right in both Hebrew and English. Load it for the design stage and for design review.
---

# hw-interface-design

## Overview
A good screen answers three questions at a glance: where am I, what matters here, what can I do. Decide those first. Colour and type then make the answer visible.

## What is required
- The confirmed specification, the client's brand if there is one, and the record of references with their take, change and drop points.
- Real content, or content of realistic length. A design made with filler text is not finished.

## Procedure
1. **One idea.** Write one sentence that says what the design should feel like for these users and why. Reject any choice that does not serve it. If the sentence fits any product, it is too general.
2. **Hierarchy.** Name the one main action of each screen; only it gets the strongest treatment. Order the rest in two more levels, no more. Use size, weight, space and position before colour. Test: blur the screen, the main thing must still be found.
3. **Type.** One or two families, with real Hebrew letters if Hebrew is used. Five or six sizes on a clear scale. Body text 16px or more, line height about 1.5 for text and 1.1 to 1.25 for headings, 45 to 75 characters a line. Numbers in tables line up.
4. **Colour.** Neutrals do most of the work and one colour means action. Success, warning and error keep their meaning everywhere and never rely on colour alone. Name colours by role, not by hue. Design dark mode as its own set, not as an inversion.
5. **Spacing.** One step (4 or 8) for everything. Space inside a group is smaller than space between groups; that alone often removes the need for boxes and lines. A frame needs a reason.
6. **States.** For every part: resting, hover, focus, pressed, disabled, loading. For every screen: empty, one item, very many, long names, partial failure, no connection, no permission. An empty state says what will be here and offers the first step. An error says what happened and what to do now, next to where it happened, and keeps what the person typed.
7. **Words.** Buttons name the result ("Save the menu"). The same thing has the same name everywhere. Plain, short, without blame.
8. **Right to left.** Define sides as start and end, never left and right. Mirror the layout, back and forward arrows and progress. Do not mirror clocks, media controls, logos, charts of numbers, phone numbers or code. Keep English words, numbers and prices inside Hebrew text in their own direction, and check the punctuation at their edges. View every screen in both directions.
9. **Small screens first.** Design at 390 wide, then widen. Touch targets are at least 44px with space between them. Nothing depends on hover. No page scrolls sideways.

## Accessibility floor
- Contrast at least 4.5:1 for text, 3:1 for large text, controls and the focus mark.
- Everything works from the keyboard, in reading order, with a visible focus mark.
- Every field has a visible name; a hint inside the field does not replace it.
- Headings in order, one main heading, landmarks, a description for every picture that carries meaning.
- Text can grow to 200% without loss, and zoom is never blocked.

## Done conditions
- The spec holds the tokens, each screen at 390 and 1440, and all the states above.
- Two real directions were shown where the process asks for a choice, and they differ in idea, not only in colour.
- Contrast was measured, not guessed, and the numbers are written.
- Each point taken from a reference is named, and nothing distinctive of another site was carried over.

## Tips and forbidden actions
- Signs of a machine-made page: a purple gradient, three equal cards with icons, everything centred, everything rounded, a badge over every title, vague slogans. Each needs a reason or goes.
- Remove one thing from every screen before hand-over and see whether it is missed.
- Never lower the accessibility floor, change a requirement, use invented figures or reviews, or hide a cost or a consequence from the user.
