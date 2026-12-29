import { describe, expect, it } from 'vitest'
import { MAX_MARKS, MAX_TEXT, findMarks, splitPlainText } from './mail-marks.js'

const values = (text, code) => findMarks(text, code).map((m) => [m.kind, text.slice(m.start, m.end), m.value])

describe('findMarks', () => {
    it('matches the code, also next to CJK text', () => {
        expect(values('验证码482913请查收', '482913')).toEqual([['code', '482913', '482913']])
    })

    it('allows whitespace or hyphen between the code characters and returns the stored value', () => {
        expect(values('code 482 913.', '482913')).toEqual([['code', '482 913', '482913']])
        expect(values('code 4-8-2-9-1-3', '482913')).toEqual([['code', '4-8-2-9-1-3', '482913']])
        expect(values('code ABCD12', 'ABCD12')).toEqual([['code', 'ABCD12', 'ABCD12']])
        expect(values('code 482913', '482-913')).toEqual([['code', '482913', '482-913']])
    })

    it('does not match inside a longer token', () => {
        expect(findMarks('order 14829130 and X482913 and 482913Z', '482913')).toEqual([])
    })

    it('finds email addresses and lets an address win over a code inside it', () => {
        expect(values('mail 482913@ex.test, or a.b+c@sub.example.co.uk.', '482913')).toEqual([
            ['address', '482913@ex.test', '482913@ex.test'],
            ['address', 'a.b+c@sub.example.co.uk', 'a.b+c@sub.example.co.uk']
        ])
    })

    it('ignores an empty or too short code', () => {
        expect(findMarks('12 and 123', '12')).toEqual([])
        expect(findMarks('482913', '')).toEqual([])
    })

    it('caps the number of marks and skips oversized text', () => {
        expect(findMarks('a@ex.test '.repeat(MAX_MARKS + 50), '')).toHaveLength(MAX_MARKS)
        expect(findMarks(`a@ex.test ${'x'.repeat(MAX_TEXT)}`, '')).toEqual([])
    })

    it('stays fast on a long run without any address', () => {
        const started = Date.now()
        findMarks('a'.repeat(MAX_TEXT), '482913')
        findMarks('a.'.repeat(MAX_TEXT / 2), '482913')
        expect(Date.now() - started).toBeLessThan(1000)
    })
})

describe('splitPlainText', () => {
    const text = 'Code 482913\nOpen https://ex.test/a?u=x@y.test&c=482913. Or mail help@ex.test (http://ex.test/b)'

    it('never changes the text', () => {
        expect(splitPlainText(text, '482913').map((p) => p.text).join('')).toBe(text)
    })

    it('cuts urls without trailing punctuation and does not mark inside them', () => {
        const parts = splitPlainText(text, '482913').filter((p) => p.kind !== 'text')
        expect(parts.map((p) => [p.kind, p.text])).toEqual([
            ['code', '482913'],
            ['url', 'https://ex.test/a?u=x@y.test&c=482913'],
            ['address', 'help@ex.test'],
            ['url', 'http://ex.test/b']
        ])
    })

    it('keeps a balanced closing parenthesis inside a url', () => {
        const parts = splitPlainText('https://ex.test/a_(b)', '')
        expect(parts).toEqual([{ kind: 'url', text: 'https://ex.test/a_(b)', value: 'https://ex.test/a_(b)' }])
    })

    it('returns one text part for oversized input', () => {
        const big = `https://ex.test ${'x'.repeat(MAX_TEXT)}`
        expect(splitPlainText(big, '')).toEqual([{ kind: 'text', text: big, value: big }])
    })
})
