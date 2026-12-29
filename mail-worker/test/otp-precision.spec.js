import { describe, it, expect } from 'vitest';
import aiService from '../src/service/ai-service.js';
import { settingConst } from '../src/const/entity-const.js';

const codeOf = async (text, subject = '') => (await aiService.extract(
	{ env: {} }, { from: {}, subject, text }, { aiCode: settingConst.aiCode.RULE_ONLY })).code;

describe('只有弱关键词时,句中的串不算码', () => {
	it.each([
		'Sign in to see 125000 new jobs',
		'Confirm your flight AB1234 on gate 12',
		'Verify your account. Member since 1999. ID 77812345',
		'Login today and 88213 people will see you.',
		'请确认您的航班 CA1234'
	])('%s', async (text) => {
		expect(await codeOf(text)).toBe('');
	});

	it.each([
		['名词紧邻', 'Utilisez le code 482913 pour vous connecter.', '482913'],
		['名词紧邻(西)', 'Introduce el código 482913 para continuar.', '482913'],
		['名词紧邻(韩)', '코드 482913 를 입력하세요. 인증', '482913'],
		['名词 + 冒号', 'Code: AB12CD', 'AB12CD'],
		['同句名词 + 冒号', 'Please use this code to verify your email: 482913', '482913'],
		['同句名词 + is', 'The code to sign in is 482913.', '482913'],
		['系动词(德)', 'Dein Code lautet 482913', '482913'],
		['独占一行', 'Please confirm your sign in.\nAB12CD', 'AB12CD']
	])('%s', async (_name, text, expected) => {
		expect(await codeOf(text)).toBe(expected);
	});
});

describe('另有归属的「code / ID / number」', () => {
	it.each([
		'Error code: 500123',
		'Your error code is 500123. Please log in again.',
		'Status code: 200456. Verify the request.',
		'Confirm your zip code: 94103',
		'Confirm your postal code is 560001',
		'Verify your country code: 0044123',
		'Verify the area code: 41555',
		'Confirm product code: AB1234',
		'Confirm item code: 778812',
		'Sign in and use discount code: SAVE2025X',
		'Your referral code is FRIEND42, share it to verify.',
		'Confirm your tracking code: 88213456',
		'Verify your customer ID: 77812345',
		'Verify your account number: 77812345',
		'Confirm user ID: 77812345',
		'Confirm member number: 77812345',
		'Please verify case number: 77812345',
		'登录失败,错误代码:500123',
		'请确认您的邮政编码:100084',
		'ログインできません。エラーコード: 500123',
		'ご確認ください。郵便番号: 1000001',
		'Confirma tu código postal: 28013',
		'Confirmez votre code postal : 75001',
		'Confirmez avec le code promo: ETE2025X',
		'Anmelden fehlgeschlagen. Fehlercode: 500123'
	])('%s', async (text) => {
		expect(await codeOf(text)).toBe('');
	});
});

describe('主题有强关键词、正文只有一个独占一行的码', () => {
	const subject = 'Your verification code';
	const filler = 'Hello, thanks for joining us. Here is what you asked for, please type it into the page you came from.';

	it.each([
		['纯数字', `${filler}\n\n482913\n\nBye`, '482913'],
		['字母数字', `${filler}\nA7K9Q2\nBye`, 'A7K9Q2'],
		['年份不算候选', `${filler}\n482913\nBye\n2026`, '482913']
	])('%s', async (_name, text, expected) => {
		expect(await codeOf(text, subject)).toBe(expected);
	});

	it.each([
		['两个候选', `${filler}\n482913\nor\n771234`],
		['句中数字', `${filler} We helped 482913 people.`],
		['负向标签', `${filler}\nOrder number:\n48291377`],
		['只有年份', `${filler}\n2026`]
	])('%s → 空', async (_name, text) => {
		expect(await codeOf(text, subject)).toBe('');
	});

	it('主题只有弱关键词时不放行', async () => {
		expect(await codeOf(`${filler}\n482913`, 'Please verify')).toBe('');
	});
});

describe('重叠的强词组', () => {
	it.each([
		'Votre code de vérification est 482913.',
		'Il tuo codice di verifica è 482913.'
	])('%s 按强关键词认(分组写法只有强关键词能担保)', async (text) => {
		expect(await codeOf(text.replace('482913', '482 913'))).toBe('482913');
	});
});

describe('裸 PIN', () => {
	it.each(['PIN: 1234', 'PIN is 1234', 'Your PIN: 1234'])('%s', async (text) => {
		expect(await codeOf(text)).toBe('1234');
	});

	it('词内的 pin 不算', async () => {
		expect(await codeOf('The spin is 1234 rpm.')).toBe('');
	});
});

describe('性能', () => {
	const now = async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
		return Date.now();
	};

	it.each([
		['大量独占行', '1234\n', 'Your verification code'],
		['大量负向行', 'order\n12345\n', 'Your verification code'],
		['同句名词回看', 'verify code x 12345 ', '']
	])('200KB %s 在 50ms 内完成', async (_name, unit, subject) => {
		const text = unit.repeat(Math.ceil(200_000 / unit.length));
		await codeOf('Your verification code is 482913.');
		const started = await now();
		await codeOf(text, subject);
		const elapsed = (await now()) - started;
		console.log(`[otp-perf] ${_name}: ${elapsed}ms`);
		expect(elapsed).toBeLessThan(50);
	});
});

describe('指令句式:用 / 输入这个数字来登录或验证', () => {
	it.each([
		'Use 482913 to sign in.',
		'Enter 482913 to verify your account.',
		'482913 to verify your email',
		'To confirm your email, type 482913 below.',
		'请输入 482913 完成验证',
		'使用482913登录您的账号'
	])('%s', async (text) => {
		expect(await codeOf(text)).toBe('482913');
	});

	it.each([
		'Use SAVE2025 to confirm your order.',
		'We used 482913 servers to verify the result.',
		'Join 125000 to sign in and win.',
		'Enter 482913 draws today. Sign in now.'
	])('%s → 空', async (text) => {
		expect(await codeOf(text)).toBe('');
	});
});

describe('候选边界:逐格与分组', () => {
	const cells = (code, tag) => `<p>Your verification code</p>${tag === 'td'
		? `<table><tr>${[...code].map(c => `<td>${c}</td>`).join('')}</tr></table>`
		: `<p>${[...code].map(c => `<span>${c}</span>`).join('')}</p>`}`;
	const htmlCode = async (html, subject = '') => (await aiService.extract(
		{ env: {} }, { from: {}, subject, text: '', html }, { aiCode: settingConst.aiCode.RULE_ONLY })).code;

	it.each(['td', 'span'])('%s 逐格码不吞下一段的有效期', async (tag) => {
		expect(await htmlCode(`${cells('482913', tag)}<p>5 minutes left</p>`)).toBe('482913');
		expect(await htmlCode(`${cells('482913', tag)}<p>10 minutes left</p>`)).toBe('482913');
	});

	it.each(['td', 'span'])('%s 逐格的字母数字混合码', async (tag) => {
		expect(await htmlCode(cells('A7K9Q2', tag))).toBe('A7K9Q2');
	});

	// 小写格不收(普通英文里的 `it’s` / `a 3 x 4` 会被当成格),但相邻有小写格时整串放弃,
	// 宁可为空也不存一个截短的残码。
	it.each(['td', 'span'])('%s 逐格码挨着小写格时不截成残码', async (tag) => {
		expect(await htmlCode(cells('A7K9q2', tag))).toBe('');
		expect(await htmlCode(cells('a7K9Q2', tag))).toBe('');
	});

	it.each(['td', 'span'])('%s 逐格码下一段是中文有效期或编号说明', async (tag) => {
		expect(await htmlCode(`${cells('482913', tag)}<p>5分钟内有效</p>`)).toBe('482913');
		expect(await htmlCode(`${cells('482913', tag)}<p>1. Do not share this code.</p>`)).toBe('482913');
		expect(await htmlCode(`${cells('482913', tag)}<p>I'm having trouble signing in</p>`)).toBe('482913');
	});

	it.each(['td', 'span'])('%s 超过八格的长串不截出前八位', async (tag) => {
		expect(await htmlCode(cells('A7Q2B9C4D6', tag))).toBe('');
		expect(await htmlCode(cells('a7q2b9c4d6', tag))).toBe('');
	});

	it.each([
		['分组码后接中文有效期', 'Your verification code\n\n482 913\n\n5分钟内有效', '482913'],
		['缩写里的字母不当首格', 'Your verification code: it’s 4 8 2 9 1 3 .', '482913'],
		['说明文字里的单字母', 'Enter your verification code using a 3 x 4 keypad.\n\n482913', '482913']
	])('普通正文不被拼进逐格码:%s', async (_name, text, expected) => {
		expect(await codeOf(text)).toBe(expected);
	});

	it.each([
		['末格后带标点', 'Your verification code\n4\n8\n2\n9\n1\n3 .'],
		['空格与换行混排', 'Your verification code\n4 8 2 9\n1 3'],
		['一行一位后接有效期', 'Your verification code\n4\n8\n2\n9\n1\n3\n5 minutes left']
	])('逐格码取完整一串:%s', async (_name, text) => {
		expect(await codeOf(text)).toBe('482913');
	});

	it('更长的分组数字不截成短码', async () => {
		expect(await codeOf('Your OTP for user 123 456 789 is 482913.')).toBe('482913');
		expect(await codeOf('Your OTP reference 1234 5678 9012')).toBe('');
	});

	it('主题点明用途、正文独行 G- 码', async () => {
		expect(await codeOf('Hello there, welcome.\nG-482913\nThanks', 'Your Google verification code')).toBe('482913');
	});
});
