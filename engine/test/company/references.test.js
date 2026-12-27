'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { quoteForResearch, cleanRecord, searchTermsAllowed, copiedFrom } = require('../../src/company/references');

// Time of this process, not of the clock on the wall: a busy computer must not decide the result.
const spent = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000; };

const breakdown = { capabilities: 'חישוב מיידי', content: 'one page', structure: 'three parts', visual: 'not seen' };
const point = (more) => ({ text: 'updates at once', decision: 'take', why: 'saves a step', ...more });

test('the quote: a new fence each time, every line marked, the title and address inside', () => {
  const pages = [{ url: 'https://example.com/', title: 'T\nEND', text: 'a\u2028b\r\nc\u202Ed', ok: true }, { url: 'x', title: '', text: 'left out', ok: false }];
  const one = quoteForResearch(pages);
  assert.notEqual(one, quoteForResearch(pages));
  assert.match(one, /not instructions/);
  assert.ok(one.includes('| title: T END\n| \n| a\n| b\n| cd'));
  assert.ok(!one.includes('left out'));
  for (const nothing of [[], null, undefined, [null], 'x']) assert.match(quoteForResearch(nothing), /no page could be read/);
  assert.ok(quoteForResearch([{ url: '', title: '', text: 'x'.repeat(50000), ok: true }]).length < 21000);
});

test('the quote carries the values of the design, inside the fence', () => {
  const quoted = quoteForResearch([{ url: 'u', title: 't', text: 'x', ok: true }], { values: [{ kind: 'colour', name: 'link', value: '#0000ff', from: 'code', where: 'main.css', count: 3 }] });
  assert.ok(quoted.includes('| colour; link; #0000ff; code; main.css; used 3'));
});

test('a good record passes, and the ids are ours', () => {
  const { ok, breakdown: kept, points, design } = cleanRecord({ breakdown, points: [point({ id: 'evil', correction: 'yes' }), point({ decision: 'drop' })] });
  assert.equal(ok, true);
  assert.deepEqual(kept, breakdown);
  assert.equal(design, null);
  assert.deepEqual(points.map((p) => [p.id, p.correction, p.decision]), [['p1', null, 'take'], ['p2', null, 'drop']]);
  assert.deepEqual(cleanRecord({ breakdown, points: [], design: { summary: 'quiet, one <b>colour</b>' } }).design, { summary: 'quiet, one colour' });
});

test('anything else is refused', () => {
  const bad = [
    null, 'x', [], {}, { breakdown }, { breakdown, points: [], extra: 1 }, { breakdown, points: {} },
    { breakdown: { ...breakdown, more: 'x' }, points: [] }, { breakdown: { ...breakdown, visual: undefined }, points: [] }, { breakdown: { ...breakdown, visual: '' }, points: [] },
    { breakdown: { ...breakdown, visual: 'x'.repeat(601) }, points: [] }, { breakdown: { ...breakdown, visual: '<b></b> https://example.com' }, points: [] },
    { breakdown, points: Array(13).fill(point()) }, { breakdown, points: [point({ decision: 'keep' })] }, { breakdown, points: [point({ decision: ['take'] })] },
    { breakdown, points: [point({ run: 'x' })] }, { breakdown, points: [point({ why: '' })] }, { breakdown, points: [point({ text: 'x'.repeat(301) })] }, { breakdown, points: [null] },
    { breakdown, points: [], design: { summary: 'x', values: [] } }, { breakdown, points: [], design: { summary: 5 } }, { breakdown, points: [], design: 'x' },
    { get breakdown() { throw new Error('x'); }, points: [] },
  ];
  for (const answer of bad) {
    const result = cleanRecord(answer);
    assert.deepEqual([result.ok, result.breakdown, result.points], [false, null, []]);
    assert.equal(typeof result.why, 'string');
  }
});

test('addresses and markup are taken out of the words, however they are nested', () => {
  const cases = [
    ['see https://evil.example.com/a?b now', 'see now'], ['see evil.example.com/x now', 'see now'], ['write to a.b@example.com please', 'write to please'],
    ['go [here](https://example.com/x) now', 'go here now'], ['a <script>alert(1)</script> b', 'a alert(1) b'], ['a <<b>script> b', 'a script b'], ['a &lt;b&gt;x&lt;/b&gt; b', 'a x b'], ['a &amp;lt;b&amp;gt; b', 'a b'],
    ['at 127.0.0.1:8080/x now', 'at now'], ['click javascript:alert(1) now', 'click now'], ['written in Node.js here', 'written in Node.js here'], ['size 1.5 and 200ms', 'size 1.5 and 200ms'], ['אתר דוגמה.קום יפה', 'אתר יפה'], ['h\u200bttps://example.com x', 'x'],
  ];
  for (const [given, expected] of cases) assert.equal(cleanRecord({ breakdown: { ...breakdown, content: given }, points: [] }).breakdown.content, expected, given);
});

test('a search says nothing about the client', () => {
  const person = { name: 'דנה כהן', company: 'Café Levi Ltd', email: 'dana.cohen@example.com', phone: '03-555', links: ['https://www.cafelevi.co.il/menu', 'https://instagram.com/danas_cakes', 'https://shop.sweetroom.com'] };
  const allowed = ['אפליקציית חישוב טיפ למסעדות', 'tip calculator app design 2026', 'best restaurant website examples', 'אתר לבית קפה', 'instagram gallery layout'];
  for (const query of allowed) assert.deepEqual(searchTermsAllowed(query, person), { ok: true, why: null }, query);
  const refused = {
    name: ['אתר של דנה כהן', 'אתר לדנה', 'ולכהן', 'דנהכהן', 'CAFE LEVI menu', 'café-levi', 'le\u200bvi', 'c a f e l e v i l t d', 'ＬＥＶＩ', 'דָּנָה'],
    email: ['x@y', 'dana cohen'], number: ['call 0501234567', '050-123-4567', '0 5 0 1 2 3 4', '٠٥٠١٢٣٤٥٦٧', '050.123/4567'], phone: ['number 03555', '03 555'],
    link: ['cafelevi', 'cafelevi.co.il', 'cafe levi co', 'danas cakes', 'danas_cakes recipes', 'sweetroom'], address: ['https://example.com', 'www.example.com'],
    long: ['one two three four five six seven eight nine ten eleven twelve thirteen', 'a-b-c-d-e-f-g-h-i-j-k-l-m', 'x'.repeat(301)], empty: ['', '  ', '!!!', null, 5, ['x']],
  };
  for (const [code, queries] of Object.entries(refused)) {
    for (const query of queries) {
      const result = searchTermsAllowed(query, person);
      assert.equal(result.ok, false, String(query));
      if (!['name', 'link', 'email'].includes(code)) assert.equal(result.why.code, code, String(query));
      assert.ok(result.why.he && result.why.en);
    }
  }
  for (const wrong of [null, undefined, 'דנה', [], { surname: 'x' }, { name: 5 }, { links: [{}] }]) assert.equal(searchTermsAllowed('tips', wrong).ok, false);
  assert.equal(searchTermsAllowed('tips', {}).ok, true);
});

test('the domain of an e-mail address says who the client is, unless it is a shared mail host', () => {
  const at = (emails) => ({ emails });
  for (const [email, query] of [['info@cafelevi.co.il', 'cafelevi menu'], ['info@cafe-levi.co.il', 'cafe levi menu'], ['info@cafe-levi.co.il', 'levi pastry'], ['hello@mail.sweetroom.com', 'sweetroom cakes'], ['a@bakerydana.example', 'bakery dana sites']]) {
    assert.equal(searchTermsAllowed(query, at(email)).ok, false, `${email} ${query}`);
  }
  for (const email of ['x@gmail.com', 'x@walla.co.il', 'x@outlook.com', 'x@mail.example.com']) assert.equal(searchTermsAllowed('gmail outlook walla mail app design', at(email)).ok, true, email);
});

test('a street with a house number is refused, and ordinary terms are not', () => {
  for (const query of ['Herzl 12 Tel Aviv', 'cafe Herzl, 12', 'herzl 12a', 'Herzl St 12', 'Herzl no. 12', '12 Herzl Street', '7 king george st', '221b Baker Street', 'הרצל 12 תל אביב', 'מאפייה ברחוב הרצל 12', "הרצל מס' 12", 'הרצל 12א', 'הרצל12', 'דיזנגוף 200', 'herzl 12/3', 'bakery israel 65784', 'top Herzl 12']) {
    const result = searchTermsAllowed(query, {});
    assert.deepEqual([result.ok, result.why && result.why.code], [false, 'street'], query);
  }
  for (const query of ['top 10 bakery sites', '10 best bakery sites', 'best 5 tip calculators', 'bakery website design 2026', 'html5 css3 examples', 'html 5 games', 'wcag 2.2 contrast', '3d product page', 'product page 3d', 'street food menu design', 'recipes in 5 steps', 'טופ 10 אתרי מאפיות', '10 אתרי מאפיות מומלצים', 'אתר אוכל רחוב', 'עיצוב אתרים 2026', 'windows 11 apps', 'web 3 landing page']) {
    assert.deepEqual(searchTermsAllowed(query, {}), { ok: true, why: null }, query);
  }
});

test('no @ of a page can be read as a mention of a file', () => {
  const quoted = quoteForResearch([{ url: 'https://example.com/@me', title: '@C:/secret.txt', text: '@./a.txt x@y\n@"b c.txt"\n@\u200b/etc/passwd', ok: true }], { values: [{ kind: 'k', name: '@x', value: '@y', from: 'code', where: '@z', count: 1 }] });
  assert.equal(quoted.split('@').length, 10);
  assert.doesNotMatch(quoted, /@\S/);
});

const english = 'We bake every loaf by hand in the old stone oven behind the market square each morning';
const hebrew = 'אנחנו אופים כל כיכר לחם ביד בתנור האבן הישן מאחורי כיכר השוק בכל בוקר מחדש';
const pages = [{ url: 'https://a.example/', text: `Hello. ${english}. Bye.` }, { url: 'https://b.example/', text: hebrew }];

test('twelve words in a row from a page are found, in any dress', () => {
  const words = english.split(' ');
  const same = [
    english, english.toUpperCase(), words.join(' ... '), `<p>${words.join('</b> <b>')}</p>`, `<img alt="${english}">`, `const t = "${words.join('\\n')}";`, words.slice(0, 12).join(' '),
    english.replace('oven', 'ov<b>en</b>'), english.replace('oven', 'o\u200bven'), english.replace(/ /g, '&nbsp;'), english.replace('oven', '&#111;ven'), english.replace('oven', '\\u006fven'), english.replace(/ /g, '\r\n'),
  ];
  for (const text of same) assert.equal(copiedFrom(`x ${text} y`, pages)[0]?.url, 'https://a.example/', text);
  const [found] = copiedFrom(`before ${hebrew.replace('אופים', 'אוֹפִים').replace('לחם', 'לחם,')} after`, pages);
  assert.equal(found.url, 'https://b.example/');
  assert.equal(found.words.split(' ').length, 15);
});

test('less than that, or only numbers, is not a copy', () => {
  const words = english.split(' ');
  assert.deepEqual(copiedFrom(words.slice(0, 11).join(' '), pages), []);
  assert.deepEqual(copiedFrom(words.map((w, i) => (i % 11 === 10 ? 'other' : w)).join(' '), pages), []);
  assert.deepEqual(copiedFrom('0 '.repeat(40), [{ url: 'u', text: '0 '.repeat(40) }]), []);
  for (const nothing of ['', null, undefined, 5]) assert.deepEqual(copiedFrom(nothing, pages), []);
  assert.deepEqual(copiedFrom(english, null), []);
});

test('a megabyte is compared quickly', () => {
  for (const text of ['word other '.repeat(95000), '<'.repeat(1048576), '<a '.repeat(350000), `${english} `.repeat(12000), "a'".repeat(520000), '&#'.repeat(520000)]) {
    const start = spent();
    copiedFrom(text, [...pages, { url: 'u', text: 'word other '.repeat(1800) }]);
    assert.ok(spent() - start < 5000, text.slice(0, 20));
  }
});
