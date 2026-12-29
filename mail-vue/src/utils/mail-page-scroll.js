// 空格连读(Outlook「单键阅读」/ Thunderbird 的空格):一次翻一页,读到底由调用方切下一封。
// 邮件详情有两级滚动:外层是详情滚动区(邮件头、正文框、附件),内层是正文框自己的文档。
// 按阅读顺序走:向下先把外层滚到正文框底边露出,再翻正文框,正文框到底再翻外层(附件区)。
// 状态都是纯数字,DOM 读取留在组件里,这里只做判定。

const EPSILON = 2
const PAGE_RATIO = 0.9

const canDown = s => s.scrollTop + s.clientHeight < s.scrollHeight - EPSILON
const canUp = s => s.scrollTop > EPSILON
const step = height => Math.max(40, Math.round(height * PAGE_RATIO))

// 正文框在外层视口里实际露出的高度。下分栏 / 展开后框比视口高,按整个框高翻会跳过中间一段。
function visibleFrame(outer, frame) {
    const shown = Math.min(frame.bottom, outer.top + outer.clientHeight) - Math.max(frame.top, outer.top)
    return Math.max(0, Math.min(frame.clientHeight, shown))
}

// 视口下方、正文框内容之后的空白高度。框自己还能滚时没有空白可言。
function blankBelow(outer, frame) {
    if (!frame || frame.contentHeight == null || canDown(frame)) return 0
    const viewBottom = outer.top + outer.clientHeight
    return Math.max(0, frame.bottom - Math.max(viewBottom, frame.top + frame.contentHeight))
}

// 外层视口下方还有多少没读的内容。contentBottom 是最后一块内容(正文 / 附件)的底边:
// 它下面只剩边距,不值得再翻一页;量不到时按整个滚动区算,不猜边距。
function outerLeft(outer, frame) {
    const viewBottom = outer.top + outer.clientHeight
    const end = outer.contentBottom ?? outer.top + outer.scrollHeight - outer.scrollTop
    return Math.min(end - viewBottom, outer.scrollHeight - outer.scrollTop - outer.clientHeight) - blankBelow(outer, frame)
}

/**
 * @param outer {top, clientHeight, scrollTop, scrollHeight, contentBottom?}  top / contentBottom 为视口坐标
 * @param frame {top, bottom, clientHeight, scrollTop, scrollHeight, contentHeight?} | null
 *   top/bottom 为正文框在视口里的位置;contentHeight 是框内实际内容高度(框有最小高度,短邮件下面是空白)
 * @param direction 1 向下 / -1 向上
 * @returns {{target: 'outer'|'frame', by: number}|null}  null = 这个方向已经读完
 */
export function planPageStep(outer, frame, direction) {
    const page = step(outer.clientHeight)
    if (direction > 0) {
        if (frame && canDown(frame)) {
            const hidden = frame.bottom - (outer.top + outer.clientHeight)
            if (hidden > EPSILON && canDown(outer)) return { target: 'outer', by: Math.min(page, hidden) }
            return { target: 'frame', by: step(visibleFrame(outer, frame)) }
        }
        return outerLeft(outer, frame) > EPSILON ? { target: 'outer', by: page } : null
    }
    if (frame && canUp(frame)) {
        const hidden = outer.top - frame.top
        if (hidden > EPSILON && canUp(outer)) return { target: 'outer', by: -Math.min(page, hidden) }
        return { target: 'frame', by: -step(visibleFrame(outer, frame)) }
    }
    return canUp(outer) ? { target: 'outer', by: -page } : null
}
