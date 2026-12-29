import emailUtils from '../utils/email-utils';
import { settingConst } from '../const/entity-const';
import otpLexicon from './otp-lexicon';

// 摄取链上的双字段提取管线(决策卡 §3.1)。确定性优先、AI 补位。
//
// 为什么确定性层在前:Workers AI 的免费额度是**账户级**硬顶(超出即 429/3036),
// 而防注入要求 AI 的输出必须能在原文里逐字找到 —— 这个回验本身就依赖确定性抽出的
// 候选集。既然确定性层无论如何都得存在,让它先跑不增加任何工程量,却省掉全部额度。
//
// 这里是收信路径:任何一条失败路径都必须落回确定性结果并继续落库,不能抛给调用方,
// 更不能让 AI 卡住邮件入库(故 AI 调用带超时)。

const AI_INPUT_LIMIT = 6000;
const AI_TIMEOUT_MS = 5000;
const NEIGHBORHOOD = 80;
const STRONG_DISTANCE = 40;

// 失败分类。运维侧要能分辨「规则没识别出来」和「AI 已经挂了一周」,
// 所以七条路径各自计数,不合并成一个 catch。
export const extractFailure = {
	AI_UNBOUND: 'ai_unbound',
	AI_RATE_LIMITED: 'ai_rate_limited',
	AI_TIMEOUT: 'ai_timeout',
	AI_BAD_JSON: 'ai_bad_json',
	AI_INDEX_OUT_OF_RANGE: 'ai_index_out_of_range',
	AI_NOT_IN_SOURCE: 'ai_not_in_source',
	AI_ERROR: 'ai_error'
};

// 「≥6 位十进制数字」是 NIST SP 800-63B 的下限表述,而 800-63-4 明确承认 Base64 等
// 可打印 ASCII 形态,所以候选不能限定纯数字。开源实现一致收敛在 4-8 位。
const CODE_MIN = 4;
const CODE_MAX = 8;

// 意图闸门 + 邻近打分的关键词(参考 otp-detector 的 positive/negative/neighborhood 结构)。
// 强关键词 = 明确指向一次性口令;弱关键词 = 可能只是路过的「验证」字样。
const LINK_POSITIVE = [
	'verify', 'verification', 'confirm', 'confirmation', 'activate', 'activation',
	'validate', 'magic', 'one-time', 'onetime', 'otp', 'signin', 'sign-in',
	'passwordless', 'authorize', 'validation',
	'验证', '激活', '确认'
];
const LINK_NEGATIVE = [
	'unsubscribe', 'opt-out', 'optout', 'preferences', 'privacy', 'terms', 'policy',
	'legal', 'imprint', 'facebook.com', 'twitter.com', 'x.com', 'instagram.com',
	'linkedin.com', 'youtube.com', 'weibo.com', 't.me', 'mailto:',
	'退订', '取消订阅', '隐私', '条款'
];

const metrics = {
	counters: {},
	record(reason) {
		// 指标只记原因与计数 —— 邮件正文一个字都不进这里。
		this.counters[reason] = (this.counters[reason] || 0) + 1;
	},
	reset() {
		this.counters = {};
	}
};

class AiTimeoutError extends Error {}

function withTimeout(promise, ms) {
	let timer;
	const timeout = new Promise((_, reject) => {
		timer = setTimeout(() => reject(new AiTimeoutError('workers ai timeout')), ms);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function classifyAiError(e) {
	if (e instanceof AiTimeoutError) return extractFailure.AI_TIMEOUT;
	const status = e?.status ?? e?.code;
	const message = String(e?.message || '');
	// 3036 = Workers AI 账户额度耗尽,HTTP 429。它和「AI 坏了」是两件事:
	// 前者管理员该去看用量,后者该去看日志。
	if (status === 429 || /\b429\b|\b3036\b|rate.?limit|quota/i.test(message)) {
		return extractFailure.AI_RATE_LIMITED;
	}
	return extractFailure.AI_ERROR;
}

// ── 归一化 ──
// 两层,偏移量必须对齐:canonical 是取值用的文本(全角→半角、阿拉伯/波斯数字→0-9,
// 即用户该粘贴的形态);fold 只给关键词匹配用(去重音 + 小写),逐字符替换、长度不变。
function canonical(text) {
	return text
		.normalize('NFKC')
		.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, d => String(d.charCodeAt(0) & 0xf));
}

const foldCache = new Map();

function foldChar(ch) {
	let folded = foldCache.get(ch);
	if (folded === undefined) {
		const base = ch.normalize('NFD').replace(/\p{M}/gu, '');
		folded = base.length === 1 ? base : ch;
		foldCache.set(ch, folded);
	}
	return folded;
}

// 只折叠拉丁扩展区:日文浊点、韩文字母分解后意义就变了。
// 先折叠再小写 —— `İ` 直接 toLowerCase 会变成两个码元,后面的偏移全部错位。
function fold(text) {
	return text.replace(/[\u00c0-\u024f\u1e00-\u1eff]/g, foldChar).toLowerCase();
}

// ── 词表编译 ──
// 拉丁/西里尔字母表(折叠后)与数字:这些语言词与词之间有分隔,关键词要按边界匹配。
const WORD_CHAR = 'a-z0-9\\u00df-\\u024f\\u0400-\\u04ff';
const IS_WORD_CHAR = new RegExp(`[${WORD_CHAR}]`);

function compileList(groups) {
	const bounded = [];
	const loose = [];
	// 长词在前:同一起点上优先命中更完整的那个。
	const words = Object.values(groups).flat().sort((a, b) => b.length - a.length);
	for (const word of words) {
		const open = word.endsWith('*');
		const folded = fold(canonical(open ? word.slice(0, -1) : word));
		const escaped = folded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const head = IS_WORD_CHAR.test(folded[0]) ? `(?<![${WORD_CHAR}])` : '';
		const tail = !open && IS_WORD_CHAR.test(folded[folded.length - 1]) ? `(?![${WORD_CHAR}])` : '';
		(head || tail ? bounded : loose).push(`${head}${escaped}${tail}`);
	}
	return [bounded, loose].filter(list => list.length).map(list => new RegExp(list.join('|'), 'g'));
}

let lexicon;

// 惰性编译:词表写坏时异常落在 extract() 的 catch 里,而不是让整个 Worker 起不来。
function compiledLexicon() {
	lexicon ||= {
		strong: compileList(otpLexicon.strong),
		weak: compileList(otpLexicon.weak),
		negative: compileList(otpLexicon.negative),
		codeNoun: compileList(otpLexicon.codeNoun)
	};
	return lexicon;
}

// 每段文本对每类词只扫一次,之后按位置二分 —— 逐候选重扫在长正文上是秒级耗时。
function findAll(folded, patterns) {
	const found = [];
	for (const pattern of patterns) {
		pattern.lastIndex = 0;
		let last;
		for (let match = pattern.exec(folded); match; match = pattern.exec(folded)) {
			const to = match.index + match[0].length;
			// 重叠的词组并成一段:否则 `votre code` 会吃掉 `code de vérification` 的开头,长词组再也匹配不到。
			if (last && match.index < last.to) last.to = Math.max(last.to, to);
			else found.push(last = { at: match.index, to });
			pattern.lastIndex = match.index + 1;
		}
	}
	return found.sort((a, b) => a.at - b.at);
}

// 第一个起点不小于 position 的命中下标。
function lowerBound(found, position) {
	let low = 0;
	let high = found.length;
	while (low < high) {
		const mid = (low + high) >> 1;
		if (found[mid].at < position) low = mid + 1;
		else high = mid;
	}
	return low;
}

// 返回离 [start, end) 最近的命中。同一类里的两组正则命中的字符集不同,彼此不重叠,
// 所以只需看插入点两侧。
function nearest(found, start, end) {
	const index = lowerBound(found, start);
	let best = { distance: Infinity, to: -1 };
	for (const hit of [found[index - 1], found[index]]) {
		if (!hit) continue;
		const distance = hit.at >= end ? hit.at - end : (hit.to <= start ? start - hit.to : 0);
		if (distance < best.distance) best = { distance, to: hit.to };
	}
	return best;
}

// 候选三种形态,按顺序尝试:
//   逐字拆开(`<td>` 一行一位 / `<span>` 空格隔开) · 分组(`482 913` / `4829 1357`) · 连续串(最多一个连字符)。
// 逐格:每格一个大写字母或数字,格间是空格或换行,可混排。小写不收 —— 普通英文里的
// `it’s` / `a 3 x 4 keypad` 会被拼成码;挨着小写格的逐格串由 partOfLongerRun 整串放弃。
// 换行后的单字符只有后面是行尾(可带句末标点)或下一格时才算格 —— 否则它是下一段
// 「5 minutes left」「5分钟内有效」「1. Do not share」的开头;末格后的句号不能让最后一格掉队。
// 三组以上的长编号整串吃下,由长度上限淘汰,免得剩下的一组单独冒充验证码。
// `2026-08-25` / `555-987-6543` 这类结构整体匹配不上,不需要额外的日期/电话正则。
const lineCellEnd = (cell) => String.raw`(?=[ \t]*(?:[.,;:!?。，；：！？)]+[ \t]*)?(?:\n|$)|[ \t]{1,3}${cell}(?:[ \t\n]|$))`;
const SPLIT_CELL = String.raw`[A-Z0-9](?![A-Za-z0-9-])`;
const NEXT_CELL = String.raw`(?: {1,3}${SPLIT_CELL}|[ \t]*\n{1,2}[ \t]*${SPLIT_CELL}${lineCellEnd('[A-Z0-9]')})`;
const CODE_CANDIDATE = new RegExp(String.raw`(?<![A-Za-z0-9-])(?:([A-Z0-9]${NEXT_CELL}{3,7})|(\d{3,4}(?: \d{3,4}){2,}|\d{3} \d{3}|\d{4} \d{4})|([A-Za-z0-9]{2,8}(?:-[A-Za-z0-9]{2,8})?))(?![A-Za-z0-9-])`, 'g');
// 分组 / 逐格之后还能接上一格,说明只截到了更长一串的一段。
const TRAILING_CELL = new RegExp(String.raw`^(?: {1,3}\d|[ \t]*\n{1,2}[ \t]*${SPLIT_CELL}${lineCellEnd('[A-Z0-9]')})`);
// 逐格串之后还有任意大小写的单格(第九格、小写格):匹配只取到了前缀,整串放弃。
const ANY_CELL = String.raw`[A-Za-z0-9](?![A-Za-z0-9'’-])`;
const SPLIT_TAIL = new RegExp(String.raw`^(?: {1,3}${ANY_CELL}|[ \t]*\n{1,2}[ \t]*${ANY_CELL}${lineCellEnd('[A-Za-z0-9]')})`);

// Google 的 `G-482913`:前缀不属于要粘贴的内容。换成等长空格,偏移不变。
const GOOGLE_PREFIX = /(?<![A-Za-z0-9-])G-(?=\d{4,8}(?![A-Za-z0-9-]))/g;

function isYear(value) {
	return /^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= 2099;
}

function insideUrl(text, start, end) {
	const before = text[start - 1];
	const after = text[end];
	if (before && '/=?&'.includes(before)) return true;
	if (after && '/=?&'.includes(after)) return true;
	// `example.com/x` 里的片段:紧跟一个点再接字母数字,说明还在域名/路径中间。
	if (after === '.' && /[A-Za-z0-9]/.test(text[end + 1] || '')) return true;
	return false;
}

// 带货币符号/单位、或小数与千分位里的数字是金额,不是码。
function isAmount(text, start, end) {
	const before = text.slice(Math.max(0, start - 5), start);
	const after = text.slice(end, end + 5);
	return /(?:[$€£¥₹₽₩]|\b(?:usd|eur|gbp|cny|rmb|jpy))\s*$|\d[.,]$/i.test(before)
		|| /^\s*(?:[€₽₩元円원]|(?:usd|eur|gbp|cny|rmb|jpy)\b)/i.test(after);
}

// 分组/拆字形态的两侧还挨着格,说明只截到了更长一串(电话、卡号、逐格长串)的一段。
// 行首的小写单格(`a 7 K 9 Q 2` / td 一行一个 `a`)也算:正则不收小写,起点会落在它后面。
function partOfLongerRun(text, start, end, split) {
	const tail = text.slice(end, end + 8);
	return /\d {1,3}$|(?:^|\n)[A-Za-z0-9]\n{1,2}$|(?:^|\n)[a-z] {1,3}$/.test(text.slice(Math.max(0, start - 5), start))
		|| TRAILING_CELL.test(tail)
		|| (split && SPLIT_TAIL.test(tail));
}

// 正文经 formatText 后每行已去掉首尾空白,只看紧邻的两个字符即可 —— 整行回扫在超长单行上是二次耗时。
function aloneOnLine(text, start, end) {
	return (start === 0 || text[start - 1] === '\n') && (end === text.length || text[end] === '\n');
}

// 与负向短语重叠的正向词不作数:`error code is` 里的 `code is` 说的是错误码。
function withoutOverlap(hits, negativeHits) {
	return hits.filter(hit => {
		const negative = negativeHits[lowerBound(negativeHits, hit.to) - 1];
		return !negative || negative.to <= hit.at;
	});
}

// 归一化并把三类词各扫一次;一段文本只做一遍,后面的判断都按位置查。
function prepare(input) {
	const text = canonical(input).replace(GOOGLE_PREFIX, '  ');
	const folded = fold(text);
	const words = compiledLexicon();
	// `in order to` 是「为了」,不是订单。
	const negativeHits = findAll(folded.replace(/\bin order to\b/g, m => ' '.repeat(m.length)), words.negative);
	return {
		text,
		folded,
		negativeHits,
		strongHits: withoutOverlap(findAll(folded, words.strong), negativeHits),
		weakHits: withoutOverlap(findAll(folded, words.weak), negativeHits),
		nounHits: withoutOverlap(findAll(folded, words.codeNoun), negativeHits)
	};
}

// 名词与候选直接相连(可夹冒号或系动词),或同一句里名词在前且候选紧跟冒号 / is。
function labelledByNoun(folded, nounHits, start) {
	const noun = nounHits[lowerBound(nounHits, start) - 1];
	if (!noun || noun.to > start || start - noun.to > NEIGHBORHOOD) return false;
	const gap = folded.slice(noun.to, start);
	return /^\s*(?:(?:is|lautet|es|est|e|adalah)(?![a-z]))?\s*[:=(]?\s*$/.test(gap)
		|| (!/[.!?。\n]/.test(gap) && /(?::|\bis)\s*$/.test(gap));
}

// 「Use 482913 to sign in」「请输入 482913 完成验证」:句子本身就在指示用户拿这串数字去验证,
// 不需要出现「码」字。只认纯数字 —— `Use SAVE2025 to confirm your order` 是促销。
const INSTRUCT_BEFORE = /(?:^|[^a-z])(?:use|enter|type|input|insert)\s+$|(?:输入|輸入|使用|填写|填寫)\s*$/;
const INSTRUCT_AFTER = /^\s+to (?:verify|confirm|sign ?in|log ?in|authenticate|activate)(?![a-z])|^\s*(?:以|来|來|进行|進行|完成)?(?:验证|驗證|登录|登錄|登入|确认|確認)/;
const INSTRUCT_PURPOSE = /(?:^|[^a-z])to (?:verify|confirm|sign ?in|log ?in|authenticate|activate)(?![a-z])[^.!?\n]*$/;

function instructed(folded, start, end) {
	const before = folded.slice(Math.max(0, start - NEIGHBORHOOD), start);
	const after = folded.slice(end, end + NEIGHBORHOOD);
	if (INSTRUCT_BEFORE.test(before)) return INSTRUCT_AFTER.test(after) || INSTRUCT_PURPOSE.test(before);
	return /(?:^|[.!?\n]\s*)$/.test(before) && INSTRUCT_AFTER.test(after);
}

// 在一段文本内部找最佳候选。主题与正文各自调用一次,**不拼接** —— 拼起来之后主题末尾
// 紧邻正文开头,主题里的一句「验证码」就会落进正文首个数字的邻域,给它白白背书。
// 分开扫时,一段文本里的关键词只能服务这段文本自己的候选(唯一例外见 `loneBodyCode`)。
function scanForCode({ text, folded, strongHits, weakHits, nounHits, negativeHits }) {
	// 没有任何验证意图的文本不吐码。
	if (!strongHits.length && !weakHits.length) return null;
	const words = compiledLexicon();
	let best = null;

	for (const match of text.matchAll(CODE_CANDIDATE)) {
		const [raw, split, grouped, plain] = match;
		const start = match.index;
		const end = start + raw.length;
		const value = plain ?? raw.replace(/\s+/g, '');
		const chars = value.replace(/-/g, '');

		if (chars.length < CODE_MIN || chars.length > CODE_MAX) continue;
		// 全字母的串在正文里遍地都是,只认「独占一行的 6-8 位大写」这一种。
		const letters = !/\d/.test(chars);
		if (letters && !(/^[A-Z]{6,8}$/.test(value) && aloneOnLine(text, start, end))) continue;
		if (isYear(chars)) continue;
		if (insideUrl(text, start, end) || isAmount(text, start, end)) continue;
		if (!plain && partOfLongerRun(text, start, end, split !== undefined)) continue;

		const strong = nearest(strongHits, start, end);
		const weak = nearest(weakHits, start, end);
		const isStrong = strong.distance <= weak.distance && strong.distance <= NEIGHBORHOOD;
		const positive = strong.distance <= weak.distance ? strong : weak;
		let negative = nearest(negativeHits, start, end);
		// 换行之后的标签说的是它自己那一行(「Your code: 482913⏎Phone: …」),不归属上一行的数字。
		if (negative.distance <= positive.distance && negative.to > end
			&& text.slice(end, end + negative.distance).includes('\n')) {
			negative = nearest(negativeHits.slice(Math.max(0, lowerBound(negativeHits, end) - 1), lowerBound(negativeHits, end)), start, end);
		}

		if (positive.distance > NEIGHBORHOOD) continue;
		// 标签就近归属:离候选更近的那个标签说了算。「验证码 918273。客服电话 555-…」里
		// phone 虽在邻域内,却离另一个数字更近,不该把码判死。
		if (negative.distance <= positive.distance) continue;

		if (!isStrong) {
			// 分组/拆字形态本身就像电话号码,只有强关键词能担保。
			if (!plain) continue;
			// 弱关键词撑不起句子里的串(「Sign in to see 125000 jobs」「flight AB1234」)。
			if (!aloneOnLine(text, start, end) && !labelledByNoun(folded, nounHits, start)
				&& !(/^\d+$/.test(value) && instructed(folded, start, end))) continue;
		}
		// 纯字母码误判面大:要求强关键词写在它前面且很近。
		if (letters && !(isStrong && strong.to <= start && strong.distance <= STRONG_DISTANCE
			&& !findAll(fold(value), [...words.weak, ...words.negative]).length)) continue;

		const rank = [letters ? 0 : 1, isStrong ? 1 : 0, -positive.distance];
		if (!best || compareRank(rank, best.rank) > 0) {
			best = { value, rank, confident: !letters && isStrong && strong.distance <= STRONG_DISTANCE };
		}
	}

	return best;
}

function compareRank(a, b) {
	const index = a.findIndex((item, i) => item !== b[i]);
	return index === -1 ? 0 : a[index] - b[index];
}

// 窄例外:主题带强关键词、正文附近没有任何关键词时,正文里**唯一**一个独占一行的
// 含数字串可以认。句子中间的数字仍然不受主题背书;两个以上说明分不清,一个都不取。
function loneBodyCode({ text, negativeHits }) {
	const found = [];
	let start = 0;
	for (const rawLine of text.split('\n')) {
		const end = start + rawLine.length;
		// G- 前缀已换成等长空格,比对前去掉。
		const line = rawLine.trim();
		const chars = line.replace(/[- ]/g, '');
		if (chars.length >= CODE_MIN && chars.length <= CODE_MAX
			&& /^(?:\d{3} \d{3}|\d{4} \d{4}|[A-Za-z0-9]{2,8}(?:-[A-Za-z0-9]{2,8})?)$/.test(line)
			&& /\d/.test(chars) && !isYear(chars)) {
			const previous = negativeHits[lowerBound(negativeHits, start) - 1];
			if (!previous || start - previous.to > NEIGHBORHOOD) {
				found.push(line.replace(/ /g, ''));
				if (found.length > 1) return null;
			}
		}
		start = end + 1;
	}
	return found.length ? { value: found[0], confident: false } : null;
}

/**
 * 确定性验证码提取:关键词邻近打分 → 负向过滤 → 长度 4-8。词表见 `otp-lexicon.js`。
 * 正文与主题**各自独立**扫描后取优:「【某某】验证码 123456」这类把码放进主题的邮件是
 * 主流形态之一,只扫正文会整类漏掉;而独立扫描又不会让主题的关键词污染正文的候选。
 * 同为高置信时正文优先 —— 正文是发件方写给人读的正式位置,主题可能被截断或加装饰。
 * @returns {{value: string, confident: boolean}}
 */
function deterministicCode(body, subject) {
	const bodyText = prepare(body);
	const subjectText = prepare(subject);
	const fromBody = scanForCode(bodyText);
	const fromSubject = scanForCode(subjectText);

	let best = fromBody;
	if (!best) {
		best = fromSubject;
	} else if (fromSubject && !best.confident && fromSubject.confident) {
		best = fromSubject;
	}
	if (!best && subjectText.strongHits.length) {
		best = loneBodyCode(bodyText);
	}

	return best ? { value: best.value, confident: best.confident } : { value: '', confident: false };
}

// §1.5 不变量 1:协议白名单。`javascript:` / `data:` / `file:` 一律出局,
// 相对地址同样出局(摄取时没有 base URL,解析不出可信绝对地址)。
function isAllowedUrl(href) {
	return /^https?:\/\/[^\s]+$/i.test(href);
}

function longestOpaqueToken(href) {
	let url;
	try {
		url = new URL(href);
	} catch {
		return 0;
	}
	const parts = url.pathname.split('/').filter(Boolean);
	for (const value of url.searchParams.values()) {
		parts.push(value);
	}
	return parts.reduce((max, part) => {
		const alnum = part.replace(/[^A-Za-z0-9]/g, '');
		return /^[A-Za-z0-9._~-]+$/.test(part) ? Math.max(max, alnum.length) : max;
	}, 0);
}

function scoreAnchor(anchor) {
	const href = anchor.href.toLowerCase();
	const text = anchor.text.toLowerCase();

	if (LINK_NEGATIVE.some(k => href.includes(k) || text.includes(k))) {
		return -1;
	}

	let score = 0;
	let url;
	try {
		url = new URL(anchor.href);
	} catch {
		return -1;
	}
	const pathAndQuery = `${url.pathname}${url.search}`.toLowerCase();
	if (LINK_POSITIVE.some(k => pathAndQuery.includes(k))) score += 3;
	if (LINK_POSITIVE.some(k => text.includes(k))) score += 2;

	const token = longestOpaqueToken(anchor.href);
	if (token >= 16) score += 2;
	else if (token >= 10) score += 1;

	return score;
}

/**
 * 确定性链接提取:候选只来自 DOM 锚点,先过协议白名单再打分。
 * @returns {{value: string, confident: boolean}}
 */
function deterministicLink(candidates) {
	let best = null;
	for (const anchor of candidates) {
		const score = scoreAnchor(anchor);
		if (score < 3) continue;
		if (!best || score > best.score) {
			best = { value: anchor.href, score };
		}
	}
	return best ? { value: best.value, confident: best.score >= 5 } : { value: '', confident: false };
}

// IETF draft-wells-origin-bound-one-time-codes-00 §3.2:`One-Time-Code: code=123456; origin=example.com`。
// 草案已过期、无 IETF 背书,所以只当「命中即高置信」的快捷路径,必须假设 99% 邮件没有它。
function oneTimeCodeHeader(email) {
	const headers = Array.isArray(email?.headers) ? email.headers : [];
	const header = headers.find(item => String(item?.key || '').toLowerCase() === 'one-time-code');
	if (!header) return '';
	const match = /(?:^|[;\s])code=([^;\s]+)/i.exec(String(header.value || ''));
	return match ? match[1] : '';
}

function readAiJson(result) {
	const content = typeof result === 'string' ? result : result?.response || '';
	try {
		const json = JSON.parse(content);
		return json && typeof json === 'object' ? json : null;
	} catch {
		return null;
	}
}

const aiService = {
	metrics,

	/**
	 * 摄取链上的唯一提取入口。永不抛给调用方 —— 收信比提取结果重要。
	 * @returns {Promise<{code: string, link: string}>}
	 */
	async extract(c, email, options = {}) {
		try {
			return await this.runPipeline(c, email, options);
		} catch (e) {
			console.error('提取管线异常: ', e);
			return { code: '', link: '' };
		}
	},

	async runPipeline(c, email, options) {
		const mode = options.aiCode;

		if (!this.shouldExtract(mode, options.aiCodeFilter, email)) {
			return { code: '', link: '' };
		}

		// 1. 归一化只做一次,确定性层与 AI 层共用同一份语料与同一份锚点集合,
		//    否则 AI 结果的逐字回验会因为两边文本不同而假失败。
		const subject = email.subject || '';
		const text = emailUtils.formatText(email.text || '');
		const htmlText = emailUtils.htmlToText(email.html || '');
		const body = htmlText || text;
		const anchors = emailUtils.extractAnchors(email.html || '');
		const linkCandidates = anchors.filter(anchor => isAllowedUrl(anchor.href));

		// 2. One-Time-Code 头是**字段级**完成:它只给 code,link 必须继续走后续步骤。
		const headerCode = oneTimeCodeHeader(email);

		// 3. 确定性层,逐字段各自求解。
		const codeHit = headerCode
			? { value: headerCode, confident: true }
			: deterministicCode(body, subject);
		const linkHit = deterministicLink(linkCandidates);

		let code = codeHit.value;
		let link = linkHit.value;

		// 4. AI 补位:仅 OPEN 模式、AI 可用、且该字段仍空或低置信时,逐字段发起。
		if (mode !== settingConst.aiCode.OPEN) {
			return { code, link };
		}

		const ai = c?.env?.ai;
		if (!ai || typeof ai.run !== 'function') {
			// fork 的 wrangler.toml 没有 [ai] 段时走这里。不抛,只标记不可用。
			metrics.record(extractFailure.AI_UNBOUND);
			return { code, link };
		}

		const model = c.env.ai_model || '@cf/meta/llama-3.1-8b-instruct-fast';
		const timeoutMs = options.aiTimeoutMs || AI_TIMEOUT_MS;
		const corpus = body.slice(0, AI_INPUT_LIMIT);

		if (!codeHit.confident && (subject || corpus)) {
			const aiCodeValue = await this.askAiForCode(ai, model, timeoutMs, subject, corpus, body);
			if (aiCodeValue) code = aiCodeValue;
		}

		if (!linkHit.confident && linkCandidates.length > 0) {
			const aiLink = await this.askAiForLink(ai, model, timeoutMs, subject, linkCandidates);
			if (aiLink) link = aiLink;
		}

		return { code, link };
	},

	async askAiForCode(ai, model, timeoutMs, subject, corpus, fullText) {
		let result;
		try {
			result = await withTimeout(ai.run(model, {
				messages: [
					{
						role: 'system',
						content: 'You extract the verification code from an email. Return only JSON like {"code":"12345678"} or {"code":""}. The code must be copied verbatim from the email, be 8 characters or fewer, and contain no spaces. Do not explain.'
					},
					{ role: 'user', content: `Subject: ${subject}\n\n${corpus}` }
				],
				temperature: 0,
				max_tokens: 32
			}), timeoutMs);
		} catch (e) {
			metrics.record(classifyAiError(e));
			return '';
		}

		const json = readAiJson(result);
		if (!json || typeof json.code !== 'string') {
			metrics.record(extractFailure.AI_BAD_JSON);
			return '';
		}
		const value = json.code.trim();
		if (!value) return '';
		if (value.length > CODE_MAX || /\s/.test(value)) {
			metrics.record(extractFailure.AI_BAD_JSON);
			return '';
		}
		// 防注入回验:AI 只能复述原文里已有的东西,不能凭空生成一个码。
		if (!fullText.includes(value)) {
			metrics.record(extractFailure.AI_NOT_IN_SOURCE);
			return '';
		}
		return value;
	},

	async askAiForLink(ai, model, timeoutMs, subject, candidates) {
		// 任务形态是选择题:AI 返回候选下标,拿不到「生成一个 URL」的权力。
		const listing = candidates
			.map((anchor, index) => `${index}. text="${anchor.text}" href="${anchor.href}"`)
			.join('\n');

		let result;
		try {
			result = await withTimeout(ai.run(model, {
				messages: [
					{
						role: 'system',
						content: 'You pick which link in an email is the confirmation link the recipient must click. Answer only with JSON like {"index":0} or {"index":-1} when none of them is. Never invent a URL. Do not explain.'
					},
					{ role: 'user', content: `Subject: ${subject}\n\nLinks:\n${listing}` }
				],
				temperature: 0,
				max_tokens: 16
			}), timeoutMs);
		} catch (e) {
			metrics.record(classifyAiError(e));
			return '';
		}

		const json = readAiJson(result);
		if (!json || typeof json.index !== 'number' || !Number.isInteger(json.index)) {
			metrics.record(extractFailure.AI_BAD_JSON);
			return '';
		}
		if (json.index === -1) return '';
		if (json.index < 0 || json.index >= candidates.length) {
			metrics.record(extractFailure.AI_INDEX_OUT_OF_RANGE);
			return '';
		}
		return candidates[json.index].href;
	},

	shouldExtract(aiCode, aiCodeFilterStr, email) {
		if (aiCode !== settingConst.aiCode.OPEN && aiCode !== settingConst.aiCode.RULE_ONLY) {
			return false;
		}

		const filterList = aiCodeFilterStr ? aiCodeFilterStr.split(',').map(item => item.trim().toLowerCase()).filter(Boolean) : [];

		if (filterList.length === 0) {
			return true;
		}

		const fromEmail = (email.from?.address || '').trim().toLowerCase();
		const fromDomain = emailUtils.getDomain(fromEmail).toLowerCase();

		return filterList.some(item => item === fromEmail || item === fromDomain);
	}
};

export default aiService;
