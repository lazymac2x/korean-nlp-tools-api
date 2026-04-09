import { Hono } from 'hono';
import { cors } from 'hono/cors';

const app = new Hono().basePath('/korean-nlp-tools');

app.use('*', cors());

// ─── Korean NLP Core Logic ──────────────────────────────────

// 형태소 분석: 한국어 어절을 체언/용언/조사/어미 등으로 분리
function tokenize(text) {
  if (!text || typeof text !== 'string') return [];

  const tokens = [];
  const words = text.trim().split(/\s+/);

  // 조사 목록 (빈도순 정렬)
  const particles = [
    '으로부터', '로부터', '에서부터', '에게서', '한테서',
    '으로서', '로서', '으로써', '로써',
    '이라고', '라고', '이라는', '라는', '이라며', '라며',
    '에서', '에게', '한테', '에다', '에다가',
    '으로', '로', '이나', '나', '이든', '든',
    '이랑', '랑', '과', '와', '이랑', '랑',
    '만큼', '처럼', '보다', '마다', '까지', '부터',
    '이라', '라', '이야', '야', '이여', '여',
    '이고', '고', '이며', '며',
    '은', '는', '이', '가', '을', '를',
    '의', '도', '만', '서', '에',
  ];

  // 어미 목록
  const endings = [
    '습니다', '입니다', '십니다', '겠습니다',
    '합니다', '됩니다', '있습니다', '없습니다',
    'ㅂ니다', '습니까', 'ㅂ니까',
    '았습니다', '었습니다', '였습니다',
    '겠다', '겠어', '겠죠', '겠지',
    '한다', '된다', '있다', '없다',
    '았다', '었다', '였다',
    '아요', '어요', '여요', '이에요', '예요',
    '아서', '어서', '여서',
    '으면', '면', '으니', '니', '은데', '는데',
    '고', '서', '지', '며', '고서',
    '다', '요', '지요', '죠',
  ];

  for (const word of words) {
    if (!word) continue;

    let stem = word;
    let foundParticle = null;
    let foundEnding = null;

    // 조사 추출
    for (const p of particles) {
      if (word.endsWith(p) && word.length > p.length) {
        const candidate = word.slice(0, -p.length);
        if (candidate.length > 0) {
          stem = candidate;
          foundParticle = p;
          break;
        }
      }
    }

    // 어미 추출 (조사가 없을 때)
    if (!foundParticle) {
      for (const e of endings) {
        if (word.endsWith(e) && word.length > e.length) {
          const candidate = word.slice(0, -e.length);
          if (candidate.length > 0) {
            stem = candidate;
            foundEnding = e;
            break;
          }
        }
      }
    }

    const tokenObj = {
      surface: word,
      stem,
      pos: classifyPos(word, stem, foundParticle, foundEnding),
    };
    if (foundParticle) tokenObj.particle = foundParticle;
    if (foundEnding) tokenObj.ending = foundEnding;

    tokens.push(tokenObj);
  }

  return tokens;
}

function classifyPos(word, stem, particle, ending) {
  if (particle) return 'NP'; // 체언+조사
  if (ending) {
    // 형용사/동사 판별 휴리스틱
    const adjEndings = ['다', '은', '는', '을', '운', '한', '없다', '있다'];
    if (adjEndings.some(e => word.endsWith(e))) return 'VA'; // 형용사
    return 'VV'; // 동사
  }
  // 숫자
  if (/^\d+$/.test(word)) return 'SN';
  // 영문
  if (/^[a-zA-Z]+$/.test(word)) return 'SL';
  // 기호
  if (/^[^가-힣a-zA-Z\d]+$/.test(word)) return 'SP';
  // 명사 기본
  return 'NN';
}

// 맞춤법 검사: 자주 틀리는 패턴 기반
function checkSpelling(text) {
  if (!text || typeof text !== 'string') return { errors: [], corrected: text };

  const rules = [
    // 형태/표기 오류
    { pattern: /되어지/g, correct: '되어', msg: '"되어지"는 이중 피동 — "되어"로 쓰세요' },
    { pattern: /되어져/g, correct: '되어', msg: '"되어져"는 이중 피동 — "되어"로 쓰세요' },
    { pattern: /만들어지어/g, correct: '만들어져', msg: '"만들어지어" → "만들어져"' },
    { pattern: /예용/g, correct: '예요', msg: '"예용" → "예요"' },
    { pattern: /이예요/g, correct: '이에요', msg: '"이예요" → "이에요"' },
    { pattern: /됬/g, correct: '됐', msg: '"됬" → "됐"' },
    { pattern: /않되/g, correct: '안 되', msg: '"않되" → "안 되"' },
    { pattern: /않돼/g, correct: '안 돼', msg: '"않돼" → "안 돼"' },
    { pattern: /할수있/g, correct: '할 수 있', msg: '"할수있" → "할 수 있" (띄어쓰기)' },
    { pattern: /할수없/g, correct: '할 수 없', msg: '"할수없" → "할 수 없" (띄어쓰기)' },
    { pattern: /것이다\b/g, correct: '것이다', msg: null }, // 정상
    { pattern: /로써([^서])/g, correct: '로써$1', msg: null }, // 검토
    { pattern: /어떻해/g, correct: '어떻게 해', msg: '"어떻해" → "어떻게 해"' },
    { pattern: /어떻하/g, correct: '어떻게 하', msg: '"어떻하" → "어떻게 하"' },
    { pattern: /왠지모르/g, correct: '왠지 모르', msg: '"왠지모르" → "왠지 모르" (띄어쓰기)' },
    { pattern: /왠만하/g, correct: '웬만하', msg: '"왠만하" → "웬만하"' },
    { pattern: /왠만큼/g, correct: '웬만큼', msg: '"왠만큼" → "웬만큼"' },
    { pattern: /어의없/g, correct: '어이없', msg: '"어의없" → "어이없"' },
    { pattern: /어의가없/g, correct: '어이가 없', msg: '"어의가없" → "어이가 없"' },
    { pattern: /있슴/g, correct: '있음', msg: '"있슴" → "있음"' },
    { pattern: /없슴/g, correct: '없음', msg: '"없슴" → "없음"' },
    { pattern: /됩슴/g, correct: '됩니다', msg: '"됩슴" → "됩니다"' },
    { pattern: /모르겠음/g, correct: '모르겠음', msg: null },
    { pattern: /웨/g, correct: '왜', msg: '"웨" → "왜"' },
    { pattern: /제발로/g, correct: '제발로', msg: null },
    { pattern: /구지/g, correct: '굳이', msg: '"구지" → "굳이"' },
    { pattern: /일부러/g, correct: '일부러', msg: null },
    { pattern: /틀리다(?=.*다르)/g, correct: '다르다', msg: '"틀리다"와 "다르다" 혼용 확인' },
    { pattern: /데로/g, correct: '대로', msg: '"데로" → "대로"' },
    { pattern: /드리겠슴/g, correct: '드리겠습니다', msg: '"드리겠슴" → "드리겠습니다"' },
    { pattern: /할께요/g, correct: '할게요', msg: '"할께요" → "할게요"' },
    { pattern: /할께/g, correct: '할게', msg: '"할께" → "할게"' },
    { pattern: /먹을께/g, correct: '먹을게', msg: '"먹을께" → "먹을게"' },
    { pattern: /가르켜/g, correct: '가리켜', msg: '"가르켜" → "가리켜"' },
    { pattern: /가르키/g, correct: '가리키', msg: '"가르키" → "가리키"' },
    { pattern: /않이/g, correct: '아니', msg: '"않이" → "아니"' },
    { pattern: /않나요/g, correct: '아닌가요', msg: '"않나요" → "아닌가요"' },
  ];

  const errors = [];
  let corrected = text;

  for (const rule of rules) {
    if (!rule.msg) continue;
    const matches = [...text.matchAll(rule.pattern)];
    for (const match of matches) {
      errors.push({
        offset: match.index,
        length: match[0].length,
        original: match[0],
        suggestion: match[0].replace(rule.pattern, rule.correct),
        message: rule.msg,
      });
    }
    corrected = corrected.replace(rule.pattern, rule.correct);
  }

  // 중복 공백
  const spaceMatches = [...text.matchAll(/  +/g)];
  for (const m of spaceMatches) {
    errors.push({
      offset: m.index,
      length: m[0].length,
      original: m[0],
      suggestion: ' ',
      message: '공백 중복',
    });
  }
  corrected = corrected.replace(/  +/g, ' ').trim();

  return { errors, corrected, error_count: errors.length };
}

// 텍스트 정규화
function normalizeText(text, options = {}) {
  if (!text || typeof text !== 'string') return { original: text, normalized: text, changes: [] };

  const {
    remove_emoji = false,
    normalize_spaces = true,
    normalize_punctuation = true,
    remove_repeated_chars = true,
    normalize_quotes = true,
  } = options;

  const changes = [];
  let result = text;

  // 이모지 제거
  if (remove_emoji) {
    const before = result;
    result = result.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA00}-\u{1FA9F}]/gu, '');
    if (result !== before) changes.push('이모지 제거');
  }

  // 반복 문자 정규화 (ㅋㅋㅋㅋ → ㅋㅋ, ㅠㅠㅠ → ㅠㅠ)
  if (remove_repeated_chars) {
    const before = result;
    result = result.replace(/([ㄱ-ㅎㅏ-ㅣ])\1{2,}/g, '$1$1');
    // 일반 문자도 3번 이상 반복이면 2번으로
    result = result.replace(/([가-힣a-zA-Z])\1{3,}/g, '$1$1');
    // !! → !, ??? → ??
    result = result.replace(/([!?])\1{2,}/g, '$1$1');
    if (result !== before) changes.push('반복 문자 정규화');
  }

  // 인용부호 정규화
  if (normalize_quotes) {
    const before = result;
    result = result.replace(/[""″〝〞＂]/g, '"');
    result = result.replace(/[''′‵＇]/g, "'");
    if (result !== before) changes.push('인용부호 정규화');
  }

  // 구두점 정규화
  if (normalize_punctuation) {
    const before = result;
    result = result.replace(/，/g, ',');
    result = result.replace(/。/g, '.');
    result = result.replace(/！/g, '!');
    result = result.replace(/？/g, '?');
    result = result.replace(/：/g, ':');
    result = result.replace(/；/g, ';');
    result = result.replace(/（/g, '(').replace(/）/g, ')');
    result = result.replace(/［/g, '[').replace(/］/g, ']');
    result = result.replace(/｛/g, '{').replace(/｝/g, '}');
    result = result.replace(/～/g, '~');
    if (result !== before) changes.push('구두점 정규화');
  }

  // 공백 정규화
  if (normalize_spaces) {
    const before = result;
    result = result.replace(/\t/g, ' ');
    result = result.replace(/\u00A0/g, ' '); // non-breaking space
    result = result.replace(/\u200B/g, ''); // zero-width space
    result = result.replace(/  +/g, ' ');
    result = result.trim();
    if (result !== before) changes.push('공백 정규화');
  }

  return { original: text, normalized: result, changes };
}

// 키워드 추출: TF 기반 + 한국어 불용어 제거
function extractKeywords(text, options = {}) {
  if (!text || typeof text !== 'string') return { keywords: [] };

  const { top_n = 10, min_length = 2 } = options;

  const stopwords = new Set([
    '이', '그', '저', '것', '수', '등', '및', '또', '한', '더',
    '이것', '그것', '저것', '여기', '거기', '저기',
    '나', '너', '우리', '그들', '자신',
    '있다', '없다', '하다', '되다', '이다', '아니다',
    '있는', '없는', '하는', '되는', '이런', '그런', '저런',
    '매우', '너무', '아주', '정말', '참', '꽤', '좀', '약간',
    '그리고', '하지만', '그러나', '또한', '그래서', '따라서',
    '때문에', '위해', '대한', '통해', '관한',
    '오늘', '어제', '내일', '지금', '현재', '최근',
    '경우', '때', '중', '간', '내', '외', '간의',
    '대해', '에서', '에게', '에서의', '으로', '에서의',
    '함께', '같이', '만큼', '처럼', '보다',
    '입니다', '합니다', '했습니다', '됩니다', '있습니다',
    '않다', '못하다',
  ]);

  // 토큰화 후 명사 추출
  const tokens = tokenize(text);
  const freq = {};

  for (const token of tokens) {
    const word = token.stem || token.surface;
    // 한국어 단어만, 최소 길이 충족, 불용어 아닌 것
    if (
      /^[가-힣]+$/.test(word) &&
      word.length >= min_length &&
      !stopwords.has(word)
    ) {
      freq[word] = (freq[word] || 0) + 1;
    }
  }

  // 빈도순 정렬
  const sorted = Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, top_n)
    .map(([word, count]) => ({ word, count, score: parseFloat((count / tokens.length).toFixed(4)) }));

  return { keywords: sorted, total_words: tokens.length };
}

// 띄어쓰기 교정
function fixSpacing(text) {
  if (!text || typeof text !== 'string') return { original: text, fixed: text, changes: [] };

  const changes = [];
  let result = text;

  // 조사 앞 공백 제거 규칙
  const particles = ['은', '는', '이', '가', '을', '를', '의', '에', '에서', '에게', '으로', '로', '과', '와', '도', '만', '까지', '부터', '에도', '만큼', '처럼', '보다', '마다'];
  for (const p of particles) {
    const re = new RegExp(`([가-힣]) ${p}(?=[\\s.,!?]|$)`, 'g');
    const before = result;
    result = result.replace(re, `$1${p}`);
    if (result !== before) changes.push(`조사 "${p}" 앞 불필요 공백 제거`);
  }

  // 숫자+단위 사이 공백 제거
  const units = ['개', '명', '번', '호', '층', '평', '원', '달러', '킬로', 'km', 'kg', 'cm', 'm', 'L', 'ml', '%', '위', '등'];
  for (const u of units) {
    const re = new RegExp(`(\\d) ${u}(?=[\\s.,!?]|$)`, 'g');
    const before = result;
    result = result.replace(re, `$1${u}`);
    if (result !== before) changes.push(`숫자+단위 "${u}" 공백 제거`);
  }

  // 문장 부호 앞 공백 제거
  const before1 = result;
  result = result.replace(/ ([.,!?;:])/g, '$1');
  if (result !== before1) changes.push('문장 부호 앞 공백 제거');

  // 여는 괄호 뒤, 닫는 괄호 앞 공백 제거
  const before2 = result;
  result = result.replace(/\( /g, '(').replace(/ \)/g, ')');
  if (result !== before2) changes.push('괄호 내 공백 제거');

  // 여는 괄호 앞 공백 추가 (없는 경우)
  const before3 = result;
  result = result.replace(/([가-힣a-zA-Z\d])\(/g, '$1 (');
  if (result !== before3) changes.push('괄호 앞 공백 추가');

  // 연속 공백 제거
  const before4 = result;
  result = result.replace(/  +/g, ' ').trim();
  if (result !== before4) changes.push('연속 공백 제거');

  return { original: text, fixed: result, changes, changed: result !== text };
}

// 문체 감지 (격식체/비격식체/구어체)
function detectFormalLevel(text) {
  if (!text || typeof text !== 'string') return { level: 'unknown', confidence: 0, details: [] };

  const scores = { formal: 0, polite: 0, informal: 0, written: 0 };
  const details = [];

  // 격식체 지표
  const formalPatterns = [
    { re: /습니다|ㅂ니다/g, weight: 3, label: '격식 종결어미 "-습니다"' },
    { re: /합니다|됩니다|있습니다|없습니다/g, weight: 3, label: '격식 서술어' },
    { re: /드립니다|드리겠습니다/g, weight: 4, label: '격식 경어' },
    { re: /이상입니다|감사합니다|안녕하십니까/g, weight: 5, label: '격식 인사/마무리' },
    { re: /께서|께|에게|으로부터/g, weight: 2, label: '높임 조사' },
    { re: /바랍니다|부탁드립니다/g, weight: 3, label: '격식 요청' },
  ];

  // 공손체 지표
  const politePatterns = [
    { re: /아요|어요|여요/g, weight: 2, label: '비격식 공손 어미 "-아요/어요"' },
    { re: /이에요|예요/g, weight: 2, label: '비격식 공손 서술 "-이에요/예요"' },
    { re: /죠|죠\?/g, weight: 1, label: '비격식 공손 "-죠"' },
    { re: /네요|군요/g, weight: 2, label: '감탄 공손 "-네요/군요"' },
  ];

  // 구어체/비격식 지표
  const informalPatterns = [
    { re: /ㅋㅋ|ㅎㅎ|ㅠㅠ|ㅜㅜ/g, weight: 3, label: '구어체 이모티콘' },
    { re: /임|ㅇㅇ|ㄴㄴ|ㄱㄴ/g, weight: 2, label: '축약 구어체' },
    { re: /했어|했잖아|이잖아|이야|야/g, weight: 2, label: '비격식 종결어미' },
    { re: /진짜|완전|대박|헐|ㄷㄷ/g, weight: 2, label: '구어체 감탄사' },
    { re: /어ㅋ|ㄹㅇ|솔직히/g, weight: 1, label: '인터넷 구어체' },
  ];

  // 문어체 지표
  const writtenPatterns = [
    { re: /한편|따라서|그러므로|이에/g, weight: 3, label: '문어체 접속사' },
    { re: /위하여|통하여|관하여|대하여/g, weight: 3, label: '문어체 조사' },
    { re: /바이다|것이다|것으로|에 따른/g, weight: 2, label: '문어체 서술' },
    { re: /명시|규정|의거|준하여/g, weight: 4, label: '공문서/법령체' },
  ];

  const check = (patterns, key) => {
    for (const p of patterns) {
      const matches = [...text.matchAll(p.re)];
      if (matches.length > 0) {
        scores[key] += p.weight * matches.length;
        details.push({ type: key, pattern: p.label, count: matches.length });
      }
    }
  };

  check(formalPatterns, 'formal');
  check(politePatterns, 'polite');
  check(informalPatterns, 'informal');
  check(writtenPatterns, 'written');

  const total = Object.values(scores).reduce((a, b) => a + b, 0) || 1;
  const maxKey = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  const confidence = parseFloat((scores[maxKey] / total).toFixed(3));

  const levelMap = {
    formal: '격식체 (formal)',
    polite: '공손체 (polite)',
    informal: '구어체 (informal)',
    written: '문어체 (written)',
  };

  return {
    level: maxKey,
    level_label: levelMap[maxKey] || maxKey,
    confidence,
    scores,
    details,
  };
}

// ─── Info / Health ──────────────────────────────────────────

app.get('/', (c) => {
  return c.json({
    name: 'Korean NLP Tools API',
    version: '1.0.0',
    description: '한국어 형태소 분석, 맞춤법 검사, 조사 자동 교정, 문장 정규화를 제공하는 한국어 특화 NLP API',
    price_usd: 9.99,
    endpoints: {
      health: 'GET /korean-nlp-tools/health',
      mcp: 'POST /korean-nlp-tools/mcp',
      tokenize: 'POST /korean-nlp-tools/api/v1/tokenize',
      check_spelling: 'POST /korean-nlp-tools/api/v1/check_spelling',
      normalize_text: 'POST /korean-nlp-tools/api/v1/normalize_text',
      extract_keywords: 'POST /korean-nlp-tools/api/v1/extract_keywords',
      fix_spacing: 'POST /korean-nlp-tools/api/v1/fix_spacing',
      detect_formal_level: 'POST /korean-nlp-tools/api/v1/detect_formal_level',
    },
    tools: ['tokenize', 'check_spelling', 'normalize_text', 'extract_keywords', 'fix_spacing', 'detect_formal_level'],
  });
});

app.get('/health', (c) => {
  return c.json({ status: 'ok', service: 'korean-nlp-tools-worker', version: '1.0.0', timestamp: new Date().toISOString() });
});

// ─── API v1 Routes ──────────────────────────────────────────

function getTextField(body) {
  const text = body?.text;
  if (!text || typeof text !== 'string') return { error: 'text 필드(string)가 필요합니다.' };
  if (text.length > 10000) return { error: 'text는 10,000자 이하여야 합니다.' };
  return { text };
}

// tokenize
app.post('/api/v1/tokenize', async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'JSON 파싱 오류' }, 400); }
  const { text, error } = getTextField(body);
  if (error) return c.json({ error }, 400);
  return c.json({ tokens: tokenize(text), input: text });
});

app.get('/api/v1/tokenize', (c) => {
  const text = c.req.query('text');
  if (!text) return c.json({ error: 'text 쿼리 파라미터가 필요합니다.' }, 400);
  if (text.length > 10000) return c.json({ error: 'text는 10,000자 이하여야 합니다.' }, 400);
  return c.json({ tokens: tokenize(text), input: text });
});

// check_spelling
app.post('/api/v1/check_spelling', async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'JSON 파싱 오류' }, 400); }
  const { text, error } = getTextField(body);
  if (error) return c.json({ error }, 400);
  return c.json({ ...checkSpelling(text), input: text });
});

app.get('/api/v1/check_spelling', (c) => {
  const text = c.req.query('text');
  if (!text) return c.json({ error: 'text 쿼리 파라미터가 필요합니다.' }, 400);
  return c.json({ ...checkSpelling(text), input: text });
});

// normalize_text
app.post('/api/v1/normalize_text', async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'JSON 파싱 오류' }, 400); }
  const { text, error } = getTextField(body);
  if (error) return c.json({ error }, 400);
  const options = {
    remove_emoji: body.remove_emoji ?? false,
    normalize_spaces: body.normalize_spaces ?? true,
    normalize_punctuation: body.normalize_punctuation ?? true,
    remove_repeated_chars: body.remove_repeated_chars ?? true,
    normalize_quotes: body.normalize_quotes ?? true,
  };
  return c.json(normalizeText(text, options));
});

app.get('/api/v1/normalize_text', (c) => {
  const text = c.req.query('text');
  if (!text) return c.json({ error: 'text 쿼리 파라미터가 필요합니다.' }, 400);
  return c.json(normalizeText(text));
});

// extract_keywords
app.post('/api/v1/extract_keywords', async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'JSON 파싱 오류' }, 400); }
  const { text, error } = getTextField(body);
  if (error) return c.json({ error }, 400);
  const options = {
    top_n: Math.min(parseInt(body.top_n) || 10, 50),
    min_length: Math.min(Math.max(parseInt(body.min_length) || 2, 1), 10),
  };
  return c.json({ ...extractKeywords(text, options), input: text });
});

app.get('/api/v1/extract_keywords', (c) => {
  const text = c.req.query('text');
  if (!text) return c.json({ error: 'text 쿼리 파라미터가 필요합니다.' }, 400);
  const top_n = Math.min(parseInt(c.req.query('top_n')) || 10, 50);
  const min_length = Math.min(Math.max(parseInt(c.req.query('min_length')) || 2, 1), 10);
  return c.json({ ...extractKeywords(text, { top_n, min_length }), input: text });
});

// fix_spacing
app.post('/api/v1/fix_spacing', async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'JSON 파싱 오류' }, 400); }
  const { text, error } = getTextField(body);
  if (error) return c.json({ error }, 400);
  return c.json(fixSpacing(text));
});

app.get('/api/v1/fix_spacing', (c) => {
  const text = c.req.query('text');
  if (!text) return c.json({ error: 'text 쿼리 파라미터가 필요합니다.' }, 400);
  return c.json(fixSpacing(text));
});

// detect_formal_level
app.post('/api/v1/detect_formal_level', async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return c.json({ error: 'JSON 파싱 오류' }, 400); }
  const { text, error } = getTextField(body);
  if (error) return c.json({ error }, 400);
  return c.json({ ...detectFormalLevel(text), input: text });
});

app.get('/api/v1/detect_formal_level', (c) => {
  const text = c.req.query('text');
  if (!text) return c.json({ error: 'text 쿼리 파라미터가 필요합니다.' }, 400);
  return c.json({ ...detectFormalLevel(text), input: text });
});

// ─── MCP Endpoint (JSON-RPC 2.0) ───────────────────────────

const MCP_SERVER_INFO = {
  name: 'korean-nlp-tools-api',
  version: '1.0.0',
};

const MCP_TOOLS = [
  {
    name: 'tokenize',
    description: '한국어 텍스트를 형태소(어절) 단위로 분석합니다. 체언, 용언, 조사, 어미를 식별합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '형태소 분석할 한국어 텍스트 (최대 10,000자)' },
      },
      required: ['text'],
    },
  },
  {
    name: 'check_spelling',
    description: '한국어 맞춤법을 검사하고 오류를 찾아 교정 제안을 반환합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '맞춤법 검사할 한국어 텍스트 (최대 10,000자)' },
      },
      required: ['text'],
    },
  },
  {
    name: 'normalize_text',
    description: '한국어 텍스트를 정규화합니다. 이모지 제거, 반복 문자 정규화, 구두점/공백 통일.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '정규화할 텍스트' },
        remove_emoji: { type: 'boolean', description: '이모지 제거 여부 (기본값: false)', default: false },
        normalize_spaces: { type: 'boolean', description: '공백 정규화 여부 (기본값: true)', default: true },
        normalize_punctuation: { type: 'boolean', description: '구두점 정규화 여부 (기본값: true)', default: true },
        remove_repeated_chars: { type: 'boolean', description: '반복 문자 정규화 여부 (기본값: true)', default: true },
        normalize_quotes: { type: 'boolean', description: '인용부호 정규화 여부 (기본값: true)', default: true },
      },
      required: ['text'],
    },
  },
  {
    name: 'extract_keywords',
    description: '한국어 텍스트에서 핵심 키워드를 추출합니다. TF 기반으로 불용어를 제거한 명사 중심 키워드를 반환합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '키워드 추출할 텍스트' },
        top_n: { type: 'integer', description: '반환할 키워드 수 (기본값: 10, 최대: 50)', default: 10 },
        min_length: { type: 'integer', description: '키워드 최소 글자 수 (기본값: 2)', default: 2 },
      },
      required: ['text'],
    },
  },
  {
    name: 'fix_spacing',
    description: '한국어 띄어쓰기를 교정합니다. 조사 앞 불필요한 공백 제거, 문장부호 앞 공백 제거 등.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '띄어쓰기 교정할 텍스트' },
      },
      required: ['text'],
    },
  },
  {
    name: 'detect_formal_level',
    description: '한국어 텍스트의 문체를 분석합니다. 격식체/공손체/구어체/문어체를 감지합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '문체 분석할 텍스트' },
      },
      required: ['text'],
    },
  },
];

async function handleMcpToolCall(toolName, args) {
  const text = args?.text;
  if (!text || typeof text !== 'string') {
    throw new Error('text 필드(string)가 필요합니다.');
  }
  if (text.length > 10000) {
    throw new Error('text는 10,000자 이하여야 합니다.');
  }

  switch (toolName) {
    case 'tokenize': {
      const result = tokenize(text);
      return {
        content: [{ type: 'text', text: JSON.stringify({ tokens: result, input: text }, null, 2) }],
      };
    }
    case 'check_spelling': {
      const result = checkSpelling(text);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ...result, input: text }, null, 2) }],
      };
    }
    case 'normalize_text': {
      const options = {
        remove_emoji: args.remove_emoji ?? false,
        normalize_spaces: args.normalize_spaces ?? true,
        normalize_punctuation: args.normalize_punctuation ?? true,
        remove_repeated_chars: args.remove_repeated_chars ?? true,
        normalize_quotes: args.normalize_quotes ?? true,
      };
      const result = normalizeText(text, options);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    case 'extract_keywords': {
      const options = {
        top_n: Math.min(parseInt(args.top_n) || 10, 50),
        min_length: Math.min(Math.max(parseInt(args.min_length) || 2, 1), 10),
      };
      const result = extractKeywords(text, options);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ...result, input: text }, null, 2) }],
      };
    }
    case 'fix_spacing': {
      const result = fixSpacing(text);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    case 'detect_formal_level': {
      const result = detectFormalLevel(text);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ...result, input: text }, null, 2) }],
      };
    }
    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

app.post('/mcp', async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON 파싱 오류' } }, 400);
  }

  const { method, id, params } = body;

  switch (method) {
    case 'initialize':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
        },
      });

    case 'tools/list':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      });

    case 'tools/call': {
      if (!params?.name) {
        return c.json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'params.name이 필요합니다.' } });
      }
      try {
        const result = await handleMcpToolCall(params.name, params.arguments || {});
        return c.json({ jsonrpc: '2.0', id, result });
      } catch (err) {
        return c.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message: err.message },
        });
      }
    }

    case 'notifications/initialized':
      return c.json({ jsonrpc: '2.0', id, result: {} });

    default:
      return c.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
  }
});

export default app;
