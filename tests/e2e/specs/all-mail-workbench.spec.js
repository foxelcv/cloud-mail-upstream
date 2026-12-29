import path from 'node:path'
import { expect, test } from '../fixtures/share.js'
import { MAILBOX } from '../harness/constants.js'

// 全部邮件工作台的浏览器验收:分栏、空格预览、列表复制、链接确认、快捷建邮箱。
// D1 状态跨 run 持久,行断言一律用唯一主题过滤。E2E_SHOTS=<dir> 时额外留截图。

const LINK = 'https://example.org/verify?token=abc123&lang=en'

async function shot(page, name) {
	if (process.env.E2E_SHOTS) {
		await page.screenshot({ path: path.join(process.env.E2E_SHOTS, `${name}.png`) })
	}
}

async function setLinkConfirm(world, on) {
	const out = await world.api.api('PUT', '/setting/set', { token: world.seed.ownerJwt, body: { linkConfirm: on ? 0 : 1 } })
	expect(out.json.code).toBe(200)
}

async function openAllMail(page, world) {
	await page.addInitScript((jwt) => localStorage.setItem('token', jwt), world.seed.ownerJwt)
	await page.goto('/all-mail', { waitUntil: 'domcontentloaded' })
	await page.locator('.email-row').first().waitFor()
}

async function chooseView(page, name) {
	await page.locator('.view-mode').click()
	await page.getByRole('menuitem', { name }).click()
}

const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText())

// 一直按空格,直到详情换成期望的那封;返回按了几下。
async function spaceUntil(page, codeValue, expected, max) {
	for (let presses = 1; presses <= max; presses++) {
		await page.keyboard.press('Space')
		await page.waitForTimeout(200)
		if ((await codeValue.textContent())?.trim() === expected) return presses
	}
	throw new Error(`still not ${expected} after ${max} presses`)
}
const row = (page, subject) => page.locator('.email-row').filter({ hasText: subject })

async function seedMails(world, tag) {
	const html = (code) => `<div style="font-family:Arial"><h2>Sign in</h2><p>Your verification code is <b>${code}</b>.</p>`
		+ `<p>Questions? Write to help@example.org.</p><p><a id="go" href="${LINK}">Verify my account</a></p>`
		+ `<svg width="160" height="30"><a href="${LINK}&svg=1"><text id="svg" x="0" y="20">SVG link</text></a></svg></div>`
	for (const [name, code] of [['one', '111222'], ['two', '333444'], ['three', '555666']]) {
		await world.api.injectEmail({ subject: `${tag}-${name}`, code, html: html(code), withAttachment: false })
	}
}

test('right pane reads several mails without leaving the list, and narrows gracefully', async ({ page, world }) => {
	const tag = `pane-${Date.now()}`
	await seedMails(world, tag)
	await page.setViewportSize({ width: 1600, height: 900 })
	await openAllMail(page, world)
	await shot(page, '01-page-mode')
	await chooseView(page, 'Right of list')

	await row(page, `${tag}-three`).click()
	const pane = page.locator('.pane-area')
	await expect(pane.locator('.code-value')).toHaveText('555666')
	await expect(page).toHaveURL(/\/all-mail$/)
	await expect(pane.frameLocator('iframe').locator('mark[data-mail-copy="code"]').first()).toHaveText('555666')
	await shot(page, '02-right-pane')

	await page.keyboard.press('ArrowDown')
	await expect(pane.locator('.code-value')).toHaveText('333444')
	await page.keyboard.press('ArrowDown')
	await expect(pane.locator('.code-value')).toHaveText('111222')
	await expect(page.locator('.email-row.is-active')).toContainText(`${tag}-one`)

	await page.setViewportSize({ width: 1100, height: 900 })
	await expect(page.locator('.split.bottom')).toBeVisible()
	await shot(page, '03-narrow-falls-to-bottom')
	await page.setViewportSize({ width: 390, height: 800 })
	await expect(page.locator('.split.page')).toBeVisible()
	await shot(page, '04-phone')
	await page.setViewportSize({ width: 1600, height: 900 })
	await expect(page.locator('.split.right')).toBeVisible()

	await chooseView(page, 'Below list')
	await row(page, `${tag}-two`).click()
	await expect(pane.locator('.code-value')).toHaveText('333444')
	await shot(page, '05-bottom-pane')
})

test('Space previews the selected mail, reads on to the next one, arrows move, Escape closes, Enter opens the page', async ({ page, world }) => {
	const tag = `space-${Date.now()}`
	await seedMails(world, tag)
	await page.setViewportSize({ width: 1440, height: 900 })
	await openAllMail(page, world)

	const checkbox = row(page, `${tag}-three`).locator('.el-checkbox')
	await checkbox.click()
	await page.keyboard.press('Space')
	const dialog = page.locator('.mail-preview-dialog')
	await expect(dialog.locator('.code-value')).toHaveText('555666')
	await expect(checkbox).toHaveClass(/is-checked/)
	await shot(page, '06-space-preview')
	// 短邮件下面只是正文框的空白:一下空格就该到下一封。正文框没加载完时空格被有意吞掉
	// (免得跳过还没看到的邮件),所以先等正文出现 —— 人也是看到正文才按。
	await expect(dialog.frameLocator('iframe').locator('h2')).toBeVisible()
	expect(await spaceUntil(page, dialog.locator('.code-value'), '333444', 4)).toBe(1)

	// 焦点进到正文框里,按键仍然有效。
	await dialog.frameLocator('iframe').locator('h2').click()
	await page.keyboard.press('ArrowDown')
	await expect(dialog.locator('.code-value')).toHaveText('111222')
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()

	await page.keyboard.press('Enter')
	await expect(page).toHaveURL(/\/all-mail\/messages$/)
	await expect(page.locator('.email-title')).toHaveText(`${tag}-one`)
})

test('Space reads a long mail page by page in the pane, then moves to the next mail', async ({ page, world }) => {
	const tag = `read-${Date.now()}`
	const body = (code, extra = '') => `<h2>Sign in</h2><p>Your verification code is <b>${code}</b>.</p>${extra}`
	await world.api.injectEmail({ subject: `${tag}-next`, code: '777888', html: body('777888'), withAttachment: false })
	const paragraphs = Array.from({ length: 80 }, (_, i) => `<p>Paragraph ${i + 1} of a long newsletter.</p>`).join('')
	await world.api.injectEmail({
		subject: `${tag}-long`, code: '246810', html: body('246810', `${paragraphs}<p id="last">The end.</p>`), withAttachment: false
	})
	await page.setViewportSize({ width: 1600, height: 900 })
	await openAllMail(page, world)
	await chooseView(page, 'Right of list')
	await row(page, `${tag}-long`).click()
	const pane = page.locator('.pane-area')
	const codeValue = pane.locator('.code-value')
	await expect(codeValue).toHaveText('246810')
	await expect(pane.frameLocator('iframe').locator('#last')).toBeAttached()

	const frameTop = () => pane.locator('iframe').evaluate(f => f.contentDocument.scrollingElement.scrollTop)
	await page.keyboard.press('Space')
	await page.keyboard.press('Space')
	await expect.poll(frameTop).toBeGreaterThan(0)
	await expect(codeValue).toHaveText('246810')
	await shot(page, '06b-space-paging')
	const paged = await frameTop()
	await page.keyboard.press('Shift+Space')
	await expect.poll(frameTop).toBeLessThan(paged)

	expect(await spaceUntil(page, codeValue, '777888', 30)).toBeGreaterThan(2)
	await expect(page.locator('.email-row.is-active')).toContainText(`${tag}-next`)
})

test('in the bottom pane every Space step stays inside what was visible, so no part of the body is skipped', async ({ page, world }) => {
	const tag = `bottom-${Date.now()}`
	const paragraphs = Array.from({ length: 80 }, (_, i) => `<p>Paragraph ${i + 1} of a long newsletter.</p>`).join('')
	await world.api.injectEmail({ subject: `${tag}-next`, code: '135790', html: '<p>Your verification code is <b>135790</b>.</p>', withAttachment: false })
	await world.api.injectEmail({
		subject: `${tag}-long`, code: '864200', html: `<p>Your verification code is <b>864200</b>.</p>${paragraphs}`, withAttachment: false
	})
	await page.setViewportSize({ width: 1600, height: 900 })
	await openAllMail(page, world)
	await chooseView(page, 'Below list')
	await row(page, `${tag}-long`).click()
	const pane = page.locator('.pane-area')
	const codeValue = pane.locator('.code-value')
	await expect(codeValue).toHaveText('864200')
	await expect(pane.frameLocator('iframe').locator('p').last()).toBeAttached()

	// 正文框内容的可见区间(框内坐标):框在外层视口里露出的那一段。
	const visible = () => pane.evaluate((root) => {
		const frame = root.querySelector('iframe')
		const wrap = root.querySelector('.scrollbar .el-scrollbar__wrap')
		const f = frame.getBoundingClientRect()
		const w = wrap.getBoundingClientRect()
		const top = frame.contentDocument.scrollingElement.scrollTop
		return [top + Math.max(0, w.top - f.top), top + Math.min(f.height, w.bottom - f.top)]
	})
	let seen = await visible()
	for (let presses = 0; presses < 40 && (await codeValue.textContent())?.trim() === '864200'; presses++) {
		await page.keyboard.press('Space')
		await page.waitForTimeout(150)
		if ((await codeValue.textContent())?.trim() !== '864200') break
		const now = await visible()
		expect(now[0]).toBeLessThanOrEqual(seen[1])
		seen = now
	}
	await expect(codeValue).toHaveText('135790')
})

// Mailchimp 等模板自带 html,body{height:100%}:正文在 body 里滚,文档根只剩注入内边距那点余量。
test('a template whose body scrolls is read to its last paragraph before moving on', async ({ page, world }) => {
	const tag = `bodyscroll-${Date.now()}`
	const paragraphs = Array.from({ length: 80 }, (_, i) => `<p>Paragraph ${i + 1} of a long newsletter.</p>`).join('')
	await world.api.injectEmail({ subject: `${tag}-next`, code: '975310', html: '<p>Your verification code is <b>975310</b>.</p>', withAttachment: false })
	await world.api.injectEmail({
		subject: `${tag}-long`, code: '642086', withAttachment: false,
		html: `<style>html,body{height:100%}</style><p>Your verification code is <b>642086</b>.</p>${paragraphs}<p id="last">The end.</p>`
	})
	await page.setViewportSize({ width: 1600, height: 900 })
	await openAllMail(page, world)
	await chooseView(page, 'Below list')
	await row(page, `${tag}-long`).click()
	const pane = page.locator('.pane-area')
	const codeValue = pane.locator('.code-value')
	await expect(codeValue).toHaveText('642086')
	await expect(pane.frameLocator('iframe').locator('#last')).toBeAttached()

	// 最后一段是否完整出现在用户眼前:在正文框视口内,也在外层滚动区视口内。
	const lastSeen = () => pane.evaluate((root) => {
		const frame = root.querySelector('iframe')
		const wrap = root.querySelector('.scrollbar .el-scrollbar__wrap').getBoundingClientRect()
		const f = frame.getBoundingClientRect()
		const r = frame.contentDocument.getElementById('last').getBoundingClientRect()
		const top = f.top + r.top
		const bottom = f.top + r.bottom
		return r.top >= 0 && r.bottom <= frame.clientHeight && top >= wrap.top && bottom <= wrap.bottom
	})
	let seen = false
	for (let presses = 0; presses < 60; presses++) {
		seen ||= await lastSeen()
		await page.keyboard.press('Space')
		await page.waitForTimeout(150)
		if ((await codeValue.textContent())?.trim() !== '642086') break
	}
	await expect(codeValue).toHaveText('975310')
	expect(seen).toBe(true)
})

test('page mode: Down-arrow then Space previews without clicking a row', async ({ page, world }) => {
	const tag = `nokey-${Date.now()}`
	await seedMails(world, tag)
	await page.setViewportSize({ width: 1440, height: 900 })
	await openAllMail(page, world)
	// 刚渲染出首行的一瞬间按 ↓ 偶尔被吞(8 次 3 次;等 1 秒后 8/8 通过),再按即可 —— 见决策卡增补 A 已知限制。
	await page.waitForLoadState('networkidle')
	await page.keyboard.press('ArrowDown')
	await expect(page.locator('.email-row.is-active')).toHaveCount(1)
	await page.keyboard.press('Space')
	const dialog = page.locator('.mail-preview-dialog')
	await expect(dialog.locator('.code-value')).toHaveText('555666')
	await expect(page).toHaveURL(/\/all-mail$/)
})

test('code and recipient address copy straight from the list with a toast', async ({ page, world }) => {
	const tag = `copy-${Date.now()}`
	await world.api.injectEmail({
		subject: `${tag}-ja`, withAttachment: false,
		// AI 桩拿到的是另一个值:只有规则层真的认出日文,期望码才对得上。
		code: '000000', expectCode: '482913',
		text: '認証コード: 482913\nこのコードは10分間有効です。', html: '<p>認証コード: <b>482913</b></p>'
	})
	await openAllMail(page, world)
	const target = row(page, `${tag}-ja`)

	await target.locator('.code-tag').click()
	await expect(page.locator('.el-message').filter({ hasText: 'Code copied' })).toBeVisible()
	expect(await clipboard(page)).toBe('482913')
	await target.locator('.address-copy').click()
	await expect(page.locator('.el-message').filter({ hasText: 'Address copied' })).toBeVisible()
	expect(await clipboard(page)).toBe(MAILBOX)
	await expect(page).toHaveURL(/\/all-mail$/)
})

test('with confirmation on, a body link shows its full address before anything opens', async ({ page, context, world }) => {
	const tag = `link-${Date.now()}`
	await context.route('https://example.org/**', (route) => route.fulfill({ contentType: 'text/html', body: 'target' }))
	await seedMails(world, tag)
	await setLinkConfirm(world, true)
	try {
		await page.setViewportSize({ width: 1600, height: 900 })
		await openAllMail(page, world)
		await chooseView(page, 'Right of list')
		await row(page, `${tag}-three`).click()
		const frame = page.locator('.pane-area').frameLocator('iframe')
		await expect(frame.locator('mark').first()).toBeVisible()

		await frame.locator('#svg').click()
		await expect(page.locator('[data-link-url]')).toHaveText(`${LINK}&svg=1`)
		await page.keyboard.press('Escape')
		await expect(page.locator('[data-link-url]')).toHaveCount(0)
		// Esc 只关确认框,不能连分栏一起关。
		await expect(page.locator('.pane-area .code-value')).toBeVisible()

		await frame.locator('#go').click()
		await expect(page.locator('[data-link-url]')).toHaveText(LINK)
		await shot(page, '07-link-dialog')
		expect(context.pages()).toHaveLength(1)
		await page.locator('[data-link-copy]').click()
		await expect.poll(() => clipboard(page)).toBe(LINK)
		const [opened] = await Promise.all([context.waitForEvent('page'), page.locator('[data-link-go]').click()])
		await opened.waitForLoadState()
		expect(opened.url()).toBe(LINK)
		await opened.close()

		await frame.locator('mark[data-mail-copy="address"]').first().click()
		await expect.poll(() => clipboard(page)).toBe('help@example.org')

		// Safari / iOS 收不到框内事件(WebKit 218086):改写后的 href 自己就要落到确认页。
		const href = await frame.locator('#go').getAttribute('href')
		const fallback = await context.newPage()
		await fallback.setViewportSize({ width: 390, height: 800 })
		await fallback.goto(href)
		await expect(fallback.locator('[data-link-url]')).toHaveText(LINK)
		await shot(fallback, '08-link-page-phone')
		await fallback.waitForTimeout(500)
		expect(new URL(fallback.url()).pathname).toBe('/link')
	} finally {
		await setLinkConfirm(world, false)
	}
})

test('the share page follows the confirmation switch, also after a reload', async ({ page, context, world }) => {
	const tag = `share-${Date.now()}`
	const share = await world.api.createShare(world.seed)
	await seedMails(world, tag)
	await setLinkConfirm(world, true)
	try {
		await page.setViewportSize({ width: 390, height: 844 })
		await page.goto(`/s/${share.lid}#${share.sec}`)
		const showHtml = async () => {
			await page.locator('.safe-mail-toggle button').nth(1).click()
			await page.frameLocator('iframe').locator('#go').click()
			await expect(page.locator('[data-link-url]')).toHaveText(LINK)
		}
		await showHtml()
		await shot(page, '09-share-link-dialog')
		await page.reload()
		await showHtml()
		await page.locator('[data-link-cancel]').click()
		expect(context.pages()).toHaveLength(1)
		await page.evaluate(() => window.scrollTo(0, 0))
		await shot(page, '10-share-page')
	} finally {
		await setLinkConfirm(world, false)
	}
})

test('a mailbox can be created from all mail with a random prefix', async ({ page, world }) => {
	await openAllMail(page, world)
	await page.locator('.add-mailbox').click()
	await page.locator('.random-prefix').click()
	const address = await page.locator('.address-preview strong').textContent()
	expect(address).toMatch(/^[a-z][a-z0-9]{9,}@example\.com$/)
	await shot(page, '11-add-mailbox')
	const responses = []
	page.on('response', (res) => res.url().includes('/account/add') && responses.push(res))
	await page.locator('.add-submit').dblclick()
	await expect(page.locator('.el-message').filter({ hasText: address })).toBeVisible()
	expect(responses).toHaveLength(1)
	expect((await responses[0].json()).data.email).toBe(address)
})

test('sender text cannot turn the relaxed frame into a script host', async ({ page, world }) => {
	const tag = `xss-${Date.now()}`
	await world.api.injectEmail({
		subject: tag, code: '909090', withAttachment: false, text: 'Your verification code is 909090',
		html: '<p id="p">Your verification code is 909090</p><script>parent.__pwned = 1</script>'
			+ '<img src="data:," onerror="parent.__pwned = 2"><a id="js" href="javascript:parent.__pwned=3">x</a>'
			+ '<meta http-equiv="refresh" content="0;url=https://evil.test/"><form action="https://evil.test/"><button id="f">go</button></form>'
	})
	const evil = []
	page.on('request', (req) => req.url().includes('evil.test') && evil.push(req.url()))
	await page.setViewportSize({ width: 1600, height: 900 })
	await openAllMail(page, world)
	await chooseView(page, 'Right of list')
	await row(page, tag).click()
	const frame = page.locator('.pane-area').frameLocator('iframe')
	await frame.locator('#p').waitFor()
	await expect(page.locator('iframe[sandbox*="allow-scripts"]')).toHaveCount(0)
	await frame.locator('#js').click()
	await frame.locator('#f').click()
	await page.waitForTimeout(500)
	expect(await page.evaluate(() => window.__pwned)).toBeUndefined()
	expect(evil).toEqual([])
})
