import BizError from '../error/biz-error';
import orm from '../entity/orm';
import { v4 as uuidv4 } from 'uuid';
import { and, asc, desc, eq, ne, sql } from 'drizzle-orm';
import cryptoUtils from '../utils/crypto-utils';
import emailUtils from '../utils/email-utils';
import roleService from './role-service';
import verifyUtils from '../utils/verify-utils';
import { t } from '../i18n/i18n';
import reqUtils from '../utils/req-utils';
import dayjs from 'dayjs';
import { isDel, roleConst, userConst } from '../const/entity-const';
import email from '../entity/email';
import userService from './user-service';
import KvConst from '../const/kv-const';

// `/public/*` 机器接口。上游 3.7(17e2cef)删掉了它,本 fork 保留:路径、请求/响应字段
// 和令牌都与 3.7 之前一致,旧令牌仍在原来的 KV 键里,升级后不用重新生成。
const publicService = {

	async emailList(c, params) {

		let { toEmail, content, subject, sendName, sendEmail, timeSort, num, size, type, isDel: del } = params;

		size = Number(size || 20);
		num = Number(num || 1);

		const conditions = [];

		if (toEmail) {
			conditions.push(sql`${email.toEmail} COLLATE NOCASE LIKE ${toEmail}`);
		}

		if (sendEmail) {
			conditions.push(sql`${email.sendEmail} COLLATE NOCASE LIKE ${sendEmail}`);
		}

		if (sendName) {
			conditions.push(sql`${email.name} COLLATE NOCASE LIKE ${sendName}`);
		}

		if (subject) {
			conditions.push(sql`${email.subject} COLLATE NOCASE LIKE ${subject}`);
		}

		if (content) {
			conditions.push(sql`${email.content} COLLATE NOCASE LIKE ${content}`);
		}

		if (type || type === 0) {
			conditions.push(eq(email.type, type));
		}

		// 3.7 起用户删信先进回收站(is_del = 2)。调用方只认识 0/1,回收站对它们就是「已删除」。
		if (del || del === 0) {
			conditions.push(Number(del) === isDel.NORMAL ? eq(email.isDel, isDel.NORMAL) : ne(email.isDel, isDel.NORMAL));
		}

		return orm(c).select({
			emailId: email.emailId,
			sendEmail: email.sendEmail,
			sendName: email.name,
			subject: email.subject,
			toEmail: email.toEmail,
			toName: email.toName,
			type: email.type,
			createTime: email.createTime,
			content: email.content,
			text: email.text,
			isDel: sql`CASE WHEN ${email.isDel} = ${isDel.NORMAL} THEN ${isDel.NORMAL} ELSE ${isDel.DELETE} END`.mapWith(Number)
		}).from(email)
			.where(and(...conditions))
			.orderBy(timeSort === 'asc' ? asc(email.emailId) : desc(email.emailId))
			.limit(size)
			.offset((num - 1) * size);
	},

	async addUser(c, params) {
		const { list } = params;

		if (list.length === 0) return;

		for (const row of list) {
			if (!verifyUtils.isEmail(row.email)) {
				throw new BizError(t('notEmail'));
			}

			if (!c.env.domain.includes(emailUtils.getDomain(row.email))) {
				throw new BizError(t('notEmailDomain'));
			}
		}

		const activeIp = reqUtils.getIp(c);
		const { os, browser, device } = reqUtils.getUserAgent(c);
		const activeTime = dayjs().format('YYYY-MM-DD HH:mm:ss');

		const roleList = await roleService.roleSelectUse(c);
		const defRole = roleList.find(role => role.isDefault === roleConst.isDefault.OPEN);

		const statements = [];

		for (const row of list) {
			const role = roleList.find(role => row.roleName && role.name === row.roleName) || defRole;
			const { salt, hash } = await cryptoUtils.hashPassword(row.password || cryptoUtils.genRandomPwd());

			// 邮箱前缀允许单引号,UA 和 IP 头也由调用方给,必须绑定参数,不能拼进 SQL。
			statements.push(
				c.env.db.prepare(`INSERT INTO user (email, password, salt, type, os, browser, active_ip, create_ip, device, active_time, create_time)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
					.bind(row.email, hash, salt, role.roleId, os, browser, activeIp, activeIp, device, activeTime, activeTime),
				c.env.db.prepare('INSERT INTO account (email, name, user_id) VALUES (?, ?, last_insert_rowid())')
					.bind(row.email, emailUtils.getName(row.email))
			);
		}

		try {
			await c.env.db.batch(statements);
		} catch (e) {
			if (e.message.includes('SQLITE_CONSTRAINT')) {
				throw new BizError(t('emailExistDatabase'));
			}
			throw e;
		}
	},

	async genToken(c, params) {

		await this.verifyUser(c, params);

		const token = uuidv4();
		await c.env.kv.put(KvConst.PUBLIC_KEY, token);
		return { token };
	},

	async verifyToken(c, token) {
		const current = await c.env.kv.get(KvConst.PUBLIC_KEY);
		return !!current && token === current;
	},

	async verifyUser(c, params) {

		const { email, password } = params;

		if (email !== c.env.admin) {
			throw new BizError(t('notAdmin'));
		}

		const userRow = await userService.selectByEmailIncludeDel(c, email);

		if (!userRow || userRow.isDel === isDel.DELETE) {
			throw new BizError(t('notExistUser'));
		}

		// 被禁用的管理员已经不能登录,也不该还能换出这把全局令牌。
		if (userRow.status === userConst.status.BAN) {
			throw new BizError(t('isBanUser'));
		}

		if (!await cryptoUtils.verifyPassword(password, userRow.salt, userRow.password)) {
			throw new BizError(t('IncorrectPwd'));
		}
	}
};

export default publicService;
