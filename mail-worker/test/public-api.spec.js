// `/api/public/*` 机器接口:上游 3.7 删掉了,本 fork 保留。这里钉住对外契约(路径、
// 字段、令牌),以及它与 3.7 新行为(回收站、文件夹、登录校验)相接的地方。
import { createExecutionContext, env, SELF, waitOnExecutionContext } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import KvConst from '../src/const/kv-const';
import { emailConst, isDel, settingConst, userConst } from '../src/const/entity-const';
import worker from '../src/index.js';
import emailService from '../src/service/email-service';
import settingService from '../src/service/setting-service';
import cryptoUtils from '../src/utils/crypto-utils';

const ADMIN = env.admin;
const ADMIN_PWD = 'public-api-admin-pwd';
const c = { env };

async function call(method, path, { token, body, headers = {} } = {}) {
	const response = await SELF.fetch(`http://example.com/api${path}`, {
		method,
		headers: {
			'accept-language': 'en',
			...(body ? { 'content-type': 'application/json' } : {}),
			...(token ? { Authorization: token } : {}),
			...headers
		},
		body: body && JSON.stringify(body)
	});
	return response.json();
}

const post = (path, body, token, headers) => call('POST', path, { body, token, headers });

async function genToken() {
	const result = await post('/public/genToken', { email: ADMIN, password: ADMIN_PWD });
	expect(result.code).toBe(200);
	return result.data.token;
}

async function setAdminStatus(status) {
	await env.db.prepare('UPDATE user SET status = ? WHERE email = ?').bind(status, ADMIN).run();
}

async function seedMail(row) {
	const mail = { send_email: 'sender@out.test', name: 'Sender', to_name: '', type: 0, is_del: 0, user_id: 0, account_id: 0, folder_id: 0, content: '<p>hi</p>', text: 'hi', ...row };
	const columns = Object.keys(mail);
	const inserted = await env.db.prepare(
		`INSERT INTO email (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) RETURNING email_id`
	).bind(...Object.values(mail)).first();
	return inserted.email_id;
}

beforeAll(async () => {
	const { salt, hash } = await cryptoUtils.hashPassword(ADMIN_PWD);
	await env.db.prepare('DELETE FROM user WHERE email = ?').bind(ADMIN).run();
	await env.db.prepare('INSERT INTO user (email, type, password, salt) VALUES (?, 1, ?, ?)').bind(ADMIN, hash, salt).run();
	await env.db.prepare('INSERT OR IGNORE INTO account (email, name, user_id) SELECT email, ?, user_id FROM user WHERE email = ?')
		.bind('admin', ADMIN).run();
});

describe('genToken', () => {
	it('管理员邮箱和密码换到 { token },写在 3.7 之前的同一个 KV 键里', async () => {
		const result = await post('/public/genToken', { email: ADMIN, password: ADMIN_PWD });
		expect(result).toEqual({ code: 200, message: 'success', data: { token: expect.any(String) } });
		expect(await env.kv.get('public_key:')).toBe(result.data.token);
	});

	it('密码错、非管理员、管理员被禁用都拿不到令牌,也不动现有令牌', async () => {
		const token = await genToken();
		expect((await post('/public/genToken', { email: ADMIN, password: 'nope' })).message).toBe('Incorrect password');
		expect((await post('/public/genToken', { email: 'someone@example.com', password: ADMIN_PWD })).message)
			.toBe('The entered email is not an administrator email');

		await setAdminStatus(userConst.status.BAN);
		const banned = await post('/public/genToken', { email: ADMIN, password: ADMIN_PWD });
		await setAdminStatus(userConst.status.NORMAL);
		expect(banned.code).not.toBe(200);
		expect(banned.data ?? null).toBeNull();

		expect(await env.kv.get(KvConst.PUBLIC_KEY)).toBe(token);
	});

	it('登录页开了人机验证,接口取令牌不受影响', async () => {
		await settingService.set(c, { loginVerify: settingConst.loginVerify.OPEN });
		try {
			await genToken();
		} finally {
			await settingService.set(c, { loginVerify: settingConst.loginVerify.CLOSE });
		}
	});
});

describe('令牌校验', () => {
	it('升级前就存在 KV 里的旧令牌继续有效', async () => {
		await env.kv.put('public_key:', 'token-from-before-3-7');
		expect((await post('/public/emailList', { size: 1 }, 'token-from-before-3-7')).code).toBe(200);
	});

	it.each(['/public/emailList', '/public/addUser'])('%s:没有令牌、令牌不对、令牌已被换掉都是 401', async (path) => {
		const old = await genToken();
		await genToken();
		for (const token of [undefined, 'wrong', old]) {
			expect(await post(path, { list: [] }, token)).toMatchObject({ code: 401, message: 'Token validation failed' });
		}
	});

	it('从没生成过令牌时谁都进不来', async () => {
		await env.kv.delete(KvConst.PUBLIC_KEY);
		for (const token of [undefined, 'null', 'undefined']) {
			expect((await post('/public/emailList', {}, token)).code).toBe(401);
		}
	});

	it('登录态和机器令牌互不通用', async () => {
		const token = await genToken();
		const login = await post('/login', { email: ADMIN, password: ADMIN_PWD });
		expect((await post('/public/emailList', {}, login.data.token)).code).toBe(401);
		expect((await call('GET', '/setting/query', { token })).code).toBe(401);
		expect((await call('GET', '/allEmail/list', { token })).code).toBe(401);
	});
});

describe('emailList', () => {
	let token;
	beforeEach(async () => {
		token = await genToken();
	});
	const list = async (params) => {
		const result = await post('/public/emailList', params, token);
		expect(result.code).toBe(200);
		return result.data;
	};

	it('data 直接是数组,字段与 3.7 之前逐个一致', async () => {
		const id = await seedMail({ to_email: 'shape@example.com', to_name: 'Shape', subject: 'code 123456', create_time: '2026-01-02 03:04:05' });
		expect(await list({ toEmail: 'shape@example.com', type: 0, isDel: 0, timeSort: 'desc', num: 1, size: 20 })).toEqual([{
			emailId: id,
			sendEmail: 'sender@out.test',
			sendName: 'Sender',
			subject: 'code 123456',
			toEmail: 'shape@example.com',
			toName: 'Shape',
			type: 0,
			createTime: '2026-01-02 03:04:05',
			content: '<p>hi</p>',
			text: 'hi',
			isDel: 0
		}]);
	});

	it('过滤、大小写、通配符、排序和分页', async () => {
		const ids = [];
		for (const n of [1, 2, 3]) {
			ids.push(await seedMail({ to_email: 'page@example.com', subject: `page-${n}`, name: `N${n}`, send_email: `s${n}@out.test`, type: n === 3 ? 1 : 0 }));
		}
		const idsOf = async (params) => (await list(params)).map((row) => row.emailId);
		const toEmail = 'PAGE@example.com';
		expect(await idsOf({ toEmail })).toEqual([...ids].reverse());
		expect(await idsOf({ toEmail, timeSort: 'asc' })).toEqual(ids);
		expect(await idsOf({ toEmail, timeSort: 'asc', num: 2, size: 2 })).toEqual([ids[2]]);
		expect(await idsOf({ toEmail, type: 0 })).toEqual([ids[1], ids[0]]);
		expect(await idsOf({ toEmail, type: 1 })).toEqual([ids[2]]);
		expect(await idsOf({ subject: 'page-2' })).toEqual([ids[1]]);
		expect(await idsOf({ toEmail, sendName: 'n1' })).toEqual([ids[0]]);
		expect(await idsOf({ toEmail, sendEmail: 's1@%' })).toEqual([ids[0]]);
		expect(await idsOf({ toEmail, content: '%nothing%' })).toEqual([]);
	});

	it('回收站里的邮件算已删除,放进文件夹的邮件照常返回', async () => {
		const to_email = 'state@example.com';
		const user_id = 938001;
		const kept = await seedMail({ to_email, user_id, folder_id: 7 });
		const trashed = await seedMail({ to_email, user_id });
		const deleted = await seedMail({ to_email, user_id, is_del: isDel.DELETE });
		await emailService.delete(c, { emailIds: String(trashed) }, user_id);
		const row = await env.db.prepare('SELECT is_del FROM email WHERE email_id = ?').bind(trashed).first();
		expect(row.is_del).toBe(emailConst.TRASH);

		const states = async (params) => (await list({ toEmail: to_email, ...params })).map((mail) => [mail.emailId, mail.isDel]);
		expect(await states({ isDel: 0 })).toEqual([[kept, 0]]);
		expect(await states({ isDel: 1 })).toEqual([[deleted, 1], [trashed, 1]]);
		expect(await states({})).toEqual([[deleted, 1], [trashed, 1], [kept, 0]]);
	});

	it('3.7 收进来的邮件查得到,开了无人收件时包括没有账号的地址', async () => {
		await post('/public/addUser', { list: [{ email: 'inbox@example.com' }] }, token);
		await settingService.set(c, { noRecipient: settingConst.noRecipient.OPEN });
		try {
			for (const to of ['inbox@example.com', 'nobody-here@example.com']) {
				const ctx = createExecutionContext();
				await worker.email({
					from: 'noreply@out.test',
					to,
					raw: new Response(`From: Out <noreply@out.test>\r\nTo: ${to}\r\nSubject: Hello ${to}\r\nContent-Type: text/plain\r\n\r\nplain body\r\n`).body,
					setReject(reason) {
						throw new Error(reason);
					}
				}, env, ctx);
				await waitOnExecutionContext(ctx);

				expect(await list({ toEmail: to, type: 0, isDel: 0 })).toMatchObject([
					{ toEmail: to, sendEmail: 'noreply@out.test', sendName: 'Out', subject: `Hello ${to}`, text: expect.stringContaining('plain body') }
				]);
			}
		} finally {
			await settingService.set(c, { noRecipient: settingConst.noRecipient.CLOSE });
		}
	});
});

describe('addUser', () => {
	let token;
	beforeEach(async () => {
		token = await genToken();
	});
	const add = (list, headers) => post('/public/addUser', { list }, token, headers);
	const userOf = (email) => env.db.prepare(
		'SELECT u.*, a.user_id AS account_user_id, a.name AS account_name FROM user u JOIN account a ON a.email = u.email WHERE u.email = ?'
	).bind(email).first();

	it('批量建用户和同名邮箱,给定的密码可以登录,缺省角色为默认角色', async () => {
		expect((await add([{ email: 'pa-one@example.com', password: 'secret-1' }, { email: 'pa-two@example.com' }])).code).toBe(200);
		const def = await env.db.prepare('SELECT role_id FROM role WHERE is_default = 1').first();
		for (const name of ['pa-one', 'pa-two']) {
			const user = await userOf(`${name}@example.com`);
			expect(user).toMatchObject({ account_user_id: user.user_id, account_name: name, type: def.role_id });
		}
		const login = await post('/login', { email: 'pa-one@example.com', password: 'secret-1' });
		expect(login.code).toBe(200);
		expect((await call('GET', '/my/loginUserInfo', { token: login.data.token })).data.email).toBe('pa-one@example.com');
	});

	it('roleName 指定角色,不存在的角色名退回默认角色', async () => {
		const role = await env.db.prepare("INSERT INTO role (name, send_type, is_default) VALUES ('pa-role', 'count', 0) RETURNING role_id").first();
		const def = await env.db.prepare('SELECT role_id FROM role WHERE is_default = 1').first();
		await add([{ email: 'pa-role@example.com', roleName: 'pa-role' }, { email: 'pa-norole@example.com', roleName: 'missing' }]);
		expect((await userOf('pa-role@example.com')).type).toBe(role.role_id);
		expect((await userOf('pa-norole@example.com')).type).toBe(def.role_id);
	});

	it('格式不对、域名不对、已存在(含只差大小写)都整批不写入', async () => {
		await add([{ email: 'pa-dup@example.com' }]);
		for (const [bad, message] of [
			['not-an-email', 'Invalid email'],
			['pa-x@other.test', 'Invalid email domain'],
			['PA-Dup@example.com', 'Email already exists in the database']
		]) {
			const result = await add([{ email: 'pa-rollback@example.com' }, { email: bad }]);
			expect(result.code).not.toBe(200);
			expect(result.message).toBe(message);
			expect(await userOf('pa-rollback@example.com')).toBeNull();
		}
	});

	it('邮箱前缀和请求头里的单引号只当数据,不会拼进 SQL', async () => {
		const ip = "1.1.1.1', 'x'); DROP TABLE user; --";
		expect((await add([{ email: "o'brien@example.com" }], { 'CF-Connecting-IP': ip, 'user-agent': "x' || (SELECT 1) || '" })).code).toBe(200);
		expect(await userOf("o'brien@example.com")).toMatchObject({ create_ip: ip, account_name: "o'brien" });
	});

	it('空列表直接成功', async () => {
		expect((await add([])).code).toBe(200);
	});
});

describe('机器客户端会一起用到的其它接口', () => {
	it('websiteConfig 免登录返回 domainList;隐藏域名时返回空数组,登录后可从 setting/query 取', async () => {
		expect((await call('GET', '/setting/websiteConfig')).data.domainList).toEqual(['@example.com']);
		await settingService.set(c, { loginDomain: 1 });
		try {
			expect((await call('GET', '/setting/websiteConfig')).data.domainList).toEqual([]);
			const login = await post('/login', { email: ADMIN, password: ADMIN_PWD });
			expect(login).toMatchObject({ code: 200, data: { token: expect.any(String) } });
			expect((await call('GET', '/setting/query', { token: login.data.token })).data.domainList).toEqual(['@example.com']);
		} finally {
			await settingService.set(c, { loginDomain: 0 });
		}
	});
});
