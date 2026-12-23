# HallWard: the design file

How the app looks, moves and speaks. Written from what the design page
(`app/design/first-page.html`, built from `app/design/arena.src.html`) already
does, after the owner affirmed that look on 2026-12-02. A new screen is checked
against this file; where a screen and this file disagree, one of them is wrong
and is fixed in the same change. What the product is and who it is for is in
`PRODUCT.md`.

**Status.** The arena view and the three places added after it (talking to the lead,
running the town, memory) are affirmed by the owner (2026-12-02). Changing the day's ceiling and
adding and retiring an agent are drawn and wait for his word on their look. Pairing the app with the server
(2026-12-03) is drawn as one plain screen that a computer shows before it is paired, plus a list of paired
computers in Run the town, and waits for his word on its look. Talking only through Douglas (2026-12-03: every
question comes as a message from Douglas in the talk, and every job carries his brief) follows the owner's ruling
and waits for his word on its look. The work (2026-12-03: the day's project shown as the thing being made, its plan,
its saved points and the owner's last word) follows his "Yes, build it" and waits for his word on its look. Everything
runs on stand-in data.

## 0. City first (the owner's word, 2026-12-06)

The owner rejected the screens of request 107 ("way too much text") and set a new direction. This section
supersedes, for the main screen, section 2 (the game bar, the row of places and the panels beside the city),
sections 4 and 5 for the windows (dark panels, small monospace), the place plates over the world in section 3,
and section 10 (its words "yard, arena, purse" are now banned as labels). The 3D arena city with its pixel finish
stays as it is.

- **The city is the screen.** It fills the window edge to edge. No top bar, no row of places, no side panel, no
  roster, no footer paragraph. The old places (The work, Talk to Douglas, Run the town, Memory, Under the hood)
  are not reachable from this screen; their code stays in the page, hidden.
- **Three tools in the top-left corner**, a drawn sign and one word each: Projects, Budget, Team. Each opens one
  small light window under it; Escape, the close sign or a touch outside closes it, and the focus goes back to the tool.
  - Projects: projects (name, one bar, a percent) and routines (name, a repeat sign, "Today 2/3") in one list; the
    repeat sign is the only thing telling them apart. A project opens to its steps, a short name and a state sign each
    (done, working, waiting, yours); a routine opens to Today and Tomorrow.
  - Budget: today's spend against the day's limit ("$1.30 / $3.00") with one bar, then one small bar per agent.
  - Team: each agent's colour mark, name and role. A row opens that agent's card (the keyboard path to everyone).
- **Touch an agent.** The names over the figures are buttons. Douglas opens a talk bubble beside him: his lines, one
  input ("Message Douglas") and a send sign. Any other agent opens a card beside it: name, role, what it does now in a
  few words with a percent, its skills as tags, and its own input. Douglas is told of every such talk, and the card
  does not say so: the owner's word of 2026-12-06 is that it goes without saying, since Douglas oversees everyone.
  Replies are one short line.
- **When Douglas needs the owner**, his name over the figure turns amber with a small square, and the Team sign
  carries an amber square. His bubble holds his one-line ask; the owner answers in his own words; Douglas reads back
  in one line ("So: publish Friday, not today. Right?") with two one-word buttons, Right and No. No sends the words
  back into the box.
- **One line at the foot**: "Today · 3 done · 1 decided · $1.30". A small "Stand-in data" tag sits in a corner.
- **When the 3D cannot start**, a flat plan of the city takes its place with the seven names in a ring, "3D off"
  under the middle, and every tool and talk still works.
- **Look of the windows.** Light, from the city's own sand and stone: paper `#fbf6ea`, well `#f0e6d1`, stone
  `#d6c5a3`, ink `#2a241c`, mute `#685c49`; progress in the grass green `#3f7a3a`; amber `#f2b632` still means
  only "this is yours" (Douglas's ask, the owner's own lines, input and send). Square corners, a soft shadow
  tinted to the sand instead of the hard offset. Type is the system sans at 15px (titles 17px, numbers tabular),
  clearly larger than the old 10 to 12px monospace. Signs are square pixels drawn in inline SVG, never an icon
  library or emoji.
- **Motion.** A window opens from what was touched: 170ms, `cubic-bezier(.23,1,.32,1)`, from 96% scale and no
  opacity; a new line in a talk the same. Reduced motion: a 120ms fade only. The camera no longer drifts by itself,
  so a card stays beside its figure. Nothing loops for decoration.
- **Words on this screen.** Titles are titles (one to three words); buttons are one word or a sign; ordinary names
  (Projects, Budget, Team, Right, No); never purse, seal, slip, sides, town or arena as a label; no label starts
  with "the"; no full sentence anywhere except what Douglas or an agent says in a bubble, one short line each.
- **Nothing first-time on this screen**: no pairing, no computers, no sign-in, no ceilings to set. That belongs to
  the first start (section 0.1), which runs once, before this screen: in a browser only behind its switch, in the app as its front door (0.6).
- **Reading the owner's answer** (fix round, 2026-12-06). While Douglas's ask is open, a message is its answer only
  when it names a day or is a bare yes or no; anything else ("fix the login bug") is an ordinary request, routed as
  usual, and the ask stays open with its amber mark. The words are read clause by clause: a clause with a "no" word
  (not, don't with either apostrophe, never, too soon...) refuses its days, the first other day typed is the pick. So
  "today is too soon, Friday" reads back Friday, and "Don't publish today" asks "Not today. Which day, then?". After
  the read-back the focus stays in the box; Right and No are reached by Tab, so Enter twice never confirms.
- **Requests.** Routing matches whole words ("postpone" is not a post). A free agent starts the stand-in job at
  once ("On it."); a busy one adds it to its own queue ("Next in line."), never in the slot a project step uses; an
  agent whose day is spent says so. The job shows on the card as "Your request".
- **Amber only where he can act.** The price page's "Your OK" step is amber while the ask is open, and touching it
  opens Douglas's talk; a step waiting on him with no action on this screen shows as waiting.
- **Names over the figures.** Douglas's name is placed first and is never covered by another; a name that would sit
  on one already placed, or under the day line, the tools or the corner tag, is lifted once above it, else it hides
  until the figures part (Douglas's is always lifted, never hidden by another); a name under an open window hides. A card for a figure off screen, or opened while the city loads, sits at a fixed spot at the top right.
- **Focus ring** on the light windows and the names: 2px dark amber `#8a5a00` (about 5.6 to 1 on the paper).
- **When the 3D fails the console stays silent** on purpose: the walk requires a clean console. The reason is kept
  on the stage element (`data-why`) for anyone inspecting the page. "Next" starts the next day and resets the day
  line (done, decided, spend); "City" returns the camera.

## 0.1 First start, stages 1 to 4 of 9 (2026-12-06)

What a new person meets before the daily screen. All nine stages are drawn: stages 1 to 4 here, stages 5 to 9
(switching the team on, the daily budget, one link, a first job, the person's own daily screen) in section 0.2.

- **The switch.** `?start` opens the first start; without it the page in a browser is exactly the daily screen of section 0 (in the app the first start needs no switch: 0.6).
  `?start=new` forgets what was saved and begins at stage 1. It combines with `?no3d`.
- **The laws.** It is one talk with Douglas inside the city, never a form or a settings page. One thing at a time,
  and nothing is asked before it is needed. The city is the progress meter: it starts calm and a little dim and
  brightens a step with each finished stage; joined agents walk in and their yards light up. Each finished stage is
  saved under one key (`hallward.start`, in memory when storage is refused); coming back opens the first open stage
  with Douglas saying where it stopped, and the joined agents already in their yards. It happens once. Stages 4, 5
  and 6 cannot be skipped; the others accept "Later".
- **During the first start** no stand-in jobs run (only the first job of stage 8), no bouts, no cheering crowd, no clock, no wandering, no ask from Douglas. The
  three tools, the day line, the camera buttons, the place plates and the old places are hidden; an agent that has
  not joined is hidden with its name, its yard grey and its flags down. "Stand-in data" stays. The stands of the arena start empty and fill a little with every finished stage.
- **The count** stands where the day line was: nine small squares (finished ones green, the current one outlined),
  "2/9" in tabular figures and one word (Hello, You, Team, Rules, Power, Budget, Link, Task, Ready). Screen readers hear "Start, stage 2 of 9:
  You" once per stage. Douglas's name is amber with its square whenever touching him is the next step.
- **1 Hello.** Only Douglas, in the middle of the arena floor, the camera close. A small speech bubble over his name
  (paper, square corners, a small square tail): "Hi. I'm Douglas. I run your team." Touching him opens his talk.
- **2 You.** Three questions, one at a time, in one box: what to call you (24 letters at most), what you do and what
  you want help with first (60 each). Douglas reads the answers back in one line, cleaned lightly ("So, Dana: you're a
  teacher and want help with grading exams. Right?"), or quoted as typed when they cannot be turned safely. Right
  saves; No asks "Which part?" (Name, Work, Help) and asks that question again with the old words in the box. The
  focus stays in the box after the read-back, so Enter twice never confirms. "Later" skips with "Fine. Ask me any
  time." and a default team.
- **3 Team.** Two or three agents chosen by whole words in the answers (posts, shop: Pippa; money, orders: Rupert;
  code, site: Nigel; study, student, exam: Ambrose; plan, email: Prudence; contract, privacy: Sterling; filled with Prudence
  then Pippa). The camera frames Douglas and the yards of those chosen (lifted on a narrow screen, where the talk covers the lower half); each walks in from the edge of the city behind its own yard, introduced in one
  line ("This is Pippa. Posts and replies."), and its yard lights as it arrives. Then "Touch one to say hello." A card
  in the first start has no input and no percent: name, role, "Waiting" and its skills. When one card was opened and closed and all have
  arrived, Douglas says "The others join when a job needs them." and the rules open by themselves (if another card is open at that moment it stays, and Douglas's amber mark leads). A screen reader hears the line of Douglas's small bubble on his name. "Later" during the
  walk places everyone at once.
- **4 Rules.** "Three things we never do without your yes." Three rows with drawn signs: Spend (a coin), Send, post
  (an envelope), Delete (a cross). Then: "Your things stay on this computer." This is the owner's ruling of
  2026-12-06 ("isn't it obvious?"): **a person's things and projects are kept on the person's own computer.** A phone
  is wanted later and is not drawn. One button, "Agreed"; no Later. Closing the talk leaves the stage open with Douglas amber.
- **After Agreed** Douglas says "Agreed. Next, I switch your team on.", the count reads 5/9 Power, and after a beat
  stage 5 follows in the same talk (section 0.2).
- **Look and motion** are the windows and timings of section 0. The city's filter eases over 0.9s per stage; with
  reduced motion it changes at once, agents appear in place one after another, and Douglas's name does not pulse
  (otherwise it pulses once and stops). Without the 3D, the flat plan shows only Douglas in the middle, then the
  joined names.

## 0.2 First start, stages 5 to 9 (2026-12-06)

Built on the owner's "build them" after he saw stages 1 to 4. **Everything here is stand-in: nothing leaves the
page.** No network request, no window or tab opens, no real sign-in, no real use of a key. The laws, the switch,
the saved state, the count, the windows, colours, type, signs and motion are those of sections 0 and 0.1.

- **5 Power (cannot be skipped).** Douglas: "Your team needs a key to think." and "It is yours. You pay only for
  what you use." Under his lines a short ladder of four steps, each a drawn sign, one or two words and one one-word
  button; only the current step can be pressed, done steps carry a green check, later ones are dim, and Douglas says
  one line for the current step. Open page ("Open": in the real app the provider's key page opens in the person's
  own browser; here a short beat with "Opening"), Make key ("Done"), Set limit ("Done": "Nothing can pass it."),
  Paste key (one password box outside any form, marked for password managers to leave alone and emptied if the page is left, "Your key", 200 at most, and "Test"). A key under 8 characters after trimming:
  "That looks too short. Try again.", the box keeps the focus. Otherwise about a second of "Testing" with the waiting
  sign (the same wait with reduced motion, without the blink), then "It works. Your team is on."
- **The key is never kept.** It is never written to storage or the saved state, never logged, never put in the page
  outside its one box, never in the address, never announced. Only its length is read; the box is emptied and
  removed before the test's beat, and emptied when the talk is closed. The box is no form and has no name, so nothing
  is submitted. The saved state keeps only that the team is on and the step reached. With no "Later", closing the
  talk leaves stage 5 at the step reached, the city stays quiet and Douglas keeps his amber mark.
- **The city switches on** when the test passes: the one big moment of the first start. The dimming filter eases to
  full colour over 0.9s, the stands fill over about 0.9s, and Douglas and those who joined cheer once. With reduced
  motion it is instant. From stage 6 on, and on every return, the city is fully on.
- **6 Budget (cannot be skipped).** "I suggest $3 a day. Enough for a few small jobs." A stepper: a minus sign, the
  number ("$3 a day", tabular, whole dollars 1 to 20) and a plus sign; the signs are buttons named Less and More, the
  number is a spin button that answers the arrow keys, Page Up and Down, Home and End. At 1 and at 20 the sign greys
  and does nothing. "Set" (amber), then "When it runs out, work stops until morning. I tell you in one line."
- **7 Link.** One link, chosen by whole words in the stage-2 answers: instagram, post, social, shop, followers give
  Instagram; mail, email, inbox, letters give Mail; anything else, or stage 2 skipped, gives Calendar. "The first job
  needs your Instagram." Two rows with signs of what the team can do there (Reads posts, Writes drafts / Reads mail,
  Writes drafts / Reads dates, Adds events), then "Nothing goes out without your yes." Connect (amber): a beat of
  "Connecting", then "Linked. Cut it any time, under Team." Later: "Fine. I ask when a job needs it." and no link.
- **8 Task.** A small job by the first agent who joined, checked by the second: Pippa three post drafts, Rupert a
  price list, Nigel a site check, Prudence a plan for this week, Ambrose a study plan, Sterling a privacy check.
  "A small first job: ..." and "Ready means: three drafts, checked by Sterling." Go (amber) or a quiet Later. Go
  closes the talk so the city is seen: the worker works in its yard with its percent rising on its name over about
  eight seconds, then the checker walks over on the road, as a hand-over for a check does, and checks; then the talk
  opens by itself, takes the focus and is announced (if a card is open at that moment it stays and Douglas's amber mark
  leads). With reduced motion or no 3D the percent steps by quarters and the check is a state word, with no walk.
  Touching the worker shows its card: Working with the percent, then Made, Checking, Done. The result: a title, three
  short stand-in lines (the person's own words from stage 2 where they help, escaped), and one line of facts as signs
  and numbers (a check and the checker's name, a coin and "$0.12"). Accept, or Change: one box, "What to change", 80
  at most; the talk closes, a three-second rework and check, and the result comes back with the changed line marked
  and "$0.16": "Changed. Take a look.", now with Accept only. An empty change does nothing. Coming back during the
  work starts again from the ready line. Later before Go: no job.
- **9 Ready.** The count shows 9/9 Ready for a beat; the talk closes; the three tools arrive one by one (250ms apart,
  a small rise and fade; all at once with reduced motion) holding the person's own things: Projects with the finished
  job (or "Nothing yet"), Budget with what it cost against the day's number ("$0.12 of $3"), Team with Douglas and those
  who joined, who worked and who checked, and a Links part (the link's name and "Cut", which leaves "None"). The day
  line takes the count's place with the person's numbers, and Douglas's small bubble says "That's it. Touch me when
  you need something." The amber mark goes. Saved as finished.
- **The finished state.** `?start` on a finished first start opens the person's own quiet daily screen at once:
  only those who joined, in lit yards, the three tools with their things, the day line, and Douglas's ordinary talk
  with the daily input. He routes only to those who joined ("Got it. Pippa takes it."), otherwise "I take it."; no
  stand-in day runs (no jobs, checks or asks). Nothing of the first start shows again. `?start=new` begins again.
- **Coming back** at stages 5 to 8: "Welcome back, Dana. Next, I switch your team on." / "... We stopped at your
  budget." / "... We stopped at the first link." / "... We stopped at your first job.", with the amber mark; a touch
  continues the stage from its start (stage 5 from the step reached).
- **Keyboard.** After every confirm the focus moves to the block under Douglas's lines, never onto the next confirm,
  and his name ignores a touch for a moment after the talk closes by itself, so Enter twice never takes two steps.
- **A phone** is wanted later and is not drawn in this round.

## 0.3 Door mode: the same screen, the real town (2026-12-08)

The affirmed city-first screen can show a real town instead of its stand-in day. Nothing new is drawn: the same city,
the same three tools, the same cards and the same day line, filled from the door (`door/`).

- **Only behind the link.** Door mode turns on only when the address ends in `#door=<the door's address>&token=<its
  token>`. A fragment that carries a token, in any order, is taken out of the address bar first and then read. The
  token is kept in the page's memory only: never in storage, a cookie, the page, a log or an address. Only a door
  on this computer (`127.0.0.1` or `[::1]`) is accepted. Without the fragment the page is exactly as before. Door
  mode wins over `?start`: the first start does not run in it.
- **A reload leaves door mode.** The token lives only in the page's memory, so reloading the page opens it without
  the door, on the stand-in day. To see the town again, open the link again.
- **Waiting for the door.** Until the door's first answer only "Loading" shows; the city is then built with the
  door's agents. Each agent takes the stand-in figure's look by its id, or the next free look; its name, role,
  district and status are the door's. An agent added to the town while the page is open shows after the link is
  opened again.
- **What each part shows.** The corner tag: the town's name, its switch, Awake or Dormant, "Not accepted" when the
  town's check refuses it, and "Money not recorded" when today's spend or ceiling is not recorded (then no coins
  show on the owner's box either). A missing switch, awake state or status reads "Not recorded"; a job's tries show
  only when the door gives them. **Projects:** the jobs, newest first (a state sign, the kind, the agent and one word);
  a job opens to its status, kind, agent, when it was made and done, its tries, its error and its runs with their
  cost. Below them the open questions (waiting signs: they are not answered here) and the last five changes.
  **Budget:** spent today against the ceiling as the door gives them, a bar only when both are numbers, a row per
  agent, and how many runs had no reported cost. **Team:** every agent with its role and, when not active, its
  status. A card says "Working · Job 4", "Free", a waiting word, or the status; its tags are the district. The day
  line: "Jobs · 3 done · 1 open · Today $0.00". Anything the door does not give is hidden or reads "Not recorded".
  Nothing of the stand-in day is mixed in: no jobs, asks, checks or coins are made up.
- **The sentence.** Only Douglas takes a sentence: for now the box is tied to the lead by the id `douglas`, so a
  town whose lead has another id shows no box. It is sent to the door with a key made once for that sentence;
  a second press or a retry sends the same key, so the door makes nothing new. While it is on its way the box is
  read-only and the send sign is off. Douglas then says the door's answer in its own words ("The sentence was
  taken."), one line per job made ("Job 4 for Douglas: <the job's kind>."), and a refusal in the door's words, with
  the sentence put back in the box. When no answer comes, Douglas says "No answer came. Send it again when the town
  is back; it will not be made twice." and the sentence waits in the box with the same key.
- **Seeing the job pass.** The figure works while its job runs and stops when it ends; on "done" it cheers once.
  Douglas says each change in one line ("Job 4 started.", "Job 4 is done.", "Job 4 stopped: <the error>."). A job
  that starts and ends between two reads is seen only as done: nothing is made up between them. With reduced motion
  the same lines and signs show without movement.
- **The open line.** The page holds one line open to the door and reads everything again when the door says
  something changed. Nothing is read by a clock. A read lives only as long as that line: when the line drops or a
  new one opens, a read still waiting is cut.
- **When the door cannot be reached.** The page says so plainly over a grey, still city: "The town is out of reach",
  "The line to the town dropped. Nothing is sent until it is back.", "Last state 14:02:31", and "Try again". The
  corner tag says the same time, the sentence box is shut ("Out of reach"), and nothing is sent. The page tries
  again only when the owner presses "Try again", when the computer comes back online, or when the page is looked
  at again; never by a clock. A read the door refuses shows "The town refused" with the door's own words. A link
  with a bad address or token shows "Link not valid" and no button. When the line drops while the focus is in the
  sentence box or the banner, the focus moves to "Try again". The console is clean in door mode while the door is
  up; while it is down the browser itself logs each failed connection, and the page adds nothing of its own.
- **How to open it.** `scripts/open-town-here.sh` stands in for the app shell (see `door/README.md`).
- **Walked on 2026-12-08**, against a throwaway town in the container. At 1440 by 900 and at 420 by 900: the seven name
  tags are inside the window, nothing scrolls sideways, a sentence to Douglas is taken and its job is seen done. With
  the keyboard alone at 1440: Tab reaches the three tools and the seven tags, Enter opens a panel with the focus on
  its close button, Escape closes it and returns the focus, Enter on Douglas puts the focus in the sentence box, and
  Enter sends. With reduced motion: the same lines show and no CSS animation runs. With `?no3d`: the seven tags, the
  tools and the day line work on the flat ground. One fault was found and mended: on a wide window the whole-city
  view stood too close, so the name tags of the far yards were above the top edge (one tag on the stand-in day, two
  in door mode); the view now stands further back there (a tenth, on a window at least one and a half times as wide as it is tall; less between that and about 1.36; unchanged below). Not walked: a real screen reader; the figures'
  movement in 3D under reduced motion (only CSS animations were counted); the corner tag at 420, which is cut short
  with an ellipsis and has no other way to be read in full. The second reader found, and nothing was changed for it:
  on a wide window the mouse wheel now needs two notches, no longer one, before "Whole city" shows; the first-start
  screen (`?start`) sets its own distance and was neither changed nor walked; a window resized while open keeps its
  distance until "Whole city" is pressed (as before).

## 0.4 The window: the same screen in an app of its own (2026-12-08)

The affirmed city-first screen opens in a window of a real Windows app (`app/shell/`). Nothing new is drawn. Since
the app starts the team itself (below), the window shows the town behind it, exactly as door mode (0.3) draws it.

- **What the window adds.** Windows's own title bar with the name "HallWard", and an icon. The icon is a plain
  square in the city's sand colour, a stand-in until an icon is designed and affirmed.
- **Size.** It opens 1440 by 900 and does not go below 420 by 640, the two widths the screen was walked at.
- **The page is shut in.** It loads nothing from another address and cannot leave for one. Door mode's link (0.3)
  does not work inside the app, on purpose: there the page asks the core, and the core the door (ADR-0039
  decision 1).
- **App mode: the same screen, asked of the core.** When the page finds the app's core, it shows the town the
  app started, with everything door mode shows and in the same words: the town's agents in the figures' looks, its
  jobs, runs, questions and changes, its money, the corner tag, and one sentence for Douglas. Only the way of
  asking differs: operations of the core (a read by its name, the sentence, the line of changes) in place
  of requests to the door. The page holds no token. A link's fragment is not used in the app (what was read from it is thrown away), and the first
  start opens there as the front door of the app, over the town the core started (section 0.6); in door mode
  it is not shown.
- **The owner's yes, in the talk with Douglas (app mode only).** While a question waits for a yes, the talk
  with Douglas ends with one line in the ask's own style, made from the job's kind and agent and never from an
  agent's words ("Pippa asks for your yes: send or post (job 2)."), and the two one-word buttons the ask already
  has, here Yes (amber: it is the owner's) and No. One question at a time, the oldest first. Yes hands the
  question's number to the core, and nothing more is asked of the owner: inside the app a click on Yes is his
  yes (his ruling of 2026-12-08). While the answer is on its way the buttons are dimmed and do nothing. Then
  Douglas says what happened in one line: "Your yes is recorded. Job 2 goes on.", "Your no is recorded. Job 2
  will not be done.", or the town's own words for a refusal. This is the yes of section 7 in one click: no
  slip and no seal are drawn in app mode, because the page holds neither. Nothing new is drawn: the
  ask line, the button and its amber form are the talk's own parts. In the app, whenever a yes waits, Douglas's name carries the amber mark ("Douglas, needs you") on every daily open, not only after the first start; it goes when the question is answered. The focus stays on the button that was
  pressed, and goes to the sentence box when the question is gone. In door mode behind a link there are no
  buttons: Projects lists the open questions and they are not answered there. Not walked: a screen reader.
- **On a plan: two limits, no dollars (app mode, in the Budget tool; ADR-0050).** When the town is paid for by the owner's own Claude plan
  (the default) the dollar rows below are not shown. In their place: one line saying so, two bars ("5-hour limit", "Weekly limit") with the percent used
  and when each resets, a note in English and Hebrew from ten points under the pause line and a red one when HallWard has paused, one line with the
  estimate ("an estimate from N measured jobs", or "No estimate yet"), and a stepper "HallWard pauses new work when a limit is this full" from 50% to 95% in
  fives, like the daily limit's. A limit that could not be read says "Not read". Everything is from the door's `/usage` read and the money's `mode`.
- **The cap on one run, and the word at 80% (app mode, in the Budget tool; ADR-0049).** Under the daily limit, a second row of the same
  make: "The most one run may cost", the number ("$1 a run", from $0.5 to $20 in steps of half a dollar) between a minus
  and a plus, and Set. It reads and writes like the daily limit (the number is the town's, read from the money; the
  arrows, Page up and down, Home, End and Enter work on it). Beside the day's money one line says "One run may cost up to $N",
  so the cap is seen wherever the cost is. From four fifths of the day a short note appears in English and, under it, the same in Hebrew
  (its own line, right to left, aligned right, `lang="he"`); when the day is all used the note is red and says that jobs wait,
  nothing was lost, and where to raise the limit. The notes come from the money read (`caps.today`): the page counts nothing.
- **The daily limit (app mode only, in the Budget tool).** Under the day's money and its bar, one row: "Daily limit",
  the number as the first start's stepper draws it ("$3 a day", between a minus and a plus, from $1 to $20), and
  Set. Nothing new is drawn; the parts are the first start's own. The number shows what the town holds, read from
  the door's money, not what the page remembers. The minus and plus change the number; keys work on it too (the
  arrows, Page up and down, Home, End; Enter sets), and every change is announced. Set is pale and does nothing
  while the number is the town's own. While the answer is on its way the row is dimmed and does nothing, and when
  the door's money read shows the new number the tool and the day line ("Today $0.00 / $4.00") show it and the
  new limit is announced. When the town refuses (for instance "the districts add up to 8 a day, over the town's
  2") the row shows the town's own words in one line under the number and the number goes back to the
  town's own; changing the number clears the words. When the town took the number but the line is down, the row
  stays dimmed and says nothing false: the new number shows once the line is back. When a read does not show the
  number it asked for, the row says "The town holds $N a day."; when no answer came, "No answer came. The town
  shows what it holds when it answers."; after an error the row asks the town again. Nothing moves; the row says nothing about real runs. In
  door mode behind a link there is no row and the day line is as it was. Not walked: a screen reader.
- **When the team is not there.** The same "out of reach" banner as door mode, with the core's own sentence for
  why in place of the line about the dropped line: Node was not found, the team's files were not found, the
  sample town could not be made ready, or the team stopped. "Try again" asks the core again; a team that stopped
  is started by closing the app and opening it.
- **One rule of the page policy is looser than the rest.** The page's own inline styles are allowed, because the
  affirmed page is written with them; scripts are allowed only when they are the page's own, by their fingerprint.
- **Walked in app mode** in the real window on the owner's computer, 1440 wide: the sample town with its seven
  agents, one sentence for Douglas, the job made and done by the stand-in, the count at the foot. Not walked in
  app mode: the keyboard alone, reduced motion. Walked there as well: the page drawn 420 wide, and the banner
  when the team's files are not beside the app (the core's own sentence shows, and no program is started).
- **Walked** in the real window on the owner's computer: wide with the title bar, and the page drawn 420 wide
  inside it; the 3D runs. Not walked there: the keyboard alone, reduced motion, `?no3d`, the first start
  (`?start`), a real screen reader; they were walked in a browser for 0.3 and nothing of the page has changed.

## 0.5 The small key window (2026-12-08)

The person's own paid key is typed into a small window that belongs to the app's core, never into the
city's page (ADR-0039 decision 5, ADR-0041). It has its own tiny page (`app/shell/ui/`), drawn with the
live city-first values of the town page (`--hw-paper`, `--hw-ink`, `--hw-sans`, `--hw-lift`, the dark-amber
focus ring, sentence-case buttons): small and quiet, no pixel skin, no capitals on the buttons, no mono
body text. Amber is the one action that moves on, green is "kept", red is a refusal.

- **Where it is opened.** One tool, "Key", among the visible corner tools of the town page (never inside
  the header the city-first skin hides), app mode only. Its state is its own mark: an amber flag while no
  key is kept, the sign turned green when one is kept; never a sentence. If the state cannot be read it
  shows as not kept. It opens the small window, or brings it forward, and its mark is refreshed when that
  window closes.
- **No key kept.** Title "Your key", one line of why (Windows's own safe on this computer, never shown
  again), a masked field with Show, and Save. Focus starts in the field; Enter saves; Save waits until
  something is typed. The field is emptied the moment Save is pressed, Show goes back to hidden on every
  change, and after a refusal the person pastes again. A paste with a line break inside is refused in the
  window. A refusal is one line in red under the field and never repeats what was typed.
- **A key kept.** "Key kept", the day on this computer's clock ("Kept on 2026-12-08."), one line that
  another key needs this one removed first, "Remove key" and "Done". Focus starts on Done, so Enter never
  removes by accident. Remove is one click and asks nothing more (it can be undone by pasting the key
  again).
- **Always.** Escape closes the window. It is 420 by 300, fixed, belongs to the town window, and closing
  it leaves the town open. Reduced motion removes the press movement of the buttons. The key is never drawn
  after it is saved: the window learns only kept or not, and the day.
- **Not walked:** the window with a real key (the lead walks it), a screen reader, high-contrast mode.

## 0.6 The first start in the app (2026-12-09)

The first start (sections 0.1 and 0.2) opens in the app as its front door. Nothing new is drawn: the same
city, the same talk with Douglas, the same count at the foot. Decisions and what is not built: ADR-0043.

- **When it shows.** On a first open the city shows Douglas alone, with his small bubble ("Hi. I'm Douglas. I run
  your team."), and touching him opens the talk. It runs in the app without `?start`, unless the saved record
  is finished for this town. Door mode and the browser keep their own rules (0.3, 0.1): the browser still needs
  `?start`.
- **Over the real town.** The figures are the town's own agents. Only those who joined stand in the city; the
  team stage chooses only agents the town has, and a town with no agent to offer goes on to the rules. An agent
  the page has no hello for is introduced as "This is <name>.".
- **Stages 1 to 4 as in 0.1.** Hello, you, team and rules, in the same words. A closed app comes back to the
  stage it stopped at, with the same "Welcome back, <name>. We stopped at ..." line and those who joined in
  their yards. The answers live in the page's saved record on this computer; nothing leaves it.
- **Stage 5, the person's own Claude plan (2026-12-13, ADR-0045 and ADR-0043 decision 16).** After "Agreed"
  Douglas says "Your team thinks with your own Claude plan." and "Sign in to Claude once, in Claude itself. I
  check here." Under his lines sits one status row: a square mark, one plain line and a "Check again" button. The
  page asks the core's `plan_status` when the talk opens, every 5 seconds while the talk stays open at this stage
  and the window is seen, and again when the window comes back into sight; never when the talk is closed. The line
  follows the answer: "Claude is not installed on this computer." (red mark), "Claude did not answer. Checking
  again." (waiting mark), "Claude is not signed in to a plan yet." (amber mark: his move) and "Signed in to
  Claude." (green mark, no button). HallWard has no sign-in button, key box or password field of its own. When
  signed in Douglas says "Signed in. Next, your daily limit." and after a short beat the talk goes on to stage 6.
  The amber mark on Douglas's name shows while stage 5 waits for him. A reload or a reopen lands on stage 5 and
  asks again; the count reads 5/9, Power. The city stays quiet and dim. **To my town** (a quiet text button under
  the row) ends the first start
  onto the daily screen at once: the three tools (the Key tool among them), the day line, the sentence box to
  Douglas, the count gone, the city as the daily screen shows it, and, while a question waits for the owner's yes,
  the amber mark on Douglas's name ("Douglas, needs you"); his Yes and No are in his talk when it is opened. The
  mark goes when the question is answered. Each yard looks as its agent's status says, and a retired agent sits by
  the arch, as on any open.
  The record is saved as finished for now, with stage 5 set aside, and every later open goes straight to the
  daily screen. The focus goes to Douglas's name.
- **Stage 6, the daily limit, and the last line (2026-12-13).** The browser's stage 6 is reused: "I suggest $3 a
  day. Enough for a few small jobs.", the stepper from $1 to $20 and Set. In the app, Set sends the whole-dollar
  amount through the core's `set_day_budget`, as the daily screen's Set does; while the town is asked the stepper
  and Set rest and "Setting" shows. Nothing is saved as set until the town takes it. A refusal shows the town's own
  words, no answer shows "No answer came. Your limit may not be set. Try again.", an unreachable town shows
  "The town is out of reach. Set the limit when it is back."; each leaves stage 6 open with Set ready again. On
  success Douglas says "Your daily limit is $N." and the page asks the core's `runs_are_on`. When real runs are on
  he says "Your team is on." and the city lights once, as the browser's power-on does; when they are off, which is
  every team that started with stand-ins, he says "Signed in to Claude? Close HallWard and open it again to switch your team on." and the city stays as it was. The
  talk then goes on to stage 7. A record at stage 6 reopens at stage 6; the app's welcome-back lines for stages 5
  to 8 carry no "we".
- **A town that is not the one the record was made over** keeps the answers, the team, the rules and the stage
  reached, up to 5. When the town cannot be told (its change log could not be read) the record is trusted as it is; a
  finished record that has no town yet takes the town of the first good read, and is saved with it.
- **An agent's card** says what the town says ("Free", "Working · Job 3"), never "Waiting" made up by the first
  start.
- **While it is open** the three tools and the day line are hidden, as in the browser. The "out of reach"
  banner still shows, with its own sentence. A question that waits for the owner's yes is held until the first
  start is finished, and the town's news does not enter Douglas's talk or the live region meanwhile.
- **Reaching it for a walk.** A debug build started with `--first-start-new` opens the page as `?start=new`; the
  address is cleaned at once so a reload resumes. A release build has no way to start over.
- **Stage 7, Link, in the app (told honestly).** Douglas says "Links come later. I ask when a job needs one." Under it
  stand the two rows the browser shows for the first job (a sign and "Reads posts", a sign and "Writes drafts", or the
  calendar's pair), "Nothing goes out without your yes." and one amber button, "Next". There is no Connect,
  no Later, no waiting sign, and nothing says "Connecting" or "Linked". The count reads 7/9, Link; a return says
  "Welcome back, <name>. We stopped at the first link." with the amber mark, and a touch opens the stage from its
  start. The focus goes to the block under his lines, never straight onto the button; Tab reaches it. The city is
  not switched on here: it keeps brightening a step per stage and is fully on only when the first start is finished.
  **Next** opens stage 8 in the same talk (the link stays empty; "To my town" is stage 5's alone). Stage 7 cannot be
  reached by the talk yet: it opens for a saved record that stands there (a record at stage 6 opens stage 5; made
  over another town, no further than 5). Reduced motion adds nothing: the talk window keeps its short fade as at
  every stage.
- **Stage 8, Task, in the app (a real job through the town).** Douglas says "A small first job: ask me one thing."
  and "Ready means: the job is done in your town." Under them stands one box in the talk's own form style, labelled
  and prompted "Your sentence", 200 characters at most, filled in advance with the person's answer to "What do you
  want help with first?" when one was given; then "Go" (amber) and the quiet "Later". Go on an empty box does
  nothing. **One sentence, one key:** Go makes a key once and saves it with the sentence before anything is sent;
  the sentence goes to Douglas by the same path as the daily screen's box, never with `real`; while the answer is
  on its way the box is read-only and Go is dimmed, and a second press, a retry or a reopen sends the same key, so
  the town makes nothing new. While a key is saved and no job number came back (the answer was lost), the box shows
  the saved words, read-only, and Go sends that key again; the change box does the same. A held Enter takes one
  step at most. A refusal is said in the town's own words, the sentence goes back into the box and the
  next Go makes a new key; with no answer Douglas says "No answer came. Send it again when the town is back; it will
  not be made twice.", the same key stays and the out-of-reach banner shows as on the daily screen. When the
  sentence is taken the talk closes by itself so the city is seen. Nothing is made up: no percent on any name, no
  checker's walk, no state word the town did not give; the figures work from the town's running jobs and an agent's
  card says what the town says. The job is followed from the reads the page already makes when the line says
  something changed (no clock): a job that stopped is said in the town's words ("Job N stopped: ...") and the box
  comes back with the sentence; a job that waits for money is said ("Job N waits for money.") and followed on; a
  job that waits for a yes opens the talk with the daily talk's own line and Yes and No, and only for a question of
  this job; when every job of the sentence is done the talk opens by itself, takes the focus and says "Done. Take a
  look." above the result the town recorded (job number and kind, who did it, "Done" with its time, the cost, and
  its runs, drawn with the Projects tool's parts; a run with no reported cost reads "Not recorded", never "$0.00",
  and what the stand-in wrote is not shown as the agent's words). If another card is open it stays and Douglas's
  amber mark leads. **Accept** (amber) and **Change**: Change opens one box, "What to change", 80 characters at
  most, and sends a second sentence under its own key; the result comes back with "Changed. Take a look." and
  Accept only. Accept and "Later" both lead to stage 9 (below); the job stays on record, except that "Later" before Go (no key yet) keeps
  no job. While the job is followed, a quiet "Later" is shown too, for a job that waits for money for good or never shows in
  the town's reads; it ends as Accept does. A return
  to a record at stage 8 opens stage 8: with no job from its start ("Welcome back, <name>. We stopped at your first
  job." and the amber mark); with a job the town shows running or waiting it follows that job and sends nothing;
  with a key saved and no job number (closed before the answer) it sends the same key again; with a job the town
  shows done it shows the result. While the town is not known (its change log could not be read) a saved job is
  neither sent nor followed and stays on record; it is taken up when a read shows the town is the same, and
  dropped, with the first start back at stage 5, when the town is another one. The saved job is {key, text, ids,
  and the change}, checked field by field; a broken job is dropped, a broken change drops only itself, and a record
  below stage 8 holds no job. The count reads 8/9, Task; the city is not switched on and never brightens past the
  finished city. The focus lands on the block under the lines, never straight on a button.
- **Stage 9, Ready, in the app** (ADR-0043 decision 15): no new part is drawn. The talk closes, the count gives way to the day line, the
  three tools rise one by one (0, 250 and 500 ms, the day line at 750 ms; at once with reduced motion; the Key button stays out of the
  rise) and open onto the town's own reads, and Douglas says "That's it. Touch me when you need something." once, in his small bubble
  over his name until his name is first touched and in his ordinary talk, announced to a screen reader.
  Nothing says the team is on. The record is saved finished (`fin: true`, stage 9) and every later open goes straight to the daily
  screen with no count, no talk opening by itself and no first-start mark. A question held during the first start shows at once with
  Douglas's amber mark. The focus rests on Douglas's name. A finished record over another town opens the first start at stage 5 at most.
- **Not drawn here yet:** stage 6 in the app as a stage, stage 7 reached by the talk, and everything after the key (ADR-0043). The daily limit of
  stage 6 is already the owner's to set in the Budget tool (0.4).
- **Walked** in a browser with a stand-in core, at 1440 and 420 wide: Douglas alone, three questions and the
  read-back, the team walking in, the welcome back at the team, Agreed and the stage 5 line (and again after a
  reload), a second town keeping the answers, the banner during the first start, "To my town" (a waiting yes
  question with Yes and No right after it, the daily screen on every later open, a failed change-log read not
  bringing the first start back), the keyboard alone through stages 1 to 5 and the button at 420 wide with
  reduced motion. Stage 7 was walked the same way with a record seeded at stage 7 (1440 and 420 wide, the keyboard alone, reduced
  motion), with the browser `?start` path unchanged. Stage 7 was also walked in the real window on 2026-12-09, with a seeded
  record: the welcome back with the amber mark; the honest line, two rows and one button at 1440 wide and drawn 420 wide
  (nothing scrolls sideways); Tab then Enter on the button; the daily screen with its tools; closed and reopened onto the
  daily screen. Stage 9 was walked the same way (every ending, the reload, a held question, another town, the keyboard alone, reduced motion, 1440 and 420 wide). Stage 8 was walked in a browser with a stand-in core that answers the sentence, the reads and the line as the door's README
  describes (1440 and 420 wide, the keyboard alone, reduced motion, the browser `?start` path unchanged): one call for a double press, a reload
  while the job runs, a reload before the answer, a refusal, no answer, a job that fails, a yes through `guarded_yes`, Change, Accept, "Later".
  **Not walked:** for stages 7 and 8, a screen reader and `?no3d` in the real window, and stage 8 in the real window at all; for the other
  stages, the real window, a real screen reader, `?no3d`.

## 0.7 The starter pack (2026-12-13)

Built on the owner's "Yes to the starter pack as shown on your 3 screens: build it." Decisions and what is left out: ADR-0046. Drawn with the page's own windows
(paper, ink, the square signs), not the preview's dark panels: the shipping screen is the paper one. Corners are square.

- **An agent's card: "Gear in hand".** Under the state line, up to four slots in two columns (one on a very narrow window): a pixel sign, a name, one line and a tag.
  The first two are green-ringed with the tag "Starter". The third and fourth are dashed, in the mute colour, with a lock sign, the unlock rule ("Opens after 3 jobs
  with Prudence. Free." / "Opens after a week in the town. Free.") and the progress as the tag ("1 of 3 jobs", "Day 2 of 7"). Under them: "Gear opens by use, never
  by money. Nothing opened is ever taken away." A slot that opened is "Open". In a town the gear comes from the town's read `starter`; with no town, from the stand-in's
  copy of the sample town's skill lists. Douglas's card in the stand-in daily screen has no gear (it is his talk). The stand-in's old skill tags are gone.
- **The unlock moment.** A slot that opened since the card was last drawn settles in over 420 ms (from 96%, with a green ring that fades) and its tag reads "Open, new";
  a screen reader hears "<agent>: <skill> is open." once. Reduced motion: no movement. The first look on a computer is a baseline: what is open already is not news.
- **Stage 8, first view: the safe settings.** Douglas says "These are set already." and "Your daily limit changes any time, in Budget." Under it one row for each setting the town
  holds, each with a lamp (green: held; amber: the owner's yes decides it), the label and the value: Daily limit, Sending and posting (Ask first, amber), Deleting (Never),
  Moving money (Never). "Amber marks where your yes is needed." One amber button, "Looks right". If the town gives no settings the page says so and the button reads "Next".
- **Stage 8, second view: the starter jobs.** Douglas says "Pick one to start. Each is small, and your daily limit holds." One row for each agent the town has: the agent's tile,
  a title, a line and a Start button (not amber); then the quiet "Later, take me to my town". In the app Start sends the row's sentence as the typed sentence goes
  (stage 8's own path: one key, followed, a result, Accept or Change, then stage 9). In a browser Start runs the stand-in job of that agent (only the agents who joined have
  a row, and Douglas has none). A sentence whose answer was lost shows its box again, as before.
- **Not drawn:** a note or folder to pick for a starter job; a way to change the safe rows (only the daily limit is the owner's, in Budget).
- **Walked:** nothing in a window yet (the file address and the browser pane were refused in this session). Checked by tests: the read and its rules in the container, the app's closed list of reads in the shell tests.
  Not walked: 1440 and 420 wide, the keyboard alone, reduced motion, a screen reader, the real window.

## 0.8 Getting started: the frame and the six parts (2026-12-13 to 2026-12-17)

*Update 2026-12-23 (ADR-0051, following ADR-0050):* on a Claude plan, stage 6 of the first start is "where I pause" (a 50 to 95% stepper in fives, 90 to start, `set_usage_guard`), part 3's third row reads "Where HallWard pauses", the cost tab and the Budget card speak of the two Claude limits, and part 6 carries a Quick Start (five lines, English and Hebrew right to left; the same words are in `docs/quick-start.md` and `docs/quick-start.he.md`). A key-paid town keeps the dollar wording.

The owner approved the preview of this phase with the words "build as drawn". Slices 1 to 6 built the frame and all six parts, one at a time.

- **Where it sits.** At the end of the first start and the starter pack, after stage 9, a window opens over the town on part 1, step 1, one beat after Douglas's last line. It opens only when the first start ends in this page. A town that finished its first start before this existed has no record, so the window never opens by itself for it. It still has the corner tool "Getting started" (0/6), which opens part 1, step 1 and writes its first record then.
- **Never over a question.** The window does not open, and steps aside if it is open, while a question waits for the person's yes (Douglas's amber ask) or while a card of his own is open. It is then recorded as set aside, as "Later" does, and only the corner tool shows; the focus goes to the corner tool and a screen reader hears "Getting started is set aside. A question waits for your yes." Every screen of the window steps aside, "Fine. It waits." and the closing screen included. Only a window that opened by itself steps aside for any waiting question; a window the person opened (the corner tool) steps aside only for a question that came after it opened, and "Pick up" does not move that mark. The window does not take away what another part made inert, and gives back only what it made inert itself.
- **A town whose name is not known yet** when the first start ends still shows the window. What is done waits in memory and is written on the first read of the town that names it, "Go to my town" included.
- **The window.** A paper window (`#fbf6ea`, stone border, the town's soft shadow, square corners) over the town dimmed by a brown veil, 800 px wide at most, centred, scrolling inside the veil on a short screen. Top: Douglas's mark, "Getting started" and where the person is ("Part 1 of 6 · The town"). Under it the progress line: six bars with their names, green when a part is done, dark where the person is, grey otherwise. Then "Part 1 of 6 · Look around" and "Step 2 of 4". Foot: Back, then to the right "Skip the walk" (step 1 only), "Later" (every step) and the one forward button. The rest of the page is inert while it is open; Tab stays inside; Escape is Later.
- **The six parts.** Look around, Explained, Set-up check, About you, Practice, Way back. A bar opens its part: part 1 opens the walk, part 2 the four answers (below), parts 3 to 5 the sections below, part 6 the way back (below). A walk left half way opens again at its step; from inside the walk, bar 1 goes to step 1.
- **Part 1, four steps, Douglas speaking in his bubble.** (1) The town: a flat plan of the yards and "This is your town. Seven agents live here, and I run it..." (2) Douglas: the plan lit at the middle, "I am the only one who talks to you...", and one "Touch Douglas" button that brings his reply once (the only part of the window a screen reader announces by itself). (3) The seven: a mark, a name, a role and one line each, from the town's own agents. (4) Projects, Budget and Team: the three tools as the corner shows them, Budget marked; the town's own figure for today when it has one, no invented figure when it has not. "Run the town" is retired and is not used. The camera of the real town goes to the plan's place behind the veil (Douglas on step 2, the whole town otherwise); with reduced motion it jumps.
- **Later.** Keeps the place and shows "Fine. It waits." with the corner tools and "Pick up where I stopped". After a reload the window does not open by itself: a fourth corner tool, "Getting started" with the count of parts done out of 6, brings it back, and "Pick up where I stopped" returns to the same step. "Go to my town" on that screen puts the window away and keeps it set aside. The screen says only "Your place is kept." (the town stays live, so it does not say that nothing runs).
- **Go to my town.** On part 6: ends the phase on the closing screen (below). On the "Fine. It waits." screen: closes the window and records it as closed, so it does not return by itself; the corner tool stays, and opens it again at the place it was left.
- **Colour.** Amber is not used: nothing here is the owner's to decide. The tool marked on step 4 is outlined in ink with a stone halo.
- **Motion.** The window rises 8 px from 97% scale in 200 ms, `cubic-bezier(.23,1,.32,1)`, from its centre; a step enters in 170 ms from 98%; a press scales to 97%. Reduced motion: a 120 ms fade only, and no camera move. Nothing loops.
- **Words.** Short sentences, Douglas in the first person, no "we", "our" or "us"; the test refuses them.
- **Kept on this computer only.** One record, `hallward.getting-started` (its own key since part 4; the first start keeps `hallward.start`): the town, the state (open, paused, closed), the step, and the parts done. No word of the person's. Nothing is sent. A record of another town is not used; while the app's town has no name yet, and in door mode, nothing is read or written.
- **Decided by the owner (2026-12-15).** The corner tool counts parts out of 6; the tool marked on step 4 stays ink, not amber; the preview's frame screen is dropped, since the window opens on part 1; a town with no record gets the corner tool.
- **Walked:** nothing in a window (no way to open the built page was available in this session). Checked by the page-logic tests in the container.

### Part 2, "Explained" (slice 2, 2026-12-15)

- **Four short answers, four tabs** (the tablist pattern: Left and Right, Home and End move the tab and the focus, the selected tab is the only one in the tab order, the panel is a tab panel and has the focus ring; Tab goes tab, panel, Back, Later, Next and wraps inside the window). Each panel has a "when it is shown" line, Douglas's words in his bubble and a small drawing: a four-stop chain for the job, four rows for the cost (with the one that says nothing is spent today), four for may, does-then-shows, asks first and never, three for the files. A tab changes in place: no entrance, since it is often a keyboard move. The tab is kept in the record (`x`, 0 to 3, bad values read as 0), so Later, Pick up and a reload land on the same tab. "Answer n of 4" stands where "Step n of 4" stands on the walk.
- **Next.** On part 2 the foot is Back, Later, Next. Next marks part 2 done and opens part 3; Back from part 3 returns to part 2 on the same tab.
- **Every sentence checked against the code on main (c6cce43), and changed to what is true** (the second reading, 2026-12-15, tightened the first two):
  - "Runs on your own Claude plan" became "When real work is switched on, it runs on your own Claude plan and counts against it", and the tab says "Today the town's agents are stand-ins and nothing is spent" (a row says it too). The plan way is on since 2026-12-20: the tab says a job runs on your own Claude plan when you are signed in, and that without it the agents are stand-ins (ADR-0045).
  - "Dollar figures are estimates" stays, said as "the dollars are then Claude's own estimate of use, not a charge" (engine/src/guard.js, own-computer.js).
  - "The daily limit stops the team" became "When today's limit is used up, the next run does not start": the guard holds the next run, and a run that crosses the line still finishes. "Before a busy day uses up your week" is dropped; nothing backs it.
  - "Asks before send, post, delete" became "stops for your yes before it sends, posts or releases". Only `send_or_post`, `release` and `release_go` are at level ask. Delete is not asked about: it is in NEVER_KINDS and is never a job. The kinds at level tell (a draft, a calendar entry, a filed document, a build, a change request) run without a yes and are then shown, so the tab has its own row, "Does, then shows you", between "May: read, plan, check" and "Asks first".
  - "Spending money is never done by the team" became "Deleting, moving money and changing a security setting are never a job" (NEVER_KINDS: `delete`, `move_money`, `change_security`, `lift_freeze`).
  - "Files stay on this computer in the HallWard folder" became "Your things stay on this computer, in HallWard's own folder": a town's data is kept in HallWard's own data folder, never in the town's folder (engine/src/data-folder.js). The tab adds that once real work is on, the text of a job goes to Claude to do the work.
  - "Every kept item has a Remove" is dropped: the page has no Remove, and nothing can be handed over yet.
- **The files tab, since part 4.** Its moment is the first note handed over in part 4 ("Shown once, the first time you hand over a note in part 4."); the fourth hint, key `files`, is drawn inside the window at that moment and used up. The text says notes stay on this computer until removed, Removing deletes, nothing reads a note yet, and "Files can be added later": no file picker exists. The lead line above the tabs says "Each one also appears by itself, once, at the moment it matters" in a town; the browser stand-in, which shows no hint, says "In your own town, each one also appears by itself, once." and every tab there says "Shown once, in your own town, at the moment it matters."

## Part 4, "Getting to know you" (slice 4)

- **Seven questions, one on each screen,** each skippable, with Back, Next and Skip: name and language; what your week is made of; the first thing off your plate (the seven starter jobs); tools you use; how free the team is; goals and one line of your own; tone. Then "Anything to hand over?" (a typed note, "Add a note"; "Files can be added later"), then the list "What the team knows about you".
- **Every answer is kept for real and says who reads it.** Kept in page storage, `hallward.about`, by town (the shell's closed lists of reads and writes cannot hold a profile). Only the first thing off your plate is read by anything: part 5 starts from it (`gsPracticeJob`). Every other answer says "kept for the team", and the tools question says nothing is connected. The freedom question is "a note of your wish; it changes no rule", because the Team tool has no rule control. The preview's "What this changes" claims that no code backs are not drawn; the box says "What is kept".
- **Remove deletes the key** from the stored object; Edit (name, your own goal line) changes the stored value; Undo lives in memory only while the list is open. Question 1 starts from the name the first start kept, keeps it only when the person goes on, and stays editable.
- **The list says what it holds.** Under the answers and before the notes it shows the name, work and first help from the first start, each with a Remove that deletes it from the first start's record (Undo puts it back); a first-start name equal to the answered name is one line, and one Remove takes both. A removed name is not offered again by question 1. Saving an emptied box removes only what that box held (the name, not the language; your own goal line, not the ticked goals), with its own Undo. A removed first-start line says it was removed from your first start's answers and, for the first help only, that a job made from it stays, with its words. Part 5 is named on the list only while there is a first job. In that box Escape is Cancel and Enter is Save; Remove and Undo are said aloud.
- **In place.** Typing and ticking draw nothing again but the "what is kept" box and the button that goes on (Skip while nothing is kept, Next after, amber "Looks right" on the list). The Tab trap now takes in boxes.
- **Stage 5 and part 3 fixes (review of PR 138).** With real work off the line has no "Check again" and no timer; part 3's count reads "Checking" while a look runs.
- **Walked:** nothing in a window. Checked by the page-logic tests in the container.
- **One-time hints, in Douglas's voice,** at the three moments that exist today: the next job the person starts in the talk (after Douglas's reply), the next time Budget opens (at the top of the Budget card) and the next time a question waits for the person's yes (in the talk, just above the question). The "when" lines say "Shown once, the next time ...", because the first job and the first yes happen in the first start, where hints are off. Each is the tab's own answer plus "All four answers are in Getting started, in the corner." and one button, "Got it".
  - *Once means once.* A hint is written down (`hallward.hints`: for each town, the list of hints used, nothing of the person's; a town's list is kept for good, so going to another town and back never brings a hint back) at the moment it is drawn, so a reload never brings it back, even if it was never dismissed. "Got it" removes it at once; while it is on the page a redraw keeps it, and one that scrolled off the top of a long talk is not drawn again at the end.
  - *Never over a question.* A hint is part of the flow of the talk or the card, never an overlay, and in the talk it is put before the question, so the question stays the last thing there. It is not drawn while the Getting started window is over the town, nor during the first start, nor in a town with no name, in door mode, or in the browser stand-in (which has no town); in those cases it is not used up.
  - *Not built:* a hint for a job started elsewhere than the sentence box, and a hint in the browser stand-in.
- **Motion.** A hint enters in 170 ms like a step (the first-time tier); reduced motion is a 120 ms fade. A tab press scales to 97% and its hover is gated to a fine pointer.
- **Walked:** nothing in a window (the Browser pane refuses file pages and no server was started). Checked by the page-logic tests in the container, including the painter over fake elements and the page's own `dmSend`, `dmRender` and Budget card run in the sandbox over stand-ins.


## Part 5, "Practice round" (slice 5, 2026-12-17)

- **Five stops over one job,** as drawn: The sentence, The hand-over, A yes, The result, A change. A list of the five on the left (a row of numbers at 620 px and under, the current one named), a tick (and "done" in the label) only on a stop the person went on from, the yes stop only while the Yes stands; any stop opens on a press.
- **The job** is the one picked in part 4 (`gsPracticeJob`). With none picked, or when the agent it needs is not in this town, a starter job stands in (Prudence's where the town has her, else the first the town offers) and the first stop says which and why. Every line of the job (the sentence, who checks, what ready means, the question, three result lines) is written in the page (`GSPJ`).
- **It is practice and says so:** "No real run. No job is made. Nothing spent." Nothing is written to the door or the shell. The result is called a sample written in advance; a change typed at stop 5 is shown on the sample with "no agent has redone the work". The preview's "Nothing saved" is not used, since the stop is kept.
- **The yes** follows what the engine really asks about (send, post, release), so the preview's "save a note?" questions are not used. "Next stop" waits for the Yes. The Yes button and the border of its card are the only amber.
- **Kept:** only the stop (`p`, 0 to 4) in the window's record. The passed stops, the yes and the typed words live in memory, for that job in that town.
- **Keyboard and reader:** "Next stop" and Back move the focus to the stop's heading; a stop picked from the list keeps the focus and is announced; Yes, Not now and Apply change their own line in place and are announced; Enter in the change box applies it.
- **Motion:** a stop reached by the footer enters like any step; one picked from the list does not move. A press scales to 97%; reduced motion drops it.
- **Walked:** nothing in a window. Checked by the page-logic tests in the container.

### Part 3, "Set-up check" (slice 3, 2026-12-15)

- **Four rows, a lamp, a status and one step.** Claude on this computer, signed in to a plan, the daily limit set, a folder the team may use. A ready row has a green lamp and "Ready"; a missing row has an off lamp, its status ("Not found", "Not signed in", "No limit set") and exactly one step in a paper card; a row that cannot be judged yet has a hollow lamp ("Checking", "Did not answer", "Waits for Claude", "Not read") and no step. "Check again" re-reads, and a count says "n of 4 ready".
- **Real, not simulated.** Claude and the sign-in come from `plan_status`, the first start's own read (ADR-0045), asked when the part opens and when "Check again" is pressed, never on a timer. While real work is switched off (answer 3, which no build does since 2026-12-20) the two Claude rows have a hollow lamp and "Not checked yet", no step, and are not counted; stage 5 of the first start says "Real work is off, so Claude is not checked yet" instead of "not installed". The limit comes from the town's money read (a read that failed says "Not read", never "No limit set"), and the folder row is ready only when the town answered: HallWard's own folder is the only one the team has. The preview's "Simulated here" line is gone. In the browser stand-in and door mode there is no live read, so every row says "Not checked here", there is no count and no "Check again".
- **Steps are the person's, on a click, and only one opens anything.** "Open Budget" (amber, the person's own act: the one use of amber here) sets the window aside to the corner and opens the Budget tool. "Install Claude yourself" and "Sign in inside Claude's own window" are words: the page cannot open a browser, HallWard installs and downloads nothing, and it has no sign-in button. "Not now" sets a step aside for this showing ("Set aside", with "Show the step"); a set-aside row is still missing and is not counted.
- **One live count.** The count is one node with a polite live region that stays in place and changes only its text; the rows, the button and the lead are drawn separately. "Not now" and "Show the step" name their row for a screen reader, and "Show the step" moves the focus to that row's step. All four ready says "All four are ready. Real work is not switched on yet."
- **Next** marks part 3 done and opens part 4; Later and a reload come back to part 3.
- **Motion.** None of its own: the rows are redrawn in place, only when they differ, so a press is never lost; the focus is kept. A press scales to 97%, and the hover is gated.
- **Also fixed here.** The two "when real work is on" rows of the cost tab have an off lamp (only the limit row is on).
- **Walked:** nothing in a window. Checked by the page-logic tests in the container.

### Part 6, "A way back" (slice 6, 2026-12-17)

- **As drawn:** "Getting started stays in your town", Douglas's "Leave any time...", the corner as it is in the town (Projects, Budget, Team, Getting started n/6) and a paper card with the six parts, each with a lamp, how it stands and "Open", then "Open the whole phase" ("or open any single part above"), which opens part 1 as bar 1 does and keeps every place. Foot: Back, Later, "Go to my town".
- **How a part stands.** "Done": finished in that part (the walk also by "Skip the walk"). "Where you stopped": shown and not finished. "Not started": never shown. Part 6 is "You are here". The record keeps the parts shown (`s`) and the walk's step (`w`) beside the parts done; numbers only. A record from before has neither: the walk and the part it stands on count as shown.
- **Opening a part** goes where the progress line goes: the walk at its step (step 1 once finished), the others at the place they keep. Nothing done is taken back and no answer is touched.
- **The closing screen:** "That is the start", "All six parts" (or "n of 6 parts done" when some are not), Douglas, the plan of the town, "Replay from the beginning"; foot "End of the phase." and "Close". "Go to my town" marks part 6 done and records the window closed at once, so a reload shows nothing; the corner tool then opens part 6. Escape closes. The screen steps aside for a question like any step. The preview's "Your town is set up" is not said, since parts and checks can be left undone, and "Nothing runs while you are away" is not said anywhere, since the town stays live.
- **Replay** (closing screen) starts at part 1, step 1. A finished part 2, 4 or 5 starts over; one left half way keeps the place its row speaks of. The practice starts clean, so no Yes carries over. What is done and every answer stay.
- **Keyboard, reader, narrow:** each screen's heading takes the focus; "Open" names its part; the closed progress bars are disabled on the closing screen; at 620 px and under a row's state and button wrap under its name. No new motion, no amber.
- **Walked:** nothing in a window. Checked by the page-logic tests in the container.

## 1. The one idea

The town is a place, and the app is a window onto it: a Roman arena city in real
3D with a pixel finish. An arena in the middle, a training yard for each of the
seven agents around it, the owner's box with the day's purse on the edge.

Every part of the picture means something that is true in the engine:

| In the city | In the engine |
| --- | --- |
| A figure at its yard, working | A run in progress |
| A figure carrying work along a road | A hand-over between two agents |
| Two figures in the arena | A check of one agent's work by another |
| A figure walking to the owner's box | A question the agent gave to Douglas, waiting for the owner |
| Coins in the purse | Money spent today against the daily ceiling |
| A figure lying down | An agent paused by the owner, or out of its share |
| Dusk, grey city | Dormant: the purse is used up, or the line dropped |
| The archive, across from the box | The town's memory |
| The amount on the plate over the box | The day's ceiling |
| A small stone structure on the arena floor, one course higher for each finished step | The day's project and how far it has come |
| A crate beside the structure | A step of the project being made right now |
| A red banner and a torch on top of the structure | The owner accepted the project |
| A plot marked out with four stakes, a figure standing on it with a grey ring | A draft: an agent that was added and has no work and no share until the owner's yes |
| Banners going up on a plot | The owner's yes: the draft joined the town |
| A figure sitting beside the archive, its yard without banners | A retired agent: out of the work, its record and notes kept |

Nothing is drawn that stands for nothing. A new feature first gets a place or an
act in the city, then its panel.

## 2. One city, several places

The screens are not separate pages. They are places in the same city:

- **The arena** (the day): the whole city, the roster, what needs the owner.
- **The work** (the day's project): the camera goes to the arena floor, where the project stands as a small structure; the thing being made, its saved points and the plan open beside it. The mission in the game bar opens it, and so does clicking the structure.
- **Talk to Douglas**: the camera goes to the lead's yard; a conversation opens beside it.
- **Run the town**: the camera rises to a map from above; the controls open beside it.
- **Memory**: the camera goes to the archive; the notes open beside it.

Rules of the pattern:

- The game bar (name, state, mission, purse, clock) and the row of places stay on every view.
- On a wide window the city keeps a little over half the width and the panel takes the rest. Under 900 pixels the city sits on top (38% of the height) and the panel below; under 560 pixels the bar stacks.
- The city never stops while a panel is open. A change made in a panel shows in the city at once (a paused agent lies down, a frozen town stops starting work).
- Each place has an address (`#work`, `#talk`, `#town`, `#memory`), so the back button works.
- Pairing is not a place in the city. A computer that is not paired shows one plain screen and nothing of the town: no city, no mission, no purse, no names, no notes. The owner's ruling (2026-12-03): the app is assumed to sit on each person's own computer, so pairing is done once and then never seen again.
- Under the hood (the list of runs and the bad-day previews) is a drawer over any view, not a place.

**The owner talks only to Douglas.** The owner's ruling (2026-12-03): "the user should only talk to douglas. and he in turn sends explicit and thoroughly thought instructions to agents." A question was never to be narrowed to one bare answer, which he called "too simple" and a way to "lead to accidents". So:

- No screen offers a way to write to anyone but Douglas.
- Every question that needs the owner arrives as a message from Douglas in the talk: what is asked and for whom, why now, what each answer leads to, and what Douglas recommends with one reason. The owner may ask Douglas about it before deciding, or answer in his own words; Douglas reads such an answer back and passes it on only after a confirm.
- Every job Douglas gives an agent carries a brief the owner can open: objective, why, limits, what done means, and who checks it.
- A yes that spends, deletes, publishes or sends stays two clicks, the second on a slip.

## 3. The 3D world and its pixel finish

- Drawn with three.js. Models: KayKit figures and pieces, a low-poly colosseum (origins and licences in `app/design/vendor/NOTICE.md`). No hand-drawn world, and no art from the Kenney packs (the owner's word).
- The pixel finish comes from drawing small and scaling up without smoothing: the picture is rendered at the window's size divided by a whole number (the window's height divided by 270, rounded, never under 2), with no anti-aliasing, hard-edged shadows and flat (Lambert) shading. No blur, glow or depth-of-field.
- Light is warm daylight on sand. Colour in the world belongs to the agents: each has one colour, used for its yard's banner, its ring on the ground, its roster tile and its share of the purse.
- Labels over the world are HTML, not drawn in 3D: a figure's name, and a plate per place in small capitals, ink on dark with the agent's colour as a line under it. They never take clicks away from the world.
- Camera: drag turns, scroll zooms, "City" returns. A place sets its own camera; moves are eased, never cut, except on first load and for reduced motion.
- If 3D cannot start, the page says so in one plain line where the city would be. The panels still work.

## 4. Colour

Dark panels around a bright world. The panels are quiet so the city is the colour.

| Name | Value | Used for |
| --- | --- | --- |
| `--bg` | `#1e1e2e` | The page |
| `--deep` | `#14141f` | Wells: inputs, list rows, empty coin slots |
| `--panel` | `#262637` | Panels |
| `--panel2` | `#30304a` | Buttons, the owner's own messages |
| `--line` | `#52527a` | Borders |
| `--ink` | `#ecebf7` | Text; a selected tab or place is ink with dark text |
| `--mute` | `#a9a8c4` | Labels, secondary text |
| `--amber` | `#f2b632` | What is the owner's: what waits for him, his seal, his answer, his main button, his own input; also (open points below) coins, focus, the caret, his search word in a note |
| `--dg` | `#b48cf2` | Douglas, the lead: his hue in the city, his tile, his messages' label, his pick on a fork, his orders and the town lines he writes |
| `--green` | `#49c26d` | At work, awake, done |
| `--red` | `#ef5d52` | The last fifth of the purse, over a limit |
| `--blue` | `#62b0ee` | On the road |
| `--shadow` | `#0b0b14` | The hard shadow |

- Amber is one thing only: "this is yours". It is never decoration. Douglas has his own colour, imperial violet (the owner's ruling of 2026-12-05): his figure's hue, his banners (the white banner's material tinted on a copy, no new file), his roster tile and mug, his tile in the route strip, the label of his messages, the border of his pick on a fork and of the buttons it leads to, his orders and the town lines. Violet passes 4.5 to 1 as text on every panel (6.9 on `--deep`, 5.6 on `--panel`, 4.8 on `--panel2`) and stands apart from the other six hues (the nearest is Nigel's blue). The new-agent colour that was close to it (`#c9a7ff`) is now `#ef8fe0`.
- Amber uses still open for the owner, left as they were: focus outlines and the caret, the coins and the cost in the run log, the freeze switch when on, the dusk banner's border, the main button where it is not his own act ("Follow <name>"), Ambrose's near-amber hue (`#e7c14a`), the gold in the crowd and Douglas's gold sword and shield in his yard.
- Red appears only when a ceiling or limit is near or passed.
- Text on a panel is ink or mute; both pass 4.5 to 1 on every panel colour. Text on amber is `#241a02`.
- The agents' colours are used as fills behind dark text or as markers, never as text on dark.

## 5. Type

One family, monospace, from what the computer has: Cascadia Mono, Consolas, Menlo, DejaVu Sans Mono. It is here because the app shows measurements (money, times, counts, bytes) and they must line up; numbers that change use tabular figures.

| Role | Size | Notes |
| --- | --- | --- |
| Body | 14px, line 1.45 | |
| Panel title | 17px, bold | One per panel |
| Section title | 14px, bold | |
| Brand, clock | 18px, bold, wide tracking | |
| Label (`.cap`) | 10px, capitals, tracking .14em, mute | Names a value beside or under it; never floats over a heading |
| Small | 11 to 12px | Secondary lines, list rows |

No second typeface, no italics, no gradient text. Emphasis is weight or ink against mute.

## 6. Shape and depth

- Corners are square everywhere.
- A panel is a 2px border and a hard shadow offset 3px down and right with no blur; a button the same at 2px. This is the pixel world's own depth and the only one. No soft shadows, no glass.
- A pressed button moves 2px into its shadow.
- A dashed border marks a record, not a control: amber for the owner's slip and code slip and for a town line that waits for his word, violet for Douglas's orders and the other town lines.
- Spacing steps: 2, 4, 6, 8, 10, 12, 16. Inside a group 6 to 8; between groups 10 to 12; panel padding 14 to 16.

## 7. Parts

- **Game bar.** Name and state pill (AWAKE, FROZEN, QUIET HOURS, DORMANT, NO LINE), today's mission with its steps, the purse as fifteen coins with the amount against the ceiling, the clock and the day.
- **Place buttons.** One per place; the current one is ink. The arena's button carries the count of questions waiting.
- **Question card.** Sits over the city, amber border: Douglas has a question, its title, and whom it concerns ("From Nigel", or "His own"). It holds no answer. One click goes to Talk to Douglas with that question's message scrolled into view and focused. The ticker says "Douglas has a question for you, from <agent>: <title>".
- **Question from Douglas.** A message from Douglas in the talk, in his well: the route strip, the title and what is asked, then "Why now" as one line, then the fork: one card per answer saying what it leads to, with Douglas's pick and its one reason inside the card he recommends. Under the message, outside his words, sit the app's controls: one button per answer whose words say the act ("Put the guide first", "Allow, up to $0.60" with a thumb up, "Not now" with a thumb down; the recommended one has Douglas's violet border), then "Ask Douglas about this" and "Answer in your own words". Once settled, the controls go, the route's last tile says how it ended, and one line under the message says how it ended and when, with the seal beside it when the owner sealed it. A question is never settled by a click whose result is not stated right above it.
- **Route strip.** At the top of a question: small tiles with a drawn pixel caret between them. The asking agent's roster tile with "<Name> asked", Douglas's tile, bordered violet, with "Douglas weighed it", and an amber tile with "You decide" (its mark is the thumb). Douglas's own question has two tiles: "Douglas asks", "You decide". Once settled the last tile reads how it ended: "You chose: <answer>", "You allowed it", "You said not now", "You answered in your own words", "Replaced by version 2", or "Closed: the purse ran out". It stays amber only for what the owner chose ("You allowed it", "You chose", "You answered in your own words"); "You said not now" and "Closed" are quiet. Its mark says the same: a thumb up for an allow, a thumb down for "not now", no mark for a plain choice or a closed question. The tiles are hidden from a screen reader, which hears one sentence instead ("Nigel asked, Douglas weighed it, you decide.").
- **Fork.** The outcomes side by side as equal cards, stacked under 560px. A guarded question has a thumb-up card ("If yes") and a thumb-down card ("If no"): the owner is the emperor whose thumb decides. A plain question has one card per choice and no thumbs. Douglas's pick is marked inside its card ("Douglas's pick" in violet small capitals, then his reason under a dashed rule), and that card has the violet border, because the pick is his. Once the question is settled the pick stays written in its card but turns quiet: no violet border, its label in mute.
- **Thumb.** Drawn here as square pixels in an inline SVG (`crispEdges`), in the text's colour, never an emoji or an icon font. Up is the yes, the same shape turned over is the no.
- **The two-click yes.** Under a guarded question's controls, the small-capitals label "A guarded yes · two clicks". First click: allow, with the ceiling in the button's own words, under the question's message. Second: a slip that states the act, what, for whom, the ceiling and how long it is good for, then "Press your seal". It covers that one act and runs out by itself; Cancel on a slip that ran out only closes it, and the question stays open. A slip that ran out says "This slip ran out" and takes no seal.
- **Seal.** The owner's yes, pressed onto the slip: a square amber mark, "SEALED" over the time, tilted a few degrees, with a hard shadow. It sits under the record's rows, at the right, never over a value, so a narrow slip only grows. Pressing it settles the question at once, the crowd in the arena rises as it does for a bout, the focus moves to the seal, and the card closes after a short beat, then the focus goes to the question's message. Closing the card during the beat (Escape or x) also sends the focus to the question's message, and the beat's own close then does nothing, so it never takes the focus from where the owner put it. A second press does nothing. The settled message keeps a small seal ("SEALED 14:02") at the start of its closing line. Amber, because it is the owner's. No act that spends, deletes, publishes or sends is ever one click, and a yes in the owner's own words still ends on the slip.
- **Read-back.** When the owner answers in his own words, Douglas replies with one line of what he understood ("I understood: use this headline. Pippa hears it from me as that choice. Is that right?"; for an answer that is none of the choices, "I tell Pippa what you meant, in my words"; for his own question, "I keep your words as you wrote them") and two controls under it: "Yes, pass that on" and "No, let me rephrase" (the words go back into the box). After a rephrase the old read-back turns mute, keeps no controls, and says "Withdrawn at <time> to rephrase. Nothing was passed on." Nothing reaches the agent before the yes. A no, a negation ("don't", "not now", "never") or a condition never reads as a yes: on a yes-or-no question a sentence that starts with a plain no, or carries only the no side, reads as no; anything mixed reads as unclear. Words that do not read as one answer to a guarded question are not read back: Douglas says so and the question stays open. A yes counts as plain only when nothing follows it but assent ("please", "thanks", "go ahead", "do it"); any other words after it fail closed, into version 2 or a plain "I cannot build that in". On "Yes, pass that on" the question's line says what the helper got: "Pippa heard it from Douglas, in his words: use this headline." (or "what you meant"), never the owner's typed words; his own question says "Douglas has your answer". A bare yes or no typed without "Answer in your own words" goes to the one open question, through the same read-back; with two or more open, Douglas asks "Which question is that for?", names them, and gives a "For: <title>" button for each that makes it the subject and puts the words back in the box; with none open he says nothing was passed on. It never gets a reply about the day's money.
- **Version 2: a yes with a condition (the owner's ruling of 2026-12-05).** A yes in his own words that carries a condition ("yes, but only the first page", "yes if it stays under 5 cents", "yes, up to 20 cents", "yes, max $0.20", "yes, so long as ...", "yes, assuming ...", "yes, when ...") is not acted on and not read back. Douglas replies that nothing is done yet, and a new message from him carries version 2 of the question with the condition built in: a limit on money lowers the ceiling (the title, "Allow, up to $0.05" and the yes card say the new amount); a limit on what is done ("only ...", "leaving out ...") is added to what is done, the title and the yes card. The no card says the condition applies only to a yes (on a plain question, the other choices say it falls away). The message's label adds "· version 2" and a "Version 2" row gives the condition and his words. Version 1's controls go; its closing line reads "Replaced at <time> by version 2, with your condition built in. This version can no longer be sealed." (or answered), and a click on it does nothing. Only his seal on version 2 counts, and a guarded act keeps its two clicks; the slip shows a Version row. A condition Douglas cannot build in is said plainly and the question stays open: a money limit on a choice that spends nothing, a limit at or above the ceiling, a part of going back or of putting the work aside (one act each), or anything that is neither a limit on money nor on what is done ("I cannot build "if it rains tomorrow" into the question ...").
- **Douglas's order from the owner's words (the owner's ruling of 2026-12-05).** The only text box is the one to Douglas. Words meant for a helper ("tell Nigel to ...", "Nigel, ...", "can Sterling ...", "Rupert should ...") are never passed on as typed: Douglas writes a full order from them (To, Objective in his words with "me" and "my" turned into "the owner", Why "The owner asked for it in the talk at <time>", the agent's own limits, Done means, Checked by) and reads it back in a message of his: "This is the order for Nigel. Send it?", the order in full under it, and two controls: "Send this order" (amber, the owner's act) and "Change it". "Change it" withdraws the read-back ("Withdrawn at <time> to change it. Nothing was sent."), makes the order the subject of the box ("The order for Nigel"), and puts his words back in the box; Douglas reads the changed order back the same way. Only "Send this order" sends it: it becomes a numbered order like any other ("Order 4 · Douglas to Nigel"), its town line with "Read the order" and its plate on the road, and the read-back says "Sent at <time> as Order 4 · Douglas to Nigel" with "Read the order"; the focus moves to that message. An agent at work gets it as soon as it is free. A plain question about a helper ("Nigel, what are you working on?") is not an order. An agent paused, retired or still a draft gets no order, and Douglas says why, both when he reads it back and if it happens before "Send this order" (the controls go and the line says "Nothing was sent."). The Checked by in the read-back is the checker the sent order uses. Once settled, the read-back's own line is its heading: "The order for Nigel, sent." or "The order for Nigel, withdrawn to change it.", labelled "· an order".
- **Subject line.** Above the text box while a question is marked: "Asking Douglas about" or "Answering in your own words", the question's title (or "The order for <name>" while an order is being changed), and Clear (Escape clears it too). Amber border, because it is the owner's own input. It lasts for one message.
- **Order (the brief Douglas sends).** What Douglas sends an agent with each job, as a record in Douglas's dashed violet border: To, Objective, Why, Limits (what the agent may not do for this job; its money ceiling for the job; no spending, deleting, publishing or sending without the owner's yes), Done means, Checked by (never the maker: "<name>, once it is made", then "<name> is named. Nobody yet: it waits for a check", "<name>, checking it now", and "<name>, at <time>: it holds"; if the named checker is busy, the line says who checks instead; a check that sent it back adds "Sent back once, by <name> at <time>: <the reason>"), Sent (with when it was made, when it stopped because the day's money ran out and the order that picked it up the next day, or the order it picks up). A check's own order has a Verdict row instead ("It holds", "Sent back: <the reason>", or, for a check that ends after its job was called back, "None: the job was called back", which neither passes nor sends anything back). An order is written to the agent: the owner is "the owner", never "you". Each order is numbered, counted per day in the order they are sent ("Order 14"); an order from an earlier day shows its day ("Day 11 · Order 6"); a check gets its own short numbered order for the checker. On screen the record is always called an order, never a brief. Its card is headed "Order 14 · Douglas to Nigel", with Douglas's own tile as the mark beside the heading. It shows in the agent's card as "Order 14 from Douglas" for the job in hand, and opens from the talk, where each order is one town line, "Order 14 · Douglas to Nigel: <objective>", with "Read the order". A job Douglas does himself is his own, never an order to himself, and has no number: the line reads "Douglas took on: <objective>" with "Read the job", and the card is headed "Douglas's own job", with the same fields. Lines that follow each other share one box and show the latest three ("2 earlier jobs"); "Show them" opens the rest and moves focus to that box's first line. Long words in an order wrap inside the card.
- **Order plate.** In the city, a small plate ("ORDER 14", in the label style over the world, underlined in the receiving agent's colour) travels past the yards from Douglas's yard to the agent's yard, rests there while the job is made and checked, and goes once the check holds or the job stops. While it rests it says where the job stands: "ORDER 14 · MADE, WAITS FOR A CHECK", "ORDER 14 · BEING CHECKED", "ORDER 14 · SENT BACK". An order sent to an agent that is busy rests at its yard until the agent takes it. A check held in the arena shows its plate at the checker's yard. A job stopped without finishing (the day's money ran out) takes its plate with it, its order says "stopped at <time>, when the day's money ran out", and the agent's card says no job is in hand; the order that picks it up the next morning brings a new plate. Clicking a plate opens the order; when that card closes, the focus goes to the agent's tile in the roster (or the current place button when the roster is not shown), never to a moving plate. Pointed at, a plate turns ink on dark text, never amber: an order is not the owner's. At most the newest three show; older ones rest unseen. The plate is for the eye and the mouse: it is hidden from a screen reader and left out of the keyboard order, and the same order is reached by keyboard from its line in the talk and from the agent's card. When the 3D cannot start there are no plates, and everything else works.
- **The work.** The fifth place. Its head: what kind of thing is made ("A page", "A document") and that it follows Douglas's plan, the project's name, and one line of where it stands ("2 of 5 steps done. Nigel is at work on it.", naming only an agent whose job in hand is a step). Then the thing, then the saved points, then the plan. A mission with no project reads "No project today" in the bar; the place says so in one line and offers "Give Douglas a project", which goes to the existing box in the arena.
- **Thing.** The product being made, drawn in real HTML in a framed well, in a plain light page style of its own (warm white, system type, a green button), because it is the owner's product and not part of the app. It grows as steps finish: the plan's empty grey boxes, then the headline and words, the sign-up form, the price boxes, the privacy link after the last read. A change the owner asked for shows under the rest as "Changed as asked: <his words>". The part being made right now has a 2px dashed outline and a caption over it in the city's label style, underlined in the colour of whoever holds it: "<Name> is <adding what>", "<Name> made <the part>, waiting for a check" once it is made (the part then shows inside the dashed outline), or "<Checker> is checking <the part>" while it is checked. An order queued behind another job reads "<The part> is next for <Name>"; one the money stopped reads "<Name>'s work on <the part> stopped: the day's money ran out" (or "<The part>, next for <Name>, stopped: ..."), and no one is named as at work on it. The caption shows only while an order for that part is out, so with no one working (the 3D failing, or before the city starts) no one is named. The thing's own titles are drawn as plain text with classes, not as headings of the app. A project the owner gives that is not a page (by the words in its name) grows as a document: title, headings, text lines, then its third part. A newly finished part arrives with the 180ms panel move.
- **Step.** One line of the plan: a small square lamp (filled green done, a neutral hatched square for made, because nothing is green before a check, green ring now, amber when it waits for the owner, empty waiting), the number, the title, and the doer with a few words of state ("done 13:06, checked by Sterling", "now", "made, waiting for a check", "being checked by Sterling", "sent back by Sterling", "stopped: the day's money ran out, starts again tomorrow", "waiting", "waits for you"). Done means checked (the owner's ruling of 2026-12-05): a step is made, then checked by a second agent, never its maker, and only then done. Nowhere does the page say done, finished or show the green done lamp before the check. A made step, opened, says who made it and that it waits for a check (or who is checking it, against its order), with "Checked by: Nobody yet. It counts as done only after a check." A check that fails sends the step back to its maker with the reason ("Sterling sent it back at 13:00: <the reason>. Nigel is making it again."), and the maker makes it again under the same order. In the stand-in project the sign-up form fails its first check (a name made only of spaces got through). One step is open at a time. An open finished step shows, first, what was done in plain words (two or three short sentences for someone who does not build: what was made and what the product now has, never a sentence about the preview), then Done by, Order (a link that opens the order's card), Checked by (`<name>: <what the check found>`), Cost ("$0.08 to make, within its order's $0.12; $0.06 to check") and When. A step at work shows its order's objective and who checks it ("Nigel is at work on it: ..." only while that order is the agent's job in hand; an order queued behind another job reads "It is next for Nigel, after the job in hand: ..."); a waiting step says what it waits for. A step whose order the money stopped says whether its agent was at work on it or had it next. A step whose maker is paused or retired says so ("Rupert is paused, so this step waits until Rupert is back on duty") and offers nothing it cannot do. In the stand-in project the steps run strictly in plan order: an order is tied only to the first step not done, a step's job is its own (not one of the agent's everyday jobs), and the last read never starts before every earlier step is done. Each done step's "Checked by" tells the same as its order and the town line. The order's card names its step back ("Step 3 of 5 of <project>", or "Checks step 3 ...") with "Go to the step".
- **Saved point.** Left each time a step is done: a small box with the time and a few words ("17:20 words in"), in a strip that scrolls sideways when it does not fit, with room for the focus outline. Choosing one is a look back.
- **Look back.** The thing as it was at that point, with a dashed mute frame and a bar over it: "A look back · nothing changes" and "Looking at 17:20 · words in" on a line of their own, then "Back to now" (Escape too) and "Go back to this point" under them. The plan marks the step of that point. Nothing changes until "Go back to this point", which is offered only while the work is open, the line is up and later work would be lost. Going back throws work away, so it is a guarded act: Douglas asks it as a question in the talk ("Go back to 17:20 · words in?", with what is thrown away, his pick "Not now" and its reason: to fix one part, ask for a change at the end instead), and the yes ends on the slip with the seal. The slip reads Act "Go back", For "The work", Throws away "<the steps>". Once sealed, the thing and the plan return to that point, the steps after it wait again, their old orders say they were called back, the later points go, and Douglas sends the orders again in turn. A called-back job stops at once, with its check, and spends nothing more; a job queued for a later step is forgotten. If the work moved on between the question and the seal (more would be thrown away than the question named), the seal is refused: the question closes with "The work moved on since this was asked" and nothing changes. Choosing another point while a go-back question is open closes the old one ("You chose another point") and asks the new one. Adding a change also closes it.
- **Play back.** "Play it back" steps the thing through every saved point, about 1.2 seconds each, with the matching step marked, and then returns to now; the same button reads "Stop" while it plays and "Play it back" again at the end. Under reduced motion it is two buttons, "Previous point" and "Next point", and nothing moves by itself.
- **Your word.** The plan's last step is the owner's. When every step is done and checked, Douglas says so in the talk and the step opens: "Accept it" (amber) settles the project, tops out the structure and the crowd rises; "Ask for a change" goes to Talk to Douglas with the work as the subject ("A change to <project>"). Douglas reads the change back ("I add it as step 6 ... for Nigel, with its order ...") with "Yes, add that step" and "No, let me rephrase"; only on the yes is the step added before the owner's, with its order, and the owner's word waits again. Talk lines about the work carry "See the work".
- **A new project over unfinished work.** Giving Douglas a project while the day's work is not finished throws that work away, so it is a guarded question from Douglas like going back: "Put <work> aside for <project>?", naming what is thrown away (the plan, its finished steps and the one under way, its saved points and its picture), Douglas's pick "Not now" with its reason, and the yes on the slip with the seal. Only on the seal are the old orders under way called back and the new project planned; if the work moved on in between, the seal is refused as for going back. With the work accepted, or no work, the project starts at once.
- **Roster tile.** The agent's colour and initial, name, a dot for its state, and what it is doing in words.
- **Switch.** A small button with a square lamp: grey off, green on, amber for a switch that holds things back (freeze).
- **Stepper.** Minus, a fixed-width number, plus. For shares, hours and the ceiling. A stepper that cannot go further is off, and the line under it says what stops it, with the number.
- **The ceiling.** The stepper only proposes an amount, in half dollars. While the proposal differs from the ceiling, a line states the ceiling as it is and offers the first click ("Change it to $3.50") and a way back ("Keep $3.00"). The second click is the slip: act, from, to, for whom, spent today, good for two minutes. The ceiling never goes under what is shared out. Undoing a ceiling change is itself a ceiling change, so it opens the same slip.
- **State tag.** A small boxed word beside an agent's name: DRAFT (dashed amber: it waits for the owner) or RETIRED (mute).
- **Add an agent.** A button under the list opens a short form in the panel, not a card: name, role, what it does. It makes a draft. The draft's own box holds the one main button, "Yes, <name> joins the town".
- **Retire.** A plain button at the foot of an agent's box turns the box into the retirement itself: if the agent is the only one for a kind of work, the owner first picks who takes it; then "Retire <name>" beside "Keep <name>". The lead cannot be retired, and the box says why. A retired agent keeps its row, greyed, and its place in memory.
- **Share bar.** One strip split into the agents' colours, with the sum against the ceiling in words under it.
- **Message.** The lead's words in a well, his label in violet; the owner's in a lighter box on the right, its label naming the question when it is about one or answers one (or "the order for <name>, changed"); a dashed violet line for what the town did because of the talk and for each job Douglas gave out, and a dashed amber one for a line that waits for the owner's word ("<project> is finished and checked. It waits for your word."). A question is a message from Douglas, never a system line. An agent's words, Douglas's included, are always plain text and can never be a button; the controls under a message belong to the app.
- **Place chip.** A memory place with its count of notes.
- **Note.** Who, when, which job, then the words. An archived note has a dashed border.
- **Meter.** The standing note's size against its limit; green, red when over, and saving is refused while over.
- **Change list.** Time, what changed, Undo. An undone line is struck through and stays. A change that was changed again later is undone only after the later one. A change the engine has no way back from says "no undo" (a draft that joined the town: retire it instead). A computer that was paired or cut off is in the list with no Undo; under a cut-off the line says what brings it back (pair it again at that computer). Undoing a retirement brings the agent back as a draft, which needs the owner's yes again.
- **Pairing screen.** One centred panel on the bare page, in the same dark panel, border and hard shadow: the name with a state pill (NOT PAIRED, CUT OFF, NO LINE), a title with the step under it, and one amber button. Step 1 asks where the server is; step 2 shows the code to type on the server. When the server takes the code the screen goes and the town is there, with one line in the ticker.
- **Address field.** One labelled field for where the server is, with a refusal line under it that says what was tried and what to check. A refusal keeps what was typed.
- **Code slip.** The pairing code as a record, in the dashed amber border: the code in large spaced letters (selectable as one piece, and spelled out letter by letter for a screen reader), the line to type on the server, this computer's name, and how long the code is good for. The time turns red in the last minute. A code that ran out is struck through and one button makes a new one. The code is typed on the server, never into the app.
- **Computer row.** In Run the town, under the agents: each paired computer with its name, when it was paired, a THIS COMPUTER mark on the one in use, and "Cut off <name>", for a computer that was lost or sold. Cutting off is two clicks: the second is a card that names the computer, says what happens and what brings it back, and opens with the focus on "Keep it". A row that was cut off is struck through with the time, and is gone the next time Run the town is opened.
- **Ticker.** One line at the foot of the city saying the latest thing that happened, with a dot in the colour of who did it.
- **Banner.** Centred over a grey city for dormant and no-line, with one button.
- **Drawer.** Under the hood, from the right.

## 8. Motion

The city is where the life is; the panels stay calm.

- Panels, cards, new messages and new notes arrive with one short move: 180ms, `cubic-bezier(.23,1,.32,1)`, a 6px rise and a fade.
- The drawer slides in 220ms, `cubic-bezier(.32,.72,0,1)`.
- A button press is 120ms.
- Nothing in a panel loops, except three small dots while the lead is answering.
- In the city: figures walk, work, carry, fight a bout and rest; the camera eases between places.
- **The seal** is the one authored moment in the talk: it is stamped in 180ms, `cubic-bezier(.23,1,.32,1)`, from scale 1.12 and opacity 0 to its resting tilt, transform and opacity only, no bounce. The card closes 600ms after the press.
- **The structure's courses** rise from the floor as a step is done: a vertical scale from 5% to full in about half a second, ease-out (cubic). Under reduced motion a course is simply there.
- **Play back** changes the thing every 1.2 seconds; each change is the panel's own 180ms move.
- **An order plate** travels past the yards from Douglas's yard to the agent's in 3.2s with an ease-in-out (cubic), then rests at the yard. Its label changes in place as the job is made, checked or sent back; nothing moves for it.
- Version 2 of a question, an order read back and a sent order arrive as new messages with the panel's own 180ms move, as every message does (off under reduced motion); nothing else new moves.
- **Reduced motion:** the seal simply appears and the card closes at once; an order plate appears at the agent's yard without travelling. Otherwise: panel and card animations are off, the camera cuts instead of easing, and the dots stop. The figures stand still and are placed where they are going instead of walking there, the crowd does not move and the city does not drift; where each agent is and what it is doing still shows.

## 9. States every screen has

- **Empty.** Says what is absent and what to do next, in one line. No picture of nothing.
- **Frozen / quiet hours.** The pill says so; nothing starts by itself; the owner's own start still works.
- **Purse used up.** The city goes to dusk, a banner states the amount against the ceiling and that what the money stopped starts again by itself in the morning, talking is off with the reason beside the box, and one button starts the next day (in the design page only). A question that needs money closes, with a line saying so under its message; a question that needs none stays open and can still be decided with its buttons. Asking Douglas about it and answering in own words are off, with the reason under the controls: an answer from Douglas costs money.
- **No project.** The bar's mission reads "No project today"; The work says so in one line and offers "Give Douglas a project". After the owner accepts, the project stays until the next day starts.
- **Picked up in the morning (the owner's ruling of 2026-12-05).** Every job and check the day's money stopped is written down. When the next day starts, each starts again by itself, under a new order that names the one it picks up (and the old order names the new one), and Douglas says so in the talk and the ticker: "Day 13. Picked up where the money stopped: filing the notes, Prudence; the sign-up form, Nigel; the check of counting the month, Douglas." The orders waiting in an agent's queue when the money ran out (work sent back to it, an order the owner sent while it was busy) stop too and are written down with the rest. The line says "picked up" only for what has really started; what waits behind the job in hand is named as next ("Fixing the footer is next for Nigel."), and a check with nobody free "waits for a free agent". A job stopped for any other reason (called back by the owner, his no, its own ceiling) is not started again by itself. An agent that is paused or retired by then is not given it; if nobody who can do it is free, Douglas says what waits.
- **Purse used up, in The work.** The head says the project stops where it is and what stopped starts again by itself tomorrow; a step at work reads "stopped: the day's money ran out, starts again tomorrow" and, opened, says when its order stopped; a made step whose check was stopped says the check starts again by itself tomorrow; "Ask for a change" is off with the reason (an answer from Douglas costs money); accepting still works, because it spends nothing. A going-back question stays open, because it spends nothing, and Douglas's own job still stops. A question about a new project closes, because planning it costs money. The next day the stopped orders are sent again and the stopped checks start again, and the step goes on from "now".
- **A maker waits for you, in The work.** When the maker of a step holds an open question for the owner (a plain one or a guarded one), the first step not done by that maker turns amber and reads "<Name> · waits for you", not "waiting" or "now". Opened, it says "<Name> waits for your answer: <the question's title>", with an amber "Go to the question" that opens Talk to Douglas at that question. The line under the project title adds "Waits for your answer.", and the maker is not named as at work while the question is open. Once the question is settled, the step goes back to its own state. The work's own questions (going back, a new project) are not a maker's question and change no step.
- **Line down, in The work.** The thing stays as the last picture, greyed, with "As of <time>"; looking back and playing back still work; going back is not offered, and accepting refuses with the same plain line as every other change.
- **The work at 420px.** The thing on top, then the saved points as a sideways strip with the same focus outline, then the plan. The page never scrolls sideways.
- **Line down.** The city goes grey and still, a banner says it is the last picture that arrived, an open card closes, no question can be answered, every control that changes something refuses with the same plain line, and typing is off with the reason in the box. The city's question card still leads to the question, and an order can still be read.
- **An agent paused or retired with a question open.** As before: pausing leaves the question open, and an agent cannot be retired while it waits at the box.
- **Over a limit.** The control that would break the limit is refused where it is, with the number.
- **Purse used up, in Run the town.** The controls still work, because the engine lets the owner manage a resting town. Raising the ceiling above what was spent wakes the city the same day.
- **Not paired.** The pairing screen, step 1 then step 2. Nothing of the town is drawn behind it.
- **Cut off.** The server no longer accepts this computer: the same plain screen says so, with one button that starts pairing again with the address already filled in.
- **Town out of reach.** The server did not answer when the app opened: the same plain screen names the likely cause without claiming to know it, with "Try again". This differs from a dropped line, where the last picture stays, grey.
- **Line down, in Run the town.** The list of computers stays, headed with the time it was true at ("as of 14:29"); cutting off is refused with the same plain line as every other change.
- **Focus.** A 2px amber outline, 2px away, on every control. Everything in the panels works from the keyboard. Arriving from the city's question card puts the focus on the question's message (outlined the same way); after a question is settled, or whenever a block's controls go, the focus moves to that block's own message, never to a neighbouring button; when the talk is redrawn by something new, the focus stays where it was and the talk does not jump to the bottom unless it was already there. A screen reader hears each new question once, in the words of the ticker; a question raised from under the hood is read once, by the focus landing on its card.

## 10. Words

- Plain, short, in the town's own terms: yard, arena, purse, ceiling, road, box, archive.
- A button says what it does ("Allow, up to $0.60", "Move older notes to the archive").
- A refusal says what stopped it and what brings it back.
- Money always appears with its ceiling. Numbers are never invented: the design page says on its face that its data is stand-in.
- The text on a screen never describes the screen. It names things and states facts.
- No exclamation marks, no emoji, no praise.

## 11. Not drawn yet

The real data. It gets its place in the city first.

Simplified on the design page, and to be settled with the engine before the real screens:
the page lets an agent be retired only when it is not in the middle of something (what the
engine does with work in flight is still open in ADR-0011); a new agent's record is three
fields (the real template has more); the stand-in city has room for seven more yards;
retiring and handing the work to another agent is one step on the page and two operations
in the engine; an agent that is brought back starts with no share (the engine's record is
silent on this); the ceiling moves in half dollars, so its floor is the shares rounded up.

Pairing: what the record (ADR-0037) does not decide, and the stand-in the page shows for each.
The page marks the address and the code as stand-ins on its face.

- How the app learns where the server is: typed by the owner.
- The code's form and life: two groups of four letters and digits with no look-alikes, good for ten minutes.
- The server command: `hallward pair <code>`. What the command says to a wrong code, and whether wrong tries are limited, is the engine's to decide; the page shows only a hint line.
- Whether a new code also means new keys: the page shows only a new code.
- How many computers may be paired: the page sets no limit.
- Whether one computer may cut off another, and whether the server asks for a one-use slip for it: the page allows it, with two clicks and no countdown.
- Whether the app can tell "cut off" from other refusals, and "the private network is off here" from "the server is off": the page tells the first apart and names only the likely cause of the second.
- Whether the last picture is kept across a restart: it is not, so a town out of reach shows the plain screen.
- What happens to this computer's old keys after a cut-off: the page says nothing.

Talking through Douglas: what the engine has not decided, and the stand-in the page shows for each.

- An order's number: the page counts orders per day from 1 in sending order, checks included; the engine's job record may number them otherwise.
- The order's fields: objective, why, may not, money ceiling for the job, done means, checker, sent and finished. The engine's job record may hold more or fewer; the page writes one order per stand-in job by hand and builds the others from a project's name.
- Whether a read-back is one model call: the page charges it as one answer ($0.02), like any other answer from Douglas.
- What a free-text answer may settle: on the page it settles a plain question (with or without matching one of the answers), only leads to the slip for a guarded yes, and closes a guarded question only as "not now". Words that read as neither on a guarded question settle nothing.
- How the answer in free words is read: the page matches a few words per answer; the engine's way is open.
- Who checks a job: the page names a checker per agent, free agents first, and takes the next free one when that one is busy. On this page every job sent with an order is made, then waits until someone other than its maker is free, and only that check makes it done, so the purse drains faster than a real day would. A check is a bout in the arena when the maker can carry the work there and the pit is free; otherwise the checker reads it at its own yard. The stand-in faults: a step's own written fault is found once, and a job outside a project now and then (one in ten) falls short of what done means and goes back. How a real check is judged is open.
- How Douglas reads a condition or an order in free words: the page knows a few shapes (an amount of money, "only", "just", "leaving out", "except", "without"; any other words after a yes fail closed; "tell <name> to", "<name>,", "can <name>", "<name> should"); the engine's way is open.
- With the 3D failing, the page still runs the day without the drawing (jobs are made, checked and picked up, and the panels show it); there are no plates and no figures.
- Which agent may raise a question: on the page only one standing free (not working, not locked, not in a bout or carrying), so no job in hand is dropped or set aside for a question.
- A project the owner gives becomes three jobs (laying out, a first draft, and its cost, its build or its study material, by the words in its name), handed out when Douglas finishes planning.

The work: what the engine has not decided, and the stand-in the page shows for each.

- What a saved point really is: on the page it is a list of which steps were done at that time, and the picture is drawn again from it. In the engine it may be a copy of the files, a commit, or a snapshot of the shared workspace.
- How going back works for work that already left the town (a page put online, a message sent): the page has none, because no stand-in step publishes or sends. In the engine going back can only undo what the town still holds; what left must be undone by a new step, and the question must say so.
- How a preview is made for a thing that is not a page: the page draws a stand-in document from the project's name. In the engine it may be the real file, a rendered copy, or a summary written by the maker.
- The plain-words account of a step: the page has one written by hand for each stand-in step and a sentence per kind of job for a project the owner gives. In the engine it would be written by the maker with the result, and read by the checker.
- The stand-in project's first two orders (the plan and the words) were sent on day 11, before the page opens, and are kept apart from the day's count of orders, which still starts at 1.
- The stand-in project runs its steps strictly in order; a project the owner gives runs its three jobs side by side once the plan is done, as the engine's own hand-out does today.
- A step's cost is what its order spent plus what its check spent; the plan's own cost is Douglas's job.
- What the town does with the work after "Accept it": the page settles it and keeps it until the next day; publishing or sending it would be its own guarded act.

Questions are raised from "Under the hood", under "Try a bad day": "Raise a plain question" and "Raise a guarded question", as an agent would. Two may be open at once.

On the page, what the server and the other computers would do is played from "Under the hood", under
"Try a bad day": start as a new computer, the server takes the code, the code's last minute, the code runs
out, a second computer pairs, the server cuts this computer off, the town is out of reach. "Try again"
always succeeds after a moment. An earlier take drew pairing as a fifth place, a gate in a city wall with a
torch per computer; the owner called it redundant (2026-12-03) and it was taken out.

## 12. Where each choice comes from

- The arena city, 3D with a pixel finish: the owner's pick and his "yes" to the built page (2026-12-02).
- The world as the interface, dense and alive, with a game bar: his own reference pictures of worlds used as interfaces.
- "Every element means something" and "little on screen, detail on a tap": his standing taste.
- The two-click yes, the ceiling, shares, freeze, quiet hours, roads, the change list with undo, memory by place with a standing note and an archive nothing is deleted from: the engine's own rules (ADR-0018, 0022, 0028, 0030, 0031, 0037).
- A new agent is always a draft and only the owner's yes makes it active; a retirement may not leave a kind of work with nobody, takes the agent off every hand-over list and deletes nothing; a retired agent comes back only as a draft; the lead cannot be retired; the ceiling may not go under the shares, and raising it lets waiting work go on: ADR-0011 and ADR-0018, and the engine's check "budgets add up". The two clicks and the slip for a ceiling change are this app's choice (in the engine it is a plain operation of the owner): it is the one setting that lets more money be spent.
- Pairing by a short code typed on the server, each computer with its own keys, cut off singly, and nothing of the town shown before pairing: ADR-0037, decisions 2 to 6. From how others do it, ideas only: GitHub's device sign-in (a short code in two groups, shown large with the place to type it and its time left; a code that ran out is replaced, not retried), Tailscale's removal of a device and Signal's linked devices (a list of devices inside the settings, a second click that names the one being removed, and pairing again as the only way back). These were read as search results, not on the makers' own pages.
- Every question through Douglas, a read-back before a free answer is passed on, and a brief with every job: the owner's ruling of 2026-12-03. From how others do it, ideas only, read as search results and not on the makers' own pages: approval screens for agents that show the proposed act, what follows and whether it can be undone before any approve button, and warn that bare one-click approvals get clicked by reflex; delegation briefs that give an objective, the output wanted, the tools, the limits and when to stop (Anthropic's write-up on its multi-agent research system); reading an instruction back before carrying it out, as in aviation and medicine. The look of that talk (2026-12-03, the owner's "Yes, build that" to the lead's sketch), ideas only: the emperor's thumb in the arena, from the page's own world; a seal pressed on a document as the act of approval; the trail of who handled a request before it reached the one who decides, as in ticket and approval tools; numbered dispatch orders.
- The work (2026-12-03, the owner's "Yes, build it"; his first worry was "that i wont understand what they did"): from how others do it, ideas and structure only, read as search results (Devin's and Replit's own help pages among them), none tried hands-on, no name, look or code taken: the thing itself shown live beside the talk while it is built (app builders such as Lovable, Replit and v0); a plan proposed first, then one running list whose steps open to what was done (Devin); a saved point at each milestone that can be viewed without going back, and one act to go back (Replit's checkpoints); a replay of every step of a finished job (Manus); review of a finished piece with a change sent back (Asana, monday). The structure rising on the arena floor and the topping out are from the page's own world; its pieces are the vendor's banner and torch, the courses are plain boxes.
- The dark panels, mono type and hard square shadow: taken from the affirmed page as built, kept because they frame a pixel world without competing with it.
- Models and library: `app/design/vendor/NOTICE.md`.
