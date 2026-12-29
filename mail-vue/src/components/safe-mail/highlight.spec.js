import { describe, expect, it, vi } from 'vitest'
import { highlightDocument } from './highlight.js'

const TITLES = { code: 'copy code', address: 'copy address' }

function docOf(body) {
    return new DOMParser().parseFromString(`<body>${body}</body>`, 'text/html')
}

describe('highlightDocument', () => {
    it('wraps matches in focusable marks without changing textContent', () => {
        const doc = docOf('<p>Your code is <b>482 913</b>, ask help@ex.test.</p>')
        const before = doc.body.textContent
        highlightDocument(doc, '482913', TITLES)
        const marks = [...doc.querySelectorAll('mark[data-mail-copy]')]
        expect(marks.map((m) => [m.dataset.mailCopy, m.textContent, m.title, m.tabIndex])).toEqual([
            ['code', '482 913', 'copy code', 0],
            ['address', 'help@ex.test', 'copy address', 0]
        ])
        expect(doc.body.textContent).toBe(before)
        expect(doc.head.querySelector('style')).toBeTruthy()
    })

    it('skips links, scripts, styles, textareas and svg', () => {
        const doc = docOf(
            '<a href="#">482913</a><script>482913</script><style>/*482913*/</style>'
            + '<textarea>482913</textarea><svg><text>482913</text></svg><title>482913</title>'
        )
        highlightDocument(doc, '482913', TITLES)
        expect(doc.querySelectorAll('mark')).toHaveLength(0)
    })

    it('stops at 200 marks and skips a body over 200KB', () => {
        const many = docOf('<p>a@ex.test</p>'.repeat(260))
        highlightDocument(many, '', TITLES)
        expect(many.querySelectorAll('mark')).toHaveLength(200)

        const huge = docOf(`<p>a@ex.test</p><p>${'x'.repeat(200 * 1024)}</p>`)
        highlightDocument(huge, '', TITLES)
        expect(huge.querySelectorAll('mark')).toHaveLength(0)
    })

    it('leaves the mail as it was when walking fails', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const doc = docOf('<p>482913</p>')
        const before = doc.body.innerHTML
        doc.createTreeWalker = () => {
            throw new Error('boom')
        }
        expect(() => highlightDocument(doc, '482913', TITLES)).not.toThrow()
        expect(doc.body.innerHTML).toBe(before)
        expect(warn).toHaveBeenCalled()
        warn.mockRestore()
    })
})
