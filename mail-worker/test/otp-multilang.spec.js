import { describe, it, expect, vi, afterEach } from 'vitest';
import aiService from '../src/service/ai-service.js';
import { settingConst } from '../src/const/entity-const.js';

const RULE_ONLY = { aiCode: settingConst.aiCode.RULE_ONLY };
const run = (email) => aiService.extract({ env: {} }, { from: { address: 'no-reply@example.com' }, subject: '', ...email }, RULE_ONLY);
const codeOf = async (email) => (await run(email)).code;

afterEach(() => vi.restoreAllMocks());

describe('多语言验证码(正例)', () => {
	it.each([
		['zh', '您的验证码是 123456', '123456'],
		['zh-Hant', '您的驗證碼為 482913', '482913'],
		['ja 認証', '認証コード: 482913\nこのコードは10分間有効です', '482913'],
		['ja 確認', '確認コードは 482913 です。', '482913'],
		['ko', '인증번호는 482913 입니다.', '482913'],
		['es', 'Tu código de verificación es 482913.', '482913'],
		['fr', 'Votre code de vérification est 482913.', '482913'],
		['de Bestätigungscode', 'Ihr Bestätigungscode lautet 482913.', '482913'],
		['de Einmalkennwort', 'Dein Einmalkennwort: 482913', '482913'],
		['pt', 'Seu código de verificação é 482913.', '482913'],
		['ru', 'Ваш код подтверждения: 482913', '482913'],
		['it', 'Il tuo codice di verifica è 482913.', '482913'],
		['tr', 'Doğrulama kodunuz: 482913', '482913'],
		['tr 大写', 'DOĞRULAMA KODUNUZ İÇİN: 482913', '482913'],
		['vi', 'Mã xác minh của bạn là 482913.', '482913'],
		['ar', 'رمز التحقق الخاص بك هو 482913', '482913'],
		['ar 阿拉伯数字', 'رمز التحقق الخاص بك هو ٤٨٢٩١٣', '482913'],
		['fa 波斯数字', 'رمز التحقق: ۴۸۲۹۱۳', '482913'],
		['id', 'Kode verifikasi Anda adalah 482913.', '482913'],
		['th', 'รหัสยืนยันของคุณคือ 482913', '482913'],
		['nl', 'Uw verificatiecode is 482913.', '482913'],
		['pl', 'Twój kod weryfikacyjny to 482913.', '482913'],
		['G- 前缀', 'G-482913 is your Google verification code.', '482913'],
		['空格分组', 'Your verification code is 482 913.', '482913'],
		['空格分组 4+4', 'Your verification code is 4829 1357.', '48291357'],
		['连字符保留', 'Your verification code is 482-913.', '482-913'],
		['security code', 'Your security code is A7K9Q2', 'A7K9Q2'],
		['字母数字带连字符', 'confirmation code: X4T-9QZ', 'X4T-9QZ'],
		['纯大写字母独占一行', 'Your verification code is:\nKQTZWB\nIt expires soon.', 'KQTZWB'],
		['全角', '验证码：４８２９１３', '482913'],
		['弱关键词标签 + 4 位', 'Code: 4821', '4821'],
		['your code + 4 位', 'Your code is 4821', '4821'],
		['4 位独占一行', 'Enter the code below\n\n4821\n\nThanks', '4821'],
		['4 位跟在冒号后', 'Please use this code to verify your email: 4821', '4821'],
		['下一行是别的标签', 'Your code: 482913\nPhone: 5551234', '482913'],
		['in order to 不是订单', 'Enter your code 482913 in order to sign in.', '482913'],
		['付款 OTP', 'Your OTP for payment of INR 500 is 482913', '482913'],
		['NFD 重音', 'Tu código de verificación es 482913.'.normalize('NFD'), '482913']
	])('%s', async (_name, text, expected) => {
		expect(await codeOf({ text })).toBe(expected);
	});

	const cells = (tag) => [...'482913'].map((d) => `<${tag}>${d}</${tag}>`);

	it.each([
		['逐格 td', `<p>Your verification code</p><table><tr>${cells('td').join('\n  ')}</tr></table>`],
		['逐字 span', `<p>您的验证码</p><div>${cells('span').join('')}</div>`]
	])('%s', async (_name, html) => {
		expect(await codeOf({ html })).toBe('482913');
	});

	it('主题里的登录码', async () => {
		expect(await codeOf({ subject: '【Foo】482913 是你的登录码', text: '请勿泄露。' })).toBe('482913');
	});
});

describe('多语言验证码(负例:必须为空)', () => {
	it.each([
		['订单与电话', 'Your order 482913 has shipped. Phone 5551234.'],
		['促销码', 'Use promo code SAVE20 at checkout.'],
		['新闻数字', 'Login to see 1250 new jobs in 2026.'],
		['地址邮编', 'Confirm your address: Suite 1200, zip 94103'],
		['德语订单', 'Ihre Bestellung 482913 wurde versandt. Rechnung 771234.'],
		['德语订单 + 确认意图', 'Bitte bestätigen Sie Ihre Bestellung 482913. Rechnung 771234.'],
		['金额', 'Please confirm your payment of $482913 today.'],
		['带小数金额', 'Please verify the charge of 4829.00 EUR.'],
		['中文金额', '请确认支付 48291 元。'],
		['快递单号', 'Please confirm delivery. Courier number 88213456.'],
		['中文快递', '请确认收货,快递单号 88213456。'],
		['年份', 'Please verify your account. Copyright 2026.'],
		['西语订单', 'Confirme su pedido 482913. Teléfono 5551234.'],
		['日语订单', 'ご注文番号は 482913 です。ご確認ください。'],
		['优惠码', '登录领取优惠码 SAVE2026A'],
		['长串分隔数字', 'Your verification code: 1 2 3 4 5 6 7 8 9 0'],
		['三段分组电话', 'Verify by calling 123 456 789.'],
		['弱关键词不认分组数字', 'Please confirm. 482 913 people joined.'],
		['大写按钮字样', 'Enter your verification code below.\nVERIFY\nThanks.'],
		['词内子串不算关键词', 'The decoder 482913 barcode.']
	])('%s', async (_name, text) => {
		expect(await codeOf({ text })).toBe('');
	});
});

describe('收信安全与性能', () => {
	it('keeps receiving mail when the lexicon throws', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(String.prototype, 'normalize').mockImplementation(() => { throw new Error('boom'); });
		await expect(run({ text: 'Your verification code is 482913.' })).resolves.toEqual({ code: '', link: '' });
	});

	// workerd 的时钟只在 I/O 之后前进,读时间前先让出一次。
	const now = async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
		return Date.now();
	};

	it.each([
		['密集数字', '1234 '],
		['密集关键词与数字', 'code 12345 order '],
		['逐字数字长串', '1 '],
		['长空白', `code 1${' '.repeat(50)}\n`],
		['普通正文', 'lorem ipsum dolor sit amet '],
		['单行短码', 'code 1234 '],
		['单行大写词', 'verification code ABCDEF '],
		['换行后负向词', 'code 12345\nphone ']
	])('200KB %s 在 50ms 内完成', async (_name, unit) => {
		const text = unit.repeat(Math.ceil(200_000 / unit.length));
		await run({ text: 'Your verification code is 482913.' });
		const started = await now();
		await run({ text });
		const elapsed = (await now()) - started;
		console.log(`[otp-perf] ${_name}: ${elapsed}ms`);
		expect(elapsed).toBeLessThan(50);
	});
});
