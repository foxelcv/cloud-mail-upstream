const constant = {
	TOKEN_HEADER: 'Authorization',
	JWT_UID: 'user_id:',
	JWT_TOKEN: 'token:',
	TOKEN_EXPIRE: 60 * 60 * 24 * 15,
	// Bump this number to invalidate every existing login token.
	AUTH_GEN: 1,
	// 版本变化即触发自动迁移。上游数字后面跟本 fork 的迁移序号:上游升号或本 fork 新增
	// 迁移时都要改,否则新表/新列不会建。
	SETTING_VERSION: '309+fork.2',
	ATTACHMENT_PREFIX: 'attachments/',
	BACKGROUND_PREFIX: 'static/background/',
	ADMIN_ROLE: {
		name: 'admin',
		sendCount: 0,
		sendType: 'count',
		accountCount: 0,
		folderCount: 0
	}
}

export default constant
