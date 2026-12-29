import { env, SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { getTableColumns } from 'drizzle-orm';
import { dbInit } from '../src/init/init.js';
import setting from '../src/entity/setting.js';
import constant from '../src/const/constant.js';
import KvConst from '../src/const/kv-const.js';
import { settingConst } from '../src/const/entity-const.js';
import settingService from '../src/service/setting-service.js';
import cache from '../src/infra/cache';
import jwtUtils from '../src/utils/jwt-utils';

const c = { env };

async function column() {
	const rows = await env.db.prepare("SELECT * FROM pragma_table_info('setting')").all();
	return rows.results.find((r) => r.name === 'link_confirm');
}

function fakeContext() {
	const stub = { resendTokens: {}, version: constant.SETTING_VERSION };
	return { env: { ...env, admin: undefined }, get: () => stub, set: () => {} };
}

async function call(method, path, { token, bearer, body, headers = {} } = {}) {
	const response = await SELF.fetch(`http://example.com/api${path}`, {
		method,
		headers: {
			...headers,
			...(body ? { 'content-type': 'application/json' } : {}),
			...(token ? { Authorization: token } : {}),
			...(bearer ? { Authorization: `Bearer ${bearer}` } : {})
		},
		body: body ? JSON.stringify(body) : undefined
	});
	return response.json();
}

// 直接改库后要让 KV 快照失效,与生产里 set() 之后的 refresh 同效。
async function storeLinkConfirm(value) {
	await env.db.prepare('UPDATE setting SET link_confirm = ?').bind(value).run();
	await settingService.refresh({ env, set: () => {} });
}

describe('link_confirm 迁移', () => {
	it('列形状:NOT NULL,默认 1(关)', async () => {
		const col = await column();
		expect(col.type.toUpperCase()).toBe('INTEGER');
		expect(col.notnull).toBe(1);
		expect(col.dflt_value).toBe('1');
		expect(getTableColumns(setting).linkConfirm.default).toBe(settingConst.linkConfirm.CLOSE);
		expect(settingConst.linkConfirm).toEqual({ OPEN: 0, CLOSE: 1 });
	});

	it('重复执行幂等', async () => {
		await dbInit.forkLinkConfirmDB(c);
		await dbInit.forkLinkConfirmDB(c);
		expect((await column()).dflt_value).toBe('1');
	});

	it('从没有该列的旧库升级:首个请求自动迁移且不报错', async () => {
		await env.db.prepare('ALTER TABLE setting DROP COLUMN link_confirm').run();
		const cached = await env.kv.get(KvConst.SETTING, { type: 'json' });
		delete cached.linkConfirm;
		await env.kv.put(KvConst.SETTING, JSON.stringify({ ...cached, version: '309+fork.1' }));

		const res = await call('GET', '/setting/websiteConfig');

		expect(res.code).toBe(200);
		expect(res.data.linkConfirm).toBe(settingConst.linkConfirm.CLOSE);
		expect(await column()).toBeTruthy();
		expect(constant.SETTING_VERSION).toBe('309+fork.2');
	});
});

describe('setting.set 校验 linkConfirm', () => {
	it('只收数字 0/1', async () => {
		for (const linkConfirm of [2, -1, 0.5, '0', '', null, true, undefined]) {
			await expect(settingService.set(fakeContext(), { linkConfirm })).rejects.toThrow(/linkConfirm|Invalid/);
		}
	});

	it('落库两种取值', async () => {
		for (const linkConfirm of [0, 1]) {
			await settingService.set(fakeContext(), { linkConfirm });
			const row = await env.db.prepare('SELECT link_confirm FROM setting').first();
			expect(row.link_confirm).toBe(linkConfirm);
		}
	});
});

describe('linkConfirm 下发', () => {
	it('websiteConfig 给原始数值', async () => {
		await storeLinkConfirm(0);
		expect((await call('GET', '/setting/websiteConfig')).data.linkConfirm).toBe(0);
		await storeLinkConfirm(1);
		expect((await call('GET', '/setting/websiteConfig')).data.linkConfirm).toBe(1);
	});

	it('GET /share/mails 给布尔值,且不带其他设置项', async () => {
		const email = 'lc-owner@example.com';
		await env.db.prepare("INSERT OR IGNORE INTO perm (perm_id, name, perm_key, pid, type, sort) VALUES (1000, 'share-manage', 'share:manage', 0, 2, 0)").run();
		await env.db.prepare("INSERT OR IGNORE INTO role (role_id, name, send_type, is_default) VALUES (97, 'lc', 'count', 0)").run();
		await env.db.prepare('INSERT INTO role_perm (role_id, perm_id) VALUES (97, 1000)').run();
		const { user_id: userId } = await env.db.prepare(
			"INSERT INTO user (email, type, password, salt, status, is_del) VALUES (?, 97, 'x', 'x', 0, 0) RETURNING user_id"
		).bind(email).first();
		const { account_id: accountId } = await env.db.prepare(
			"INSERT INTO account (email, name, user_id, is_del) VALUES ('lc-box@example.com', 'lc', ?, 0) RETURNING account_id"
		).bind(userId).first();
		const token = crypto.randomUUID();
		const jwt = await jwtUtils.generateToken({ env }, { userId, token, gen: constant.AUTH_GEN });
		await cache({ env }).put(KvConst.AUTH_INFO + userId, JSON.stringify({
			tokens: [token], user: { userId, email }, refreshTime: new Date().toISOString()
		}));
		const created = await call('POST', '/mailShare/create', {
			token: jwt,
			headers: { 'Idempotency-Key': 'lc-create' },
			body: { accountId, durationSeconds: 3600, name: 'lc' }
		});
		const session = await call('POST', '/share/session', { body: { lid: created.data.lid, sec: created.data.sec } });
		expect(session.data).not.toHaveProperty('linkConfirm');
		const bearer = session.data.sessionToken;

		await storeLinkConfirm(0);
		const on = await call('GET', '/share/mails', { bearer });
		expect(on.data.linkConfirm).toBe(true);
		expect(Object.keys(on.data).sort()).toEqual(['linkConfirm', 'list', 'nextCursor']);

		await storeLinkConfirm(1);
		expect((await call('GET', '/share/mails', { bearer })).data.linkConfirm).toBe(false);
	});
});
