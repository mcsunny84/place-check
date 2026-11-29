'use strict';
// 병원 홈페이지 한 곳을 읽고 사실만 모은다(점수는 score.js). AI 호출 없음.
// 요청 수: robots 1 + 사이트맵 4 + 안쪽 페이지 3 + 진료 페이지 3 + 첫 화면(http 재시도·자동 이동 2번·프레임 포함 최대 5) = 최대 16.
const { safeFetch } = require('./safe-fetch');
const R = require('./robots');
const H = require('./html');

const MAX_SITEMAP_FETCH = 4, MAX_SITEMAP_URLS = 2000;
const MEDICAL_TYPES = new Set(['medicalclinic', 'hospital', 'dentist', 'physician', 'medicalorganization', 'medicalbusiness', 'dermatology', 'plasticsurgery', 'optician', 'pharmacy', 'diagnosticlab', 'veterinarycare', 'individualphysician', 'physiciansoffice']);
const BUSINESS_TYPES = new Set(['localbusiness', 'organization', 'healthandbeautybusiness', 'beautysalon', 'store', 'corporation']);

const RX = {
  phone: /(?:0\d{1,2}[-.)\s]{1,2}\d{3,4}[-.\s]\d{4}|1[5-8]\d{2}[-\s]?\d{4})/,
  address: /(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주|충청|전라|경상)[^\n]{0,40}?(로|길)\s?\d+/,
  hoursWord: /(진료\s?시간|진료\s?안내|평일|월\s?[~\-–]\s?금|월요일|토요일|점심\s?시간|휴진|야간\s?진료)/,
  hoursTime: /\d{1,2}\s?(?::|시)\s?\d{0,2}\s?(?:분)?\s?[~\-–]\s?\d{1,2}\s?(?::|시)/,
  doctorLink: /(의료진|원장\s?(소개|님)|대표\s?원장|전문의|doctor|의사\s?소개|진료진)/i,
  doctorProof: /(전문의|의학박사|인정의|정회원)/,
  doctorCareer: /(약력|학력|경력|졸업|수료|전임의|레지던트|인턴|학회|외래교수|석사|박사)/g,
  faqLink: /(자주\s?묻는|faq|q\s?&\s?a|질문과\s?답|궁금)/i,
  infoLink: /(오시는\s?길|찾아오시는|진료\s?(시간|안내)|병원\s?(소개|안내)|location|contact|약도)/i,
  genericTitle: /^(home|홈|index|main|메인|무제|untitled|welcome)$/i,
  // 진료·시술 페이지로 보이는 링크 글자(2026-11-28 보강: AI는 「지역+진료」 제목의 진료별 페이지를 인용 — 오스톤 경쟁 측정 11-27)
  treat: /(임플란트|교정|충치|신경\s?치료|스케일링|라미네이트|치아\s?미백|사랑니|잇몸|틀니|보철|소아\s?치과|보톡스|필러|리프팅|레이저|여드름|기미|색소|흉터|모공|탈모|제모|피부\s?관리|울쎄라|써마지|쌍꺼풀|눈\s?성형|코\s?성형|안면\s?윤곽|지방\s?(흡입|이식)|가슴\s?성형|라식|라섹|백내장|녹내장|노안|도수\s?치료|체외\s?충격파|척추|관절|디스크|추나|침\s?치료|다이어트|비만)/,
  deptWord: /(치과|피부과|성형외과|안과|한의원|정형외과|산부인과|이비인후과|비뇨|내과|소아청소년과|통증의학과|재활의학과|가정의학과|신경외과)/,
  qHeading: /([?？]|나요|까요|인가요|있나요|되나요|할까|일까|뭔가요|무엇인가요)\s*$/,
  langLink: /^(english|eng|en|中文|中国语|简体中文|繁體中文|chinese|日本語|日本语|japanese|jp|cn|中國語)$/i,
};
// 서울·도 이름은 너무 넓어서 지역으로 치지 않는다. 광역시·세종·제주는 질문에 그대로 쓰여서("대구 피부과") 지역으로 친다.
const STOP_REGION = new Set(['서울', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '충청', '전라', '경상', '통합']);
const METRO = /^(부산|대구|인천|광주|대전|울산|세종|제주)/;
// 홈페이지 주소 글자에서 지역 이름(구·시·군·동)을 뽑는다. "강서구" → "강서". 역 이름은 "○○역 n번 출구"처럼 쓰인 것만.
// 시·도로 시작하는 주소 글자를 그 줄 끝(최대 70자)까지 잘라 온다. 정규식만 쓰면 「테헤란로20」에서 끊고 「(마곡동)」을 놓친다.
function addressWindows(text) {
  const t = String(text || ''); const g = new RegExp(RX.address.source, 'g'); const out = []; let m;
  while ((m = g.exec(t)) && out.length < 8) { const end = t.indexOf('\n', m.index); out.push(t.slice(m.index, Math.min(end < 0 ? t.length : end, m.index + 70))); }
  return out;
}
function regionsFromText(text) {
  const out = new Set();
  const addrs = addressWindows(text);
  for (const a of addrs) {
    const metro = a.match(METRO); if (metro) out.add(metro[1]);
    for (const m of a.matchAll(/([가-힣]{2,6})(구|시|군|동)(?=\s|$|\d|,|\))/g)) {
      const stem = m[1].replace(/(특별자치|특별|광역)$/, '');
      if (stem.length >= 2 && !STOP_REGION.has(stem) && !/(특별|광역|자치)/.test(stem)) out.add(stem);
    }
  }
  for (const m of String(text || '').matchAll(/([가-힣]{2,5})역\s?(\d+번\s?)?출구/g)) out.add(m[1]);
  return [...out].slice(0, 8);
}
const hasRegion = (t, regions) => regions.some((r) => String(t || '').includes(r));
// 전화번호를 숫자만 남겨 모은다(지도와 맞춰 볼 때 쓴다)
function phonesFrom(text) {
  const t = String(text || ''); const out = new Set();
  const g = /(?<!\d)(0\d{1,2}[-.)\s]{0,2}\d{3,4}[-.\s]?\d{4}|1[5-8]\d{2}[-\s]?\d{4})(?!\d)/g; let m;
  while ((m = g.exec(t)) && out.size < 6) {
    if (/(fax|팩스|f\s?[.:])\s*[:.]?\s*$/i.test(t.slice(Math.max(0, m.index - 12), m.index))) continue; // 팩스 번호는 뺀다
    out.add(m[1].replace(/\D/g, ''));
  }
  return [...out];
}
// 도로명 주소의 「○○로 12」·「○○길 3」 덩어리(지도와 맞춰 볼 때 쓴다)
function roadsFrom(text) {
  return [...new Set((String(text || '').match(/[가-힣0-9]{1,12}(로|길)\s?\d{1,4}(?:-\d{1,4})?/g) || []).map((x) => x.replace(/\s+/g, '')))].slice(0, 6);
}

function normalizeInput(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u; try { u = new URL(s); } catch { return null; }
  if (u.username || u.password || u.port) return null; // 기본 포트 주소만 점검한다
  if (u.hostname.endsWith('.')) u.hostname = u.hostname.slice(0, -1);
  if (!/\./.test(u.hostname) || /\s/.test(u.hostname)) return null;
  u.hash = '';
  return u;
}

// 글자 없는 화면이 가리키는 다음 주소(같은 사이트만). 없으면 null.
function redirectTarget(scan, raw, base) {
  let to = null;
  const meta = scan.metas.find((m) => m.httpEquiv === 'refresh' && /url\s*=/i.test(m.content));
  if (meta) to = meta.content.replace(/^[^=]*=\s*/, '').replace(/^['"]|['"]$/g, '').trim();
  if (!to) {
    // 누르면 이동(onclick)·함수 안·조건문 안의 이동은 자동 이동이 아니다 → 함수·조건이 없는 짧은 스크립트만 본다
    for (const sc of scan.inlineScripts || []) {
      if (sc.length > 300 || /function|=>|\bif\b|addEventListener|setTimeout|onclick/.test(sc)) continue;
      const m = sc.match(/^(?:window\.|document\.|self\.|top\.)?location(?:\.href)?\s*=\s*["']([^"']{1,300})["']\s*;?$|^(?:window\.|document\.)?location\.(?:replace|assign)\(\s*["']([^"']{1,300})["']\s*\)\s*;?$/);
      if (m) { to = m[1] || m[2]; break; }
    }
  }
  if (!to) return null;
  let u; try { u = new URL(to, base); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !sameSite(u.hostname, base.hostname) || u.href === base.href) return null;
  return u;
}

function looksBlocked(status, text) {
  if (status === 401 || status === 403 || status === 429 || status >= 500) return true;
  const t = String(text || '').slice(0, 3000);
  return /(captcha|access denied|attention required|just a moment|보안\s?문자|접근이\s?차단|비정상적인\s?접근)/i.test(t) && H.countChars(t) < 600;
}

async function fetchPage(fetcher, url) {
  const res = await fetcher(url, { maxBodyBytes: 3 * 1024 * 1024, truncate: true });
  if (!res || !res.ok) return { ok: false, reason: (res && res.unavailable_reason) || 'fetch_failed' };
  const dec = H.decodeHtml(res.body, res.headers && res.headers['content-type']);
  if (!dec) return { ok: false, reason: 'undecodable', status: res.status };
  if (looksBlocked(res.status, dec.text)) return { ok: false, reason: 'blocked', status: res.status };
  if (res.status >= 400) return { ok: false, reason: 'status_' + res.status, status: res.status };
  return { ok: true, status: res.status, headers: res.headers || {}, text: dec.text, finalUrl: res.finalUrl, ms: res.ms };
}

function sameSite(a, b) { const s = (h) => h.replace(/^www\./, '').toLowerCase(); return s(a) === s(b); }

function pickLink(scan, base, re) {
  for (const a of scan.anchors) {
    if (!a.href || /^(javascript:|#|mailto:|tel:)/i.test(a.href)) continue;
    if (!re.test(a.text) && !re.test(a.href)) continue;
    let u; try { u = new URL(a.href, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.hostname, base.hostname)) continue;
    u.hash = '';
    if (u.href === base.href) continue;
    return u;
  }
  return null;
}

// 진료·시술 링크를 서로 다른 주소로 n개 고른다(이미 받는 페이지 주소는 뺀다)
// samePage: 진료 이름 메뉴인데 같은 화면 안으로만 움직이는 링크 수(한 화면짜리 홈페이지 = 진료별 페이지가 없음)
const TREAT_INDEX = /(시술\s?(안내|소개|목록)|진료\s?(과목|분야|항목)|클리닉\s?(안내|소개))/;
function pickTreatLinks(scan, base, skip, n) {
  const out = []; const seen = new Set(skip); let samePage = 0;
  const take = (re) => {
    for (const a of scan.anchors) {
      if (out.length >= n) break;
      if (!a.href || /^(javascript:|mailto:|tel:)/i.test(a.href) || !re.test(a.text) || a.text.length > 30) continue;
      let u; try { u = new URL(a.href, base); } catch { continue; }
      if (!/^https?:$/.test(u.protocol) || !sameSite(u.hostname, base.hostname)) continue;
      const anchorOnly = u.hash.length > 1 && !/^#(none|top)$/i.test(u.hash) && u.pathname === base.pathname && u.search === base.search;
      u.hash = '';
      if (anchorOnly) { if (re === RX.treat) samePage++; continue; }
      if (u.href === base.href) continue;
      if (seen.has(u.href)) continue;
      seen.add(u.href); out.push({ url: u, label: a.text });
    }
  };
  take(RX.treat);
  if (out.length < n) take(TREAT_INDEX); // 진료 이름 링크가 모자라면 「시술 안내」 같은 목록 페이지
  return Object.assign(out, { samePage });
}

function internalLinkCount(scan, base) {
  const set = new Set();
  for (const a of scan.anchors) {
    if (!a.href || /^(javascript:|#|mailto:|tel:)/i.test(a.href)) continue;
    let u; try { u = new URL(a.href, base); } catch { continue; }
    if (!sameSite(u.hostname, base.hostname)) continue;
    u.hash = ''; set.add(u.pathname + u.search);
  }
  set.delete(base.pathname + base.search);
  return set.size;
}

// 지시어를 쉼표로 나눠 정확히 noindex·none 인 것만 본다. "googlebot: nofollow, noindex"처럼 로봇 이름으로 시작한 줄은 그 줄 끝까지 그 로봇 것.
function noindexFor(scan, headers) {
  const hit = { all: false, google: false, naver: false };
  const BOTS = { robots: 'all', googlebot: 'google', yeti: 'naver', naverbot: 'naver' };
  const apply = (who, content) => {
    const key = BOTS[who]; if (!key) return;
    if (String(content).split(',').some((d) => /^(noindex|none)$/i.test(d.trim()))) hit[key] = true;
  };
  for (const m of scan.metas) apply(m.name, m.content);
  for (const line of [].concat((headers && headers['x-robots-tag']) || [])) {
    const m = String(line).match(/^\s*([a-z0-9_-]+)\s*:\s*(.*)$/i);
    // "max-snippet: -1"처럼 값이 붙는 지시어는 로봇 이름이 아니다
    if (m && !/^(max-snippet|max-image-preview|max-video-preview|unavailable_after)$/i.test(m[1])) apply(m[1].toLowerCase(), m[2]);
    else apply('robots', line);
  }
  return hit;
}

// 값이 실제로 들어 있는가(빈 배열·빈 객체·공백은 아님)
function meaningful(v, depth = 0) {
  if (v === null || v === undefined || depth > 4) return false;
  if (typeof v === 'string') return v.trim().length > 0;
  if (typeof v === 'number') return true;
  if (Array.isArray(v)) return v.some((x) => meaningful(x, depth + 1));
  if (typeof v === 'object') return Object.keys(v).some((k) => k[0] !== '@' && meaningful(v[k], depth + 1));
  return false;
}
const typesOf = (n) => [].concat((n && n['@type']) || []).map((t) => String(t).toLowerCase());

function structured(scans) {
  const nodes = scans.flatMap((s) => s.jsonld);
  const types = new Set();
  for (const n of nodes) for (const t of typesOf(n)) types.add(t);
  for (const s of scans) for (const t of s.microTypes) types.add(String(t).toLowerCase());
  const any = nodes.length > 0 || scans.some((s) => s.hasMicrodata || s.hasRdfa);
  const medical = [...types].some((t) => MEDICAL_TYPES.has(t));
  const business = [...types].some((t) => BUSINESS_TYPES.has(t));
  // 병원 정보는 한 덩어리에서 고른다: 병원 종류가 먼저, 그다음 채워진 칸이 많은 것(앞에 제작사·사이트 정보가 있어도 밀리지 않게)
  const fieldsOf = (n) => ({ name: meaningful(n.name), address: meaningful(n.address), telephone: meaningful(n.telephone), hours: meaningful(n.openingHours) || meaningful(n.openingHoursSpecification) });
  const rank = (n) => (typesOf(n).some((t) => MEDICAL_TYPES.has(t)) ? 10 : 0) + Object.values(fieldsOf(n)).filter(Boolean).length;
  const cands = nodes.filter((n) => typesOf(n).some((t) => MEDICAL_TYPES.has(t) || BUSINESS_TYPES.has(t)));
  const org = cands.sort((x, y) => rank(y) - rank(x))[0] || null;
  let fields = org ? fieldsOf(org) : { name: false, address: false, telephone: false, hours: false };
  let sameAs = !!(org && [].concat(org.sameAs || []).some((x) => typeof x === 'string' && /^https?:\/\/[^\s/]+\.[^\s/]+/.test(x)));
  let person = nodes.some((n) => typesOf(n).includes('person') && meaningful(n.name));
  // Microdata·RDFa로 적은 곳: 속성 이름이 있으면 같은 칸으로 본다
  const micro = scans.filter((s) => s.hasMicrodata || s.hasRdfa);
  if (micro.length && (medical || business)) {
    const ip = (k) => micro.some((s) => s.itemprops && s.itemprops[k]);
    fields = { name: fields.name || ip('name'), address: fields.address || ip('address') || ip('streetaddress'), telephone: fields.telephone || ip('telephone'), hours: fields.hours || ip('openinghours') || ip('openinghoursspecification') };
    sameAs = sameAs || ip('sameas');
    person = person || (types.has('person') && micro.some((s) => s.itemprops && s.itemprops.name >= 2));
  }
  // FAQ 표시는 질문과 답이 실제로 들어 있을 때만
  const answered = (q) => meaningful(q && q.acceptedAnswer) || meaningful(q && q.suggestedAnswer);
  const faq = nodes.some((n) => typesOf(n).includes('question') && meaningful(n.name) && answered(n))
    || micro.some((s) => s.microTypes.some((t) => /^question$/i.test(t)) && s.itemprops && s.itemprops.acceptedanswer);
  return { any, medical, business, faq, types: [...types].slice(0, 12), fields, person, sameAs, broken: scans.reduce((n, s) => n + s.jsonldBroken, 0) };
}

// 메뉴 이름·버튼 글자를 뺀 '설명 문장' 글자 수: 25자 이상인 줄만, 같은 줄 반복(슬라이드)은 한 번만
function proseChars(lines) {
  const seen = new Set(); let n = 0;
  for (const l of lines) { if (l.length < 25 || seen.has(l)) continue; seen.add(l); n += H.countChars(l); }
  return n;
}

function questionLines(scan) {
  return scan.lines.filter((l) => l.length >= 6 && l.length <= 120 && (/[?？]\s*$/.test(l) || /^(q[\s.:)]|q\d|질문)/i.test(l))).length;
}

const xmlText = (s) => String(s).replace(/&(amp|lt|gt|quot|apos);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]).trim();

async function readSitemaps(fetcher, origin, declared) {
  const host = new URL(origin).hostname;
  const mine = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && sameSite(x.hostname, host) ? x : null; } catch { return null; } };
  const queue = (declared.length ? declared : [origin + '/sitemap.xml']).slice(0, 2);
  const seen = new Set(); const urls = new Set();
  let fetched = 0, found = false, unknown = false;
  while (queue.length && fetched < MAX_SITEMAP_FETCH) {
    const u = queue.shift(); if (seen.has(u)) continue; seen.add(u); fetched++;
    const res = await fetcher(u, { maxBodyBytes: 1024 * 1024, truncate: true });
    if (!res || !res.ok) { if (!res || res.unavailable_reason !== 'content_type_rejected') unknown = true; continue; }
    if (res.status === 404 || res.status === 410) continue;
    if (res.status >= 400) { unknown = true; continue; }
    const text = res.body.toString('utf8');
    if (!/<(urlset|sitemapindex)[\s>]/i.test(text)) continue; // 없는 주소에 메인 화면을 주는 사이트
    found = true;
    const locs = [...text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => mine(xmlText(m[1]))).filter(Boolean);
    if (/<sitemapindex[\s>]/i.test(text)) { for (const l of locs.slice(0, 6)) queue.push(l.href); }
    else for (const l of locs) { if (urls.size < MAX_SITEMAP_URLS) { l.hash = ''; urls.add(l.hostname.replace(/^www\./, '') + l.pathname + l.search); } } // 물음표 뒤가 다르면 다른 페이지
  }
  if (queue.length) unknown = unknown || !found;
  return { state: found ? 'found' : unknown ? 'unknown' : 'none', pages: urls.size, capped: urls.size >= MAX_SITEMAP_URLS };
}

async function runAudit(input, opts = {}) {
  const fetcher = opts.fetcher || safeFetch;
  const start = normalizeInput(input);
  if (!start) return { ok: false, reason: 'bad_url' };

  let home = await fetchPage(fetcher, start.href);
  if (!home.ok && start.protocol === 'https:' && ['network_error', 'timeout'].includes(home.reason)) {
    const alt = new URL(start.href); alt.protocol = 'http:';
    const h2 = await fetchPage(fetcher, alt.href);
    if (h2.ok) home = h2;
  }
  if (!home.ok) return { ok: false, reason: home.reason, status: home.status || null, host: start.hostname };

  let base = new URL(home.finalUrl);
  let scan = H.scan(home.text);
  // 첫 주소가 글자 없이 다른 화면으로 넘기기만 하는 경우(meta refresh·스크립트 이동)는 따라간다. 같은 사이트 안에서 2번까지.
  for (let hop = 0; hop < 2 && H.countChars(scan.bodyText) < 30; hop++) {
    const next = redirectTarget(scan, home.text, base);
    if (!next) break;
    const moved = await fetchPage(fetcher, next.href);
    if (!moved.ok) break;
    home = Object.assign(moved, { ms: home.ms + moved.ms });
    base = new URL(home.finalUrl); scan = H.scan(home.text);
  }
  let framed = false; let linkBase = null; let frameHeaders = null;
  // 옛 방식(frameset) 홈페이지: 첫 프레임이 실제 화면
  if (H.countChars(scan.bodyText) < 30 && scan.frames.length) {
    const f = scan.frames.find((x) => x.kind === 'frame') || scan.frames[0];
    let fu = null; try { fu = new URL(f.src, base); } catch { /* 무시 */ }
    if (fu && sameSite(fu.hostname, base.hostname)) {
      const inner = await fetchPage(fetcher, fu.href);
      if (inner.ok) {
        framed = true; const outer = scan; scan = H.scan(inner.text);
        scan.title = scan.title || outer.title; scan.metas = outer.metas.concat(scan.metas); scan.links = outer.links.concat(scan.links);
        // 링크는 안쪽 화면 주소를 기준으로 풀고, 색인 금지 헤더는 안팎을 모두 본다
        linkBase = new URL(inner.finalUrl);
        frameHeaders = inner.headers;
      }
    }
  }
  const origin = base.origin;

  const robotsP = fetcher(origin + '/robots.txt', { maxBodyBytes: 512 * 1024 }).then((res) => {
    const dec = res && res.ok ? H.decodeHtml(res.body, res.headers && res.headers['content-type']) : null;
    return R.classifyRobotsResponse(res, dec ? dec.text : '');
  }).catch(() => ({ state: 'unknown', groups: null, text: '' }));

  const want = [['doctor', RX.doctorLink], ['faq', RX.faqLink], ['info', RX.infoLink]];
  const innerP = Promise.all(want.map(async ([key, re]) => {
    const u = pickLink(scan, linkBase || base, re);
    if (!u) return [key, null];
    const p = await fetchPage(fetcher, u.href);
    return [key, p.ok ? { url: u.href, scan: H.scan(p.text) } : { url: u.href, scan: null }];
  }));

  const robots = await robotsP;
  const sitemap = await readSitemaps(fetcher, origin, R.sitemapUrls(robots.text || '').filter((u) => { try { return sameSite(new URL(u).hostname, base.hostname); } catch { return false; } }));
  const inner = Object.fromEntries(await innerP);
  // 진료·시술 페이지 3곳: 제목(title)·첫 제목(h1)에 지역과 진료 단어가 들어 있나
  const have = new Map(Object.values(inner).filter((x) => x && x.scan).map((x) => [x.url, x.scan]));
  const treatLinks = pickTreatLinks(scan, linkBase || base, [], 3);
  const treatPages = await Promise.all(treatLinks.map(async ({ url, label }) => {
    let ts = have.get(url.href);
    if (!ts) {
      const p = await fetchPage(fetcher, url.href);
      let fu = null; try { fu = p.ok ? new URL(p.finalUrl) : null; } catch { /* 무시 */ }
      if (!fu || !sameSite(fu.hostname, base.hostname)) return { url: url.href, label, ok: false };
      ts = H.scan(p.text);
    }
    const h1 = (ts.headings.find((h) => h.level === 1) || ts.headings[0] || {}).text || '';
    return { url: url.href, label, ok: true, title: ts.title.slice(0, 80), h1: h1.slice(0, 80), scan: ts };
  }));

  const path = base.pathname + base.search;
  const doors = R.aiDoors(robots, path);
  const engines = R.searchEngines(robots, path);
  const noindex = noindexFor(scan, home.headers);
  if (frameHeaders) { const inner2 = noindexFor({ metas: [] }, frameHeaders); for (const k of Object.keys(noindex)) noindex[k] = noindex[k] || inner2[k]; }

  const scans = [scan, ...Object.values(inner).filter((x) => x && x.scan).map((x) => x.scan)];
  const sd = structured(scans);
  const allText = scans.map((s) => s.bodyText).join('\n');
  const homeText = scan.bodyText;

  const doc = inner.doctor;
  const docText = doc && doc.scan ? doc.scan.bodyText : '';
  // 전문의 표기 + 서로 다른 약력 낱말 3가지 이상이 같은 화면에 글자로 있어야 '확인'
  const careerKinds = (t) => new Set(t.match(RX.doctorCareer) || []).size;
  const doctorsVerified = (RX.doctorProof.test(docText) && careerKinds(docText) >= 3) || (RX.doctorProof.test(homeText) && careerKinds(homeText) >= 3);
  const faqScan = inner.faq && inner.faq.scan;
  // 첫 화면의 물음표 문장은 광고 문구일 수 있다. 질문 구역(제목)이나 FAQ 표시가 있을 때만 질문으로 센다.
  const homeIsFaq = sd.faq || scan.headings.some((h) => RX.faqLink.test(h.text)); // 메뉴에 FAQ 글자가 있는 것만으로는 아님
  const faqQuestions = Math.max(homeIsFaq ? questionLines(scan) : 0, faqScan ? questionLines(faqScan) : 0);

  const desc = (scan.metas.find((m) => m.name === 'description') || {}).content || '';
  const regions = regionsFromText(allText);
  const treatOk = treatPages.filter((t) => t.ok);
  const judged = treatOk.map((t) => {
    const head = t.title + ' ' + t.h1;
    return { url: t.url, label: t.label, title: t.title, h1: t.h1, region: hasRegion(head, regions), treat: RX.treat.test(head) || RX.deptWord.test(head) };
  });
  // 정의 한 줄(참고): 제목·설명·첫 제목·앞쪽 문장 가운데 한 줄에 지역과 진료과가 같이 있나
  const h1Home = (scan.headings.find((h) => h.level === 1) || {}).text || '';
  const defCands = [scan.title, desc, h1Home, ...scan.lines.slice(0, 12)].filter(Boolean);
  const definition = regions.length ? defCands.find((l) => hasRegion(l, regions) && RX.deptWord.test(l)) || null : null;
  // 외국어 페이지(참고): hreflang 표시나 언어 이름 링크
  const hreflangs = [...new Set(scan.links.filter((l) => /\balternate\b/.test(l.rel) && l.hreflang && !/^(ko|ko-kr|x-default)$/.test(l.hreflang)).map((l) => l.hreflang.slice(0, 2)))];
  const langLinks = [...new Set(scan.anchors.filter((a) => RX.langLink.test((a.text || '').trim())).map((a) => a.text.trim()))].slice(0, 4);
  // 의료진 약력이 이미지 속에만 있나: 의료진 화면에 이미지는 있는데 설명 문장이 거의 없을 때
  const docScan = doc && doc.scan;
  const doctorImageOnly = !!(docScan && !doctorsVerified && docScan.images.total >= 1 && careerKinds(docText) === 0 && !RX.doctorProof.test(docText));
  const allScans = scans.concat(treatOk.map((t) => t.scan));
  const qHeadings = allScans.reduce((n, sc) => n + sc.headings.filter((h) => h.text.length >= 6 && h.text.length <= 80 && RX.qHeading.test(h.text)).length, 0);
  const sdAll = structured(allScans);
  const viewport = scan.metas.some((m) => m.name === 'viewport');
  const canonical = scan.links.some((l) => /\bcanonical\b/.test(l.rel) && l.href);

  return {
    ok: true, host: base.hostname.replace(/^www\./, ''), finalUrl: base.href, framed, checked_at: new Date().toISOString(),
    robots: { state: robots.state, note: robots.note || null },
    doors, engines, noindex,
    text: { chars: H.countChars(homeText), prose: proseChars(scan.lines), lines: scan.lines.slice(0, 40).map((l) => l.slice(0, 60)), images: scan.images, scripts: scan.scriptCount },
    structured: sd,
    faq: { questions: faqQuestions, schema: sd.faq, link: !!inner.faq },
    pages: { sitemap: sitemap.state, count: sitemap.pages, capped: sitemap.capped, internalLinks: internalLinkCount(scan, linkBase || base) },
    doctors: { link: !!doc, verified: !!doctorsVerified, imageOnly: doctorImageOnly },
    basic: { phone: RX.phone.test(allText), address: RX.address.test(allText), hours: RX.hoursWord.test(allText) && RX.hoursTime.test(allText) },
    treat: { found: treatLinks.length, read: treatOk.length, samePage: treatLinks.samePage, regions, pages: judged },
    // 주소 덩어리는 「서울 … ○○로 12」처럼 시·도로 시작하는 주소 글자에서만 뽑는다(메뉴 글자 「오시는길 1」 같은 오탐 방지)
    nap: { phones: phonesFrom(allText), roads: roadsFrom(addressWindows(allText).join(' / ')) },
    extra: { definition: definition ? definition.slice(0, 80) : null, hreflangs, langLinks, qHeadings, physician: sdAll.types.includes('physician'), procedure: sdAll.types.some((t) => /^(medicalprocedure|medicaltherapy|service|offercatalog)$/.test(t)) },
    speed: { ms: home.ms, viewport },
    hygiene: { https: base.protocol === 'https:', title: scan.title.length >= 5 && !RX.genericTitle.test(scan.title.trim()), titleText: scan.title.slice(0, 80), description: desc.trim().length >= 20, canonical, sitemap: sitemap.state === 'found' },
  };
}

module.exports = { runAudit, normalizeInput, sameSite, RX, regionsFromText, phonesFrom, roadsFrom };
