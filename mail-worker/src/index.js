import cache from './infra/cache';
import app from './hono/webs';
import { email } from './email/email';
import userService from './service/user-service';
import verifyRecordService from './service/verify-record-service';
import emailService from './service/email-service';
import r2Service from './service/r2-service';
import oauthService from './service/oauth-service';
import analysisService from './service/analysis-service';
import mailShareCleanupService from './service/mail-share-cleanup-service';
import { shareDocumentIfGone } from './security/share-document-gone';
import { handleWsUpgrade } from './websocket/connect';
import proxyService from './service/proxy-service';
export { MailHub } from './websocket/hub'; // Durable Object 必须从 Worker 入口导出
export default {
	 async fetch(req, env, ctx) {

		const url = new URL(req.url)

		// WebSocket：浏览器连 /realtime，转到 MailHub Durable Object
		if (url.pathname === '/realtime') {
			return handleWsUpgrade(req, env);
		}

		// 邮件图片代理：验证邮件正文包含目标 URL 后，由 Worker 代拉图片。
		if (url.pathname === '/proxy') {
			return proxyService.fetchImage({ env }, url.searchParams);
		}

		if (url.pathname.startsWith('/api/')) {
			url.pathname = url.pathname.replace('/api', '')
			req = new Request(url.toString(), req)
			return app.fetch(req, env, ctx);
		}

		if (url.pathname.startsWith('/oss/')) {
			const key = url.pathname.slice('/oss/'.length);
			const resp = await r2Service.toObjResp({ env }, key);
			return resp || new Response('Not Found', { status: 404 });
		}

		 if (['/static/','/attachments/'].some(p => url.pathname.startsWith(p))) {
			 const resp = await r2Service.toObjResp({ env }, url.pathname.substring(1));
			 return resp || new Response('Not Found', { status: 404 });
		 }

		// P4:销毁的分享 URL 必须在 assets 之前变成浏览器原生 404,否则 SPA 的
		// single-page-application 兜底会对任何 /s/:lid 都回 200 + 业务壳。
		const gone = await shareDocumentIfGone(req, env);
		if (gone) {
			return gone;
		}

		return env.assets.fetch(req);
	},
	email: email,
	async scheduled(c, env, ctx) {
		if (c.cron === '*/30 * * * *') {
			await analysisService.refreshEchartsCache({ env })
			return;
		}

		await cache({ env }).clearExpired();
		await verifyRecordService.clearRecord({ env })
		await userService.resetDaySendCount({ env })
		await emailService.autoClean({ env })
		await analysisService.refreshEchartsCache({ env })
		await mailShareCleanupService.cleanupExpired({ env })
		await oauthService.clearNoBindOathUser({ env })
	},
};
