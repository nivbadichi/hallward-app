'use strict';
// The words the engine itself says to a person, in both languages, and the pages it writes from the
// records. Nothing here decides anything.

const { AGAIN, HOLD, NOW, LATER } = require('./machine');

const heb = (f) => f.project.language !== 'en';
const pick = (f, pair) => (heb(f) ? pair[0] : pair[1]);

const DOCS = {
  'prd.md': ['מסמך הדרישות', 'The requirements'], 'estimate.md': ['ההערכה', 'The estimate'], 'plan.md': ['תכנית הפרויקט', 'The project plan'],
  'design.md': ['העיצוב', 'The design'], 'architecture.md': ['תכנית הבנייה', 'The building plan'], 'progress.md': ['ההתקדמות', 'The progress'],
  'process.lock.json': ['דרך העבודה', 'The way of working'], 'package/manual.md': ['המדריך למשתמש', 'The user manual'],
  'package/install.md': ['איך פותחים ומפעילים', 'How to open and start it'], 'package/handover.md': ['דף המסירה', 'The handover page'],
  'reviews/prd-review.md': ['בדיקת הדרישות', 'The check of the requirements'], 'reviews/finance.md': ['בדיקת ההערכה', 'The check of the estimate'],
  'reviews/design-review.md': ['בדיקת העיצוב', 'The check of the design'], 'reviews/architecture-review.md': ['בדיקת תכנית הבנייה', 'The check of the building plan'],
  'reviews/package-check.md': ['בדיקת החבילה', 'The check of the package'],
};
const TEXTS = {
  delegated: ({ question, choice }) => (choice ? [`${question} בחרנו בשבילך: ${choice}`, `${question} We chose for you: ${choice}`] : [`${question} נבחר בשבילך ונראה לך.`, `${question} We will choose for you and show you.`]),
  ours: () => ['עוד לא נאמר, ולכן נבחר בעצמנו ונראה לך.', 'Not said yet, so we will choose and show you.'],
  unread: () => ['לא הצלחנו לקרוא את האתר', 'The site could not be read'],
  unstudied: () => ['קראנו את האתר, אבל לא הצלחנו לסכם אותו', 'The site was read, but we could not sum it up'],
  from: () => ['מה נלקח מהדוגמאות', 'What came from the examples'],
  mend: () => ['תיקון לפי מה שנאמר', 'A correction, as asked'],
  doc: ({ path }) => DOCS[path.replace(/^docs\/hallward\//, '')] ?? [path, path],
  preview: () => ['התוצאה עצמה, לפתיחה ולבדיקה', 'The result itself, to open and try'],
  gate: ({ title }) => [`${title}. כל בדיקות החובה עברו, ולכן אנחנו ממליצים לאשר. האם לאשר?`, `${title}. Every mandatory check passed, so we recommend a yes. Do you approve?`],
  rejected: ({ reason }) => [`לא נוכל לקחת את הבקשה הזאת. ${reason ?? ''}`.trim(), `We cannot take this request. ${reason ?? ''}`.trim()],
  held: () => ['הפרויקט הושהה לפי בחירתך.', 'The project is on hold, as you chose.'],
  live: () => ['הגרסה מוכנה, וכל החבילה שלה מחכה לך בפרויקט.', 'The version is ready, and its whole package waits for you in the project.'],
  lock: () => ['דרך העבודה של הפרויקט השתנתה מאז שננעלה, ולכן עצרנו עד שמישהו יבדוק.', 'The way of working changed after it was locked, so we stopped until somebody looks at it.'],
  order: () => ['משהו ברשומות הפרויקט אינו לפי הסדר, ולכן עצרנו עד שמישהו יבדוק.', 'Something in the records is out of order, so we stopped until somebody looks at it.'],
  broken: () => ['אותו צעד נכשל שלוש פעמים אצלנו, ולכן עצרנו. אפשר להמשיך ונוסה שוב.', 'The same step failed three times on our side, so we stopped. Resume, and we will try again.'],
};
const T = (f, key, about = {}) => pick(f, TEXTS[key](about));

const GATES = {
  G0: ['קבלת הבקשה', 'Taking the request'], G1: ['מה נבנה', 'What will be built'], G2: ['כמה זה ייקח ואיך נעבוד', 'What it takes and how we will work'],
  G3: ['איך זה ייראה', 'How it will look'], R1: ['בדיקה חוזרת של ההערכה', 'A second look at the estimate'], G4: ['קבלת הגרסה', 'Accepting the version'], G5: ['שחרור הגרסה', 'Releasing the version'],
};
function titleOfGate(f, covers) {
  // One name for a joined gate; a small version's design is seen in the version itself.
  const names = covers.filter((g) => g !== 'G3' || covers.length === 1).map((g) => pick(f, GATES[g] ?? [g, g]));
  return names.map((n, i) => (i === 0 ? n : heb(f) ? `ו${n}` : n.toLowerCase())).join(heb(f) ? ' ' : ' and ');
}

// ---- Where the person is, what happens now and why, what comes next and what it gives.
const STEPS = ['open', 'interview', 'playback', 'requirements', 'approval', 'build', 'accept', 'deliver'];
const JOURNEY = {
  open: [['אנחנו רושמים את הבקשה', 'כדי להתחיל ממה שכבר אמרת', 'סבב שאלות ראשון', 'שאלות שמתאימות לך'], ['We are registering the request', 'So that we start from what you already said', 'A first round of questions', 'Questions that fit you']],
  interview: [['אנחנו מבררים מה בדיוק צריך', 'כל תשובה חוסכת תיקון אחר כך', 'נחזור עליך עם מה שהבנו', 'סיכום במילים פשוטות שאפשר לתקן'], ['We are finding out exactly what is needed', 'Every answer saves a correction later', 'We will say back what we understood', 'A plain summary that you can correct']],
  playback: [['בדיקה שהבנו נכון', 'טעות כאן עולה הרבה יותר אחרי שבונים', 'כתיבת הדרישות', 'מסמך דרישות מלא'], ['Checking that we understood', 'A mistake here costs much more after building', 'Writing the requirements', 'A full requirements document']],
  requirements: [['אנחנו כותבים את הדרישות ואת ההערכה', 'כדי שתדע מה תקבל וכמה זה ייקח', 'אישור שלך לפני שבונים', 'מה נבנה, מה לא וכמה זה ייקח'], ['We are writing the requirements and the estimate', 'So that you know what you will get and what it takes', 'Your approval before anything is built', 'What will be built, what will not, and what it takes']],
  approval: [['מחכים לאישור שלך', 'שום דבר לא נבנה בלי הסכמה שלך', 'עיצוב ובנייה', 'גרסה שאפשר לפתוח ולבדוק'], ['Waiting for your approval', 'Nothing is built without your consent', 'Design and building', 'A version you can open and try']],
  build: [['אנחנו בונים ובודקים', 'כל חלק נבדק בידי מי שלא בנה אותו', 'נציג לך את הגרסה', 'גרסה שאפשר לפתוח ולבדוק'], ['We are building and checking', 'Every part is checked by somebody who did not build it', 'We will show you the version', 'A version you can open and try']],
  accept: [['הגרסה מחכה לבדיקה שלך', 'רק מי שהזמין יודע אם זה מה שרצה', 'שחרור ומסירה', 'המוצר עם כל מה שסביבו'], ['The version waits for you to check it', 'Only you know if this is what you wanted', 'Release and handover', 'The product with everything around it']],
  deliver: [['אנחנו מוסרים את הגרסה', 'כדי שהכול יהיה אצלך', 'אפשר להשתמש, ולבקש שינוי בכל זמן', 'המוצר, המדריך ודף התמיכה'], ['We are handing the version over', 'So that everything is with you', 'Use it, and ask for a change at any time', 'The product, the manual and the support page']],
};
function stepOf(f, action) {
  const stage = Number((action.stage ?? f.project.stage ?? 'S0').slice(1));
  const gate = action.do === 'wait' && action.why === 'gate';
  if (action.act === 'release' || action.act === 'live' || action.do === 'done') return 'deliver';
  if (stage === 0) return 'open';
  if (stage === 1) return action.why === 'playback' || action.act === 'offer-playback' ? 'playback' : 'interview';
  if (gate) return stage >= 10 ? 'accept' : 'approval';
  if (stage <= 3) return action.act === 'open-gate' ? 'approval' : 'requirements';
  if (stage <= 6) return 'build';
  return stage === 14 ? 'deliver' : action.act === 'open-gate' ? 'accept' : 'build';
}
function journeyFor(f, action) {
  if (['closed', 'rejected'].includes(f.project.state) || action.why === 'usage') return null;
  const step = stepOf(f, action);
  const [now, why, next, gets] = JOURNEY[step][heb(f) ? 0 : 1];
  return { step, steps: STEPS, now, why, next, gets };
}

// ---- A question about work that is stuck, with the reason and the two ways on.
const STEP_NAMES = {
  intake: ['רישום הבקשה', 'registering the request'], interview: ['הכנת השאלות', 'preparing the questions'], prd: ['כתיבת הדרישות', 'writing the requirements'], estimate: ['ההערכה', 'the estimate'],
  design: ['העיצוב', 'the design'], architecture: ['תכנית הבנייה', 'the building plan'], build: ['הבנייה', 'the building'], tests: ['כתיבת הבדיקות', 'writing the tests'], manual: ['כתיבת המדריך', 'writing the manual'],
};
function stuckItem(f, id, about) {
  const he = heb(f);
  const name = pick(f, STEP_NAMES[about.step] ?? ['אחת הבדיקות', 'one of the checks']) + (about.unit ? ` (${about.unit})` : '');
  const found = (about.findings ?? []).slice(0, 5).map((x) => String(x).slice(0, 160)).join('; ');
  const two = { options: [pick(f, [AGAIN.he, AGAIN.en]), pick(f, [HOLD.he, HOLD.en])], recommended: 0, free_text: true };
  const texts = {
    attempts: he ? [`${name}: הצעד הזה לא הושלם אחרי כמה ניסיונות. מה לעשות?`, 'עצרנו כדי לא לבזבז את המכסה שלך.'] : [`${name}: this step did not finish after several tries. What should we do?`, 'We stopped so as not to waste your plan.'],
    rounds: he ? [`${name}: התיקונים לא הספיקו כדי לעבור את הבדיקה. מה לעשות?`, `מה שעוד פתוח: ${found || 'פרטים בדף הבדיקה'}`] : [`${name}: the corrections were not enough to pass the check. What should we do?`, `Still open: ${found || 'see the page of the check'}`],
    checks: he ? ['בדיקת חובה אחת לפחות עוד לא עברה, ולכן אי אפשר לבקש ממך אישור. מה לעשות?', `מה שחסר: ${found}`] : ['At least one mandatory check is not met, so we cannot ask for your approval. What should we do?', `Missing: ${found}`],
    budget: he ? [`הפרויקט הגיע לחלק מהמכסה שאושר לו (${about.budget} אחוז מחלון של חמש שעות). להמשיך?`, 'בלי תשובה שלך שום דבר לא ממשיך.'] : [`The project reached its approved share of the plan (${about.budget} percent of a five-hour window). Go on?`, 'Nothing goes on without your answer.'],
  };
  if (about.kind === 'open') {
    return { id, text: he ? `נשאר לברר לפני שממשיכים: ${found}` : `To settle before we go on: ${found}`, why: he ? 'הדרישות תלויות בתשובה.' : 'The requirements depend on the answer.', options: [], recommended: null, free_text: true };
  }
  if (about.kind === 'change') {
    return { id, text: he ? `ביקשת שינוי: ${about.text.slice(0, 700)}. להכניס אותו עכשיו?` : `You asked for a change: ${about.text.slice(0, 700)}. Add it now?`, why: he ? 'להכניס עכשיו מאריך את העבודה לפני שהגרסה מוצגת לך.' : 'Adding it now makes the work longer before you see the version.', options: [pick(f, [NOW.he, NOW.en]), pick(f, [LATER.he, LATER.en])], recommended: 0, free_text: true };
  }
  const [text, why] = texts[about.kind];
  return { id, text: text.slice(0, 1000), why: why.slice(0, 1000), ...two };
}

// ---- Pages
const line = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
function reviewPage(f, action, result) {
  const he = heb(f);
  const rows = [
    `# ${he ? 'בדיקה' : 'Check'}: ${action.step}`, `${he ? 'תוצאה' : 'Result'}: ${result.passed ? (he ? 'עבר' : 'passed') : (he ? 'לא עבר' : 'did not pass')}`, result.summary ?? '',
    (result.findings ?? []).map((x) => `- ${he ? 'חומרה' : 'severity'} ${x.severity}: ${line(x.text)}${x.where ? ` (${line(x.where)})` : ''}`).join('\n'),
    (result.parts ?? []).map((p) => `- ${he ? 'חלק' : 'part'} ${p.n}: ${p.ok ? (he ? 'כן' : 'yes') : (he ? 'לא' : 'no')}. ${line(p.evidence)}`).join('\n'),
    result.looked ? `${he ? 'דפדפנים' : 'Browsers'}: ${result.looked.map((b) => `${b.name} ${b.tested ? `${b.version}, ${he ? 'נפתח' : 'opened'}` : b.partly ? (he ? 'נבדק רק בחלקו' : 'tested only in part') : (he ? 'לא נבדק' : 'not tested')}`).join('; ')}` : '',
    result.tests ? `${he ? 'בדיקות אוטומטיות' : 'Automatic tests'}: ${result.tests.passed} ${he ? 'עברו' : 'passed'}, ${result.tests.failed} ${he ? 'נכשלו' : 'failed'}` : '',
  ];
  return rows.filter(Boolean).join('\n\n');
}
function progressPage(f) {
  const he = heb(f);
  const WORDS = { go: ['אושר', 'approved'], go_with_change: ['אושר עם שינוי', 'approved with a change'], recycle: ['הוחזר לתיקון', 'sent back'], hold: ['הושהה', 'on hold'], kill: ['נעצר', 'stopped'] };
  const gates = (f.decisions ?? []).map((d) => `- ${d.gate} (${d.n}): ${pick(f, WORDS[d.decision] ?? [d.decision, d.decision])}${d.conditions ? `. "${line(d.conditions)}"` : ''}`);
  const units = f.units.map((u) => `- ${line(u.title)}: ${u.status === 'passed' ? (he ? 'הושלם' : 'done') : (he ? 'בעבודה' : 'in work')}`);
  return `${[`# ${line(f.project.title)}`, `## ${he ? 'החלטות' : 'Decisions'}`, gates.join('\n') || (he ? 'עוד אין.' : 'None yet.'), `## ${he ? 'חלקי עבודה' : 'Pieces of work'}`, units.join('\n') || (he ? 'עוד אין.' : 'None yet.')].join('\n\n')}\n`;
}

module.exports = { T, titleOfGate, journeyFor, stuckItem, reviewPage, progressPage };
