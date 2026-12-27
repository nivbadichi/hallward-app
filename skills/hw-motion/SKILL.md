---
name: hw-motion
description: When an interface should move, for how long, on which curve, and what happens when a person asks for less motion. Load it when a design or a build includes transitions, animation or gestures.
---

# hw-motion

## Overview
Motion explains a change. If a person understands the change just as well without it, leave it out. The best motion is felt as speed and order, and nobody mentions it.

## What is required
- The list of moments in the design where something appears, leaves, moves or changes state.
- How often each happens for one person in a day. This decides more than taste does.

## Procedure
1. **Decide whether.** Write the purpose of each motion in a few words: it answers a touch, shows where something came from or went, keeps the eye on a thing that moved, or softens a sudden swap. No purpose, no motion.
   - Many times a day, or started from the keyboard: no motion.
   - Often: colour or opacity only, very short.
   - Now and then, such as a dialog or a message: normal motion.
   - Once, such as a welcome or a finished project: there is room for more, and it can be skipped.
2. **Choose the time.** Small things are fast, large ones a little slower.
   - Answer to a press: 80 to 150 ms.
   - Hover, tip, small menu: 120 to 200 ms.
   - Dialog, side panel, sheet: 200 to 350 ms.
   - Leaving takes about two thirds of the time of entering.
   - Above 400 ms in daily use needs a written reason.
3. **Choose the curve.**
   - Entering, or answering a person: fast start, soft landing (ease-out).
   - Moving from place to place on screen: soft at both ends (ease-in-out).
   - Colour: plain ease. Continuous progress: linear.
   - A slow start on something the person is waiting for feels like delay; avoid it.
   - A spring suits what is dragged by hand, with little or no bounce.
   Keep two or three curves and three durations as tokens for the whole product.
4. **Choose what changes.** Move with `transform` and fade with `opacity`; they stay smooth. Animating width, height, margins or position makes the page lay itself out again. Name the exact properties, never `all`.
5. **Give it a place.** A menu grows from the button that opened it. A panel returns to the side it came from. Things start close to their final size and position, never from nothing. In right to left, side movement is mirrored.
6. **Let people interrupt.** A second press reverses from where things are. Use transitions for states that switch back and forth; keyframes start over. Input is never blocked until a motion ends.
7. **Lists.** If items enter one after another, 30 to 60 ms apart and only the first few. Never on every visit.

## Reduced motion
- Under `prefers-reduced-motion: reduce` remove travel, scaling, parallax and anything that repeats. Keep a short fade or a colour change where it carries meaning.
- The end state is always reached, and no information exists only in the motion.
- Anything that moves by itself for more than five seconds can be paused. Nothing flashes more than three times a second.

## Loading
- Under about 300 ms show nothing. After that, show the shape of what is coming or a clear sign of work.
- Show real progress when it is known. Never show invented progress.

## Done conditions
- Each motion has a row in the spec: trigger, purpose, properties, duration, curve, reduced version.
- It was watched slowed down, interrupted halfway, on a small screen, in both directions, and with reduced motion on.
- Removing any one of them would make something less clear.

## Tips and forbidden actions
- Hover effects belong only to devices that hover: `@media (hover: hover)`.
- A reference's timing may be taken as a feeling ("quick and quiet"), not its signature animation.
- Never take over scrolling, delay content so that it can animate in, or use motion to hurry a decision.
