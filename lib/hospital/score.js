'use strict';
// 점수(100점)와 「이걸 고치면」 사다리. 원칙: 확인된 것에만 점수를 준다. 확인 못 한 것은 0점이되 "문제"로 부르지 않는다.
const GRADES = [[85, 'A'], [70, 'B'], [55, 'C'], [0, 'D']];
// 배점은 2026-11-18 실전 시험(의원 홈페이지 30여 곳)으로 맞췄다. 문만 열려 있어도 받는 점수를 줄이고, 병원마다 차이가 나는 항목에 무게를 뒀다.
const TEXT_STEPS = [[1500, 12], [800, 9], [400, 6], [150, 3]];
const PAGE_STEPS = [[80, 4], [30, 3], [8, 2], [1, 1]]; // 사이트맵에는 게시판 글도 섞여 있어서 문턱을 높게 둔다
// 2026-11-28: 진료별 페이지 10점 = 개수 4 + 제목에 「지역+진료」 6 (AI는 제목에 지역+진료가 든 진료 페이지를 인용 — 오스톤 경쟁 측정)
const SPEED_STEPS = [[1000, 2], [2500, 1]];

const step = (v, steps, dir = 'ge') => { for (const [th, pts] of steps) if (dir === 'ge' ? v >= th : v < th) return pts; return 0; };
const gradeOf = (s) => GRADES.find(([min]) => s >= min)[1];

function scoreAudit(a) {
  const items = [];
  const ladder = [];
  const add = (id, label, got, max, state, detail) => items.push({ id, label, got, max, state, detail });
  const fix = (id, gain, title, how, need) => { if (gain > 0) ladder.push({ id, gain, title, how, need }); };

  // 1. 4대 AI 검색 로봇 (16)
  const doorIds = ['chatgpt', 'claude', 'gemini', 'perplexity'];
  const unknownDoors = doorIds.every((k) => a.doors[k].state === 'unknown');
  let ai = 0; const shut = []; const half = [];
  for (const k of doorIds) { const d = a.doors[k]; if (d.state === 'open') ai += 4; else if (d.state === 'half') { ai += 2; half.push(d.label); } else if (d.state === 'shut') shut.push(d.label); }
  add('ai', '4대 AI 검색 로봇 출입', ai, 16, unknownDoors ? 'unknown' : shut.length ? 'bad' : half.length ? 'warn' : 'good',
    unknownDoors ? '출입 규칙 파일(robots.txt)을 확인하지 못했어요' : shut.length ? `${shut.join(' · ')} 검색 로봇이 막혀 있어요` : half.length ? '제미나이 이용 설정이 꺼져 있어요' : '4곳 모두 들어올 수 있어요');
  if (!unknownDoors) {
    if (shut.length) fix('ai', shut.length * 4, `${shut.join(' · ')} 출입 열기`, '출입 규칙 파일(robots.txt)에서 이 AI의 검색 로봇을 막는 줄을 고쳐요.', '홈페이지 서버 접속 권한이 필요해요. 줄을 잘못 지우면 네이버·구글 검색까지 막힐 수 있어요.');
    if (half.length) fix('gemini', 2, '제미나이 이용 설정 켜기', '출입 규칙 파일에서 Google-Extended를 막는 줄을 고쳐요.', '홈페이지 서버 접속 권한이 필요해요.');
  }

  // 2. 읽을 글자 (16) — 메뉴·버튼 글자가 아니라 설명 문장을 센다
  const img = a.text.images;
  const ratio = img.total ? img.withAlt / img.total : (a.text.chars >= 300 ? 1 : 0); // 이미지도 글자도 없는 빈 화면은 0점
  const altPts = ratio >= 0.8 ? 4 : ratio >= 0.5 ? 2 : 0;
  const textPts = step(a.text.prose, TEXT_STEPS);
  add('text', '읽을 글자', textPts + altPts, 16, textPts >= 9 ? (altPts >= 2 ? 'good' : 'warn') : 'bad',
    `첫 화면의 설명 문장 ${a.text.prose.toLocaleString('ko-KR')}자(메뉴·버튼까지 합치면 ${a.text.chars.toLocaleString('ko-KR')}자), 이미지 ${img.total}장 중 설명이 있는 것 ${img.withAlt}장`);
  fix('text', 12 - textPts + (img.total ? 0 : 4 - altPts), a.text.chars < 300 ? (img.total ? '이미지 속 글자를 진짜 글자로 바꾸기' : '빈 화면으로 보이는 첫 화면에 글자 넣기') : '첫 화면에 병원을 설명하는 문장 넣기',
    a.text.chars < 300 ? (img.total ? '시술 이름, 설명, 진료 안내를 이미지가 아니라 글자로 넣어야 AI가 읽어 가요.' : '화면을 나중에 그려 넣는 방식이라 AI 로봇에게는 빈 화면으로 보여요. 처음부터 글자가 담긴 화면을 내보내도록 바꿔야 해요.') : '지금 첫 화면 글자는 대부분 메뉴 이름이에요. 어떤 진료를 누가 어떻게 하는 병원인지 문장으로 적어야 AI가 답변에 옮겨 가요.',
    '홈페이지 관리자 권한과 페이지 다시 제작이 필요해요. 바뀐 문구는 의료광고 기준 확인이 필요해요.');
  if (img.total) fix('alt', 4 - altPts, '이미지마다 설명 글 달기', `설명이 없는 이미지 ${img.total - img.withAlt}장에 무엇을 보여 주는 이미지인지 한 줄씩 적어요.`, '홈페이지 관리자 화면에서 이미지마다 입력해야 해요. 장 수가 많으면 시간이 걸려요.');

  // 3. 병원 구조화 정보 (18)
  const s = a.structured;
  const typePts = s.medical ? 4 : s.business ? 2 : 0;
  const fieldPts = !s.any ? 0 : (s.fields.name ? 1 : 0) + (s.fields.address ? 1 : 0) + (s.fields.telephone ? 1 : 0) + (s.fields.hours ? 3 : 0);
  const sdPts = (s.any ? 2 : 0) + typePts + fieldPts + (s.person ? 3 : 0) + (s.sameAs ? 3 : 0);
  const sdMiss = [!s.medical && '병원 종류', !(s.fields.address && s.fields.telephone) && '주소·전화', !s.fields.hours && '진료시간', !s.person && '의료진', !s.sameAs && '공식 채널 연결'].filter(Boolean);
  add('structured', '병원 구조화 정보', sdPts, 18, sdPts >= 15 ? 'good' : s.any ? 'warn' : 'bad',
    !s.any ? '병원 정보를 AI가 알아보는 형식으로 넣은 것을 찾지 못했어요' : sdMiss.length ? `형식은 있는데 빠진 것: ${sdMiss.join(' · ')}` : '병원 종류부터 의료진까지 모두 들어 있어요');
  fix('structured', 18 - sdPts, s.any ? `구조화 정보에 ${sdMiss.slice(0, 3).join(' · ')} 채우기` : '병원 정보를 AI가 알아보는 형식으로 넣기', '병원 종류, 주소, 전화, 진료시간, 의료진, 네이버 플레이스 같은 공식 채널 주소를 정해진 형식(구조화 정보)으로 홈페이지 코드에 넣어요. AI가 "이 홈페이지가 그 병원"이라고 확인하는 근거예요.', '홈페이지 코드를 수정할 권한과 개발자가 필요해요.');

  // 4. 자주 묻는 질문 (12)
  const fq = a.faq;
  const faqText = fq.questions >= 5 ? 6 : fq.questions >= 3 ? 4 : fq.questions >= 1 ? 2 : 0;
  const faqPts = faqText + (fq.schema ? 6 : 0);
  add('faq', '자주 묻는 질문', faqPts, 12, faqPts >= 10 ? 'good' : faqPts > 0 ? 'warn' : 'unknown',
    fq.questions ? `질문 글 ${fq.questions}개를 찾았어요${fq.schema ? '' : '. AI가 알아보는 FAQ 표시는 없어요'}` : '질문과 답으로 된 글을 찾지 못했어요');
  fix('faq', 12 - faqPts, fq.questions >= 5 ? '질문과 답을 AI가 알아보는 형식으로 표시하기' : '환자들이 실제로 묻는 질문과 답 넣기',
    fq.questions >= 5 ? '이미 있는 질문과 답에 FAQ 구조화 표시를 붙여요.' : '"시술 뒤 며칠 뒤에 세안해도 되나요" 같은 질문과 원장님의 답을 글자로 올리고, FAQ 구조화 표시를 붙여요.',
    fq.questions >= 5 ? '홈페이지 코드를 수정할 권한과 개발자가 필요해요.' : '질문 15~20개 정리와 원장님 답변 작성, 의료광고 기준 확인, 코드 수정이 필요해요.');

  // 5. 진료별 페이지 (10 = 개수 4 + 제목 6)
  const pg = a.pages;
  const tr = a.treat || { found: 0, read: 0, regions: [], pages: [] };
  const countPts = pg.sitemap === 'found' ? step(pg.count, PAGE_STEPS) : pg.internalLinks >= 20 ? 1 : 0;
  const good = tr.pages.filter((t) => t.region && t.treat).length;
  const treatOnly = tr.pages.filter((t) => t.treat && !t.region).length;
  const titlePts = !tr.regions.length ? (tr.pages.some((t) => t.treat) ? 2 : 0) : good >= 2 ? 6 : good === 1 ? (tr.read === 1 ? 6 : 3) : treatOnly ? 1 : 0;
  const pagePts = countPts + titlePts;
  const ex = tr.pages.find((t) => t.treat && !t.region) || tr.pages[0];
  const regionName = tr.regions[0] || '';
  const onePage = !tr.found && tr.samePage > 0;
  const pageDetail = onePage ? '진료 이름 메뉴는 있는데 모두 같은 화면 안으로 움직여요. 진료마다 따로 된 페이지가 없어요'
    : !tr.found ? '첫 화면에서 진료·시술 페이지 링크를 찾지 못했어요'
    : !tr.read ? '진료·시술 페이지를 열지 못했어요'
      : !tr.regions.length ? `진료 페이지 ${tr.read}곳을 봤어요. 홈페이지에서 지역 이름(주소)을 글자로 찾지 못해 제목의 지역 이름은 확인 못 했어요`
        : good === tr.read ? `진료 페이지 ${tr.read}곳 모두 제목에 지역(${regionName})과 진료 이름이 있어요`
          : `진료 페이지 ${tr.read}곳 중 제목에 지역과 진료 이름이 같이 있는 곳 ${good}곳${ex && ex.title ? ` (예: "${ex.title}")` : ''}`;
  // 진료 링크를 못 찾은 것은 우리 쪽 한계일 수 있다(그림 메뉴·스크립트 메뉴) → '고칠 것'으로 부르지 않는다. 한 화면짜리는 사실이라 '고칠 것'.
  add('pages', '진료별 페이지', pagePts, 10, onePage ? 'bad' : !tr.read ? (countPts > 0 ? 'warn' : 'unknown') : pagePts >= 8 ? 'good' : pagePts > 0 ? 'warn' : 'bad', pageDetail);
  if (tr.read && tr.regions.length && good < tr.read) {
    fix('pagetitle', 6 - titlePts, `진료 페이지 제목에 「${regionName} + 진료 이름」 넣기`,
      `"${regionName} 임플란트"처럼 지역과 진료 이름이 같이 든 제목이어야 AI가 "${regionName} ○○ 잘하는 곳" 질문에 이 페이지를 출처로 가져가요. 지금은 ${ex && ex.title ? `"${ex.title}"` : '제목에 지역 이름이 없어요'}.`,
      '홈페이지 관리자 화면에서 페이지 제목을 바꾸면 돼요. 페이지 수만큼 손이 가요.');
    fix('pages', 4 - countPts, '진료·시술마다 페이지를 따로 만들기', '진료 과목과 시술마다 설명 페이지를 하나씩 두어야 AI가 그 질문에 맞는 페이지를 찾아가요.', '진료 과목 수만큼 페이지를 새로 만들어야 해요. 문구는 의료광고 기준 확인이 필요해요.');
  } else {
    fix('pages', 10 - pagePts, pg.sitemap === 'found' || tr.found ? '진료·시술마다 「지역+진료」 제목의 페이지 만들기' : '사이트맵 만들고 진료별 페이지 등록하기',
      '진료 과목과 시술마다 설명 페이지를 하나씩 두고, 제목에 지역과 진료 이름을 같이 적어요("○○구 임플란트"). AI가 그 질문에 맞는 페이지를 출처로 찾아가요.',
      '진료 과목 수만큼 페이지를 새로 만들어야 해요. 문구는 의료광고 기준 확인이 필요해요.');
  }

  // 6. 의료진 정보 (12)
  const dc = a.doctors;
  const docPts = dc.verified ? 12 : dc.link ? 3 : 0;
  add('doctors', '의료진 정보', docPts, 12, dc.verified ? 'good' : dc.link ? 'warn' : 'unknown',
    dc.verified ? '전문의 여부와 약력을 글자로 확인했어요' : dc.imageOnly ? '의료진 약력이 이미지 속에만 있는 것으로 보여요. AI는 이미지 속 글자를 읽지 못해요' : dc.link ? '의료진 페이지는 있는데 전문의 여부·약력을 글자로 찾지 못했어요' : '의료진 소개를 찾지 못했어요');
  fix('doctors', 12 - docPts, dc.imageOnly ? '이미지 속 의료진 약력을 글자로 옮기기' : '의료진 약력을 글자로 올리기', dc.imageOnly ? '지금 약력은 이미지 안에 있어요. AI에게 물으면 "전문의 확인 자료가 부족하다"고 답할 수 있어요(2026-11 실측). 전문의 여부, 학력, 경력을 글자로 옮겨 적어요.' : '전문의 여부, 학력, 경력, 학회 활동을 이미지가 아니라 글자로 적어요. AI가 병원을 소개할 때 가장 먼저 찾는 내용이에요.', dc.link ? '의료진 페이지를 다시 만들어야 해요. 경력 표기는 의료광고 기준 확인이 필요해요.' : '의료진 페이지를 새로 만들어야 해요. 경력 표기는 의료광고 기준 확인이 필요해요.');

  // 7. 기본 정보 글자 (6)
  const b = a.basic;
  const basicPts = (b.phone ? 2 : 0) + (b.address ? 2 : 0) + (b.hours ? 2 : 0);
  const missing = [!b.address && '주소', !b.phone && '전화번호', !b.hours && '진료시간'].filter(Boolean);
  add('basic', '주소·전화·진료시간', basicPts, 6, basicPts === 6 ? 'good' : basicPts > 0 ? 'warn' : 'unknown', missing.length ? `${missing.join(' · ')}을(를) 글자로 찾지 못했어요` : '세 가지 모두 글자로 있어요');
  fix('basic', 6 - basicPts, `${missing.join(' · ')} 글자로 적기`, '이미지 안이 아니라 글자로 적어야 AI가 "몇 시까지 해요?" 같은 질문에 답할 수 있어요.', '홈페이지 관리자 화면에서 고칠 수 있어요. 어렵지 않아요.');

  // 8. 속도·모바일 (4)
  const spPts = step(a.speed.ms, SPEED_STEPS, 'lt') + (a.speed.viewport ? 2 : 0);
  add('speed', '속도·모바일', spPts, 4, spPts >= 3 ? 'good' : 'warn', `첫 화면을 받는 데 ${(a.speed.ms / 1000).toFixed(1)}초${a.speed.viewport ? '' : ', 모바일 화면 설정 없음'}`);
  fix('speed', 4 - spPts, a.speed.viewport ? '첫 화면 뜨는 속도 줄이기' : '모바일 화면 설정 넣고 속도 줄이기', '첫 화면의 큰 이미지와 불필요한 스크립트를 줄여요.', '이미지 다시 저장, 서버 설정 변경이 필요해요. 개발자가 봐야 해요.');

  // 9. 기본 위생 (6)
  const h = a.hygiene; const indexable = !(a.noindex.all || a.noindex.google || a.noindex.naver);
  const hyPts = (h.https ? 1 : 0) + (h.title ? 1 : 0) + (h.description ? 1 : 0) + (h.canonical ? 1 : 0) + (h.sitemap ? 1 : 0) + (indexable ? 1 : 0);
  const hyMiss = [!h.https && '보안 주소(https)', !h.title && '페이지 제목', !h.description && '페이지 설명', !h.canonical && '대표 주소 표시', !h.sitemap && '사이트맵'].filter(Boolean);
  add('hygiene', '기본 설정', hyPts, 6, hyPts >= 5 ? 'good' : 'warn', hyMiss.length ? `빠진 것: ${hyMiss.join(' · ')}` : '빠진 것이 없어요');
  const easy = hyMiss.every((m) => m === '페이지 제목' || m === '페이지 설명');
  fix('hygiene', 6 - hyPts - (indexable ? 0 : 1), `${hyMiss.slice(0, 3).join(' · ')} 넣기`, '검색 결과와 AI가 페이지를 구분할 때 쓰는 기본 정보예요.', easy ? '홈페이지 관리자 화면에서 10분이면 돼요.' : '일부는 홈페이지 코드와 서버 설정을 고쳐야 해요.');

  // 참고 줄(점수 없음, 2026-11-28 보강): 경쟁사가 강조하지만 우리 실측으로는 아직 효과를 확인하지 못한 것
  const x = a.extra || {};
  const tr2 = a.treat || { regions: [] };
  if (x.definition !== undefined) {
    add('definition', '병원을 소개하는 한 줄', 0, 0, 'info', x.definition ? `"${x.definition}"` : tr2.regions.length ? '제목·설명·첫 문장 가운데 지역과 진료과가 같이 든 한 줄을 찾지 못했어요' : '홈페이지에서 지역 이름을 글자로 찾지 못했어요');
    add('lang', '외국어 페이지', 0, 0, 'info', x.hreflangs.length || x.langLinks.length ? `있어요(${[...x.hreflangs, ...x.langLinks].slice(0, 4).join(' · ')}). 외국어로 물으면 AI는 외국어 홈페이지를 출처로 써요` : '첫 화면에서 외국어 페이지 링크를 찾지 못했어요. 외국어로 물으면 AI는 외국어 홈페이지·외국인용 소개 사이트를 출처로 써요');
    add('qhead', '질문형 소제목', 0, 0, 'info', x.qHeadings ? `"○○ 하나요?"처럼 질문으로 된 소제목 ${x.qHeadings}개` : '질문으로 된 소제목을 찾지 못했어요');
    add('sdkind', '의료진·시술 구조화 표시', 0, 0, 'info', [x.physician ? '의료진(Physician) 있음' : s.person ? '의료진이 일반 인물(Person) 형식으로만 적혀 있어요(의사 전용 Physician 형식은 없음)' : '의료진(Physician) 없음', x.procedure ? '시술·진료 항목 있음' : '시술·진료 항목 없음'].join(' · '));
  }

  const score = items.reduce((n, x) => n + x.got, 0);
  ladder.sort((x, y) => y.gain - x.gain);
  const after = Math.min(100, score + ladder.reduce((n, x) => n + x.gain, 0));

  // 검색 자체가 막힌 상태는 점수와 별개로 맨 위에 알린다
  const critical = [];
  if (a.engines.naver === false) critical.push('네이버 검색 로봇이 막혀 있어요');
  if (a.engines.google === false) critical.push('구글 검색 로봇이 막혀 있어요');
  if (!indexable) critical.push('검색 결과에 넣지 말라는 설정(noindex)이 켜져 있어요');

  const trainingOff = doorIds.filter((k) => a.doors[k].training === false).map((k) => a.doors[k].label);
  // 4대 AI 가운데 2곳 이상이 못 들어오면 나머지를 잘 갖춰도 읽어 갈 수 없다 → 등급은 D로 묶는다(점수는 그대로)
  const capped = shut.length >= 2 && gradeOf(score) !== 'D';
  return { score, grade: shut.length >= 2 ? 'D' : gradeOf(score), capped, items, ladder, after, critical, trainingOff };
}

// "AI가 읽은 것" 표 — 화면의 못 읽음 목록
function readList(a) {
  const yn = (v) => (v ? 'yes' : 'no');
  return [
    { label: '병원 이름', state: yn(a.hygiene.title || a.structured.fields.name) },
    { label: '주소 · 전화번호', state: yn(a.basic.address && a.basic.phone) },
    { label: '진료시간 · 휴진일', state: yn(a.basic.hours) },
    { label: '진료 · 시술별 설명', state: yn(a.pages.sitemap === 'found' && a.pages.count >= 15) },
    { label: '의료진 · 전문의 여부', state: yn(a.doctors.verified) },
    { label: '자주 묻는 질문', state: yn(a.faq.questions >= 3) },
  ];
}

module.exports = { scoreAudit, readList, gradeOf, GRADES };
