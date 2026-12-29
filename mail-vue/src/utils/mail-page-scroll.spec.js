import { describe, expect, it } from 'vitest'
import { planPageStep } from './mail-page-scroll.js'

// 外层 = 详情滚动区(视口 top 0,高 500);正文框 = 同源 iframe,top/bottom 是它在视口里的位置。
const outer = (scrollTop, scrollHeight = 1500) => ({ top: 0, clientHeight: 500, scrollTop, scrollHeight })
const frame = (top, scrollTop, scrollHeight = 2000) => ({ top, bottom: top + 400, clientHeight: 400, scrollTop, scrollHeight })

describe('planPageStep 向下', () => {
    it('正文框底边还在视口下方时先滚外层,最多滚到底边露出', () => {
        expect(planPageStep(outer(0), frame(300, 0), 1)).toEqual({ target: 'outer', by: 200 })
        expect(planPageStep(outer(0), frame(900, 0), 1)).toEqual({ target: 'outer', by: 450 })
    })

    it('正文框整个可见后翻正文框', () => {
        expect(planPageStep(outer(200), frame(100, 0), 1)).toEqual({ target: 'frame', by: 360 })
    })

    it('正文框到底后继续翻外层(附件区)', () => {
        expect(planPageStep(outer(200), frame(100, 1600), 1)).toEqual({ target: 'outer', by: 450 })
    })

    it('外层也到底时返回 null,由调用方切下一封', () => {
        expect(planPageStep(outer(1000), frame(100, 1600), 1)).toBeNull()
    })

    it('外层到底但正文框底边仍被裁掉时直接翻正文框,按露出的 200px 翻', () => {
        expect(planPageStep(outer(1000), frame(300, 0), 1)).toEqual({ target: 'frame', by: 180 })
    })

    it('没有正文框(纯文本邮件)只看外层', () => {
        expect(planPageStep(outer(0), null, 1)).toEqual({ target: 'outer', by: 450 })
        expect(planPageStep(outer(1000), null, 1)).toBeNull()
    })

    it('不足一屏的短邮件直接返回 null', () => {
        expect(planPageStep(outer(0, 500), frame(100, 0, 400), 1)).toBeNull()
    })

    // 正文框有最小高度,短邮件下面是一大块空白:只剩空白可翻时算读完,不让人多按几下。
    it('正文框里只剩空白时算读完', () => {
        const short = { top: 100, bottom: 750, clientHeight: 650, scrollTop: 0, scrollHeight: 650, contentHeight: 200 }
        expect(planPageStep(outer(0, 750), short, 1)).toBeNull()
    })

    it('空白下面还有附件时照常翻外层', () => {
        const short = { top: 100, bottom: 750, clientHeight: 650, scrollTop: 0, scrollHeight: 650, contentHeight: 200 }
        expect(planPageStep(outer(0, 900), short, 1)).toEqual({ target: 'outer', by: 450 })
    })

    // contentBottom = 最后一块内容(正文/附件)的底边;它下面只剩边距。
    it('按最后一块内容的底边判断,边距不算未读,半行尾字算', () => {
        expect(planPageStep({ ...outer(0, 547), contentBottom: 499 }, null, 1)).toBeNull()
        expect(planPageStep({ ...outer(0, 547), contentBottom: 517 }, null, 1)).toEqual({ target: 'outer', by: 450 })
    })

    it('量不到内容底边时不猜边距', () => {
        expect(planPageStep(outer(0, 540), null, 1)).toEqual({ target: 'outer', by: 450 })
    })

    // 下分栏 / 展开后正文框比视口高,只露出一部分:按整个框高翻会跳过中间一段。
    it('正文框只露出一部分时按可见高度翻', () => {
        const clipped = { top: 50, bottom: 700, clientHeight: 650, scrollTop: 0, scrollHeight: 3000 }
        expect(planPageStep(outer(1000), clipped, 1)).toEqual({ target: 'frame', by: 405 })
    })

    it('内容超出视口时不当成空白', () => {
        const tall = { top: 100, bottom: 750, clientHeight: 650, scrollTop: 0, scrollHeight: 650, contentHeight: 600 }
        expect(planPageStep(outer(0, 750), tall, 1)).toEqual({ target: 'outer', by: 450 })
    })
})

describe('planPageStep 向上', () => {
    it('正文框顶边在视口上方时先滚外层把顶边露出', () => {
        expect(planPageStep(outer(600), frame(-150, 800), -1)).toEqual({ target: 'outer', by: -150 })
    })

    it('正文框顶边可见时往上翻正文框', () => {
        expect(planPageStep(outer(200), frame(50, 800), -1)).toEqual({ target: 'frame', by: -360 })
    })

    it('正文框只露出一部分时按可见高度上翻', () => {
        const clipped = { top: 50, bottom: 700, clientHeight: 650, scrollTop: 1000, scrollHeight: 3000 }
        expect(planPageStep(outer(0), clipped, -1)).toEqual({ target: 'frame', by: -405 })
    })

    it('正文框在顶部时翻外层,都在顶部返回 null', () => {
        expect(planPageStep(outer(300), frame(50, 0), -1)).toEqual({ target: 'outer', by: -450 })
        expect(planPageStep(outer(0), frame(100, 0), -1)).toBeNull()
    })
})
