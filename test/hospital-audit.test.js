'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { runAudit, normalizeInput } = require('../lib/hospital/audit');
const { scoreAudit, readList } = require('../lib/hospital/score');

// 가짜 가져오기: 주소 → 응답
function fake(map, log = []) {
  return async (url) => {
    log.push(url);
    const hit = map[url];
    if (!hit) return { ok: true, status: 404, headers: { 'content-type': 'text/html' }, body: Buffer.from('<html><body>없음</body></html>'), finalUrl: url, ms: 50 };
    if (hit.fail) return { ok: false, unavailable_reason: hit.fail };
    return { ok: true, status: hit.status || 200, headers: Object.assign({ 'content-type': hit.type || 'text/html; charset=utf-8' }, hit.headers || {}), body: Buffer.from(hit.body || ''), finalUrl: hit.finalUrl || url, ms: hit.ms || 400 };
  };
}

const IMAGE_ONLY = '<html><head><title>Home</title></head><body><img src="main1.jpg"><img src="main2.jpg"><img src="main3.jpg"><a href="/doctor.php">의료진</a></body></html>';

const GOOD_HOME = `<html lang="ko"><head><title>라온피부과의원 | 강남역 피부과</title>
<meta name="description" content="강남역 3번 출구 라온피부과의원. 여드름, 기미, 리프팅 진료 안내와 진료시간을 확인하세요.">
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="canonical" href="https://raon.example/">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"MedicalClinic","name":"라온피부과의원","telephone":"02-555-0100","address":{"@type":"PostalAddress","streetAddress":"서울 강남구 강남대로 396"},"openingHours":"Mo-Fr 10:00-19:00","sameAs":["https://naver.me/raon"],"employee":{"@type":"Person","name":"김라온"}}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[]}</script></head>
<body><h1>라온피부과의원</h1><p>${'여드름 흉터와 기미를 피부과 전문의가 직접 진료합니다 '.repeat(70)}</p>
<p>서울 강남구 강남대로 396 3층</p><p>전화 02-555-0100</p><p>진료시간 평일 10:00 ~ 19:00, 토요일 10:00 ~ 14:00</p>
<a href="/doctor">의료진 소개</a><a href="/faq">자주 묻는 질문</a><a href="/acne">여드름</a><a href="/lifting">리프팅</a>
<img src="a.jpg" alt="진료실 사진"><img src="b.jpg" alt="대기실 사진"></body></html>`;
const GOOD_DOCTOR = `<html><body><h1>의료진</h1><p>김라온 대표원장 피부과 전문의</p><p>${'서울대학교 의과대학 졸업, 대학병원 피부과 전임의, 대한피부과학회 정회원. '.repeat(6)}</p></body></html>`;
const GOOD_FAQ = '<html><body><h1>자주 묻는 질문</h1><ul><li>시술 뒤 세안은 언제부터 되나요?</li><li>주차가 가능한가요?</li><li>예약 없이 방문해도 되나요?</li><li>토요일도 진료하나요?</li><li>시술 시간은 얼마나 걸리나요?</li></ul></body></html>';
const sitemap = (n) => '<?xml version="1.0"?><urlset>' + Array.from({ length: n }, (_, i) => `<url><loc>https://raon.example/p${i}</loc></url>`).join('') + '</urlset>';

test('주소 다듬기: 도메인만 써도 되고, 말이 안 되는 입력은 거절', () => {
  assert.equal(normalizeInput('raon.example').href, 'https://raon.example/');
  assert.equal(normalizeInput(' http://raon.example/a#x ').href, 'http://raon.example/a');
  assert.equal(normalizeInput('라온피부과'), null);
  assert.equal(normalizeInput(''), null);
});

test('이미지뿐인 홈페이지 + AI 검색 로봇 차단 → 낮은 점수, 사다리가 100점까지 설명', async () => {
  const a = await runAudit('bad.example', { fetcher: fake({
    'https://bad.example/': { body: IMAGE_ONLY },
    'https://bad.example/robots.txt': { type: 'text/plain', body: 'User-agent: OAI-SearchBot\nDisallow: /\nUser-agent: PerplexityBot\nDisallow: /\n' },
    'https://bad.example/doctor.php': { body: '<html><body><img src="doc.jpg"></body></html>' },
  }) });
  assert.equal(a.ok, true);
  assert.equal(a.doors.chatgpt.state, 'shut'); assert.equal(a.doors.claude.state, 'open');
  assert.equal(a.text.chars < 10, true);
  const s = scoreAudit(a);
  assert.ok(s.score <= 25, `점수 ${s.score}`);
  assert.equal(s.grade, 'D');
  assert.equal(s.items.reduce((n, x) => n + x.max, 0), 100, '만점 합은 100');
  assert.equal(s.score + s.ladder.reduce((n, x) => n + x.gain, 0), 100, '사다리를 다 오르면 100점');
  assert.equal(s.ladder[0].gain >= s.ladder[1].gain, true, '많이 오르는 것부터');
  assert.ok(s.ladder.every((l) => l.title && l.how && l.need));
  assert.equal(readList(a).filter((x) => x.state === 'no').length >= 5, true);
});

test('잘 만든 홈페이지 → 높은 점수, 문 4개 열림', async () => {
  const log = [];
  const a = await runAudit('https://raon.example', { fetcher: fake({
    'https://raon.example/': { body: GOOD_HOME, ms: 500 },
    'https://raon.example/robots.txt': { type: 'text/plain', body: 'User-agent: *\nAllow: /\nSitemap: https://raon.example/sitemap.xml\n' },
    'https://raon.example/sitemap.xml': { type: 'application/xml', body: sitemap(90) },
    'https://raon.example/doctor': { body: GOOD_DOCTOR },
    'https://raon.example/faq': { body: GOOD_FAQ },
    'https://raon.example/acne': { body: '<html><head><title>강남 여드름 치료 | 라온피부과</title></head><body><h1>강남역 여드름 치료</h1></body></html>' },
    'https://raon.example/lifting': { body: '<html><head><title>강남 리프팅 | 라온피부과</title></head><body><h1>리프팅</h1></body></html>' },
  }, log) });
  assert.deepEqual(['chatgpt', 'claude', 'gemini', 'perplexity'].map((k) => a.doors[k].state), ['open', 'open', 'open', 'open']);
  assert.equal(a.structured.medical, true); assert.equal(a.doctors.verified, true);
  assert.equal(a.faq.questions, 5); assert.equal(a.pages.count, 90);
  assert.equal(a.structured.person, true); assert.equal(a.structured.sameAs, true);
  assert.deepEqual(a.basic, { phone: true, address: true, hours: true });
  const s = scoreAudit(a);
  assert.ok(s.score >= 90, `점수 ${s.score}`);
  assert.equal(s.grade, 'A');
  assert.ok(log.length <= 13, `요청 ${log.length}번`);
  assert.equal(a.treat.read, 2); assert.ok(a.treat.regions.includes('강남'));
  assert.ok(a.extra.definition && a.extra.definition.includes('강남'), '정의 한 줄');
  assert.equal(s.items.find((x) => x.id === 'pages').got, 10);
  assert.ok(s.items.filter((x) => x.state === 'info').every((x) => x.max === 0), '참고 줄은 점수 없음');
});

test('보강(11-28): 진료 페이지 제목에 지역이 없으면 제목 고치기를 사다리에 올린다', async () => {
  const home = '<html><head><title>바른치과</title></head><body><p>서울 강서구 공항대로 247 3층</p><p>대표전화 02-2600-1234</p><a href="/implant">임플란트</a><a href="/ortho">치아교정</a><a href="/doctor">의료진</a><a href="/en/">English</a><h2>임플란트 수술은 아픈가요?</h2></body></html>';
  const a = await runAudit('baren.example', { fetcher: fake({
    'https://baren.example/': { body: home },
    'https://baren.example/implant': { body: '<html><head><title>임플란트 | 바른치과</title></head><body><h1>임플란트</h1></body></html>' },
    'https://baren.example/ortho': { body: '<html><head><title>교정</title></head><body></body></html>' },
    'https://baren.example/doctor': { body: '<html><body><h1>의료진</h1><img src="career.jpg"><img src="doc.jpg"></body></html>' },
  }) });
  assert.deepEqual(a.treat.regions, ['강서']);
  assert.equal(a.treat.pages.filter((t) => t.region).length, 0);
  assert.equal(a.doctors.imageOnly, true);
  assert.deepEqual(a.nap, { phones: ['0226001234'], roads: ['공항대로247'] });
  assert.ok(a.extra.langLinks.includes('English'));
  assert.equal(a.extra.qHeadings, 1);
  const s = scoreAudit(a);
  const t = s.ladder.find((l) => l.id === 'pagetitle');
  assert.ok(t && t.title.includes('강서'), '제목 고치기 단계');
  assert.ok(s.items.find((x) => x.id === 'doctors').detail.includes('이미지 속'));
  assert.equal(s.items.reduce((n, x) => n + x.max, 0), 100);
  assert.equal(s.score + s.ladder.reduce((n, x) => n + x.gain, 0), 100, '사다리를 다 오르면 100점');
});

test('robots.txt를 확인 못 하면 문은 확인 못 함, 0점이지만 고칠 항목으로 부르지 않는다', async () => {
  const a = await runAudit('raon.example', { fetcher: fake({
    'https://raon.example/': { body: GOOD_HOME },
    'https://raon.example/robots.txt': { status: 503, body: '' },
  }) });
  assert.equal(a.doors.chatgpt.state, 'unknown');
  const s = scoreAudit(a);
  const ai = s.items.find((x) => x.id === 'ai');
  assert.equal(ai.got, 0); assert.equal(ai.state, 'unknown');
  assert.equal(s.ladder.some((l) => l.id === 'ai'), false);
});

test('첫 화면이 막히면(403·보안 문자) 점수를 내지 않는다', async () => {
  const a = await runAudit('wall.example', { fetcher: fake({ 'https://wall.example/': { status: 403, body: 'Forbidden' } }) });
  assert.deepEqual([a.ok, a.reason], [false, 'blocked']);
  const b = await runAudit('cap.example', { fetcher: fake({ 'https://cap.example/': { body: '<html><body>Just a moment... captcha</body></html>' } }) });
  assert.equal(b.ok, false);
  const c = await runAudit('down.example', { fetcher: fake({ 'https://down.example/': { fail: 'dns_failed' }, 'http://down.example/': { fail: 'dns_failed' } }) });
  assert.deepEqual([c.ok, c.reason], [false, 'dns_failed']);
});

test('robots.txt는 이동한 최종 주소의 것을 읽고, 경로까지 본다', async () => {
  const log = [];
  const a = await runAudit('old.example', { fetcher: fake({
    'https://old.example/': { body: GOOD_HOME, finalUrl: 'https://www.new.example/main/index.php' },
    'https://www.new.example/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /main/\n' },
  }, log) });
  assert.ok(log.includes('https://www.new.example/robots.txt'));
  assert.equal(log.includes('https://old.example/robots.txt'), false);
  assert.equal(a.doors.chatgpt.state, 'shut');
  assert.equal(a.engines.naver, false);
  assert.ok(scoreAudit(a).critical.some((c) => c.includes('네이버')));
});

test('없는 주소에 메인 화면을 주는 사이트: 사이트맵 없음으로 본다', async () => {
  const a = await runAudit('soft.example', { fetcher: fake({
    'https://soft.example/': { body: GOOD_HOME },
    'https://soft.example/robots.txt': { body: GOOD_HOME },
    'https://soft.example/sitemap.xml': { body: GOOD_HOME },
  }) });
  assert.equal(a.robots.state, 'none');
  assert.equal(a.pages.sitemap, 'none');
  assert.equal(a.hygiene.sitemap, false);
});

test('noindex(메타·헤더)는 치명 알림으로 올린다', async () => {
  const a = await runAudit('no.example', { fetcher: fake({
    'https://no.example/': { body: GOOD_HOME.replace('<meta name="viewport"', '<meta name="robots" content="noindex,nofollow"><meta name="viewport"') },
  }) });
  assert.equal(a.noindex.all, true);
  assert.ok(scoreAudit(a).critical.some((c) => c.includes('noindex')));
  const b = await runAudit('hd.example', { fetcher: fake({ 'https://hd.example/': { body: GOOD_HOME, headers: { 'x-robots-tag': 'googlebot: noindex' } } }) });
  assert.deepEqual([b.noindex.google, b.noindex.all], [true, false]);
});

test('frameset 홈페이지는 안쪽 화면을 읽는다', async () => {
  const a = await runAudit('frame.example', { fetcher: fake({
    'https://frame.example/': { body: '<html><head><title>옛날치과의원</title></head><frameset rows="*"><frame src="/main.php"></frameset></html>' },
    'https://frame.example/main.php': { body: '<html><body><p>진료시간 평일 09:30 ~ 18:30</p><p>전화 031-555-0100</p></body></html>' },
  }) });
  assert.equal(a.framed, true);
  assert.equal(a.basic.phone, true); assert.equal(a.basic.hours, true);
  assert.equal(a.hygiene.titleText, '옛날치과의원');
});

test('학습만 막은 곳은 감점하지 않고 따로 알려 준다', async () => {
  const a = await runAudit('raon.example', { fetcher: fake({
    'https://raon.example/': { body: GOOD_HOME },
    'https://raon.example/robots.txt': { type: 'text/plain', body: 'User-agent: GPTBot\nDisallow: /\n' },
  }) });
  const s = scoreAudit(a);
  assert.equal(s.items.find((x) => x.id === 'ai').got, 16);
  assert.deepEqual(s.trainingOff, [a.doors.chatgpt.label]);
});

test('광고 문구의 물음표는 질문으로 세지 않는다, 전문의 한 줄만으로는 의료진 확인이 아니다', async () => {
  const home = '<html><head><title>가나성형외과의원</title></head><body><p>아직도 고민하시나요?</p><p>왜 가나성형외과일까요?</p><p>수술이 두려우신가요?</p><p>성형외과 전문의가 진료합니다. 대한성형외과학회</p></body></html>';
  const a = await runAudit('gana.example', { fetcher: fake({ 'https://gana.example/': { body: home } }) });
  assert.equal(a.faq.questions, 0);
  assert.equal(a.doctors.verified, false);
});

test('글자도 이미지도 없는 빈 화면(나중에 그려 넣는 방식)은 읽을 글자 0점', async () => {
  const a = await runAudit('spa.example', { fetcher: fake({ 'https://spa.example/': { body: '<html><head><title>스파의원</title></head><body><div id="app"></div><script src="/app.js"></script></body></html>' } }) });
  const s = scoreAudit(a);
  const t = s.items.find((x) => x.id === 'text');
  assert.equal(t.got, 0);
  assert.equal(s.ladder.find((l) => l.id === 'text').gain, 16);
  assert.equal(s.ladder.some((l) => l.id === 'alt'), false);
  assert.equal(s.score + s.ladder.reduce((n, x) => n + x.gain, 0), 100);
});

test('글자 없이 다른 화면으로 넘기는 첫 주소(meta refresh·스크립트)는 따라가서 읽는다', async () => {
  const log = [];
  const a = await runAudit('jump.example', { fetcher: fake({
    'https://jump.example/': { body: '<html><head><meta http-equiv="Refresh" content="0; URL=default/"></head></html>' },
    'https://jump.example/default/': { body: '<html><body><script>location.href="/main.php";</script></body></html>' },
    'https://jump.example/main.php': { body: GOOD_HOME },
    'https://jump.example/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /default/\n' },
  }, log) });
  assert.equal(a.finalUrl, 'https://jump.example/main.php');
  assert.ok(a.text.chars > 1000);
  assert.equal(a.doors.chatgpt.state, 'open', '마지막 화면의 경로로 출입 규칙을 본다');
  const out = await runAudit('away.example', { fetcher: fake({ 'https://away.example/': { body: '<html><head><meta http-equiv="refresh" content="0;url=https://other.example/"></head></html>' } }, log) });
  assert.equal(log.includes('https://other.example/'), false, '다른 사이트로는 따라가지 않는다');
  assert.equal(out.text.chars, 0);
});

test('AI 2곳 이상이 막히면 점수가 높아도 등급은 D', async () => {
  const a = await runAudit('raon.example', { fetcher: fake({
    'https://raon.example/': { body: GOOD_HOME },
    'https://raon.example/robots.txt': { type: 'text/plain', body: 'User-agent: OAI-SearchBot\nDisallow: /\nUser-agent: PerplexityBot\nDisallow: /\n' },
    'https://raon.example/doctor': { body: GOOD_DOCTOR },
  }) });
  const s = scoreAudit(a);
  assert.ok(s.score >= 55, '점수 ' + s.score);
  assert.deepEqual([s.grade, s.capped], ['D', true]);
});

test('R2: noindex는 정확한 지시어만, 다른 로봇 대상 지시는 전체로 보지 않는다', async () => {
  const run = async (xr) => (await runAudit('h.example', { fetcher: fake({ 'https://h.example/': { body: GOOD_HOME, headers: { 'x-robots-tag': xr } } }) })).noindex;
  assert.deepEqual(await run('max-image-preview:none'), { all: false, google: false, naver: false });
  assert.deepEqual(await run('otherbot: nofollow, noindex'), { all: false, google: false, naver: false });
  assert.deepEqual(await run('noindex, nofollow'), { all: true, google: false, naver: false });
  assert.deepEqual(await run('googlebot: nofollow, noindex'), { all: false, google: true, naver: false });
  assert.deepEqual(await run(['yeti: none', 'max-snippet:-1']), { all: false, google: false, naver: true });
});

test('R2: 사이트맵 — 물음표 주소는 따로 세고, &amp;를 풀고, 다른 사이트 주소는 세지 않는다', async () => {
  const urls = (base, n) => Array.from({ length: n }, (_, i) => '<url><loc>' + base + i + '</loc></url>').join('');
  const mk = (map) => runAudit('q.example', { fetcher: fake(Object.assign({ 'https://q.example/': { body: GOOD_HOME }, 'https://q.example/robots.txt': { type: 'text/plain', body: 'User-agent: *\nAllow: /\n' } }, map)) });
  const a = await mk({ 'https://q.example/sitemap.xml': { type: 'application/xml', body: '<urlset>' + urls('https://q.example/view.php?id=', 50) + '</urlset>' } });
  assert.equal(a.pages.count, 50);
  const b = await mk({ 'https://q.example/sitemap.xml': { type: 'application/xml', body: '<urlset>' + urls('https://unrelated.example/p', 50) + '</urlset>' } });
  assert.equal(b.pages.count, 0);
  const c = await mk({
    'https://q.example/sitemap.xml': { type: 'application/xml', body: '<sitemapindex><sitemap><loc>https://q.example/maps.php?part=1&amp;lang=ko</loc></sitemap><sitemap><loc>https://evil.example/s.xml</loc></sitemap></sitemapindex>' },
    'https://q.example/maps.php?part=1&lang=ko': { type: 'application/xml', body: '<urlset>' + urls('https://www.q.example/t', 7) + '</urlset>' },
  });
  assert.equal(c.pages.count, 7);
});

test('R2: 구조화 정보 — 빈 값은 점수가 없고, 앞에 다른 조직이 있어도 병원 정보를 고른다', async () => {
  const page = (ld) => '<html><head><title>가나의원 홈페이지</title><script type="application/ld+json">' + JSON.stringify(ld) + '</script></head><body><p>가나의원</p></body></html>';
  const sd = async (ld) => { const a = await runAudit('s.example', { fetcher: fake({ 'https://s.example/': { body: page(ld) } }) }); return { sd: a.structured, pts: scoreAudit(a).items.find((x) => x.id === 'structured').got }; };
  const empty = await sd({ '@type': 'MedicalClinic', name: [], address: {}, telephone: [], openingHours: [], sameAs: ['https://unrelated.invalid/'], employee: { '@type': 'Person' } });
  assert.deepEqual(empty.sd.fields, { name: false, address: false, telephone: false, hours: false });
  assert.equal(empty.sd.person, false);
  assert.equal(empty.pts, 2 + 4 + 3, '형식 2 + 병원 종류 4 + 공식 채널 3');
  const clinic = { '@type': 'MedicalClinic', name: '가나의원', address: { '@type': 'PostalAddress', streetAddress: '서울 강남구 강남대로 1' }, telephone: '02-555-0100', openingHoursSpecification: [{ dayOfWeek: 'Monday', opens: '10:00', closes: '19:00' }], sameAs: ['https://naver.me/x'], employee: { '@type': 'Person', name: '김가나' } };
  const full = await sd({ '@graph': [{ '@type': 'Organization', name: 'Web publisher' }, clinic] });
  assert.equal(full.pts, 18);
});

test('11-29: 의사를 Person으로만 넣은 곳은 참고 줄이 「의료진 없음」으로 어긋나지 않는다', async () => {
  const page = (ld) => '<html><head><title>가나의원 홈페이지</title><script type="application/ld+json">' + JSON.stringify(ld) + '</script></head><body><p>가나의원</p></body></html>';
  const row = async (ld) => { const a = await runAudit('p.example', { fetcher: fake({ 'https://p.example/': { body: page(ld) } }) }); return scoreAudit(a).items.find((x) => x.id === 'sdkind').detail; };
  const person = await row({ '@type': 'Dentist', name: '가나치과', employee: { '@type': 'Person', name: '김가나' } });
  assert.ok(person.includes('일반 인물(Person)'), person);
  assert.ok(!person.includes('의료진(Physician) 없음'), person);
  assert.ok((await row({ '@type': 'Dentist', name: '가나치과' })).includes('의료진(Physician) 없음'));
  assert.ok((await row({ '@graph': [{ '@type': 'Dentist', name: '가나치과' }, { '@type': 'Physician', name: '김가나' }] })).includes('의료진(Physician) 있음'));
});

test('R2: Microdata로 적은 병원 정보도 같은 점수를 받는다', async () => {
  const html = '<html><head><title>가나치과의원 홈페이지</title></head><body><div itemscope itemtype="https://schema.org/Dentist"><span itemprop="name">가나치과</span><div itemprop="address" itemscope itemtype="https://schema.org/PostalAddress"><span itemprop="streetAddress">서울 강남구 강남대로 1</span></div><span itemprop="telephone">02-555-0100</span><meta itemprop="openingHours" content="Mo-Fr 10:00-19:00"><a itemprop="sameAs" href="https://naver.me/x">네이버</a><div itemprop="employee" itemscope itemtype="https://schema.org/Person"><span itemprop="name">김가나</span></div></div></body></html>';
  const a = await runAudit('m.example', { fetcher: fake({ 'https://m.example/': { body: html } }) });
  assert.deepEqual(a.structured.fields, { name: true, address: true, telephone: true, hours: true });
  assert.equal(scoreAudit(a).items.find((x) => x.id === 'structured').got, 18);
});

test('R2: 질문 — 메뉴의 FAQ 글자와 빈 FAQ 표시만으로는 점수가 없다', async () => {
  const html = '<html><head><title>가나의원 홈페이지</title><script type="application/ld+json">{"@type":"FAQPage","mainEntity":[]}</script></head><body><a href="/faq">FAQ</a><p>아직도 고민하시나요?</p><p>왜 가나의원일까요?</p><p>수술이 두려우신가요?</p><p>회복이 걱정되시나요?</p><p>비용이 부담되시나요?</p></body></html>';
  const a = await runAudit('f.example', { fetcher: fake({ 'https://f.example/': { body: html } }) });
  assert.deepEqual([a.faq.questions, a.faq.schema], [0, false]);
  assert.equal(scoreAudit(a).items.find((x) => x.id === 'faq').got, 0);
});

test('R2: 누르면 이동하는 버튼(onclick)은 자동 이동으로 보지 않는다', async () => {
  const log = [];
  const a = await runAudit('c.example', { fetcher: fake({
    'https://c.example/': { body: '<html><body><img src="main.jpg"><a href="/login" onclick="location.href=\'/login\'">.</a><script>function go(){ location.href = "/member"; }</script></body></html>' },
    'https://c.example/login': { body: GOOD_HOME }, 'https://c.example/member': { body: GOOD_HOME },
  }, log) });
  assert.equal(a.finalUrl, 'https://c.example/');
  assert.equal(log.includes('https://c.example/member'), false);
});

test('R2: 프레임 안 화면은 그 화면의 주소·헤더로 본다', async () => {
  const log = [];
  const a = await runAudit('fr.example', { fetcher: fake({
    'https://fr.example/': { body: '<html><head><title>옛날의원 홈페이지</title></head><frameset><frame src="/site/main.html"></frameset></html>' },
    'https://fr.example/site/main.html': { body: '<html><body><p>전화 02-555-0100</p><a href="doctor.html">의료진 소개</a></body></html>', headers: { 'x-robots-tag': 'noindex' } },
    'https://fr.example/site/doctor.html': { body: GOOD_DOCTOR },
  }, log) });
  assert.ok(log.includes('https://fr.example/site/doctor.html'));
  assert.equal(a.doctors.verified, true);
  assert.equal(a.noindex.all, true);
});

test('R2: 포트·계정이 붙은 주소는 받지 않는다', () => {
  assert.equal(normalizeInput('https://clinic.example:444/'), null);
  assert.equal(normalizeInput('https://user:pw@clinic.example/'), null);
  assert.equal(normalizeInput('clinic.example.').hostname, 'clinic.example');
});

test('보강(11-28): 주소 덩어리는 시·도로 시작하는 주소에서만 뽑는다', async () => {
  const home = '<html><head><title>가나치과</title></head><body><a href="/map">오시는길 1</a><p>서울특별시 강서구 공항대로 247, 3층</p></body></html>';
  const a = await runAudit('gana.example', { fetcher: fake({ 'https://gana.example/': { body: home } }) });
  assert.deepEqual(a.nap.roads, ['공항대로247']);
});

test('코덱스 검토(11-28): 주소·지역·팩스·자리표시 링크·이미 받은 페이지·다른 사이트·약력 글자·hreflang', async () => {
  const home = `<html><head><title>마곡치과</title><link rel="alternate" hreflang="en" href="/en/"></head><body>
<p>서울특별시 강서구 공항대로 247-1 (마곡동)</p><p>TEL: 025551234 FAX: 02-555-5678</p>
<a href="/treat">진료안내</a><a href="/treat">임플란트</a><a href="#" onclick="go()">교정</a><a href="/whiten">치아미백</a><a href="/doctor">의료진</a></body></html>`;
  const log = [];
  const a = await runAudit('magok.example', { fetcher: fake({
    'https://magok.example/': { body: home },
    'https://magok.example/treat': { body: '<html><head><title>마곡 임플란트 | 마곡치과</title></head><body><h1>임플란트</h1></body></html>' },
    'https://magok.example/whiten': { body: '<html><head><title>남의 사이트 미백</title></head><body></body></html>', finalUrl: 'https://other.example/whiten' },
    'https://magok.example/doctor': { body: '<html><body><img src="p.jpg"><ul><li>서울대학교 의과대학 졸업</li><li>서울대학교병원 수련</li></ul></body></html>' },
  }, log) });
  assert.deepEqual(a.treat.regions.sort(), ['강서', '마곡'].sort());
  assert.deepEqual(a.nap.roads, ['공항대로247-1']);
  assert.deepEqual(a.nap.phones, ['025551234'], '팩스는 빼고, 구분자 없는 번호도 잡는다');
  assert.equal(a.treat.samePage, 0, "'#' 자리표시 링크는 한 화면 증거가 아님");
  const treat = a.treat.pages.find((t) => t.url.endsWith('/treat'));
  assert.ok(treat && treat.region && treat.treat, '이미 받은 /treat 페이지를 다시 쓴다');
  assert.ok(!a.treat.pages.some((t) => t.url.endsWith('/whiten')), '다른 사이트로 넘어간 페이지는 버린다');
  assert.equal(a.doctors.imageOnly, false, '약력 낱말이 글자로 있으면 이미지 속이 아님');
  assert.deepEqual(a.extra.hreflangs, ['en']);
  assert.equal(log.filter((u) => u.endsWith('/treat')).length, 1, '/treat는 한 번만 받는다');
});

test('코덱스 검토(11-28): 진료 페이지를 하나도 못 열면 「고칠 것」이 아니라 확인 못 함', () => {
  const { scoreAudit } = require('../lib/hospital/score');
  const base = { doors: Object.fromEntries(['chatgpt', 'claude', 'gemini', 'perplexity'].map((k) => [k, { state: 'open', label: k }])), engines: {}, noindex: {},
    text: { chars: 500, prose: 500, images: { total: 0, withAlt: 0 } }, structured: { any: false, fields: {} }, faq: { questions: 0 },
    pages: { sitemap: 'none', count: 0, internalLinks: 0 }, doctors: {}, basic: {}, speed: { ms: 500 }, hygiene: {},
    treat: { found: 1, read: 0, samePage: 0, regions: ['강서'], pages: [] } };
  const it = scoreAudit(base).items.find((x) => x.id === 'pages');
  assert.equal(it.state, 'unknown');
});
