/* ==========================================================
   쇼핑 쇼츠 스튜디오 — 브라우저 안에서 완성하는 9:16 쇼핑 쇼츠
   서버 없음 · 모든 처리는 캔버스 + Web Audio + MediaRecorder
   ========================================================== */
'use strict';

const W = 720, H = 1280;
const FONT_STACK = '"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
const ZOOM_MIN = 1, ZOOM_MAX = 2, ZOOM_STEP = 0.05, ZOOM_DEFAULT = 1;
const LS_KEY = 'sss:settings:v1';
const LS_GEMINI = 'sss:geminiKey';
const DEFAULT_BANNER = '쿠팡 파트너스 활동으로 수수료를 제공받습니다';
const EXAMPLE_SCRIPT = `저 시어머니한테 텀블러 뺏겼잖아요!!!
시어머니가 제 텀블러 보시더니
"어머 예쁘다, 예쁘다" 하시는 거예요.
그래서 제가 바로
"어머니 그럼 이거 가지세요!" 해버렸지 뭐예요.
(아니, 사실 가방에 쏙 넣으시려길래...)
결국 내 돈 내산으로 제 거 또 샀잖아요.
시어머니 취향까지 저격해 버린 텀블러,
품절되기 전에 프로필 링크에서 먼저 쟁이세요!`;

/* ---------------- 유틸 ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt1 = (n) => (Math.round(n * 10) / 10).toFixed(1);

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e2) { return false; }
  }
}

/* 클릭한 그 순간에 끝나야 하는 복사 — 새 탭이 열리기 전에 동기 방식으로 먼저 시도한다 */
function copyTextNow(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { ta.setSelectionRange(0, text.length); } catch (e) { /* ignore */ }
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

const MOBILE_COPY_MSG = (w) => `검색어 ‘${w}’ 복사됨! 모바일에서는 rednote 첫 화면이나 데스크톱 보기에서 붙여넣어 검색하세요.`;

/* 모바일 샤오홍슈 — 검색어를 복사해 두고 앵커의 새 탭 이동으로 rednote 첫 화면을 연다.
   클립보드는 비동기 API를 먼저 쓴다. 포커스를 건드리지 않아 새 탭 이동이 막히지 않는다. */
function copySearchWordForMobile(word) {
  const w = String(word || '').trim();
  if (!w) { toast('검색어를 넣으면 자동으로 복사돼요. rednote 첫 화면에서 붙여넣어 검색해 보세요.', 5000); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(w).then(
      () => toast(MOBILE_COPY_MSG(w), 6000),
      () => copySearchWordFallback(w)
    );
    return;
  }
  copySearchWordFallback(w);
}

function copySearchWordFallback(w) {
  if (copyTextNow(w)) { toast(MOBILE_COPY_MSG(w), 6000); return; }
  copyText(w).then(ok => toast(ok
    ? MOBILE_COPY_MSG(w)
    : `복사가 안 됐어요. ‘${w}’를 길게 눌러 직접 복사해 주세요.`, 6000));
}

/* ---------------- 상태 ---------------- */
const state = {
  step: 1,
  product: '',
  find: '',
  xhs: '',
  insta: '',
  keywords: [],
  kwSource: '',
  videos: [],
  script: '',
  cuts: [],
  audio: null,
  speed: 1,
  audioMode: 'narration',
  subStyle: 'outline',
  subPos: 'bottom',
  subSize: 54,
  banner: true,
  bannerText: DEFAULT_BANNER,
  safeGuide: false,
  exported: false,
};

let uid = 0;
const nextId = (p) => p + (++uid);

const canvas = $('#preview');
const ctx = canvas.getContext('2d', { alpha: false });

/* ---------------- 저장 ---------------- */
let saveTimer = 0;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        step: state.step, product: state.product, script: state.script,
        find: state.find, xhs: state.xhs, insta: state.insta,
        speed: state.speed, audioMode: state.audioMode, subStyle: state.subStyle,
        subPos: state.subPos, subSize: state.subSize, banner: state.banner,
        bannerText: state.bannerText, safeGuide: state.safeGuide, exported: state.exported, fmt: recFormat,
      }));
    } catch (e) { /* 저장 공간이 없어도 동작에는 지장 없음 */ }
  }, 250);
}

function loadSettings() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { s = null; }
  if (!s || typeof s !== 'object') return;
  if (typeof s.product === 'string') state.product = s.product;
  if (typeof s.find === 'string') state.find = s.find;
  if (typeof s.xhs === 'string') state.xhs = s.xhs;
  if (typeof s.insta === 'string') state.insta = s.insta;
  if (typeof s.script === 'string') state.script = s.script;
  if (typeof s.speed === 'number') state.speed = clamp(s.speed, 1, 1.5);
  if (['narration', 'original', 'none'].includes(s.audioMode)) state.audioMode = s.audioMode;
  if (['outline', 'highlight'].includes(s.subStyle)) state.subStyle = s.subStyle;
  if (['bottom', 'center'].includes(s.subPos)) state.subPos = s.subPos;
  if (typeof s.subSize === 'number') state.subSize = clamp(s.subSize, 36, 80);
  if (typeof s.banner === 'boolean') state.banner = s.banner;
  if (typeof s.bannerText === 'string') state.bannerText = s.bannerText;
  if (typeof s.safeGuide === 'boolean') state.safeGuide = s.safeGuide;
  if (typeof s.exported === 'boolean') state.exported = s.exported;
  if (['auto', 'mp4', 'webm'].includes(s.fmt)) recFormat = s.fmt;
  if (typeof s.step === 'number' && s.step >= 1 && s.step <= 6) state.step = s.step;
}

/* ---------------- 단계 이동 ---------------- */
function goTo(n, opts = {}) {
  state.step = n;
  $$('.panel').forEach(p => { p.hidden = Number(p.dataset.panel) !== n; });
  $$('.step').forEach(b => {
    const on = Number(b.dataset.step) === n;
    b.setAttribute('aria-current', on ? 'true' : 'false');
  });
  updateTicks();
  if (!opts.keepScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  if (n === 6) { refreshPreview(60); syncTransformUI(); }
  if (n === 2) {
    // 2단계 해외 검색어 — 1단계 상품명이 있으면 중국어 검색어를 미리 만들어 둔다
    if ($('#productInput') && !valOf('#productInput') && state.product) $('#productInput').value = state.product;
    if (!state.keywords.length && state.product) {
      state.keywords = buildKeywords(state.product);
      state.kwSource = '내장 사전';
      renderKeywords();
    }
    renderXhsChips();
    syncFinderLinks();
  }
  if (n === 3) {
    // 3단계 영상 찾기 — 2단계에서 만든 중국어 검색어를 검색창에 채운다
    if (!xhsWord() && state.product) {
      const v = state.keywords[0] || state.product;
      state.xhs = v;
      if ($('#xhsInput')) $('#xhsInput').value = v;
    }
    renderXhsChips();
    syncFinderLinks();
  }
  if (n === 1) syncFinderLinks();
  saveSettings();
}

let previewTimer = 0;
function refreshPreview(delay = 80) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    if (state.step !== 6 || player.playing || player.exporting) return;
    const total = timelineTotal();
    player.t = clamp(player.t, 0, total);
    seekTo(player.t);
  }, delay);
}

function updateTicks() {
  const done = {
    1: !!state.product,
    2: state.keywords.length > 0,
    3: !!(state.xhs || state.keywords.length),
    4: state.videos.length > 0,
    5: state.cuts.length > 0,
    6: state.exported,
  };
  $$('.step').forEach(b => {
    const n = Number(b.dataset.step);
    b.classList.toggle('done', !!done[n] && n !== state.step);
  });
}

/* ==========================================================
   1. 상품 찾기 · 3. 영상 찾기  (바깥 사이트는 새 창으로 열기)
   ========================================================== */
const LINKS = {
  datalab: 'https://datalab.naver.com/shoppingInsight/sCategory.naver',
  naverShop: 'https://search.shopping.naver.com/',
  dlbunny: 'https://dlbunny.com/ko/xhs',
  saveclip: 'https://saveclip.app/ko9/download-video-instagram',
  xhs: 'https://www.rednote.com/explore',
  douyin: 'https://www.douyin.com/',
  instaExplore: 'https://www.instagram.com/explore/',
};

/* 네이버 데이터랩 쇼핑인사이트 분야 — X-Frame-Options: DENY 라 화면 안에 넣을 수 없어
   분야 이름을 알려 주고 새 창으로 열어 드린다. (cid 는 데이터랩 내부 분야 코드) */
const DATALAB_CATS = [
  { name: '생활/건강', sub: '주방·욕실·청소', cid: '50000008' },
  { name: '디지털/가전', sub: '가전·모바일', cid: '50000003' },
  { name: '패션잡화', sub: '가방·신발', cid: '50000001' },
  { name: '화장품/미용', sub: '스킨·메이크업', cid: '50000002' },
  { name: '식품', sub: '', cid: '50000006' },
  { name: '출산/육아', sub: '', cid: '50000005' },
  { name: '스포츠/레저', sub: '', cid: '50000007' },
  { name: '가구/인테리어', sub: '', cid: '50000004' },
  { name: '패션의류', sub: '', cid: '50000000' },
  { name: '여가/생활편의', sub: '', cid: '50000009' },
];

const FIND_WORDS = ['대용량 텀블러', '접이식 캠핑 의자', '유아 식판', '주방 수납', '무선 청소기', '고데기', '반려동물 방석'];

const tagOf = (q) => String(q || '').replace(/[\s#]+/g, '');
const instaTagUrl = (q) => `https://www.instagram.com/explore/tags/${encodeURIComponent(tagOf(q))}/`;
const instaKeywordUrl = (q) => q ? `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(q)}` : LINKS.instaExplore;
const xhsSearchUrl = (q) => q ? `https://www.rednote.com/search_result?keyword=${encodeURIComponent(q)}&source=web_explore_feed` : LINKS.xhs;

/* rednote(샤오홍슈)는 모바일 브라우저에서 검색 직행 주소를 404("你访问的页面不见了")로 막아 둔다.
   그래서 모바일에서는 검색어를 복사해 주고 첫 화면만 열어 준다. (PC는 기존처럼 검색 직행) */
const REDNOTE_HOME = 'https://www.rednote.com/';
function isMobileDevice() {
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|IEMobile|Windows Phone|Mobile Safari/i.test(ua)) return true;
  if ((navigator.maxTouchPoints || 0) > 1 && /Macintosh/i.test(ua)) return true; // iPadOS 13+는 Mac으로 보임
  try {
    if (window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 900) return true;
  } catch (e) { /* ignore */ }
  return false;
}
const xhsOpenUrl = (q) => (isMobileDevice() ? REDNOTE_HOME : xhsSearchUrl(q));

const douyinSearchUrl = (q) => q ? `https://www.douyin.com/search/${encodeURIComponent(q)}` : LINKS.douyin;
const naverShopUrl = (q) => q ? `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(q)}` : LINKS.naverShop;

const valOf = (sel) => { const el = $(sel); return el ? String(el.value || '').trim() : ''; };
const findWord = () => valOf('#findProductInput');
const instaWord = () => valOf('#instaInput');
const xhsWord = () => valOf('#xhsInput');

function syncFinderLinks() {
  const fq = findWord() || state.product;
  const iq = instaWord() || fq;
  const xq = xhsWord() || state.product;

  const tag = $('#instaTagLink');
  if (tag) tag.href = iq ? instaTagUrl(iq) : LINKS.instaExplore;
  const explore = $('#instaExploreLink');
  if (explore) explore.href = instaKeywordUrl(iq);
  const preview = $('#instaTagPreview');
  if (preview) preview.textContent = iq ? `#${tagOf(iq)}` : '';
  const shop = $('#naverShopLink');
  if (shop) shop.href = naverShopUrl(fq);
  const findState = $('#findState');
  if (findState) findState.textContent = state.product ? `정한 상품: ${state.product}` : '';

  const xhs = $('#xhsLink');
  if (xhs) xhs.href = xhsOpenUrl(xq);
  const dy = $('#douyinLink');
  if (dy) dy.href = douyinSearchUrl(xq);
  const xhsHint = $('#xhsHint');
  if (xhsHint) xhsHint.textContent = xq ? `‘${xq}’로 검색` : '';
  const mobileHint = $('#xhsMobileHint');
  if (mobileHint) mobileHint.hidden = !isMobileDevice();
}

function renderFinderChips() {
  const find = $('#findChips');
  if (find) find.innerHTML = FIND_WORDS.map(w => `<button class="chip" data-find="${esc(w)}">${esc(w)}</button>`).join('');

  const cats = $('#datalabCats');
  if (cats) cats.innerHTML = DATALAB_CATS.map(c =>
    `<a class="chip" href="${LINKS.datalab}" target="_blank" rel="noopener" data-cat="${esc(c.name)}" title="데이터랩에서 ‘${esc(c.name)}’ 분야를 고르세요">${esc(c.name)}${c.sub ? ` <small>${esc(c.sub)}</small>` : ''}</a>`
  ).join('');
}

function renderXhsChips() {
  const box = $('#xhsChips');
  if (!box) return;
  const list = [];
  [...state.keywords, state.product].forEach(t => {
    const v = String(t || '').trim();
    if (v && !list.includes(v)) list.push(v);
  });
  box.innerHTML = list.slice(0, 12).map(t => `<button class="chip" data-xhs="${esc(t)}">${esc(t)}</button>`).join('');
  box.hidden = !list.length;
}

/* 상품명 확정 — 2단계 해외 검색어·3단계 영상 찾기 검색어를 한 번에 맞춘다 */
function setProduct(raw, opts = {}) {
  const v = String(raw || '').trim();
  if (!v) {
    toast('상품명을 먼저 넣어 주세요.');
    if ($('#findProductInput')) $('#findProductInput').focus();
    return false;
  }
  state.product = v;
  state.find = v;
  if ($('#findProductInput')) $('#findProductInput').value = v;
  if ($('#productInput')) $('#productInput').value = v;
  if ($('#instaInput')) $('#instaInput').value = v;

  if (opts.build !== false) {
    state.keywords = buildKeywords(v);
    state.kwSource = '내장 사전';
    renderKeywords();
  }

  const nextXhs = state.keywords[0] || v;
  state.xhs = nextXhs;
  if ($('#xhsInput')) $('#xhsInput').value = nextXhs;

  renderXhsChips();
  syncFinderLinks();
  updateTicks();
  saveSettings();
  return true;
}

/* ==========================================================
   2. 해외 검색어
   ========================================================== */
const KEYWORD_DICT = [
  { keys: ['텀블러', '보온병', '보틀', '물병', '물컵'], terms: ['保温杯', '大容量水杯', '高颜值保温杯', '学生党水杯'] },
  { keys: ['머그', '유리컵', '컵'], terms: ['玻璃杯', '高颜值杯子', '咖啡杯'] },
  { keys: ['주방', '냄비', '프라이팬', '조리'], terms: ['厨房好物', '家用厨具', '不粘锅'] },
  { keys: ['수납', '정리함', '선반', '서랍'], terms: ['收纳好物', '收纳盒', '桌面收纳'] },
  { keys: ['청소', '걸레', '밀대', '청소기'], terms: ['清洁好物', '懒人清洁神器', '家用清洁'] },
  { keys: ['가습기'], terms: ['加湿器', '静音加湿器', '家用加湿器'] },
  { keys: ['선풍기', '써큘레이터', '서큘레이터'], terms: ['循环扇', '静音风扇', '桌面风扇'] },
  { keys: ['캠핑', '레저', '차박'], terms: ['露营好物', '户外装备', '折叠桌椅'] },
  { keys: ['의자', '체어'], terms: ['折叠椅', '人体工学椅', '露营椅'] },
  { keys: ['가방', '백팩', '파우치', '크로스백'], terms: ['大容量包包', '通勤包', '高颜值包包'] },
  { keys: ['화장품', '스킨', '크림', '로션', '세럼', '앰플'], terms: ['护肤品', '补水好物', '学生党护肤'] },
  { keys: ['립', '틴트', '립스틱'], terms: ['口红', '唇釉', '显白口红'] },
  { keys: ['마스크팩', '팩'], terms: ['面膜', '补水保湿', '敏感肌面膜'] },
  { keys: ['헤어', '드라이기', '고데기', '빗'], terms: ['护发好物', '卷发棒', '速干吹风机'] },
  { keys: ['네일', '젤네일'], terms: ['美甲', '美甲贴', '显白美甲'] },
  { keys: ['유아', '아기', '키즈', '아동', '어린이', '초등'], terms: ['儿童好物', '宝宝用品', '亲子好物'] },
  { keys: ['장난감', '완구', '레고', '블록'], terms: ['儿童玩具', '益智玩具', '积木'] },
  { keys: ['신발', '운동화', '슬리퍼', '부츠'], terms: ['厚底鞋', '运动鞋', '显腿长鞋'] },
  { keys: ['옷', '의류', '티셔츠', '원피스', '니트', '패딩'], terms: ['穿搭', '显瘦穿搭', '女装'] },
  { keys: ['반려동물', '강아지', '고양이', '펫'], terms: ['宠物用品', '猫咪好物', '狗狗用品'] },
  { keys: ['욕실', '샤워', '타월', '수건'], terms: ['浴室好物', '浴巾', '洗浴用品'] },
  { keys: ['침구', '이불', '베개', '매트', '요'], terms: ['床品四件套', '高颜值床品', '记忆棉枕'] },
  { keys: ['조명', '무드등', '램프', '스탠드'], terms: ['氛围灯', '高颜值台灯', '卧室灯'] },
  { keys: ['마사지', '안마', '찜질'], terms: ['按摩仪', '颈椎按摩', '家用按摩'] },
  { keys: ['다이어트', '요가', '헬스', '홈트'], terms: ['瑜伽垫', '健身好物', '减肥好物'] },
  { keys: ['도시락', '반찬통', '밀폐', '용기'], terms: ['便当盒', '保鲜盒', '密封罐'] },
  { keys: ['보조배터리', '충전', '케이블', '전자'], terms: ['充电宝', '快充', '数码好物'] },
  { keys: ['폰케이스', '케이스', '휴대폰'], terms: ['手机壳', '高颜值手机壳', '防摔手机壳'] },
  { keys: ['문구', '노트', '펜', '다이어리'], terms: ['文具', '手帐', '可爱文具'] },
  { keys: ['간식', '과자', '커피', '식품', '차'], terms: ['办公室零食', '零食推荐', '咖啡'] },
  { keys: ['수영', '물놀이', '튜브'], terms: ['游泳装备', '儿童泳衣', '沙滩好物'] },
  { keys: ['우산', '양산', '장갑', '모자'], terms: ['遮阳伞', '防晒好物', '帽子'] },
];

const TOKENS = {
  대용량: '大容量', 소용량: '迷你', 미니: '迷你', 초경량: '超轻', 대형: '大号',
  고급: '高级感', 프리미엄: '高级感', 예쁜: '高颜值', 귀여운: '可爱', 감성: '氛围感',
  휴대용: '便携', 접이식: '折叠', 무선: '无线', 스테인리스: '不锈钢', 실리콘: '硅胶',
  유리: '玻璃', 친환경: '环保', 방수: '防水', 다용도: '多功能', 인체공학: '人体工学',
  캠핑: '露营', 차량용: '车载', 욕실: '浴室', 주방: '厨房', 아이: '儿童', 유아: '儿童',
  여성: '女士', 남성: '男士', 여름: '夏季', 겨울: '冬季', 세트: '套装', 수납: '收纳',
  텀블러: '保温杯', 보온: '保温', 냉동: '冷冻', 전기: '电动', 무소음: '静音',
};

function buildKeywords(raw) {
  const q = (raw || '').trim();
  if (!q) return [];
  const compact = q.replace(/\s+/g, '');
  const out = [];
  const push = (t) => {
    const v = (t || '').trim();
    if (v && !out.includes(v)) out.push(v);
  };

  // 이미 중국어로 넣은 경우
  if (/[\u4e00-\u9fff]/.test(q)) {
    push(q); push(q + '推荐'); push(q + '测评'); push(q + '开箱');
    ['好物推荐', '网红同款'].forEach(push);
    return out.slice(0, 8);
  }

  const dictTerms = [];
  for (const entry of KEYWORD_DICT) {
    if (entry.keys.some(k => compact.includes(k))) {
      entry.terms.forEach(t => { if (!dictTerms.includes(t)) dictTerms.push(t); });
      if (dictTerms.length >= 7) break;
    }
  }

  let translated = '';
  for (const [k, v] of Object.entries(TOKENS)) {
    if (compact.includes(k) && !translated.includes(v)) translated += v;
  }

  if (dictTerms.length) {
    dictTerms.forEach(push);
    if (translated) { push(translated); push(translated + '推荐'); }
  } else if (translated) {
    push(translated); push(translated + '推荐'); push(translated + '好物');
  } else {
    push(q); push(q + ' 推荐'); push(q + ' 好物');
  }

  ['好物推荐', '网红同款', '平价好物'].forEach(push);
  return out.slice(0, 8);
}

function renderKeywords() {
  const card = $('#kwResultCard');
  const list = $('#kwList');
  if (!state.keywords.length) { card.hidden = true; list.innerHTML = ''; return; }
  card.hidden = false;
  $('#kwSource').textContent = state.kwSource;
  list.innerHTML = state.keywords.map((t, i) => `
    <div class="kw-item">
      <div class="kw-term" data-copy="${esc(t)}" title="눌러서 복사">
        <b>${esc(t)}</b><span>복사</span>
      </div>
      <div class="kw-actions">
        <button class="btn small" data-copy="${esc(t)}">📋 복사</button>
        <a class="btn small" data-xhs-open="${esc(t)}" href="${esc(xhsOpenUrl(t))}" target="_blank" rel="noopener">小红书</a>
        <a class="btn small" href="https://www.douyin.com/search/${encodeURIComponent(t)}" target="_blank" rel="noopener">抖音</a>
      </div>
    </div>`).join('');
}

function runBuiltinKeywords() {
  const q = $('#productInput').value.trim();
  if (!q) { toast('상품명을 먼저 넣어 주세요.'); $('#productInput').focus(); return; }
  setProduct(q);
}

/* ---- Gemini (선택) ---- */
function geminiKey() {
  try { return (localStorage.getItem(LS_GEMINI) || '').trim(); } catch (e) { return ''; }
}

async function geminiJSON(prompt) {
  const key = geminiKey();
  if (!key) throw new Error('NO_KEY');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.9, responseMimeType: 'application/json' },
    }),
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 200); } catch (e) { /* ignore */ }
    throw new Error(`Gemini ${res.status}${detail ? ' · ' + detail : ''}`);
  }
  const data = await res.json();
  const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  const text = parts.map(p => p.text || '').join('').trim();
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = cleaned.search(/[[{]/);
  if (start < 0) throw new Error('AI 응답을 읽지 못했어요.');
  return JSON.parse(cleaned.slice(start));
}

async function aiKeywords() {
  const q = ($('#productInput').value || state.product || '').trim();
  if (!q) { toast('상품명을 먼저 넣어 주세요.'); $('#productInput').focus(); return; }
  if (!geminiKey()) { openSettings(); toast('설정에서 Gemini API 키를 넣으면 AI 검색어를 쓸 수 있어요.'); return; }

  const btn = $('#aiKwBtn');
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = '✨ 뽑는 중…';
  try {
    const arr = await geminiJSON(
      `너는 한국 쇼핑 쇼츠 제작자를 돕는다. 상품명 "${q}" 을(를) 샤오홍슈(小红书)와 도우인(抖音)에서 실제로 검색할 법한 중국어 검색어 6개로 바꿔라. ` +
      `짧고 실제 검색되는 표현으로, 한국어나 영어를 섞지 말고 중국어 간체자만 써라. ` +
      `응답은 {"keywords":["...","..."]} 형태의 JSON 객체 하나만.`
    );
    const list = Array.isArray(arr) ? arr : (arr.keywords || []);
    const cleaned = list.map(s => String(s).replace(/["'\[\]]/g, '').trim()).filter(Boolean).slice(0, 6);
    if (!cleaned.length) throw new Error('AI가 검색어를 주지 않았어요.');

    const merged = [];
    const push = t => { if (t && !merged.includes(t)) merged.push(t); };
    cleaned.forEach(push);
    state.keywords.forEach(push);
    state.keywords = merged.slice(0, 10);
    state.kwSource = 'Gemini + 내장 사전';
    renderKeywords();
    renderXhsChips();
    updateTicks();
    saveSettings();
    toast('AI 검색어를 더했어요.');
  } catch (e) {
    console.error(e);
    toast(e.message === 'NO_KEY' ? 'Gemini 키를 먼저 저장해 주세요.' : 'AI 호출에 실패했어요: ' + e.message);
  } finally {
    btn.disabled = false; btn.textContent = old;
  }
}

/* ==========================================================
   2. 영상 넣기
   ========================================================== */
function videoById(id) {
  return state.videos.find(v => v.id === id) || null;
}

function loadVideoMeta(vEl) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const onMeta = () => {
      if (isFinite(vEl.duration) && vEl.duration > 0) return finish();
      try { vEl.currentTime = 1e6; } catch (e) { return finish(); }
      const once = () => {
        vEl.removeEventListener('timeupdate', once);
        try { vEl.currentTime = 0; } catch (e) { /* ignore */ }
        finish();
      };
      vEl.addEventListener('timeupdate', once);
      setTimeout(finish, 3000);
    };
    vEl.addEventListener('loadedmetadata', onMeta, { once: true });
    vEl.addEventListener('error', finish, { once: true });
    setTimeout(finish, 8000);
    if (vEl.readyState >= 1) onMeta();
  });
}

function seekToTime(v, t) {
  return new Promise((resolve) => {
    if (!isFinite(v.duration) || v.duration <= 0) return resolve();
    const target = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.06));
    if (Math.abs(v.currentTime - target) < 0.02 && v.readyState >= 2) return resolve();
    let tm = 0;
    const done = () => {
      v.removeEventListener('seeked', done);
      clearTimeout(tm);
      resolve();
    };
    v.addEventListener('seeked', done);
    tm = setTimeout(done, 2500);
    try { v.currentTime = target; } catch (e) { done(); }
  });
}

async function makeThumb(vEl, mirror, zoom) {
  const dur = isFinite(vEl.duration) && vEl.duration > 0 ? vEl.duration : 0;
  const at = dur ? Math.min(Math.max(0.1, dur * 0.15), Math.max(0.1, dur - 0.15)) : 0;
  await seekToTime(vEl, at);
  const c = document.createElement('canvas');
  c.width = 180; c.height = 320;
  const cx = c.getContext('2d');
  cx.fillStyle = '#131a26';
  cx.fillRect(0, 0, 180, 320);
  if (vEl.videoWidth && vEl.videoHeight) {
    const s = Math.max(180 / vEl.videoWidth, 320 / vEl.videoHeight);
    const w = vEl.videoWidth * s, h = vEl.videoHeight * s;
    const z = clamp(Number(zoom) || ZOOM_DEFAULT, ZOOM_MIN, ZOOM_MAX);
    cx.save();
    cx.translate(90, 160);
    cx.scale(mirror ? -z : z, z);
    try { cx.drawImage(vEl, -w / 2, -h / 2, w, h); } catch (e) { /* ignore */ }
    cx.restore();
  }
  try { return c.toDataURL('image/jpeg', 0.72); } catch (e) { return ''; }
}

async function addVideoFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  let added = 0;
  for (const file of files) {
    const isVideo = (file.type || '').startsWith('video/') || /\.(mp4|mov|m4v|webm|ogv|avi|mkv)$/i.test(file.name);
    if (!isVideo) { toast('영상 파일이 아니에요: ' + file.name); continue; }

    const id = nextId('v');
    const url = URL.createObjectURL(file);
    const vEl = document.createElement('video');
    vEl.src = url;
    vEl.playsInline = true;
    vEl.setAttribute('playsinline', '');
    vEl.setAttribute('webkit-playsinline', '');
    vEl.preload = 'auto';
    vEl.muted = true;
    vEl.controls = false;
    vEl.disablePictureInPicture = true;
    $('#videoStage').appendChild(vEl);

    const v = { id, file, url, name: file.name, duration: 0, thumb: '', el: vEl, node: null, gain: null, mirror: false, zoom: ZOOM_DEFAULT };
    state.videos.push(v);
    added++;
    renderVideoList();

    await loadVideoMeta(vEl);
    v.duration = isFinite(vEl.duration) && vEl.duration > 0 ? vEl.duration : 0;
    v.thumb = await makeThumb(vEl, v.mirror, v.zoom);
    renderVideoList();
  }

  // 새 영상은 컷에 자동 배분(아직 영상이 없던 컷만)
  state.cuts.forEach((c, i) => {
    if (!c.videoId || !videoById(c.videoId)) {
      c.videoId = state.videos[i % state.videos.length].id;
    }
  });
  renderCuts();
  renderTimeline();
  updateTicks();
  saveSettings();
  if (added) toast(`영상 ${added}개를 넣었어요.`);
}

function renderVideoList() {
  const list = $('#videoList');
  $('#videoCount').textContent = state.videos.length + '개';
  $('#videoEmpty').hidden = state.videos.length > 0;
  const batch = $('#fxBatch');
  if (batch) batch.hidden = state.videos.length === 0;
  const am = $('#allMirrorBtn');
  if (am) am.classList.toggle('on', state.videos.length > 0 && state.videos.every(v => v.mirror));
  list.innerHTML = state.videos.map((v, i) => {
    const z = Math.round((Number(v.zoom) || ZOOM_DEFAULT) * 100);
    const tag = [v.mirror ? '↔️' : '', z !== 100 ? z + '%' : ''].filter(Boolean).join(' ');
    return `
    <div class="video-card${tag ? ' has-fx' : ''}" data-id="${v.id}">
      <div class="video-thumb">
        ${v.thumb ? `<img src="${v.thumb}" alt="">` : '<span style="color:#8b95a5;font-size:12px">불러오는 중…</span>'}
        <span class="no">${i + 1}</span>
        <span class="dur">${v.duration ? fmt1(v.duration) + '초' : '—'}</span>
        ${tag ? `<span class="fx-tag">${esc(tag)}</span>` : ''}
      </div>
      <div class="video-meta">
        <div class="video-name" title="${esc(v.name)}">${esc(v.name)}</div>
        <div class="video-acts">
          <button data-act="left" ${i === 0 ? 'disabled' : ''} aria-label="앞으로">‹</button>
          <button data-act="right" ${i === state.videos.length - 1 ? 'disabled' : ''} aria-label="뒤로">›</button>
          <button data-act="del" class="del" aria-label="삭제">🗑</button>
        </div>
        <div class="video-fx">
          <button class="fx-mirror${v.mirror ? ' on' : ''}" data-act="mirror" aria-pressed="${v.mirror ? 'true' : 'false'}">↔️ 좌우반전</button>
          <label class="fx-zoom">
            <span class="fx-zoom-lab">🔍 확대</span>
            <input type="range" data-act="zoom" min="${ZOOM_MIN * 100}" max="${ZOOM_MAX * 100}" step="${ZOOM_STEP * 100}" value="${z}" aria-label="${i + 1}번 영상 확대 배율">
            <b>${z}%</b>
          </label>
        </div>
      </div>
    </div>`;
  }).join('');
}

/* ---- 좌우반전 · 확대 ---- */
function readZoom(v) {
  return clamp(Number(v && v.zoom) || ZOOM_DEFAULT, ZOOM_MIN, ZOOM_MAX);
}

function fxTagText(v) {
  const z = Math.round(readZoom(v) * 100);
  return [v.mirror ? '↔️' : '', z !== 100 ? z + '%' : ''].filter(Boolean).join(' ');
}

/* 목록을 다시 그리지 않고 그 카드만 고쳐 쓴다 (슬라이더 조작 중 포커스·드래그 유지) */
function updateVideoCard(v) {
  if (!v) return;
  const card = document.querySelector(`#videoList [data-id="${v.id}"]`);
  if (!card) { renderVideoList(); return; }
  const thumbBox = card.querySelector('.video-thumb');
  const img = card.querySelector('.video-thumb img');
  if (img && v.thumb && img.getAttribute('src') !== v.thumb) img.src = v.thumb;

  const tag = fxTagText(v);
  let tagEl = card.querySelector('.fx-tag');
  if (tag) {
    if (!tagEl && thumbBox) {
      tagEl = document.createElement('span');
      tagEl.className = 'fx-tag';
      thumbBox.appendChild(tagEl);
    }
    if (tagEl) tagEl.textContent = tag;
    card.classList.add('has-fx');
  } else {
    if (tagEl) tagEl.remove();
    card.classList.remove('has-fx');
  }

  const mb = card.querySelector('[data-act="mirror"]');
  if (mb) {
    mb.classList.toggle('on', !!v.mirror);
    mb.setAttribute('aria-pressed', v.mirror ? 'true' : 'false');
  }
  const z = Math.round(readZoom(v) * 100);
  const range = card.querySelector('[data-act="zoom"]');
  if (range && document.activeElement !== range) range.value = String(z);
  const b = card.querySelector('.fx-zoom b');
  if (b) b.textContent = z + '%';

  const am = $('#allMirrorBtn');
  if (am) am.classList.toggle('on', state.videos.length > 0 && state.videos.every(x => x.mirror));
}

async function refreshThumb(v) {
  if (v && !player.playing && !player.exporting && v.el.readyState >= 2 && v.el.videoWidth) {
    const keep = v.el.currentTime;
    v.thumb = await makeThumb(v.el, v.mirror, v.zoom);
    try { v.el.currentTime = keep; } catch (e) { /* ignore */ }
  }
  updateVideoCard(v);
  renderTimeline();
  syncTransformUI();
  if (state.step !== 6) return;
  if (player.playing || player.exporting) drawFrame(); else seekTo(player.t);
}

async function refreshAllThumbs() {
  const canThumb = !player.playing && !player.exporting;
  for (const v of state.videos) {
    if (!canThumb || v.el.readyState < 2 || !v.el.videoWidth) continue;
    const keep = v.el.currentTime;
    v.thumb = await makeThumb(v.el, v.mirror, v.zoom);
    try { v.el.currentTime = keep; } catch (e) { /* ignore */ }
    updateVideoCard(v);
  }
  renderTimeline();
  syncTransformUI();
  if (state.step !== 6) return;
  if (player.playing || player.exporting) drawFrame(); else seekTo(player.t);
}

function setAllMirror(on) {
  if (!state.videos.length) return;
  state.videos.forEach(v => { v.mirror = !!on; });
  refreshAllThumbs();
  toast(on ? '모든 영상을 좌우반전했어요.' : '모든 영상의 좌우반전을 껐어요.');
}

function setAllZoom(z) {
  if (!state.videos.length) return;
  const target = clamp(z, ZOOM_MIN, ZOOM_MAX);
  state.videos.forEach(v => { v.zoom = target; });
  refreshAllThumbs();
  toast('모든 영상을 ' + Math.round(target * 100) + '%로 맞췄어요.');
}

/* ---- 4단계: 지금 보고 있는 컷의 화면 ---- */
function fxCutIndex() {
  if (!state.cuts.length) return -1;
  return locate(player.t).i;
}

function currentFxVideo() {
  const cut = state.cuts[fxCutIndex()];
  return cut ? videoById(cut.videoId) : null;
}

function syncTransformUI() {
  const idx = fxCutIndex();
  const cut = state.cuts[idx];
  const v = cut ? videoById(cut.videoId) : null;
  const z = v ? Math.round(readZoom(v) * 100) : 100;
  const range = $('#fxZoomRange');
  if (!range) return;
  range.value = String(z);
  range.disabled = !v;
  $('#fxZoomVal').textContent = z + '%';
  const mb = $('#fxMirrorBtn');
  mb.disabled = !v;
  mb.classList.toggle('on', !!(v && v.mirror));
  mb.setAttribute('aria-pressed', v && v.mirror ? 'true' : 'false');
  $('#fxResetBtn').disabled = !v;
  const no = v ? state.videos.findIndex(x => x.id === v.id) + 1 : 0;
  $('#fxCutLabel').textContent = v ? `영상 ${no} · ${idx + 1}번 컷` : (cut ? `${idx + 1}번 컷 · 영상 없음` : '컷 없음');
  const shared = v ? state.cuts.filter(c => c.videoId === v.id).length : 0;
  $('#fxNote').textContent = v
    ? (shared > 1
      ? `같은 영상을 쓰는 컷 ${shared}개가 함께 바뀌어요. 확대하면 가장자리가 잘리니 워터마크·자막이 잘리지 않는지 보며 맞춰 주세요.`
      : '확대하면 가장자리가 잘려요. 워터마크·자막이 잘리지 않는지 보면서 맞춰 주세요.')
    : '이 컷에는 아직 영상이 없어요. 4단계에서 영상을 넣어 주세요.';
}

function moveVideo(id, dir) {
  const i = state.videos.findIndex(v => v.id === id);
  if (i < 0) return;
  const j = i + dir;
  if (j < 0 || j >= state.videos.length) return;
  const [v] = state.videos.splice(i, 1);
  state.videos.splice(j, 0, v);
  renderVideoList();
  renderCuts();
  renderTimeline();
}

function removeVideo(id) {
  const v = videoById(id);
  if (!v) return;
  try { v.el.pause(); } catch (e) { /* ignore */ }
  if (v.el.parentNode) v.el.parentNode.removeChild(v.el);
  URL.revokeObjectURL(v.url);
  state.videos = state.videos.filter(x => x.id !== id);
  state.cuts.forEach(c => { if (c.videoId === id) c.videoId = state.videos.length ? state.videos[0].id : null; });
  renderVideoList();
  renderCuts();
  renderTimeline();
  updateTicks();
}

function assignVideosToCuts() {
  if (!state.videos.length) return toast('영상을 먼저 넣어 주세요.');
  if (!state.cuts.length) return toast('대본을 먼저 넣어 주세요.');
  state.cuts.forEach((c, i) => { c.videoId = state.videos[i % state.videos.length].id; });
  renderCuts();
  renderTimeline();
  toast('컷에 영상을 순서대로 배분했어요.');
}

/* ==========================================================
   3. 대본 · 컷 · 목소리
   ========================================================== */
function defaultDur(text) {
  const n = (text || '').replace(/\s+/g, '').length;
  return +clamp(0.6 + n * 0.17, 1.6, 7).toFixed(2);
}

function splitScript(text, preserve = true) {
  const lines = (text || '').split('\n').map(s => s.trim()).filter(Boolean);
  const old = state.cuts;
  const usedVideos = new Set();
  state.cuts = lines.map((t, i) => {
    const prev = old[i];
    if (preserve && prev && prev.text === t) { if (prev.videoId) usedVideos.add(prev.videoId); return prev; }
    let vid = null;
    if (state.videos.length) {
      const free = state.videos.find(v => !usedVideos.has(v.id));
      vid = (free || state.videos[i % state.videos.length]).id;
      usedVideos.add(vid);
    }
    return { id: nextId('c'), text: t, videoId: vid, start: 0, dur: defaultDur(t) };
  });
  state.cuts.forEach(c => { if (c.videoId) usedVideos.add(c.videoId); });
  renderCuts();
  renderTimeline();
  updateFit();
  updateTicks();
  saveSettings();
  refreshPreview();
}

function onScriptInput() {
  state.script = $('#scriptInput').value;
  splitScript(state.script, true);
  $('#cutCount').textContent = state.cuts.length + '개';
}

function renderCuts() {
  const list = $('#cutList');
  $('#cutCount').textContent = state.cuts.length + '개';
  $('#cutEmpty').hidden = state.cuts.length > 0;

  list.innerHTML = state.cuts.map((c, i) => {
    const v = videoById(c.videoId);
    const thumb = v && v.thumb ? `<img src="${v.thumb}" alt="">` : '<span style="font-size:10px;color:#8b95a5">영상</span>';
    const options = state.videos.map((vv, vi) =>
      `<option value="${vv.id}" ${vv.id === c.videoId ? 'selected' : ''}>영상 ${vi + 1}</option>`).join('');
    return `
      <div class="cut-row" data-cut="${c.id}">
        <div class="cut-no">${i + 1}</div>
        <div class="cut-thumb" data-act="seek" title="이 컷부터 재생">${thumb}</div>
        <div class="cut-text"><input type="text" data-field="text" value="${esc(c.text)}" aria-label="${i + 1}번 컷 대사"></div>
        <select class="cut-num cut-video" data-field="video" aria-label="영상 선택">
          ${state.videos.length ? options : '<option value="">영상 없음</option>'}
        </select>
        <div class="cut-start"><span class="cut-lab">시작(초)</span><input type="number" class="cut-num" data-field="start" min="0" step="0.1" value="${c.start}"></div>
        <div class="cut-dur"><span class="cut-lab">길이(초)</span><input type="number" class="cut-num" data-field="dur" min="0.3" step="0.1" value="${c.dur}"></div>
        <button class="cut-del" data-act="del" aria-label="컷 삭제">✕</button>
      </div>`;
  }).join('');

  updateTotals();
}

function updateTotals() {
  const total = timelineTotal();
  $('#cutTotal').textContent = '합계 ' + fmt1(total) + '초';
  $('#tlCount').textContent = state.cuts.length;
  $('#timeTotal').textContent = fmt1(total);
  const bar = $('#seekBar');
  if (!player.playing && !player.exporting) {
    bar.max = String(Math.max(0.01, total));
    bar.value = String(Math.min(player.t, total));
    $('#timeNow').textContent = fmt1(Math.min(player.t, total));
  }
  updateFit();
}

function timelineTotal() {
  return state.cuts.reduce((s, c) => s + (Number(c.dur) || 0), 0);
}

function locate(t) {
  const cuts = state.cuts;
  if (!cuts.length) return { i: -1, local: 0, start: 0 };
  let acc = 0;
  for (let i = 0; i < cuts.length; i++) {
    const d = Number(cuts[i].dur) || 0;
    if (t < acc + d || i === cuts.length - 1) {
      return { i, local: clamp(t - acc, 0, Math.max(0, d)), start: acc };
    }
    acc += d;
  }
  return { i: cuts.length - 1, local: 0, start: acc };
}

function cutStartAt(index) {
  let acc = 0;
  for (let i = 0; i < index; i++) acc += Number(state.cuts[i].dur) || 0;
  return acc;
}

/* ---- 목소리 ---- */
async function decodeDuration(url) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return 0;
  const buf = await (await fetch(url)).arrayBuffer();
  const tmp = new AC();
  try {
    const decoded = await tmp.decodeAudioData(buf);
    return decoded.duration;
  } finally {
    tmp.close().catch(() => {});
  }
}

async function setAudioFile(file) {
  if (!file) return;
  const okType = (file.type || '').startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i.test(file.name);
  if (!okType) { toast('오디오 파일이 아니에요: ' + file.name); return; }

  const url = URL.createObjectURL(file);
  const a = new Audio();
  a.src = url;
  a.preload = 'auto';

  let dur = 0;
  try { dur = await decodeDuration(url); } catch (e) { dur = 0; }
  if (!dur) {
    dur = await new Promise((resolve) => {
      const done = () => resolve(isFinite(a.duration) ? a.duration : 0);
      a.addEventListener('loadedmetadata', done, { once: true });
      a.addEventListener('error', () => resolve(0), { once: true });
      setTimeout(done, 8000);
    });
  }

  if (state.audio && state.audio.url) URL.revokeObjectURL(state.audio.url);
  state.audio = { file, url, duration: dur, el: a, node: null, gain: null };
  state.audioMode = 'narration';
  $('#audioMode').value = 'narration';
  renderAudio();
  saveSettings();
  toast('목소리 파일을 넣었어요.');
}

function renderAudio() {
  const info = $('#audioInfo');
  const badge = $('#audioStateBadge');
  const a = state.audio;
  if (!a) {
    info.hidden = true;
    $('#removeAudioBtn').hidden = true;
    badge.textContent = state.audioMode === 'original' ? '영상 원본음' : '무음';
    updateFit();
    return;
  }
  info.hidden = false;
  $('#removeAudioBtn').hidden = false;
  $('#audioName').textContent = '🎙️ ' + a.file.name;
  const real = a.duration ? fmt1(a.duration) + '초' : '길이 확인 중';
  const atSpeed = a.duration ? fmt1(a.duration / state.speed) + '초' : '—';
  $('#audioMeta').textContent = `${real} · ${state.speed.toFixed(2)}x로 틀면 ${atSpeed}`;
  badge.textContent = state.audioMode === 'narration' ? '내 목소리' : (state.audioMode === 'original' ? '원본음 사용' : '무음');
  updateFit();
}

function removeAudio() {
  if (!state.audio) return;
  try { state.audio.el.pause(); } catch (e) { /* ignore */ }
  URL.revokeObjectURL(state.audio.url);
  state.audio = null;
  renderAudio();
  saveSettings();
}

function updateFit() {
  const line = $('#fitLine');
  const btn = $('#fitBtn');
  const total = timelineTotal();
  if (!state.audio || !state.audio.duration) {
    line.classList.remove('bad');
    line.textContent = '목소리 파일을 넣으면 길이에 맞춰 컷 길이를 자동으로 나눠 드려요.';
    btn.disabled = true;
    return;
  }
  const target = state.audio.duration / state.speed;
  const diff = total - target;
  btn.disabled = !state.cuts.length;
  if (Math.abs(diff) < 0.35) {
    line.classList.remove('bad');
    line.textContent = `목소리 ${fmt1(target)}초 · 컷 합계 ${fmt1(total)}초 — 딱 맞아요.`;
  } else {
    line.classList.add('bad');
    line.textContent = `목소리 ${fmt1(target)}초 · 컷 합계 ${fmt1(total)}초 — ${diff > 0 ? fmt1(diff) + '초 길어요' : fmt1(-diff) + '초 짧아요'}. 맞춰 드릴까요?`;
  }
}

function distributeToAudio() {
  if (!state.audio || !state.audio.duration || !state.cuts.length) return;
  const target = state.audio.duration / state.speed;
  const weights = state.cuts.map(c => Math.max(2, (c.text || '').replace(/\s+/g, '').length));
  const sum = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  state.cuts.forEach((c, i) => {
    let d = i === state.cuts.length - 1 ? target - acc : Math.round(target * weights[i] / sum * 100) / 100;
    d = Math.max(0.3, +d.toFixed(2));
    c.dur = d;
    acc += d;
  });
  renderCuts();
  renderTimeline();
  toast('목소리 길이에 맞춰 ' + state.cuts.length + '개 컷을 나눴어요.');
  saveSettings();
}

/* ---- AI 대본 다듬기 (선택) ---- */
async function aiScript() {
  const text = $('#scriptInput').value.trim();
  if (!text) { toast('대본을 먼저 적어 주세요.'); return; }
  if (!geminiKey()) { openSettings(); toast('설정에서 Gemini API 키를 넣으면 AI 대본을 쓸 수 있어요.'); return; }

  const btn = $('#aiScriptBtn');
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = '✨ 다듬는 중…';
  try {
    const arr = await geminiJSON(
      `아래는 한국어 쇼핑 쇼츠(9:16, 15초 안팎) 대본이다. 의미는 유지하되 숏폼에 맞게 더 짧고 리듬 있게 다듬어라. ` +
      `한 줄이 한 컷이며, 각 줄은 25자 이내, 총 6~9줄로 만들어라. 자막으로 읽기 좋게 구어체를 유지하라. ` +
      `응답은 {"lines":["...","..."]} 형태의 JSON만.\n\n[대본]\n${text}`
    );
    const lines = (Array.isArray(arr) ? arr : arr.lines || []).map(s => String(s).trim()).filter(Boolean);
    if (!lines.length) throw new Error('AI가 대본을 주지 않았어요.');
    $('#scriptInput').value = lines.join('\n');
    state.script = $('#scriptInput').value;
    splitScript(state.script, false);
    toast('AI가 대본을 다듬었어요. 마음에 안 들면 다시 눌러 보세요.');
  } catch (e) {
    console.error(e);
    toast(e.message === 'NO_KEY' ? 'Gemini 키를 먼저 저장해 주세요.' : 'AI 호출에 실패했어요: ' + e.message);
  } finally {
    btn.disabled = false; btn.textContent = old;
  }
}

/* ==========================================================
   4. 미리보기 · 재생 엔진
   ========================================================== */
const player = { playing: false, exporting: false, t: 0, t0: 0, wall0: 0, raf: 0, idx: -1 };

function drawCover(video, mirror, zoom) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return false;
  const s = Math.max(W / vw, H / vh);
  const w = vw * s, h = vh * s;
  const z = clamp(Number(zoom) || ZOOM_DEFAULT, ZOOM_MIN, ZOOM_MAX);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(mirror ? -z : z, z);
  try {
    ctx.drawImage(video, -w / 2, -h / 2, w, h);
    ctx.restore();
    return true;
  } catch (e) {
    ctx.restore();
    return false;
  }
}

function wrapText(text, maxWidth, maxLines) {
  const lines = [];
  let line = '';
  for (const ch of Array.from(text)) {
    if (ch === '\n') { lines.push(line); line = ''; continue; }
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = ch; }
    else line = test;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].slice(0, -1) + '…';
    return kept;
  }
  return lines;
}

function drawSubtitle(text) {
  const size = state.subSize;
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return;
  ctx.save();
  ctx.font = `800 ${size}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = W * 0.86;
  const lines = wrapText(clean, maxW, 3);
  const lineH = size * 1.34;
  const blockH = lines.length * lineH;
  const top = state.subPos === 'center' ? H * 0.5 - blockH / 2 : H * 0.87 - blockH;

  lines.forEach((ln, i) => {
    const y = top + lineH * i + lineH / 2;
    if (state.subStyle === 'highlight') {
      const tw = Math.min(maxW, ctx.measureText(ln).width);
      const bw = tw + size * 0.55;
      const bh = size * 1.28;
      roundRect(ctx, W / 2 - bw / 2, y - bh / 2, bw, bh, size * 0.2);
      ctx.fillStyle = '#ffd60a';
      ctx.fill();
      ctx.fillStyle = '#101418';
      ctx.fillText(ln, W / 2, y + size * 0.04);
    } else {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = Math.max(7, size * 0.19);
      ctx.strokeStyle = 'rgba(0,0,0,.9)';
      ctx.strokeText(ln, W / 2, y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(ln, W / 2, y);
    }
  });
  ctx.restore();
}

function drawBanner() {
  const text = (state.bannerText || '').trim();
  if (!state.banner || !text) return;
  const size = 23;
  ctx.save();
  ctx.font = `600 ${size}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = Math.min(W * 0.88, ctx.measureText(text).width);
  const bw = tw + 40;
  const bh = size + 22;
  const x = (W - bw) / 2, y = 52;
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  roundRect(ctx, x, y, bw, bh, bh / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.96)';
  ctx.fillText(text, W / 2, y + bh / 2 + 1);
  ctx.restore();
}

function drawPlaceholder(cut, index) {
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#13203a');
  g.addColorStop(1, '#1d2b4d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  ctx.font = `800 180px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🎬', W / 2, H / 2 - 120);
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ctx.font = `700 30px ${FONT_STACK}`;
  ctx.fillText(index >= 0 ? `${index + 1}번 컷 · 영상을 넣어 주세요` : '영상을 넣어 주세요', W / 2, H / 2 + 60);
  ctx.restore();
}

function drawSafeGuide() {
  if (!state.safeGuide || player.exporting) return;
  const ix = W * 0.06, top = H * 0.09, bottom = H * 0.18;
  ctx.save();
  ctx.setLineDash([18, 14]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(96,165,250,.9)';
  ctx.strokeRect(ix, top, W - ix * 2, H - top - bottom);
  ctx.restore();
}

function drawFrame() {
  ctx.fillStyle = '#0b0d12';
  ctx.fillRect(0, 0, W, H);

  const { i } = locate(player.t);
  const cut = state.cuts[i];
  let drew = false;
  if (cut) {
    const v = videoById(cut.videoId);
    if (v && v.el.readyState >= 2 && v.el.videoWidth) drew = drawCover(v.el, v.mirror, v.zoom);
  }
  if (!drew) drawPlaceholder(cut, i);
  drawBanner();
  if (cut) drawSubtitle(cut.text);
  drawSafeGuide();
  if (!state.cuts.length) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = `700 28px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('대본을 넣으면 여기에 미리보기가 나와요', W / 2, H * 0.5 + 200);
    ctx.restore();
  }
}

/* ---- 오디오 그래프 (내보내기용) ---- */
let ac = null, mixGain = null, destNode = null;

function ensureGraph() {
  if (ac) return ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ac = new AC();
  mixGain = ac.createGain();
  mixGain.gain.value = 1;
  destNode = ac.createMediaStreamDestination();
  mixGain.connect(ac.destination);
  mixGain.connect(destNode);
  return ac;
}

function wireElement(el) {
  if (!ac) return null;
  try {
    const src = ac.createMediaElementSource(el);
    const g = ac.createGain();
    g.gain.value = 1;
    src.connect(g);
    g.connect(mixGain);
    return { src, gain: g };
  } catch (e) {
    console.warn('audio wire 실패', e);
    return null;
  }
}

function wireVideoAudio(v) {
  if (v.node) return v.node;
  const w = wireElement(v.el);
  if (w) { v.node = w.src; v.gain = w.gain; }
  return v.node;
}

function wireNarration() {
  if (!state.audio) return null;
  if (state.audio.node) return state.audio.node;
  const w = wireElement(state.audio.el);
  if (w) { state.audio.node = w.src; state.audio.gain = w.gain; }
  return state.audio.node;
}

function pauseAll() {
  state.videos.forEach(v => { try { v.el.pause(); } catch (e) { /* ignore */ } });
  if (state.audio && state.audio.el) { try { state.audio.el.pause(); } catch (e) { /* ignore */ } }
}

/* ---- 재생 ---- */
function audioLength() {
  return state.audio && state.audio.duration ? state.audio.duration : 0;
}

function startNarration(t) {
  const a = state.audio && state.audio.el;
  if (!a) return;
  if (state.audioMode !== 'narration') { try { a.pause(); } catch (e) { /* ignore */ } return; }
  try {
    a.playbackRate = state.speed;
    a.muted = false;
    a.volume = 1;
    const offset = Math.min(t * state.speed, Math.max(0, (state.audio.duration || a.duration || 0) - 0.08));
    if (a.readyState >= 1 && Math.abs(a.currentTime - offset) > 0.15) a.currentTime = offset;
    const p = a.play();
    if (p && p.catch) p.catch(() => toast('브라우저가 목소리 재생을 막았어요. 한 번 더 눌러 주세요.'));
  } catch (e) { /* ignore */ }
}

function activateCut(t) {
  const { i, local } = locate(t);
  const cut = state.cuts[i];
  if (!cut) return;
  const activeVid = cut.videoId;

  state.videos.forEach(v => {
    if (v.id !== activeVid) {
      try { v.el.pause(); } catch (e) { /* ignore */ }
      v.el.muted = true;
    }
  });

  const v = videoById(activeVid);
  if (!v) return;
  const target = (Number(cut.start) || 0) + local;
  const dur = isFinite(v.el.duration) ? v.el.duration : 0;
  const seek = dur ? Math.min(target, Math.max(0, dur - 0.05)) : target;
  try {
    if (Math.abs(v.el.currentTime - seek) > 0.12) v.el.currentTime = seek;
  } catch (e) { /* ignore */ }

  v.el.muted = state.audioMode !== 'original';
  if (player.exporting && state.audioMode === 'original') wireVideoAudio(v);
  const p = v.el.play();
  if (p && p.catch) p.catch(() => { /* iOS 자동재생 제한 — 프레임은 유지 */ });
}

function syncVideos(t) {
  const { i, local } = locate(t);
  if (i !== player.idx) {
    player.idx = i;
    activateCut(t);
    markTimelineActive(i);
    return;
  }
  const cut = state.cuts[i];
  if (!cut) return;
  const v = videoById(cut.videoId);
  if (!v) return;
  const target = (Number(cut.start) || 0) + local;
  const dur = isFinite(v.el.duration) ? v.el.duration : 0;
  if (!dur || target > dur - 0.08) return; // 짧은 영상: 마지막 프레임 유지
  if (Math.abs(v.el.currentTime - target) > 0.3) {
    try { v.el.currentTime = target; } catch (e) { /* ignore */ }
  }
  if (v.el.paused) {
    const p = v.el.play();
    if (p && p.catch) p.catch(() => {});
  }
}

function updatePlayUI() {
  const total = timelineTotal();
  const t = Math.min(player.t, total);
  $('#seekBar').max = String(Math.max(0.01, total));
  $('#seekBar').value = String(t);
  $('#timeNow').textContent = fmt1(t);
  $('#timeTotal').textContent = fmt1(total);
  if (player.exporting) {
    const pct = total ? clamp(t / total, 0, 1) * 100 : 0;
    $('#progressFill').style.width = pct.toFixed(1) + '%';
    $('#progressText').textContent = `${Math.round(pct)}% · ${fmt1(t)} / ${fmt1(total)}초`;
  }
}

function updatePlayButton() {
  const playing = player.playing;
  $('#playBtn').textContent = playing ? '⏸ 일시정지' : '▶︎ 소리와 함께 틀기';
  $('#playBig').textContent = playing ? '⏸' : '▶';
  $('#playBig').classList.toggle('playing', playing);
}

function loop() {
  if (!player.playing) return;
  const t = player.t0 + (performance.now() - player.wall0) / 1000;
  player.t = t;
  const total = timelineTotal();

  if (t >= total) {
    player.t = total;
    drawFrame();
    updatePlayUI();
    finishPlayback();
    return;
  }
  syncVideos(t);
  drawFrame();
  updatePlayUI();
  player.raf = requestAnimationFrame(loop);
}

async function startPlayback({ fromStart = false, exporting = false } = {}) {
  if (player.playing) return false;
  if (!state.cuts.length) { toast('대본을 먼저 넣어 주세요.'); return false; }
  if (!state.videos.length) { toast('영상을 먼저 넣어 주세요.'); return false; }

  const total = timelineTotal();
  if (total < 0.3) { toast('컷 길이 합계가 너무 짧아요.'); return false; }

  let t = fromStart ? 0 : player.t;
  if (t >= total - 0.02) t = 0;

  if (exporting) {
    ensureGraph();
    if (ac) {
      try { await ac.resume(); } catch (e) { /* ignore */ }
      if (state.audioMode === 'narration' && state.audio) wireNarration();
      if (state.audioMode === 'original') state.videos.forEach(v => wireVideoAudio(v));
    }
  }

  pauseAll();
  player.idx = -1;
  player.t = t;
  player.t0 = t;
  player.playing = true;
  player.exporting = exporting;

  // 첫 프레임 준비
  player.idx = locate(t).i;
  activateCut(t);
  drawFrame();
  updatePlayButton();
  markTimelineActive(player.idx);

  if (exporting) startRecorder();

  player.wall0 = performance.now();
  startNarration(t);

  if (player.raf) cancelAnimationFrame(player.raf);
  player.raf = requestAnimationFrame(loop);
  return true;
}

function finishPlayback() {
  player.playing = false;
  if (player.raf) cancelAnimationFrame(player.raf);
  player.raf = 0;
  pauseAll();
  updatePlayButton();

  if (player.exporting) {
    const rec = recorder;
    if (rec && rec.state !== 'inactive') {
      setTimeout(() => { try { rec.stop(); } catch (e) { /* ignore */ } }, 220);
    }
  }
}

function stopPlayback() {
  if (!player.playing) {
    pauseAll();
    return;
  }
  player.playing = false;
  if (player.raf) cancelAnimationFrame(player.raf);
  player.raf = 0;
  pauseAll();
  updatePlayButton();
  drawFrame();
}

async function seekTo(t) {
  if (player.exporting) return;
  if (player.playing) stopPlayback();
  const total = timelineTotal();
  player.t = clamp(t, 0, total);
  const { i, local } = locate(player.t);
  player.idx = i;
  const cut = state.cuts[i];
  if (cut) {
    const v = videoById(cut.videoId);
    state.videos.forEach(o => { try { o.el.pause(); } catch (e) { /* ignore */ } if (o !== v) o.el.muted = true; });
    if (v) {
      v.el.muted = true;
      await seekToTime(v.el, (Number(cut.start) || 0) + local);
    }
  }
  drawFrame();
  updatePlayUI();
  markTimelineActive(i);
}

function markTimelineActive(index) {
  const segs = $$('#timeline .tl-seg');
  segs.forEach((s, i) => s.classList.toggle('active', i === index));
  syncTransformUI();
}

/* ---- 타임라인 ---- */
function renderTimeline() {
  const tl = $('#timeline');
  if (!state.cuts.length) {
    tl.innerHTML = '<div class="tl-seg" style="flex-grow:1;cursor:default"></div>';
    $('#tlNote').textContent = '대본을 넣으면 컷이 여기에 표시돼요';
    updateTotals();
    return;
  }
  tl.innerHTML = state.cuts.map((c, i) => {
    const v = videoById(c.videoId);
    const img = v && v.thumb ? `<img src="${v.thumb}" alt="">` : '';
    const d = Number(c.dur) || 0;
    return `<div class="tl-seg" data-i="${i}" style="flex-grow:${Math.max(0.15, d)}" title="${esc(c.text)}">${img}<span class="txt">${i + 1}</span></div>`;
  }).join('');
  $('#tlNote').textContent = '컷을 누르면 그 장면으로 이동해요';
  updateTotals();
  syncTransformUI();
}

/* ==========================================================
   내보내기 — MediaRecorder
   ========================================================== */
let recorder = null, recChunks = [], recMime = '', recBlobUrl = '', recBlobName = '';
let recQueue = [], recAttempt = 0, recFormat = 'auto';
const LS_BAD = 'sss:badFormat';

function containerKey(m) { return m.indexOf('mp4') >= 0 ? 'mp4' : 'webm'; }
function badFormats() {
  try { const v = JSON.parse(localStorage.getItem(LS_BAD) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function markBadFormat(key) {
  const b = badFormats();
  if (!b.includes(key)) { b.push(key); try { localStorage.setItem(LS_BAD, JSON.stringify(b)); } catch (e) { /* ignore */ } }
}
function clearBadFormat(key) {
  const b = badFormats().filter(x => x !== key);
  try { localStorage.setItem(LS_BAD, JSON.stringify(b)); } catch (e) { /* ignore */ }
}

function mimeList() {
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return [];
  const all = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.4d002a,mp4a.40.2',
    'video/mp4;codecs=h264,aac',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return all.filter(c => { try { return MediaRecorder.isTypeSupported(c); } catch (e) { return false; } });
}

function buildQueue() {
  const all = mimeList();
  const mp4 = all.filter(m => m.indexOf('mp4') >= 0);
  const webm = all.filter(m => m.indexOf('webm') >= 0);
  let q;
  if (recFormat === 'webm') q = webm.concat(mp4);
  else if (recFormat === 'mp4') q = mp4.concat(webm);
  else q = mp4.concat(webm);
  // 코덱이 붙은 첫 후보만 시도하고, 같은 컨테이너의 나머지는 건너뛴다
  const seen = new Set();
  const out = [];
  for (const m of q) {
    const key = containerKey(m);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  // 이 브라우저에서 빈 파일이 나왔던 형식은 뒤로 보낸다
  const bad = badFormats();
  out.sort((a, b) => (bad.includes(containerKey(a)) ? 1 : 0) - (bad.includes(containerKey(b)) ? 1 : 0));
  return out;
}

function pickMime() {
  const q = buildQueue();
  return q.length ? q[0] : '';
}

function updateCodecBadge() {
  const badge = $('#codecBadge');
  const q = buildQueue();
  const canvasOk = !!canvas.captureStream;
  if (!window.MediaRecorder || !q.length || !canvasOk) {
    badge.className = 'badge warn';
    badge.innerHTML = '<i></i>녹화 미지원 브라우저';
    $('#exportHint').textContent = 'Chrome · Edge 또는 iPhone Safari';
    $('#exportBtn').disabled = true;
    return '';
  }
  const mime = q[0];
  const ext = mime.indexOf('mp4') >= 0 ? 'MP4' : 'WEBM';
  badge.className = 'badge ok';
  badge.innerHTML = `<i></i>녹화 ${ext}`;
  $('#exportHint').textContent = `저장 형식 ${ext}`;
  const engine = $('#engineBadge');
  engine.className = 'badge ok';
  engine.innerHTML = '<i></i>합치기 엔진 준비됨';
  return mime;
}

function startRecorder() {
  const stream = canvas.captureStream(30);
  if (ac && destNode && state.audioMode !== 'none') {
    destNode.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
  }
  recMime = recQueue[recAttempt] || '';
  recChunks = [];
  const opts = { videoBitsPerSecond: 5_500_000 };
  if (recMime) opts.mimeType = recMime;
  try {
    recorder = new MediaRecorder(stream, opts);
  } catch (e) {
    try { recorder = new MediaRecorder(stream); recMime = recorder.mimeType || ''; }
    catch (e2) {
      player.exporting = false;
      setExportBusy(false);
      toast('이 브라우저에서는 녹화를 시작할 수 없어요.');
      return;
    }
  }
  recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size) recChunks.push(ev.data); };
  recorder.onstop = onRecorderStop;
  recorder.onerror = (ev) => {
    console.error('recorder error', ev);
    player.exporting = false;
    setExportBusy(false);
    toast('녹화 중 문제가 생겼어요. 다시 시도해 주세요.');
  };
  recorder.start(1000);
}

function triggerDownload(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1200);
}

function onRecorderStop() {
  const mime = recMime || (recorder && recorder.mimeType) || 'video/webm';
  const blob = new Blob(recChunks, { type: mime });
  recChunks = [];
  player.exporting = false;
  player.playing = false;

  if (!blob.size) {
    // 이 형식으로 녹화가 안 되는 브라우저(예: 일부 Chrome의 MP4) → 다른 형식으로 한 번 더
    markBadFormat(containerKey(mime));
    if (recAttempt + 1 < recQueue.length) {
      const was = mime.indexOf('mp4') >= 0 ? 'MP4' : 'WEBM';
      recAttempt++;
      const next = recQueue[recAttempt].indexOf('mp4') >= 0 ? 'MP4' : 'WEBM';
      toast(`${was} 저장이 이 브라우저에서 안 돼서 ${next}로 다시 만들게요.`);
      setExportBusy(true);
      startPlayback({ fromStart: true, exporting: true }).then(ok => {
        if (!ok) { player.exporting = false; setExportBusy(false); }
      }).catch(() => { player.exporting = false; setExportBusy(false); });
      return;
    }
    setExportBusy(false);
    toast('녹화된 내용이 없어요. 다른 브라우저(Chrome·Edge·Safari)에서 다시 시도해 주세요.');
    return;
  }

  setExportBusy(false);
  clearBadFormat(containerKey(mime));
  const ext = mime.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
  recBlobName = `쇼핑쇼츠_${stamp()}.${ext}`;
  if (recBlobUrl) URL.revokeObjectURL(recBlobUrl);
  recBlobUrl = URL.createObjectURL(blob);

  const res = $('#exportResult');
  res.hidden = false;
  const mb = (blob.size / (1024 * 1024)).toFixed(1);
  $('#erMeta').textContent = `${recBlobName} · ${mb}MB · ${fmt1(timelineTotal())}초 · ${ext.toUpperCase()}`;
  const dl = $('#downloadLink');
  dl.href = recBlobUrl;
  dl.download = recBlobName;
  const op = $('#openLink');
  op.href = recBlobUrl;
  $('#erNote').textContent = ext === 'webm'
    ? 'WEBM으로 저장됐어요. 인스타그램·쇼츠·클립은 MP4를 받으니, 아이폰에서는 Safari로 다시 만들면 MP4로 저장됩니다. 필요하면 파일을 MP4로 변환해 올려 주세요.'
    : 'MP4로 저장됐어요. 인스타그램 릴스·유튜브 쇼츠·네이버 클립에 그대로 올릴 수 있어요.';

  state.exported = true;
  updateTicks();
  saveSettings();
  triggerDownload(recBlobUrl, recBlobName);
  toast('완성 영상을 저장했어요. (' + mb + 'MB)');
}

function setExportBusy(busy) {
  const btn = $('#exportBtn');
  btn.disabled = busy;
  btn.textContent = busy ? '🎬 만드는 중…' : '🎬 완성 영상 만들기 & 다운로드';
  $('#progressWrap').hidden = !busy;
  if (!busy) {
    $('#progressFill').style.width = '0%';
  }
  if (busy) {
    $('#exportResult').hidden = true;
    $('#progressText').textContent = '0%';
  }
}

async function beginExport() {
  if (player.exporting || player.playing) return;
  if (!state.cuts.length) { toast('대본을 먼저 넣어 주세요.'); goTo(5); return; }
  if (!state.videos.length) { toast('영상을 먼저 넣어 주세요.'); goTo(4); return; }
  if (!pickMime()) { toast('이 브라우저는 녹화를 지원하지 않아요.'); return; }

  if (state.step !== 6) goTo(6, { keepScroll: true });

  recQueue = buildQueue();
  recAttempt = 0;
  if (!recQueue.length) { toast('이 브라우저는 녹화 형식을 지원하지 않아요.'); return; }

  setExportBusy(true);

  // 화면 잠금 방지
  let wakeLock = null;
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ }

  let started = false;
  try {
    started = await startPlayback({ fromStart: true, exporting: true });
  } catch (e) {
    console.error(e);
    toast('녹화를 시작하지 못했어요: ' + (e.message || e));
  }
  if (!started) {
    player.exporting = false;
    setExportBusy(false);
    if (wakeLock) { try { wakeLock.release(); } catch (e) { /* ignore */ } }
    return;
  }

  // 녹화가 끝나면 lock 해제
  const check = setInterval(() => {
    if (!player.exporting) {
      clearInterval(check);
      if (wakeLock) { try { wakeLock.release(); } catch (e) { /* ignore */ } }
    }
  }, 1000);
}

/* ---- SRT ---- */
function srtTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
  const r = String(ms % 1000).padStart(3, '0');
  return `${h}:${m}:${s},${r}`;
}

function buildSrt() {
  let t = 0;
  const blocks = [];
  state.cuts.forEach((c, i) => {
    const d = Number(c.dur) || 0;
    blocks.push(`${i + 1}\n${srtTime(t)} --> ${srtTime(t + d)}\n${(c.text || '').trim()}\n`);
    t += d;
  });
  return blocks.join('\n');
}

function saveSrt() {
  if (!state.cuts.length) { toast('대본을 먼저 넣어 주세요.'); return; }
  const srt = '\ufeff' + buildSrt();
  const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, `쇼핑쇼츠_자막_${stamp()}.srt`);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast('SRT 자막 파일을 저장했어요.');
}

/* ==========================================================
   설정 모달
   ========================================================== */
function openSettings() {
  $('#geminiKey').value = geminiKey();
  $('#settingsModal').hidden = false;
  setTimeout(() => $('#geminiKey').focus(), 50);
}
function closeSettings() { $('#settingsModal').hidden = true; }

/* ==========================================================
   이벤트 연결
   ========================================================== */
function bindEvents() {
  // 단계
  $$('.step').forEach(b => b.addEventListener('click', () => goTo(Number(b.dataset.step))));
  $$('[data-goto]').forEach(b => b.addEventListener('click', () => goTo(Number(b.dataset.goto))));

  // 1단계 상품 찾기 · 3단계 영상 찾기
  renderFinderChips();
  $('#findChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-find]');
    if (!b) return;
    if (setProduct(b.dataset.find)) toast(`‘${b.dataset.find}’로 정했어요. 2단계 해외 검색어까지 채워 뒀습니다.`);
  });
  $('#findSaveBtn').addEventListener('click', () => {
    if (setProduct(findWord())) toast(`‘${state.product}’로 정했어요. 2단계 해외 검색어까지 채워 뒀습니다.`);
  });
  $('#findProductInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (setProduct(findWord())) toast(`‘${state.product}’로 정했어요.`);
  });
  $('#findProductInput').addEventListener('input', () => { state.find = findWord(); syncFinderLinks(); saveSettings(); });
  $('#instaInput').addEventListener('input', () => { state.insta = instaWord(); syncFinderLinks(); saveSettings(); });
  $('#instaInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    syncFinderLinks();
    $('#instaTagLink').click();
  });
  $('#xhsInput').addEventListener('input', () => { state.xhs = xhsWord(); syncFinderLinks(); saveSettings(); });
  $('#xhsInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    syncFinderLinks();
    $('#xhsLink').click();
  });
  $('#datalabCats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    toast(`열린 데이터랩에서 ‘${b.dataset.cat}’ 분야를 고르고 ‘조회하기’를 누르면 인기검색어 TOP 500이 나와요.`);
  });
  $('#xhsChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-xhs]');
    if (!b) return;
    $('#xhsInput').value = b.dataset.xhs;
    state.xhs = b.dataset.xhs;
    syncFinderLinks();
    saveSettings();
    toast(`검색어를 넣었어요: ${b.dataset.xhs}`);
  });
  // 모바일: rednote가 검색 직행 주소를 404로 막아 두어, 검색어만 복사하고 첫 화면(새 탭)으로 보낸다
  $('#xhsLink').addEventListener('click', () => {
    if (!isMobileDevice()) return;
    $('#xhsLink').href = REDNOTE_HOME; // 화면이 PC 기준으로 그려졌더라도 모바일에서는 첫 화면으로
    copySearchWordForMobile(xhsWord() || state.product);
  });
  // 2단계 추천 검색어의 小红书 칩도 모바일에서는 같은 방식
  $('#kwList').addEventListener('click', (e) => {
    const a = e.target.closest('[data-xhs-open]');
    if (!a || !isMobileDevice()) return;
    a.href = REDNOTE_HOME;
    copySearchWordForMobile(a.dataset.xhsOpen);
  });
  $('#xhsCopyBtn').addEventListener('click', async () => {
    const v = xhsWord() || state.product;
    if (!v) { toast('검색어를 먼저 넣어 주세요.'); return; }
    const ok = await copyText(v);
    toast(ok ? '복사했어요: ' + v : '복사가 안 됐어요. 길게 눌러 복사해 주세요.');
  });

  // 상품 칩
  const chipWords = ['대용량 텀블러', '접이식 캠핑 의자', '유아 식판', '주방 수납', '무선 청소기', '고데기', '반려동물 방석'];
  $('#productChips').innerHTML = chipWords.map(w => `<button class="chip" data-w="${esc(w)}">${esc(w)}</button>`).join('');
  $('#productChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    $('#productInput').value = b.dataset.w;
    runBuiltinKeywords();
  });
  $('#productInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runBuiltinKeywords(); } });
  $('#kwBtn').addEventListener('click', runBuiltinKeywords);
  $('#aiKwBtn').addEventListener('click', aiKeywords);

  $('#kwList').addEventListener('click', async (e) => {
    const el = e.target.closest('[data-copy]');
    if (!el) return;
    const ok = await copyText(el.dataset.copy);
    toast(ok ? '복사했어요: ' + el.dataset.copy : '복사가 안 됐어요. 길게 눌러 복사해 주세요.');
  });

  // 영상
  const dz = $('#dropzone');
  const showPick = () => $('#videoInput').click();
  dz.addEventListener('click', (e) => { if (!e.target.closest('input')) showPick(); });
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showPick(); } });
  $('#pickVideoBtn').addEventListener('click', (e) => { e.stopPropagation(); showPick(); });
  $('#videoInput').addEventListener('change', async (e) => {
    await addVideoFiles(e.target.files);
    e.target.value = '';
  });
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', async (e) => {
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length) await addVideoFiles(files);
  });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());

  $('#videoList').addEventListener('click', (e) => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const id = card.dataset.id;
    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'left') moveVideo(id, -1);
    if (act.dataset.act === 'right') moveVideo(id, 1);
    if (act.dataset.act === 'del') removeVideo(id);
    if (act.dataset.act === 'mirror') {
      const v = videoById(id);
      if (!v) return;
      v.mirror = !v.mirror;
      refreshThumb(v);
    }
  });
  $('#videoList').addEventListener('input', (e) => {
    const el = e.target.closest('[data-act="zoom"]');
    if (!el) return;
    const card = el.closest('[data-id]');
    const v = card && videoById(card.dataset.id);
    if (!v) return;
    v.zoom = clamp(Number(el.value) / 100, ZOOM_MIN, ZOOM_MAX);
    updateVideoCard(v);
  });
  $('#videoList').addEventListener('change', (e) => {
    const el = e.target.closest('[data-act="zoom"]');
    if (!el) return;
    const card = el.closest('[data-id]');
    const v = card && videoById(card.dataset.id);
    if (!v) return;
    refreshThumb(v);
  });
  $('#allMirrorBtn').addEventListener('click', () => {
    if (!state.videos.length) return toast('영상을 먼저 넣어 주세요.');
    setAllMirror(!state.videos.every(v => v.mirror));
  });
  $('#fxBatch').addEventListener('click', (e) => {
    const b = e.target.closest('[data-zoom]');
    if (!b) return;
    setAllZoom(Number(b.dataset.zoom));
  });
  $('#assignBtn').addEventListener('click', assignVideosToCuts);

  // 대본
  let scriptTimer = 0;
  $('#scriptInput').addEventListener('input', () => {
    clearTimeout(scriptTimer);
    scriptTimer = setTimeout(onScriptInput, 220);
  });
  $('#exampleBtn').addEventListener('click', () => {
    $('#scriptInput').value = EXAMPLE_SCRIPT;
    state.script = EXAMPLE_SCRIPT;
    splitScript(state.script, false);
    if (!$('#productInput').value) { $('#productInput').value = '대용량 텀블러'; state.product = '대용량 텀블러'; }
    toast('텀블러 예시 대본을 불러왔어요. 그대로 미리보기를 눌러 보세요.');
  });
  $('#clearScriptBtn').addEventListener('click', () => {
    $('#scriptInput').value = '';
    state.script = '';
    splitScript('', false);
  });
  $('#aiScriptBtn').addEventListener('click', aiScript);

  // 컷 편집
  const cutList = $('#cutList');
  cutList.addEventListener('input', (e) => {
    const row = e.target.closest('[data-cut]');
    if (!row) return;
    const cut = state.cuts.find(c => c.id === row.dataset.cut);
    if (!cut) return;
    const f = e.target.dataset.field;
    if (f === 'text') { cut.text = e.target.value; renderTimeline(); }
    if (f === 'start') { cut.start = Math.max(0, parseFloat(e.target.value) || 0); }
    if (f === 'dur') {
      cut.dur = Math.max(0.3, parseFloat(e.target.value) || 0.3);
      renderTimeline();
    }
    saveSettings();
  });
  cutList.addEventListener('change', (e) => {
    const row = e.target.closest('[data-cut]');
    if (!row) return;
    const cut = state.cuts.find(c => c.id === row.dataset.cut);
    if (!cut) return;
    if (e.target.dataset.field === 'video') {
      cut.videoId = e.target.value || null;
      renderTimeline();
      renderCuts();
    }
  });
  cutList.addEventListener('click', (e) => {
    const row = e.target.closest('[data-cut]');
    if (!row) return;
    const idx = state.cuts.findIndex(c => c.id === row.dataset.cut);
    if (idx < 0) return;
    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'del') {
      state.cuts.splice(idx, 1);
      state.script = state.cuts.map(c => c.text).join('\n');
      $('#scriptInput').value = state.script;
      renderCuts();
      renderTimeline();
      saveSettings();
    }
    if (act.dataset.act === 'seek') {
      goTo(6, { keepScroll: true });
      seekTo(cutStartAt(idx));
    }
  });

  // 목소리
  // 목소리 — TTSMaker로 대본을 읽혀 MP3를 받아 올린다.
  //  복사 버튼은 클릭 순간에 끝나는 동기 복사(copyTextNow)를 먼저 쓴다.
  //  TTSMaker 링크는 새 탭이 열려야 해서, 포커스를 건드리지 않는 비동기 클립보드를 먼저 쓴다.
  //  (동기 복사는 선택 영역을 바꿔 일부 모바일 브라우저에서 새 탭 이동을 막을 수 있다.)
  const scriptText = () => $('#scriptInput').value.trim();
  const TTS_COPY_TOAST = '대본을 복사했어요. TTSMaker에 붙여넣어 주세요.';
  const TTS_COPY_FAIL = '복사가 안 됐어요. 대본을 길게 눌러 직접 복사해 주세요.';
  $('#copyScriptBtn').addEventListener('click', async () => {
    const text = scriptText();
    if (!text) { toast('먼저 위에 대본을 입력해 주세요.'); return; }
    if (copyTextNow(text)) { toast(TTS_COPY_TOAST, 4000); return; }
    const ok = await copyText(text);
    toast(ok ? TTS_COPY_TOAST : TTS_COPY_FAIL, 4000);
  });
  $('#ttsmakerLink').addEventListener('click', () => {
    const text = scriptText();
    if (!text) return;
    const done = (ok) => { if (ok) toast(TTS_COPY_TOAST, 5000); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => done(true), () => copyText(text).then(done));
      return;
    }
    copyText(text).then(done);
  });
  $('#pickAudioBtn').addEventListener('click', () => $('#audioInput').click());
  $('#audioInput').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) await setAudioFile(f);
  });
  $('#removeAudioBtn').addEventListener('click', removeAudio);
  $('#audioMode').addEventListener('change', (e) => {
    state.audioMode = e.target.value;
    renderAudio();
    saveSettings();
  });
  $('#speedRange').addEventListener('input', (e) => {
    state.speed = parseFloat(e.target.value);
    $('#speedVal').textContent = state.speed.toFixed(2).replace(/0$/, '') + 'x';
    renderAudio();
    saveSettings();
  });
  $('#fitBtn').addEventListener('click', distributeToAudio);

  // 미리보기
  $('#playBtn').addEventListener('click', () => { player.playing ? stopPlayback() : startPlayback({}); });
  $('#playBig').addEventListener('click', () => { player.playing ? stopPlayback() : startPlayback({}); });
  $('#seekBar').addEventListener('input', (e) => { seekTo(parseFloat(e.target.value)); });
  $('#timeline').addEventListener('click', (e) => {
    const seg = e.target.closest('.tl-seg[data-i]');
    if (!seg) return;
    seekTo(cutStartAt(Number(seg.dataset.i)) + 0.01);
  });

  // 영상 화면(확대·반전)
  $('#fxMirrorBtn').addEventListener('click', () => {
    const v = currentFxVideo();
    if (!v) return toast('이 컷에 영상이 없어요.');
    v.mirror = !v.mirror;
    refreshThumb(v);
  });
  $('#fxZoomRange').addEventListener('input', (e) => {
    const v = currentFxVideo();
    if (!v) return;
    v.zoom = clamp(Number(e.target.value) / 100, ZOOM_MIN, ZOOM_MAX);
    $('#fxZoomVal').textContent = Math.round(v.zoom * 100) + '%';
    drawFrame();
  });
  $('#fxZoomRange').addEventListener('change', () => {
    const v = currentFxVideo();
    if (!v) return;
    refreshThumb(v);
  });
  $('#fxResetBtn').addEventListener('click', () => {
    const v = currentFxVideo();
    if (!v) return toast('이 컷에 영상이 없어요.');
    v.mirror = false;
    v.zoom = ZOOM_DEFAULT;
    refreshThumb(v);
    toast('이 영상을 원래 화면(100%)으로 돌렸어요.');
  });
  $('#safeGuide').addEventListener('change', (e) => {
    state.safeGuide = e.target.checked;
    drawFrame();
    saveSettings();
  });

  // 자막 설정
  $('#subStyle').addEventListener('change', (e) => { state.subStyle = e.target.value; drawFrame(); saveSettings(); });
  $('#subPos').addEventListener('change', (e) => { state.subPos = e.target.value; drawFrame(); saveSettings(); });
  $('#sizeRange').addEventListener('input', (e) => {
    state.subSize = Number(e.target.value);
    $('#sizeVal').textContent = String(state.subSize);
    drawFrame(); saveSettings();
  });
  $('#bannerOn').addEventListener('change', (e) => { state.banner = e.target.checked; drawFrame(); saveSettings(); });
  $('#bannerText').addEventListener('input', (e) => { state.bannerText = e.target.value; drawFrame(); saveSettings(); });

  // 내보내기
  $('#exportBtn').addEventListener('click', beginExport);
  $('#srtBtn').addEventListener('click', saveSrt);
  $('#fmtSelect').addEventListener('change', (e) => {
    recFormat = e.target.value;
    updateCodecBadge();
    saveSettings();
  });

  // 설정
  $('#settingsBtn').addEventListener('click', openSettings);
  $$('[data-close]').forEach(b => b.addEventListener('click', closeSettings));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSettings();
    if (e.code === 'Space') {
      const tag = (e.target.tagName || '').toLowerCase();
      if (['input', 'textarea', 'select', 'button', 'a'].includes(tag)) return;
      if (state.step !== 6) return;
      e.preventDefault();
      player.playing ? stopPlayback() : startPlayback({});
    }
  });
  $('#saveKeyBtn').addEventListener('click', () => {
    const v = $('#geminiKey').value.trim();
    try {
      if (v) localStorage.setItem(LS_GEMINI, v); else localStorage.removeItem(LS_GEMINI);
      toast(v ? 'Gemini 키를 저장했어요.' : '키를 지웠어요.');
      closeSettings();
    } catch (e) { toast('저장하지 못했어요.'); }
  });
  $('#clearKeyBtn').addEventListener('click', () => {
    try { localStorage.removeItem(LS_GEMINI); } catch (e) { /* ignore */ }
    $('#geminiKey').value = '';
    toast('키를 지웠어요.');
  });
  $('#resetBtn').addEventListener('click', () => {
    try { localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_GEMINI); } catch (e) { /* ignore */ }
    closeSettings();
    toast('저장된 설정을 지웠어요. 새로고침하면 처음 상태로 돌아갑니다.');
  });

  // 내보내기 중 이탈 경고
  window.addEventListener('beforeunload', (e) => {
    if (player.exporting) { e.preventDefault(); e.returnValue = ''; }
  });
}

/* ==========================================================
   초기화
   ========================================================== */
function applyStateToUI() {
  $('#findProductInput').value = state.find || state.product || '';
  $('#instaInput').value = state.insta || state.product || '';
  $('#xhsInput').value = state.xhs || '';
  $('#productInput').value = state.product || '';
  $('#scriptInput').value = state.script || '';
  $('#fmtSelect').value = recFormat;
  $('#audioMode').value = state.audioMode;
  $('#speedRange').value = String(state.speed);
  $('#speedVal').textContent = state.speed.toFixed(2).replace(/0$/, '') + 'x';
  $('#subStyle').value = state.subStyle;
  $('#subPos').value = state.subPos;
  $('#sizeRange').value = String(state.subSize);
  $('#sizeVal').textContent = String(state.subSize);
  $('#bannerOn').checked = state.banner;
  $('#bannerText').value = state.bannerText;
  $('#safeGuide').checked = !!state.safeGuide;
  if (state.keywords.length) renderKeywords();
  renderXhsChips();
  syncFinderLinks();
  renderAudio();
}

function init() {
  loadSettings();
  if (!state.keywords.length && state.product) {
    state.keywords = buildKeywords(state.product);
    state.kwSource = '내장 사전';
  }
  bindEvents();
  applyStateToUI();
  updateCodecBadge();

  if (state.script.trim()) splitScript(state.script, false);
  else { renderCuts(); renderTimeline(); }

  const hint = $('#aiHint');
  if (geminiKey()) hint.textContent = 'Gemini 키가 저장돼 있어요. 아래 버튼으로 AI 검색어를 뽑을 수 있습니다.';

  goTo(state.step || 1, { keepScroll: true });
  drawFrame();
  updatePlayUI();
  updatePlayButton();
  syncTransformUI();
  window.scrollTo({ top: 0 });
}

/* 예상치 못한 오류 표면화 (조용히 멈추지 않도록) */
window.__studioErrors = [];
window.addEventListener('error', (e) => {
  window.__studioErrors.push(String(e.message || e));
  console.error('[studio]', e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  const msg = String((e.reason && (e.reason.message || e.reason)) || 'unknown');
  window.__studioErrors.push(msg);
  console.error('[studio]', msg);
});

init();
