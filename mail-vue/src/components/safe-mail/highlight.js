import { MAX_MARKS, MAX_TEXT, findMarks } from '@/utils/mail-marks.js'

const SKIP = 'a,script,style,title,textarea,select,noscript,svg,math,mark[data-mail-copy]'

// The mail picks its own background, so the mark brings both colours with it.
const MARK_STYLE = 'mark[data-mail-copy]{background:#ffe58f!important;color:#1f1f1f!important;'
    + '-webkit-text-fill-color:#1f1f1f;box-shadow:0 0 0 1px #ad6800;border-radius:2px;padding:0;cursor:pointer}'

export function highlightDocument(doc, code, titles) {
    try {
        if (!doc.body) return
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        const nodes = []
        let length = 0
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement.closest(SKIP)) continue
            length += node.data.length
            if (length > MAX_TEXT) return
            nodes.push(node)
        }

        let left = MAX_MARKS
        for (const node of nodes) {
            if (!left) break
            const matches = findMarks(node.data, code).slice(0, left)
            if (!matches.length) continue
            left -= matches.length
            const fragment = doc.createDocumentFragment()
            let at = 0
            for (const { start, end, kind } of matches) {
                const mark = doc.createElement('mark')
                mark.setAttribute('data-mail-copy', kind)
                mark.setAttribute('tabindex', '0')
                mark.setAttribute('role', 'button')
                mark.setAttribute('title', titles[kind])
                mark.textContent = node.data.slice(start, end)
                fragment.append(node.data.slice(at, start), mark)
                at = end
            }
            fragment.append(node.data.slice(at))
            node.replaceWith(fragment)
        }

        if (left < MAX_MARKS) {
            const style = doc.createElement('style')
            style.textContent = MARK_STYLE
            doc.head.append(style)
        }
    } catch (err) {
        console.warn('[SafeMailRenderer] highlight failed', err)
    }
}
