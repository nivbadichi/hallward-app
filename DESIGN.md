# HallWard: design

The design of the company app, the screens in `app/company/`. The short rules for whoever edits them are in
[the design notes](app/company/DESIGN-NOTES.md). What was learned from other products is in
[the precedents](app/company/PRECEDENTS.md).

The town design this file used to hold is replaced by
[ADR-0052](docs/adr/0052-the-app-is-a-company-with-projects.md). Older records that name its sections (0.1 to 0.8 and on)
mean [this file at the tag v0.3.1](https://github.com/nivbadichi/hallward-app/blob/v0.3.1/DESIGN.md).

## The idea

The project is a line, and the line stops at you. The company moves along it alone. At an approval it stops until the
person lets it through.

The mark of HallWard is the same picture: two posts of a gate with the line running between them. They are also the two
eyes of Douglas.

## The person's path

Eight steps, the same words on every screen:

| Step | Who moves it |
|---|---|
| Opening | The person |
| Questions | The person |
| Did we get it? | The person |
| Writing the spec | The company |
| Approving the spec | The person |
| Build and checks | The company |
| Accepting the result | The person |
| Delivery | The company |

Each project says four things at every moment: where we are, why, what comes next, and what the person will have at the
end of the step.

## The screens

| Screen | Its one job |
|---|---|
| First start | Claude on this computer, language and name, the first project |
| Projects | What is waiting for the person, then everything else |
| Start a new project | The need in the person's own words, and what already exists |
| Questions | Up to five questions, each with its reason |
| This is what we understood | The summary, the assumptions, and two answers |
| Specification | What is known, what is missing, the requirements, the person's answers |
| Examples | What was read on each site and what is done with it |
| Approval | The company's words, the evidence and the checks beside five answers |
| Document | One paper to read slowly |
| Douglas, Company, Usage, Settings | Messages; who works on what; use of Claude and where to stop; language, name and look |

## Colour

All colours are in `styles.css` under `:root`. Every one has a light and a dark value.

- **Yellow means "yours", and only that.** At most one yellow field on a screen: the thing waiting for the person. Small
  yellow marks point at the rest.
- **Green is the company:** the side bar, what is done, what is moving.
- **Red is a fault** and nothing else, apart from the button that stops a project for good.
- **An ochre dashed ring** marks something the company assumed.
- Everything else is neutral.
- A state is always a shape and a word, never a colour alone.

## Type, space and shape

- One family, the system's own (Segoe UI on Windows). Sizes 30, 22, 19, 16 and 15. Weights 400, 600 and 700. Numbers line
  up in columns.
- Space goes in steps of 4. Lines of reading stay under 65 characters.
- Corners are 10 for a surface and 6 for a control. Nothing at rest has a shadow.
- Anything pressed is at least 44 high, apart from small icons and links inside text.

## Motion

Two movements only. A light runs along the stretch being worked on, and a control gives a little when pressed. With
reduced motion neither moves.

## Two languages

- Hebrew runs right to left and English left to right. The layout turns with the language, through logical properties.
- Text written by a person or an agent gets its own direction, so an English address inside Hebrew reads correctly.
- Every word of the screens is in `strings.js`, with the same keys in both languages. A test compares them.

## Words

- Short whole sentences. No internal codes, no long dashes, no emoji. In Hebrew, no gender where the language allows.
- A button says what will happen.
- Only Douglas has a name.
- No progress in percent and no number that was not measured.

## Safety on the screen

- Words from agents and sites go in as text. Documents pass through `doc.js`, which builds elements one by one.
- The address of an example is shown and never opened from the window.
- The page may load nothing from outside and may show no frame. A result opens in the person's own browser
  ([ADR-0054](docs/adr/0054-the-window-opens-the-company.md)).
- Stopping a project asks once more.

## Small screens and settings of the computer

Below 860 wide the side bar becomes a bar at the bottom and the eight steps become one line of words. The page follows
the computer's light or dark setting unless the person chooses one. It keeps its shapes in high contrast mode.

## Known gaps

- The Usage screen says no work starts when usage cannot be read. The engine goes on working.
- "Approve with a change" says the company continues. The engine makes the change and asks for the same approval again.
- At the approval of the result there is no button yet to open the product. It appears after delivery.
- Douglas's screen says he passes on what he is told. Messages are only kept.

## After a change

```
node app/company/build.mjs --preview
node --test app/company/test/screens.test.mjs
```
