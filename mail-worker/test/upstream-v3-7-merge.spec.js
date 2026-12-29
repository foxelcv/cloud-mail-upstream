// 合并上游 v3.7.0 时本 fork 与上游行为相撞的几处,逐条钉住,防止下次同步时被悄悄带回去。
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { isDel, settingConst } from '../src/const/entity-const';
import accountService from '../src/service/account-service';
import { planMailboxProvision } from '../src/service/mailbox-provision';
import settingService from '../src/service/setting-service';
import wrangler from '../wrangler.toml?raw';
import wranglerAction from '../wrangler-action.toml?raw';

const c = { env };
const USER = 937001;
const OTHER = 937002;

async function seedAccount(accountId, email, userId) {
	await env.db.prepare('INSERT INTO account (account_id, email, name, user_id) VALUES (?, ?, ?, ?)')
		.bind(accountId, email, 'm37', userId).run();
}

beforeAll(async () => {
	for (const [id, email] of [[USER, 'm37-owner@example.com'], [OTHER, 'm37-other@example.com']]) {
		await env.db.prepare("INSERT INTO user (user_id, email, type, password, salt) VALUES (?, ?, 1, 'x', 'x')")
			.bind(id, email).run();
		await seedAccount(id, email, id);
	}
	await seedAccount(937101, 'm37-box@example.com', USER);
});

describe('同步删除默认关闭(上游默认开启)', () => {
	it('删除邮箱只做逻辑删除,名下邮件仍在库里', async () => {
		expect((await settingService.query(c)).syncDelete).toBe(settingConst.syncDelete.CLOSE);
		await env.db.prepare("INSERT INTO email (account_id, user_id, subject) VALUES (937101, ?, 'm37-keep')").bind(USER).run();

		await accountService.delete(c, { accountId: 937101 }, USER);

		const account = await env.db.prepare('SELECT is_del FROM account WHERE account_id = 937101').first();
		expect(account.is_del).toBe(isDel.DELETE);
		const mail = await env.db.prepare("SELECT COUNT(*) AS n FROM email WHERE subject = 'm37-keep'").first();
		expect(mail.n).toBe(1);
	});
});

describe('Plus Address 的主地址归属', () => {
	it('拒绝在别人的主地址上开 +tag,自己的可以', async () => {
		await expect(planMailboxProvision(c, { emails: ['M37-Other+tag@example.com'], userId: USER }))
			.rejects.toMatchObject({ reason: 'PLUS_BASE_NOT_OWNED' });
		await expect(planMailboxProvision(c, { emails: ['m37-owner+tag@example.com'], userId: USER }))
			.resolves.toMatchObject({ missing: ['m37-owner+tag@example.com'] });
	});
});

describe('分享页必须先进 Worker', () => {
	it.each([['wrangler.toml', wrangler], ['wrangler-action.toml', wranglerAction]])('%s', (_name, toml) => {
		const line = toml.split('\n').find((row) => row.startsWith('run_worker_first'));
		expect(line).toContain('"/s/*"');
		expect(line).toContain('"/S/*"');
	});
});
