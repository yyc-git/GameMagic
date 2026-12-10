/**
 * 论坛翻译云函数 — gm-forum-translate
 *
 * 调用腾讯云 TokenHub（OpenAI 兼容 chat/completions）的 hy-mt2-lite 实现 zh↔en 翻译。
 *
 * 请求格式：{ text, source, target }
 * 成功响应：{ translatedText: string, skipped?: 'no_text' }
 * 失败响应：{ error, code, kind, retryable, retryAfterMs?, requestId? }
 *
 * markdown 保护：真实语料实测 hy-mt2-lite 会翻译 URL 路径里的中文，
 * 故保留 protectUrls/restoreUrls（URL 不送模型），翻译后再用完整性校验兜底。
 */

'use strict';

const https = require('https');

const TOKENHUB_HOST = 'tokenhub.tencentmaas.com';
const TOKENHUB_PATH = '/v1/chat/completions';
const TOKENHUB_MODEL = 'hy-mt2-lite';
/**
 * TokenHub 硬超时 6000ms（原 4000ms）。
 * 2026-11-19 实测 1000 字块往返 2.5-2.7s、600 字冷启动可达 3.0s；4000ms 只留 1s，
 * 抖一下就是 `TokenHub request timed out after 4000ms`。6000ms 给 2x 余量，
 * 仍远低于云函数本身超时，保证真挂死时快速失败（retryable 由调用方重试）。
 */
const TOKENHUB_TIMEOUT_MS = 6000;

/** Hy-MT2-Lite 输入上限 4096 tokens，预留 system prompt / chat 模板开销 */
const MAX_INPUT_TOKENS = 3800;

/**
 * text 片段之间的序号分隔符：☜S1☞、☜S2☞…
 * 唯一序号而非统一标记：模型合并/复制重复分隔符时，仍能按序号把译文回填到正确片段。
 */
const TEXT_SEP_RE = /☜S(\d+)☞/g;
function textSeparator(index) {
  return '☜S' + index + '☞';
}
/**
 * 裸 URL 的终止字符：空白、引号、反引号、括号、方括号、花括号、中文标点。
 * 旧版只排除空白和 》），导致 `https://a.com` 的结尾反引号被吞进 URL、
 * `https://a.com，然后` 把中文一起吞掉，URL 多重集合两边对不上。
 */
const URL_REGEX = /!?\[[^\]]*\]\([^)]*\)|https?:\/\/[^\s<>"'`()[\]{}，。、；：！？》）】」』…]+/g;

/**
 * 统一失败返回。
 */
function fail(kind, code, message, extra) {
  const result = {
    error: message,
    code: code,
    kind: kind,
    retryable: !!(extra && extra.retryable),
  };
  if (extra && typeof extra.retryAfterMs === 'number') {
    result.retryAfterMs = extra.retryAfterMs;
  }
  if (extra && extra.requestId) {
    result.requestId = extra.requestId;
  }
  return result;
}

/**
 * 统一成功返回。
 */
function ok(translatedText, skipped) {
  const result = { translatedText: translatedText };
  if (skipped) {
    result.skipped = skipped;
  }
  return result;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * HTTPS POST JSON（Node 10 无全局 fetch）。不抛业务错，只 reject 网络/超时/解析失败。
 */
function postJson(hostname, path, headers, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const options = {
      hostname: hostname,
      port: 443,
      path: path,
      method: 'POST',
      timeout: timeoutMs,
      headers: Object.assign({ 'Content-Length': Buffer.byteLength(data) }, headers),
    };

    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => {
        let parsed;
        try {
          parsed = raw ? JSON.parse(raw) : {};
        } catch (e) {
          return reject(new Error('Parse response failed: ' + raw.slice(0, 200)));
        }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw: raw });
      });
    });

    req.on('timeout', () => req.destroy(new Error('TokenHub request timed out after ' + timeoutMs + 'ms')));
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

/**
 * 方向化 system prompt（复用已实测有效的版本）。
 */
function buildSystemPrompt(source, target) {
  const from = source === 'zh' ? 'Chinese' : 'English';
  const to = target === 'zh' ? 'Chinese' : 'English';
  return 'Translate the following ' + from + ' markdown to ' + to +
    '. Preserve all markdown syntax exactly, including headings, bold, links, images, code blocks, and URLs. Output only the translation.';
}

/**
 * 保守 token 估算：CJK 1 字=1 token，非 CJK 3.5 字符=1 token。
 */
function estimateTokens(text) {
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if ((code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)) {
      cjk++;
    } else {
      other++;
    }
  }
  return Math.ceil(cjk + other / 3.5);
}

/**
 * 清洗模型输出：trim；剥掉整体包裹的代码围栏（仅当输入不是围栏代码块）；剥掉行首标签。
 */
function cleanOutput(content, input) {
  let text = String(content).trim();

  const labelMatch = text.match(/^(translation|译文|翻译)\s*[:：]\s*/i);
  if (labelMatch) {
    text = text.slice(labelMatch[0].length).trim();
  }

  const inputLooksFenced = /^\s*```/.test(input);
  if (!inputLooksFenced && text.startsWith('```') && text.endsWith('```')) {
    const body = text.slice(3, -3);
    const firstNewline = body.indexOf('\n');
    if (firstNewline !== -1) {
      text = body.slice(firstNewline + 1).trim();
    }
  }

  return text;
}

function countFences(text) {
  const matches = String(text).match(/^```/gm);
  return matches ? matches.length : 0;
}

/**
 * 运行时完整性校验。
 * md 片段由服务端原样插回，模型碰不到真实 URL；模型能改的只有 text 片段译文。
 * 所以只校验：译文里没有凭空出现的 URL（防幻觉链接）+ 围栏代码块数不变。
 *
 * 不再对整篇重跑 URL 正则做多重集合比较：URL 与译文相邻时，模型多一个标点、
 * 少一个空格都会让贪婪匹配把标点/文字吞进 URL，产生假阳性（w2 文章被判
 * `URL set changed` 的成因之一）。真实 URL 由 restoreUrls 逐字插回，不需要再比。
 * 返回 null 表示通过，否则返回失败原因字符串。
 */
function assertMarkdownIntegrity(input, output, translatedTextParts) {
  for (let i = 0; i < translatedTextParts.length; i++) {
    const invented = String(translatedTextParts[i]).match(URL_REGEX) || [];
    if (invented.length > 0) {
      return 'URL set changed: translated text introduced ' + invented[0];
    }
  }
  if (countFences(input) !== countFences(output)) {
    return 'fenced code block count changed';
  }
  return null;
}

/**
 * 按 Markdown 里的 URL / 图片 / 链接语法切段：md 片段原样保留，text 片段送模型。
 * text 片段用唯一序号分隔符拼接（含空片段），返回 { textToTranslate, segments }。
 *
 * 旧实现只把非空 text 片段用同一个 ☜S☞ 拼接，两处会丢 URL：
 * 1) 模型 trim 掉 textOnly 首尾空格 → 译文和相邻 URL 粘连（`https://a.com 和 ...` 变成
 *    `https://a.com和...`），URL 多重集合两边对不上，整篇被判 `URL set changed`；
 * 2) 重复分隔符被模型合并后会少一个 text 片段，后续片段整体错位。
 * 现在保留空片段（边界不受整体 trim 影响）+ 唯一序号（可按序号回填）。
 */
function protectUrls(text) {
  const source = String(text);
  const segments = [];
  let lastIndex = 0;
  let match;

  URL_REGEX.lastIndex = 0;
  while ((match = URL_REGEX.exec(source)) !== null) {
    segments.push({ type: 'text', value: source.slice(lastIndex, match.index) });
    segments.push({ type: 'md', value: match[0] });
    lastIndex = match.index + match[0].length;
  }
  segments.push({ type: 'text', value: source.slice(lastIndex) });

  const textParts = segments.filter((segment) => segment.type === 'text').map((segment) => segment.value);
  let textToTranslate = textParts[0];
  for (let i = 1; i < textParts.length; i += 1) {
    textToTranslate += textSeparator(i) + textParts[i];
  }

  return { textToTranslate: textToTranslate, segments: segments };
}

/**
 * 把译文按分隔符序号回填到 text 片段，md 片段原样插回原位置。
 * 某个 text 片段的分隔符丢失/重复时回退成原文（URL 永不丢，最多该片段译文缺失）。
 */
function restoreUrls(translatedText, segments) {
  const pieces = String(translatedText).split(TEXT_SEP_RE);
  const translatedParts = [pieces[0] === undefined ? '' : pieces[0]];
  for (let i = 1; i + 1 < pieces.length; i += 2) {
    const index = Number(pieces[i]);
    if (Number.isInteger(index) && index >= 1) translatedParts[index] = pieces[i + 1];
  }

  let textIndex = 0;
  let result = '';
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment.type === 'md') {
      result += segment.value;
      continue;
    }
    const translatedPart = translatedParts[textIndex];
    result += typeof translatedPart === 'string' ? translatedPart : segment.value;
    textIndex += 1;
  }
  return { text: result, textParts: translatedParts };
}

/**
 * TokenHub 错误 → 结构化云函数错误。
 */
function mapTokenHubError(httpStatus, body, headers) {
  const errBody = (body && body.error) || {};
  const code = errBody.code ? String(errBody.code) : '';
  const requestId = (body && body.request_id) || errBody.request_id || '';

  const base = { requestId: requestId };

  if (httpStatus === 400) {
    if (code === '400003') {
      return fail('too_long', code, 'Input exceeds model token limit', base);
    }
    if (code === '400001' || code === '400002') {
      return fail('bad_request', code, 'TokenHub bad request: ' + code, base);
    }
    if (code === '400004' || code === '400005' || code === '400006') {
      return fail('bad_request', code, 'Model unavailable: ' + code, base);
    }
    return fail('bad_request', code || 'HTTP_400', errBody.message || 'TokenHub bad request', base);
  }

  if (httpStatus === 401) {
    return fail('auth', code || 'HTTP_401', 'TokenHub auth failed: ' + (code || 'HTTP_401'), base);
  }

  if (httpStatus === 402) {
    return fail('quota', code || 'HTTP_402', 'TokenHub quota exhausted: ' + (code || 'HTTP_402'), base);
  }

  if (httpStatus === 403) {
    return fail('permission', code || 'HTTP_403', 'TokenHub permission denied: ' + (code || 'HTTP_403'), base);
  }

  if (httpStatus === 410) {
    return fail('transient', code || 'HTTP_410', 'TokenHub session expired', Object.assign({ retryable: true }, base));
  }

  if (httpStatus === 413) {
    return fail('too_long', code || 'HTTP_413', 'Request body too large', base);
  }

  if (httpStatus === 429) {
    const retryAfterHeader = headers && headers['retry-after'];
    const retryAfterSec = retryAfterHeader ? parseFloat(retryAfterHeader) : NaN;
    const retryAfterMs = isNaN(retryAfterSec) ? 2000 : Math.round(retryAfterSec * 1000);
    return fail('rate_limit', code || 'HTTP_429', 'TokenHub rate limited: ' + (code || 'HTTP_429'), Object.assign({ retryable: true, retryAfterMs: retryAfterMs }, base));
  }

  if (httpStatus === 451) {
    return fail('bad_request', code || 'HTTP_451', 'Content filtered: ' + (code || 'HTTP_451'), base);
  }

  if (httpStatus === 499) {
    return fail('transient', code || 'HTTP_499', 'Request canceled', Object.assign({ retryable: true }, base));
  }

  if (httpStatus >= 500) {
    return fail('transient', code || 'HTTP_' + httpStatus, 'TokenHub upstream error: ' + httpStatus, Object.assign({ retryable: true }, base));
  }

  if (httpStatus >= 400) {
    return fail('bad_request', code || 'HTTP_' + httpStatus, errBody.message || ('TokenHub error: ' + httpStatus), base);
  }

  return fail('transient', code || 'HTTP_' + httpStatus, errBody.message || ('Unexpected TokenHub status: ' + httpStatus), Object.assign({ retryable: true }, base));
}

/**
 * 翻译单个字段。返回 { translatedText } 或 { skipped:'no_text' } 或 { failure }。
 * 超长判定使用 protectUrls 之后的 textToTranslate（URL 不送模型，不应计入预算）。
 */
async function translateField(text, source, target) {
  const protectedResult = protectUrls(text);
  const translatable = protectedResult.textToTranslate.replace(TEXT_SEP_RE, '').trim();
  if (translatable.length === 0) {
    return { skipped: 'no_text', translatedText: text };
  }

  const tokenCount = estimateTokens(protectedResult.textToTranslate);
  if (tokenCount > MAX_INPUT_TOKENS) {
    return {
      failure: fail('too_long', 'INPUT_TOO_LONG', 'Input exceeds model token limit (' + tokenCount + ' > ' + MAX_INPUT_TOKENS + ')'),
    };
  }

  const apiKey = process.env.TOKENHUB_API_KEY;
  if (!apiKey) {
    return { failure: fail('config', 'MISSING_API_KEY', 'TOKENHUB_API_KEY is not set') };
  }

  const payload = {
    model: TOKENHUB_MODEL,
    stream: false,
    messages: [
      { role: 'system', content: buildSystemPrompt(source, target) },
      { role: 'user', content: protectedResult.textToTranslate },
    ],
  };

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ' + apiKey,
  };

  let response = null;
  let failure = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await postJson(TOKENHUB_HOST, TOKENHUB_PATH, headers, payload, TOKENHUB_TIMEOUT_MS);
    } catch (err) {
      failure = fail('transient', 'NETWORK_ERROR', err.message, { retryable: true });
      console.error('[gm-forum-translate]', JSON.stringify({ kind: failure.kind, code: failure.code, source: source, target: target, textLength: text.length, message: failure.error }));
      return { failure: failure };
    }

    if (response.status === 200) {
      failure = null;
      break;
    }

    failure = mapTokenHubError(response.status, response.body, response.headers);

    // 仅 429 退避重试 1 次（抖动防 thundering herd）；其余错误原样返回。
    if (failure.kind === 'rate_limit' && attempt === 0) {
      const retryAfterMs = typeof failure.retryAfterMs === 'number' ? failure.retryAfterMs : 0;
      const waitMs = Math.min(retryAfterMs, 2000) + Math.random() * 300;
      console.error('[gm-forum-translate]', JSON.stringify({ retry: 1, kind: failure.kind, code: failure.code, requestId: failure.requestId }));
      await sleep(waitMs);
      continue;
    }
    break;
  }

  if (!response || response.status !== 200) {
    console.error('[gm-forum-translate]', JSON.stringify({ kind: failure.kind, code: failure.code, requestId: failure.requestId, source: source, target: target, textLength: text.length, message: failure.error }));
    return { failure: failure };
  }

  const choice = response.body && response.body.choices && response.body.choices[0];
  const rawContent = choice && choice.message && choice.message.content;
  if (typeof rawContent !== 'string') {
    const malformed = fail('upstream', 'MALFORMED_RESPONSE', 'Malformed TokenHub response', { requestId: response.body && response.body.request_id });
    console.error('[gm-forum-translate]', JSON.stringify({ kind: malformed.kind, code: malformed.code, requestId: malformed.requestId, source: source, target: target, textLength: text.length }));
    return { failure: malformed };
  }

  const cleaned = cleanOutput(rawContent, protectedResult.textToTranslate);
  const restored = restoreUrls(cleaned, protectedResult.segments);

  const integrityError = assertMarkdownIntegrity(text, restored.text, restored.textParts);
  if (integrityError) {
    const integrityFailure = fail('integrity', 'MARKDOWN_INTEGRITY', 'Markdown integrity check failed: ' + integrityError, { requestId: response.body && response.body.request_id });
    console.error('[gm-forum-translate]', JSON.stringify({ kind: integrityFailure.kind, code: integrityFailure.code, requestId: integrityFailure.requestId, source: source, target: target, textLength: text.length, detail: integrityError }));
    return { failure: integrityFailure };
  }

  return { translatedText: restored.text };
}

exports.main = async (event) => {
  const { text, fields, source, target } = event || {};

  if (['zh', 'en'].indexOf(source) === -1 || ['zh', 'en'].indexOf(target) === -1) {
    return fail('bad_request', 'INVALID_LANG', 'source and target must be "zh" or "en"');
  }

  // 多字段形态：{ fields: { title, content }, source, target }
  if (fields && typeof fields === 'object') {
    const resultFields = {};
    const failures = [];
    let processed = 0;
    const keys = ['title', 'content'];

    // 严格串行：先 title 再 content；单字段失败不中断另一个字段。
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const value = fields[key];
      if (typeof value !== 'string' || value.trim().length === 0) {
        continue;
      }
      processed++;

      if (source === target) {
        resultFields[key] = { translatedText: value };
        continue;
      }

      const outcome = await translateField(value, source, target);
      if (outcome.failure) {
        failures.push(Object.assign({ field: key }, outcome.failure));
        continue;
      }
      if (outcome.skipped === 'no_text') {
        continue;
      }
      resultFields[key] = { translatedText: outcome.translatedText };
    }

    if (processed === 0) {
      return fail('bad_request', 'EMPTY_FIELDS', 'fields must contain a non-empty title or content');
    }

    return { fields: resultFields, failures: failures };
  }

  // 单字段形态：{ text, source, target }（评论/用户名等）
  if (typeof text !== 'string' || text.trim().length === 0) {
    return fail('bad_request', 'EMPTY_TEXT', 'text must be a non-empty string');
  }

  if (source === target) {
    return ok(text);
  }

  const outcome = await translateField(text, source, target);
  if (outcome.failure) {
    return outcome.failure;
  }
  if (outcome.skipped === 'no_text') {
    return ok(text, 'no_text');
  }
  return ok(outcome.translatedText);
};

exports.protectUrls = protectUrls;
exports.restoreUrls = restoreUrls;
