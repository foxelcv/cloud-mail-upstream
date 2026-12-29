import { SHARE_EVENT, logShareEvent } from '../service/share-event';
import { isDel } from '../const/entity-const';

// 本 fork 的权限号从 1000 起,给上游逐版递增的固定编号(3.7 用到 38)留出空间。
export const SHARE_PERM_ID = 1000;

const dbInit = {
	async init(c) {
		// 初始配置的 INSERT 需要使用新列名。
		await this.v2_7DB(c);
		await this.intDB(c);
		await this.v2_3DB(c);
		await this.v2_4DB(c);
		await this.v2_5DB(c);
		await this.v2_6DB(c);
		await this.v2_8DB(c);
		await this.v3_0DB(c);
		await this.v3_1DB(c);
		await this.v3_2DB(c);
		await this.v3_3DB(c);
		await this.v3_4DB(c);
		await this.v3_5DB(c);
		await this.v3_6DB(c);
		await this.relocateSharePermDB(c);
		await this.v3_7DB(c);
		// 本 fork 的迁移按功能命名,不占用上游的 vX_Y 编号,避免合并时再次撞名。
		await this.shareBaseDB(c);
		await this.shareBindingDB(c);
		await this.shareCredentialDB(c);
		await this.forkVerifyLinkDB(c);
		await this.forkLinkConfirmDB(c);
	},

	// `share:manage` 曾占用 perm_id 37,而上游 3.7 把 37/38 固定给了「文件夹」「文件夹添加」。
	// 必须在 v3_7DB 的 INSERT OR IGNORE 之前让位,否则文件夹权限写不进去,「文件夹添加」还会
	// 挂到「分享管理」下面。角色已有的授权跟着一起改号,旧 Worker 按 perm_key 判权,不受影响。
	async relocateSharePermDB(c) {
		await c.env.db.batch([
			c.env.db.prepare(`
				UPDATE role_perm SET perm_id = ${SHARE_PERM_ID}
				WHERE perm_id = (SELECT perm_id FROM perm WHERE perm_key = 'share:manage' AND perm_id < ${SHARE_PERM_ID})`),
			c.env.db.prepare(`
				UPDATE perm SET perm_id = ${SHARE_PERM_ID}
				WHERE perm_key = 'share:manage' AND perm_id < ${SHARE_PERM_ID}`)
		]);
	},

	// 提取管线的链接字段(决策卡 §3.3)。与既有 `code` 同形:空串 = 无,不用 null ——
	// 消费侧因此只有「有 / 无」两态,不必区分「还没算过」。
	// 沿用 shareCredentialDB 的 expand-only 幂等模式,重复跑时靠 catch 吞掉「duplicate column name」。
	async forkVerifyLinkDB(c) {

		const ADD_COLUMN_SQL_LIST = [
			`ALTER TABLE email ADD COLUMN verify_link TEXT NOT NULL DEFAULT '';`
		];

		const columnPromises = ADD_COLUMN_SQL_LIST.map(async (sql) => {
			try {
				await c.env.db.prepare(sql).run();
			} catch (e) {
				this.handleMigrationError(e);
			}
		});
		await Promise.all(columnPromises);
	},

	// 链接访问确认开关(决策卡 §3.5)。默认 1 = 关,升级不改变现有部署的行为。
	async forkLinkConfirmDB(c) {
		try {
			await c.env.db.prepare('ALTER TABLE setting ADD COLUMN link_confirm INTEGER NOT NULL DEFAULT 1').run();
		} catch (e) {
			this.handleMigrationError(e);
		}
	},

	// 轨一(ADR-share-credential-recoverability):`sec` 的可逆信封与它的 KEK kid。
	// 沿用 shareBindingDB 的 expand-only 幂等模式 —— 逐条 ALTER,重复跑时靠 catch 吞掉
	// 「duplicate column name」。迁移随 SETTING_VERSION 变化自动执行,
	// 每次升级都会再跑一遍,所以幂等不是保险而是常态路径。
	// 两列都可空且无 DEFAULT:存量行本就没有密文,读取侧按 ABSENT 处置;NOT NULL 反而会让
	// ALTER 在有数据的表上直接失败。
	async shareCredentialDB(c) {

		const ADD_COLUMN_SQL_LIST = [
			`ALTER TABLE mail_share ADD COLUMN sec_cipher TEXT;`,
			`ALTER TABLE mail_share ADD COLUMN kek_kid TEXT;`
		];

		const columnPromises = ADD_COLUMN_SQL_LIST.map(async (sql) => {
			try {
				await c.env.db.prepare(sql).run();
			} catch (e) {
				this.handleMigrationError(e);
			}
		});
		await Promise.all(columnPromises);
	},

	async shareBindingDB(c) {

		const ADD_COLUMN_SQL_LIST = [
			`ALTER TABLE mail_share ADD COLUMN max_sessions INTEGER;`,
			`ALTER TABLE mail_share ADD COLUMN message_limit INTEGER;`,
			`ALTER TABLE mail_share ADD COLUMN only_messages_after_created INTEGER NOT NULL DEFAULT 1;`,
			`ALTER TABLE mail_share ADD COLUMN otp_extraction_enabled INTEGER NOT NULL DEFAULT 1;`,
			`ALTER TABLE mail_share ADD COLUMN auto_refresh INTEGER NOT NULL DEFAULT 1;`,
			`ALTER TABLE mail_share ADD COLUMN refresh_interval_ms INTEGER NOT NULL DEFAULT 3000;`,
			`ALTER TABLE mail_share ADD COLUMN show_full_address INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE mail_share ADD COLUMN auth_key_enabled INTEGER NOT NULL DEFAULT 0;`,
			`ALTER TABLE mail_share ADD COLUMN auth_key_hash TEXT;`,
			`ALTER TABLE mail_share ADD COLUMN auth_key_kid TEXT;`,
			`ALTER TABLE mail_share ADD COLUMN credentials_version INTEGER NOT NULL DEFAULT 0;`
		];

		const columnPromises = ADD_COLUMN_SQL_LIST.map(async (sql) => {
			try {
				await c.env.db.prepare(sql).run();
			} catch (e) {
				this.handleMigrationError(e);
			}
		});
		await Promise.all(columnPromises);

		await c.env.db.prepare(`
      CREATE TABLE IF NOT EXISTS mail_share_binding (
				binding_id INTEGER PRIMARY KEY AUTOINCREMENT,
				share_id INTEGER NOT NULL,
				account_id INTEGER NOT NULL,
				window_start_email_id INTEGER NOT NULL DEFAULT 0,
				create_time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

		const INDEX_SQL_LIST = [
			`CREATE UNIQUE INDEX IF NOT EXISTS idx_msb_share_account ON mail_share_binding(share_id, account_id)`,
			`CREATE INDEX IF NOT EXISTS idx_msb_account ON mail_share_binding(account_id)`
		];

		const indexPromises = INDEX_SQL_LIST.map(async (sql) => {
			try {
				await c.env.db.prepare(sql).run();
			} catch (e) {
				console.warn(`跳过创建索引：${e.message}`);
			}
		});
		await Promise.all(indexPromises);

		await this.backfillShareBindings(c);
		await this.revokeInvalidShares(c);
	},

	// shareBindingDB 迁移门禁之一（design.md「迁移 v3_2DB · 旧行回填」唯一 SQL 真源）：
	// 通过门禁（account 存活 / is_del=NORMAL / user_id 归属匹配）的存量行幂等回填恰一条 Binding。
	async backfillShareBindings(c) {
		const result = await c.env.db.prepare(`
			INSERT INTO mail_share_binding (share_id, account_id, window_start_email_id, create_time)
			SELECT ms.share_id, ms.account_id, ms.window_start_email_id, ms.create_time
			FROM mail_share ms
			JOIN account a ON a.account_id = ms.account_id
			             AND a.is_del = ${isDel.NORMAL}
			             AND a.user_id = ms.user_id
			WHERE NOT EXISTS (
				SELECT 1 FROM mail_share_binding b WHERE b.share_id = ms.share_id
			)
		`).run();
		return result.meta?.changes ?? 0;
	},

	// v3_2DB 迁移门禁之二（同上唯一 SQL 真源）：判据只取 account 事实（不存在 / 已删 / 归属不符），
	// 与「是否已回填 Binding」完全解耦 —— 旧 Worker 在两条语句之间晚写的合法行此刻尚无 Binding，
	// 不得被误置终态 REVOKED，留待重跑 INSERT 幂等收编（R3-A2）。
	async revokeInvalidShares(c) {
		const {results} = await c.env.db.prepare(`
			UPDATE mail_share
			SET status = 'REVOKED', revoked_at = CURRENT_TIMESTAMP
			WHERE status = 'ACTIVE'
				AND NOT EXISTS (
					SELECT 1 FROM account a
					WHERE a.account_id = mail_share.account_id
						AND a.is_del = ${isDel.NORMAL}
						AND a.user_id = mail_share.user_id
				)
			RETURNING share_id, account_id
		`).all();

		const revoked = results || [];
		// 走统一出口而不是自己拼 JSON:这是发布门槛点名必须告警的三个事件之一,手写时字段形状
		// 与其余五个事件不同,按 requestId 过滤的规则会把它整类漏掉。出口是无依赖的
		// `share-event`,迁移路径因此仍然不依赖 share 服务。
		revoked.forEach((row) => {
			logShareEvent(c, SHARE_EVENT.MIGRATE_INVALID_ROW, {
				migration: 'v3_2DB',
				shareId: row.share_id,
				accountId: row.account_id,
				reason: 'account_gate_failed'
			});
		});
		return revoked.length;
	},

	async shareBaseDB(c) {
		await c.env.db.prepare(`
      CREATE TABLE IF NOT EXISTS mail_share (
				share_id INTEGER PRIMARY KEY AUTOINCREMENT,
				lid TEXT NOT NULL,
				sec_hmac TEXT NOT NULL,
				pepper_kid TEXT NOT NULL,
				user_id INTEGER NOT NULL,
				account_id INTEGER NOT NULL,
				name TEXT NOT NULL DEFAULT '',
				remark TEXT NOT NULL DEFAULT '',
				status TEXT NOT NULL DEFAULT 'ACTIVE',
				window_start_email_id INTEGER NOT NULL DEFAULT 0,
				expires_at TEXT NOT NULL,
				delete_at TEXT NOT NULL,
				access_count INTEGER NOT NULL DEFAULT 0,
				last_access_at TEXT,
				revoked_at TEXT,
				create_time TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL
      )
    `).run();

		await c.env.db.prepare(`
      CREATE TABLE IF NOT EXISTS share_idempotency (
				id INTEGER PRIMARY KEY AUTOINCREMENT,
				user_id INTEGER NOT NULL,
				idempotency_key TEXT NOT NULL,
				operation TEXT NOT NULL,
				request_fingerprint TEXT NOT NULL,
				share_id INTEGER,
				response_fingerprint TEXT,
				created_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL
      )
    `).run();

		const INDEX_SQL_LIST = [
			`CREATE UNIQUE INDEX IF NOT EXISTS idx_mail_share_lid ON mail_share(lid)`,
			`CREATE INDEX IF NOT EXISTS idx_mail_share_user_id_status ON mail_share(user_id, status)`,
			`CREATE INDEX IF NOT EXISTS idx_mail_share_account_id_status ON mail_share(account_id, status)`,
			`CREATE INDEX IF NOT EXISTS idx_mail_share_delete_at ON mail_share(delete_at)`,
			`CREATE UNIQUE INDEX IF NOT EXISTS idx_share_idempotency_user_key_op ON share_idempotency(user_id, idempotency_key, operation)`,
			`CREATE INDEX IF NOT EXISTS idx_email_account_id_email_id ON email(account_id, email_id)`
		];

		const indexPromises = INDEX_SQL_LIST.map(async (sql) => {
			try {
				await c.env.db.prepare(sql).run();
			} catch (e) {
				console.warn(`跳过创建索引：${e.message}`);
			}
		});
		await Promise.all(indexPromises);

		try {
			await c.env.db.prepare(`
        INSERT INTO perm (perm_id, name, perm_key, pid, type, sort)
        SELECT ${SHARE_PERM_ID}, '分享管理', 'share:manage', 0, 2, 7
        WHERE NOT EXISTS (SELECT 1 FROM perm WHERE perm_key = 'share:manage')
          AND NOT EXISTS (SELECT 1 FROM perm WHERE perm_id = ${SHARE_PERM_ID})`).run();
		} catch (e) {
			console.warn(`跳过数据：${e.message}`);
		}

		try {
			await c.env.db.prepare(`
        INSERT INTO perm (name, perm_key, pid, type, sort)
        SELECT '分享管理', 'share:manage', 0, 2, 7
        WHERE NOT EXISTS (SELECT 1 FROM perm WHERE perm_key = 'share:manage')`).run();
		} catch (e) {
			console.warn(`跳过数据：${e.message}`);
		}

		try {
			await c.env.db.prepare(`
				INSERT INTO role_perm (role_id, perm_id)
				SELECT 1, perm_id
				FROM perm
				WHERE perm_key = 'share:manage'
				AND NOT EXISTS (
					SELECT 1 FROM role_perm WHERE role_id = 1 AND perm_id = perm.perm_id
				)`).run();
		} catch (e) {
			console.warn(`跳过数据：${e.message}`);
		}
	},

	// 3.7 记录邮件移入回收站的时间，并初始化文件夹、回收站清理和文件夹权限。
	async v3_7DB(c) {

		const db = c.env.db;
		try {
			await db.batch([
				db.prepare('ALTER TABLE email ADD COLUMN trash_time TEXT'),
				db.prepare('ALTER TABLE email ADD COLUMN folder_id INTEGER NOT NULL DEFAULT 0')
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await db.batch([
				db.prepare('ALTER TABLE setting ADD COLUMN trash_clean_days INTEGER NOT NULL DEFAULT 30'),
				db.prepare('ALTER TABLE role ADD COLUMN folder_count INTEGER NOT NULL DEFAULT 5'),
				db.prepare(`CREATE TABLE IF NOT EXISTS folder (
					folder_id INTEGER PRIMARY KEY AUTOINCREMENT,
					user_id INTEGER NOT NULL,
					name TEXT NOT NULL,
					sort INTEGER NOT NULL DEFAULT 0,
					create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
				)`),
				db.prepare('CREATE INDEX IF NOT EXISTS idx_folder_user_sort ON folder(user_id, sort, folder_id)'),
				db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_folder_user_name ON folder(user_id, name COLLATE NOCASE)'),
				db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_folder
					ON email(user_id, folder_id, is_del, email_id, account_id) WHERE folder_id > 0`),
				// 前四列支持按用户和状态分页，account_id 用于统计时关联有效邮箱。
				db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_trash_created
					ON email(user_id, is_del, create_time, email_id, account_id)
					WHERE is_del = 2`),
				db.prepare('CREATE INDEX IF NOT EXISTS idx_email_trash_expiry ON email(is_del, trash_time) WHERE trash_time IS NOT NULL'),
				// 默认角色的授权在首次初始化时写入，升级时保留已有角色的权限。
				db.prepare(`INSERT OR IGNORE INTO perm (perm_id, name, perm_key, pid, type, sort) VALUES
					(37, '文件夹', NULL, 0, 0, 1.1),
					(38, '文件夹添加', 'folder:add', 37, 2, 0)`),
				// 旧发件一次回填已读状态和地址，保留已有地址及原始收件人数组。
				db.prepare(`UPDATE email SET
					unread = 1,
					sender_email = COALESCE(NULLIF(sender_email, ''), send_email, ''),
					to_email = COALESCE(NULLIF(to_email, ''), (
						SELECT group_concat(NULLIF(trim(CASE r.type
							WHEN 'object' THEN json_extract(r.value, '$.address')
							WHEN 'text' THEN r.value END), ''), ', ')
						FROM json_each(CASE WHEN json_valid(email.recipient) THEN email.recipient ELSE '[]' END) AS r
						WHERE typeof(r.key) = 'integer'
					), '')
					WHERE type = 1 AND (unread = 0 OR sender_email = '' OR to_email = '')`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await db.prepare('ALTER TABLE email ADD COLUMN summary TEXT DEFAULT NULL').run();
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await db.batch([
				db.prepare('DROP INDEX IF EXISTS idx_email_name_nocase'),
				db.prepare('DROP INDEX IF EXISTS idx_email_subject_nocase'),
				db.prepare(`CREATE TABLE IF NOT EXISTS cache (
					key TEXT PRIMARY KEY NOT NULL,
					value TEXT NOT NULL,
					expire_time INTEGER
				)`),
				db.prepare('CREATE INDEX IF NOT EXISTS idx_cache_expire_time ON cache(expire_time)')
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	async v3_6DB(c) {
		try {
			// 保留当前的 1（关闭）和 2（开启），只转换旧版的关闭值和刷新间隔。
			await c.env.db.prepare(`
				UPDATE setting SET auto_refresh = CASE WHEN auto_refresh = 0 THEN 1 ELSE 2 END
				WHERE auto_refresh NOT IN (1, 2)
			`).run();
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN login_verify INTEGER NOT NULL DEFAULT 1`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN login_verify_count INTEGER NOT NULL DEFAULT 1`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	async v3_5DB(c) {
		await c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_user_create_time ON email(user_id, create_time)`).run();
	},

	async v3_4DB(c) {
		try {
			await c.env.db.prepare("ALTER TABLE email ADD COLUMN sender_email TEXT NOT NULL DEFAULT ''").run();
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	async v3_3DB(c) {
		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN auto_clean_days INTEGER NOT NULL DEFAULT 0;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN auto_clean_exclude TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_create_time ON email(create_time)`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_url TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_status INTEGER NOT NULL DEFAULT 1;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_retry INTEGER NOT NULL DEFAULT 0;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN webhook_secret TEXT NOT NULL DEFAULT '';`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	async v3_2DB(c) {
		try {
			await c.env.db.batch([
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN linuxdo_client_id TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN linuxdo_client_secret TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN github_client_id TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN github_client_secret TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN google_client_id TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN google_client_secret TEXT NOT NULL DEFAULT '';`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN linuxdo_switch INTEGER NOT NULL DEFAULT 1;`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN github_switch INTEGER NOT NULL DEFAULT 1;`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN google_switch INTEGER NOT NULL DEFAULT 1;`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_list_user ON email(user_id, type, is_del, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_list_account ON email(user_id, account_id, type, is_del, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_star_user_email ON star(user_id, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_star_email_user ON star(email_id, user_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_to_email_nocase ON email(to_email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_send_email_nocase ON email(send_email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_noone_id ON email(email_id) WHERE status = 7`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_type_id ON email(type, email_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_account_user_del_sort ON account(user_id, is_del, sort, account_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_type_name ON email(type, name)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_type_create_time ON email(type, create_time)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_user_create_time ON user(create_time)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_user_type ON user(type)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_attachments_email_type ON attachments(email_id, type)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_role_perm_role ON role_perm(role_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_oauth_oauth_user_id ON oauth(oauth_user_id)`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_oauth_user_id ON oauth(user_id)`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	async v3_1DB(c) {
		try {
			// 上游此处默认 0(开启同步删除):升级后删邮箱会连同邮件永久删除,回收站到期也永久删除。
			// 本 fork 默认 1(关闭),与升级前「只做逻辑删除」一致;要开启请在系统设置里改。
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN sync_delete INTEGER NOT NULL DEFAULT 1;`).run();
		} catch (error) {
			this.handleMigrationError(error);
		}
	},


	async v3_0DB(c) {
		try {
			await c.env.db.prepare("ALTER TABLE email ADD COLUMN code TEXT NOT NULL DEFAULT ''").run();
		} catch (error) {
			this.handleMigrationError(error);
		}
		try {
			await c.env.db.batch([
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN ai_code INTEGER NOT NULL DEFAULT 1;`),
				await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN ai_code_filter TEXT NOT NULL DEFAULT '';`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN black_subject TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN black_content TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN black_from TEXT NOT NULL DEFAULT '';`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

	},

	async v2_8DB(c) {
		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE account ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	async v2_7DB(c) {
		const db = c.env.db;
		const { results } = await db.prepare('PRAGMA table_info(setting)').all();
		if (results.some(column => column.name === 'auto_refresh_time')) {
			await db.prepare('ALTER TABLE setting RENAME COLUMN auto_refresh_time TO auto_refresh').run();
		}
	},

	async v2_6DB(c) {
		try {
			await c.env.db.prepare(`ALTER TABLE account ADD COLUMN all_receive INTEGER NOT NULL DEFAULT 0;`).run();
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	async v2_5DB(c) {

		try {
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN email_prefix_filter text NOT NULL DEFAULT '';`).run();
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE email ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;`),
				c.env.db.prepare(`UPDATE email SET unread = 1;`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

	},

	async v2_4DB(c) {
		try {
			await c.env.db.prepare(`
				CREATE TABLE IF NOT EXISTS oauth (
					oauth_id INTEGER PRIMARY KEY AUTOINCREMENT,
					oauth_user_id TEXT,
					username TEXT,
					name TEXT,
					avatar TEXT,
					active INTEGER,
					trust_level INTEGER,
					silenced INTEGER,
					create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
					platform INTEGER NOT NULL DEFAULT 0,
					user_id INTEGER NOT NULL DEFAULT 0
				)
			`).run();
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN min_email_prefix INTEGER NOT NULL DEFAULT 1;`).run();
		} catch (error) {
			this.handleMigrationError(error);
		}

	},

	async v2_3DB(c) {
		try {
			await c.env.db.batch([
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN force_path_style	INTEGER NOT NULL DEFAULT 1;`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN custom_domain TEXT NOT NULL DEFAULT '';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN tg_msg_to TEXT NOT NULL DEFAULT 'show';`),
				c.env.db.prepare(`ALTER TABLE setting ADD COLUMN tg_msg_from TEXT NOT NULL DEFAULT 'only-name';`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}

		try {
			await c.env.db.prepare(`ALTER TABLE setting ADD COLUMN tg_msg_text TEXT NOT NULL DEFAULT 'show';`).run();
		} catch (error) {
			this.handleMigrationError(error);
		}

	},

	// 2.0 及之前：最终表结构一次 batch 建好，不再逐步 ALTER
	async intDB(c) {
		const noticeContent = 'This project is for learning and communication only. Illegal use is prohibited.<br>Please comply with local laws. The author assumes no legal liability.' +
			'<br><br>' +
			'本项目仅供学习交流，禁止用于违法业务。<br>请遵守当地法规，作者不承担任何法律责任。';

		try {
			await c.env.db.batch([
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS email (
						email_id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
						send_email TEXT,
						name TEXT,
						account_id INTEGER NOT NULL,
						user_id INTEGER NOT NULL,
						subject TEXT,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
						is_del INTEGER DEFAULT 0 NOT NULL,
						type INTEGER NOT NULL DEFAULT 0,
						status INTEGER NOT NULL DEFAULT 0,
						resend_email_id TEXT,
						message TEXT,
						recipient TEXT NOT NULL DEFAULT '[]',
						cc TEXT NOT NULL DEFAULT '[]',
						bcc TEXT NOT NULL DEFAULT '[]',
						message_id TEXT NOT NULL DEFAULT '',
						in_reply_to TEXT NOT NULL DEFAULT '',
						relation TEXT NOT NULL DEFAULT '',
						to_email TEXT NOT NULL DEFAULT '',
						to_name TEXT NOT NULL DEFAULT '',
						unread INTEGER NOT NULL DEFAULT 0,
						code TEXT NOT NULL DEFAULT '',
						sender_email TEXT NOT NULL DEFAULT '',
						trash_time TEXT,
						folder_id INTEGER NOT NULL DEFAULT 0,
						summary TEXT DEFAULT NULL,
						content TEXT,
						text TEXT
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS star (
						star_id INTEGER PRIMARY KEY AUTOINCREMENT,
						user_id INTEGER NOT NULL,
						email_id INTEGER NOT NULL,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS attachments (
						att_id INTEGER PRIMARY KEY AUTOINCREMENT,
						user_id INTEGER NOT NULL,
						email_id INTEGER NOT NULL,
						account_id INTEGER NOT NULL,
						key TEXT NOT NULL,
						filename TEXT,
						mime_type TEXT,
						size INTEGER,
						disposition TEXT,
						related TEXT,
						content_id TEXT,
						encoding TEXT,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
						status INTEGER NOT NULL DEFAULT 0,
						type INTEGER NOT NULL DEFAULT 0
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS user (
						user_id INTEGER PRIMARY KEY AUTOINCREMENT,
						email TEXT NOT NULL,
						type INTEGER DEFAULT 1 NOT NULL,
						password TEXT NOT NULL,
						salt TEXT NOT NULL,
						status INTEGER DEFAULT 0 NOT NULL,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
						active_time DATETIME,
						is_del INTEGER DEFAULT 0 NOT NULL,
						create_ip TEXT,
						active_ip TEXT,
						os TEXT,
						browser TEXT,
						device TEXT,
						sort INTEGER NOT NULL DEFAULT 0,
						send_count INTEGER NOT NULL DEFAULT 0,
						reg_key_id INTEGER NOT NULL DEFAULT 0
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS account (
						account_id INTEGER PRIMARY KEY AUTOINCREMENT,
						email TEXT NOT NULL,
						name TEXT NOT NULL DEFAULT '',
						status INTEGER DEFAULT 0 NOT NULL,
						latest_email_time DATETIME,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
						user_id INTEGER NOT NULL,
						is_del INTEGER DEFAULT 0 NOT NULL
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS setting (
						register INTEGER NOT NULL DEFAULT 0,
						receive INTEGER NOT NULL DEFAULT 0,
						add_email INTEGER NOT NULL DEFAULT 0,
						many_email INTEGER NOT NULL DEFAULT 0,
						title TEXT NOT NULL DEFAULT '',
						auto_refresh INTEGER NOT NULL DEFAULT 2,
						register_verify INTEGER NOT NULL DEFAULT 1,
						add_email_verify INTEGER NOT NULL DEFAULT 1,
						resend_tokens TEXT NOT NULL DEFAULT '{}',
						send INTEGER NOT NULL DEFAULT 0,
						r2_domain TEXT,
						site_key TEXT,
						secret_key TEXT,
						background TEXT,
						login_opacity INTEGER NOT NULL DEFAULT 0.90,
						tg_bot_token TEXT NOT NULL DEFAULT '',
						tg_chat_id TEXT NOT NULL DEFAULT '',
						tg_bot_status INTEGER NOT NULL DEFAULT 1,
						forward_email TEXT NOT NULL DEFAULT '',
						forward_status INTEGER NOT NULL DEFAULT 1,
						rule_email TEXT NOT NULL DEFAULT '',
						rule_type INTEGER NOT NULL DEFAULT 0,
						reg_key INTEGER NOT NULL DEFAULT 1,
						reg_verify_count INTEGER NOT NULL DEFAULT 1,
						add_verify_count INTEGER NOT NULL DEFAULT 1,
						notice_title TEXT NOT NULL DEFAULT 'Cloud Mail',
						notice_content TEXT NOT NULL DEFAULT '',
						notice_type TEXT NOT NULL DEFAULT 'none',
						notice_duration INTEGER NOT NULL DEFAULT 0,
						notice_offset INTEGER NOT NULL DEFAULT 0,
						notice_position TEXT NOT NULL DEFAULT 'top-right',
						notice_width INTEGER NOT NULL DEFAULT 340,
						notice INTEGER NOT NULL DEFAULT 0,
						no_recipient INTEGER NOT NULL DEFAULT 1,
						login_domain INTEGER NOT NULL DEFAULT 0,
						bucket TEXT NOT NULL DEFAULT '',
						region TEXT NOT NULL DEFAULT '',
						endpoint TEXT NOT NULL DEFAULT '',
						s3_access_key TEXT NOT NULL DEFAULT '',
						s3_secret_key TEXT NOT NULL DEFAULT ''
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS perm (
						perm_id INTEGER PRIMARY KEY AUTOINCREMENT,
						name TEXT NOT NULL,
						perm_key TEXT,
						pid INTEGER NOT NULL DEFAULT 0,
						type INTEGER NOT NULL DEFAULT 2,
						sort INTEGER
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS role (
						role_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
						name TEXT NOT NULL,
						key TEXT,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP,
						sort INTEGER DEFAULT 0,
						description TEXT,
						user_id INTEGER,
						is_default INTEGER DEFAULT 0,
						send_count INTEGER DEFAULT 0,
						send_type TEXT NOT NULL DEFAULT 'count',
						account_count INTEGER,
						avail_domain TEXT NOT NULL DEFAULT '',
						ban_email TEXT NOT NULL DEFAULT '',
						ban_email_type INTEGER NOT NULL DEFAULT 0
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS role_perm (
						id INTEGER PRIMARY KEY AUTOINCREMENT,
						role_id INTEGER,
						perm_id INTEGER
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS reg_key (
						rege_key_id INTEGER PRIMARY KEY AUTOINCREMENT,
						code TEXT NOT NULL COLLATE NOCASE DEFAULT '',
						count INTEGER NOT NULL DEFAULT 0,
						role_id INTEGER NOT NULL DEFAULT 0,
						user_id INTEGER NOT NULL DEFAULT 0,
						expire_time DATETIME,
						create_time DATETIME DEFAULT CURRENT_TIMESTAMP
					)
				`),
				c.env.db.prepare(`
					CREATE TABLE IF NOT EXISTS verify_record (
						vr_id INTEGER PRIMARY KEY AUTOINCREMENT,
						ip TEXT NOT NULL DEFAULT '',
						count INTEGER NOT NULL DEFAULT 1,
						type INTEGER NOT NULL DEFAULT 0,
						update_time DATETIME DEFAULT CURRENT_TIMESTAMP
					)
				`),
				c.env.db.prepare(`CREATE INDEX IF NOT EXISTS idx_email_user_id_account_id ON email(user_id, account_id)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_account_email_nocase ON account (email COLLATE NOCASE)`),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_user_email_unique_nocase ON user(email COLLATE NOCASE)`),
				c.env.db.prepare('DROP INDEX IF EXISTS idx_user_email_nocase'),
				c.env.db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_setting_code ON reg_key(code COLLATE NOCASE)`),
				c.env.db.prepare(`
					INSERT INTO setting (
						register, receive, add_email, many_email, title, auto_refresh, register_verify, add_email_verify,
						resend_tokens, send, login_opacity,
						tg_bot_token, tg_chat_id, tg_bot_status, forward_email, forward_status, rule_email, rule_type,
						reg_key, reg_verify_count, add_verify_count,
						notice_title, notice_content, notice_type, notice_duration, notice_offset, notice_position, notice_width, notice, no_recipient,
						login_domain, bucket, region, endpoint, s3_access_key, s3_secret_key
					)
					SELECT 0, 0, 0, 0, 'Cloud Mail', 2, 1, 1,
						'{}', 0, 0.90,
						'', '', 1, '', 1, '', 0,
						1, 1, 1,
						'Cloud Mail', ?, 'none', 0, 0, 'top-right', 340, 0, 1,
						0, '', '', '', '', ''
					WHERE NOT EXISTS (SELECT 1 FROM setting)
				`).bind(noticeContent),
				c.env.db.prepare(`
					INSERT OR IGNORE INTO perm (perm_id, name, perm_key, pid, type, sort) VALUES
					(1, '邮件', NULL, 0, 0, 0),
					(2, '邮件删除', 'email:delete', 1, 2, 1),
					(3, '邮件发送', 'email:send', 1, 2, 0),
					(4, '个人设置', '', 0, 1, 2),
					(5, '用户注销', 'my:delete', 4, 2, 0),
					(6, '用户信息', NULL, 0, 1, 3),
					(7, '用户查看', 'user:query', 6, 2, 0),
					(8, '密码修改', 'user:set-pwd', 6, 2, 2),
					(9, '状态修改', 'user:set-status', 6, 2, 3),
					(10, '权限修改', 'user:set-type', 6, 2, 4),
					(11, '用户删除', 'user:delete', 6, 2, 7),
					(13, '权限控制', '', 0, 1, 5),
					(14, '身份查看', 'role:query', 13, 2, 0),
					(15, '身份修改', 'role:set', 13, 2, 1),
					(16, '身份删除', 'role:delete', 13, 2, 2),
					(17, '系统设置', '', 0, 1, 6),
					(18, '设置查看', 'setting:query', 17, 2, 0),
					(19, '设置修改', 'setting:set', 17, 2, 1),
					(21, '邮箱侧栏', '', 0, 0, 1),
					(22, '邮箱查看', 'account:query', 21, 2, 0),
					(23, '邮箱添加', 'account:add', 21, 2, 1),
					(24, '邮箱删除', 'account:delete', 21, 2, 2),
					(25, '用户添加', 'user:add', 6, 2, 1),
					(26, '发件重置', 'user:reset-send', 6, 2, 6),
					(27, '邮件列表', '', 0, 1, 4),
					(28, '邮件查看', 'all-email:query', 27, 2, 0),
					(29, '邮件删除', 'all-email:delete', 27, 2, 0),
					(30, '身份添加', 'role:add', 13, 2, -1),
					(31, '分析页', NULL, 0, 1, 2.1),
					(32, '数据查看', 'analysis:query', 31, 2, 1),
					(33, '注册密钥', NULL, 0, 1, 5.1),
					(34, '密钥查看', 'reg-key:query', 33, 2, 0),
					(35, '密钥添加', 'reg-key:add', 33, 2, 1),
					(36, '密钥删除', 'reg-key:delete', 33, 2, 2)
				`),
				// 先写入默认权限，再创建首个角色。两条语句共用同一个批次。
				c.env.db.prepare(`
					WITH default_permissions(id, perm_id) AS (
						VALUES (100, 2), (101, 21), (102, 22), (103, 23), (104, 24),
						       (105, 4), (106, 5), (107, 1), (108, 37), (109, 38)
					)
					INSERT INTO role_perm (id, role_id, perm_id)
					SELECT id, 1, perm_id FROM default_permissions
					WHERE NOT EXISTS (SELECT 1 FROM role)
					  AND NOT EXISTS (SELECT 1 FROM role_perm)
				`),
				c.env.db.prepare(`
					INSERT INTO role (
						role_id, name, key, create_time, sort, description, user_id, is_default, send_count, send_type, account_count, avail_domain, ban_email, ban_email_type
					)
					SELECT 1, '普通用户', NULL, '0000-00-00 00:00:00', 0, '只有普通使用权限', 0, 1, 0, 'count', 10, '', '', 0
					WHERE NOT EXISTS (SELECT 1 FROM role)
				`)
			]);
		} catch (error) {
			this.handleMigrationError(error);
		}
	},

	handleMigrationError(error) {
		const message = error.cause?.message || error.message;
		if (/duplicate column name/i.test(message)) return;
		throw error;
	}
};
export { dbInit };
