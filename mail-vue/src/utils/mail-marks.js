// Pure matching for what the viewer can click to copy. Shared by the HTML body walker
// and the plain-text view so both highlight the same things.

export const MAX_MARKS = 200
export const MAX_TEXT = 200 * 1024

// Every quantifier is bounded and the match may only start at a token boundary: the
// text is written by the sender, and an unanchored local part is quadratic on a long run.
const ADDRESS_RE = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}(?![A-Za-z0-9-])/g

const URL_RE = /https?:\/\/[^\s<>"'`，。；！？、（）【】《》「」]+/gi

// Latin, Greek and Cyrillic letters plus digits. CJK is left out on purpose: those
// scripts write no space around a code, so "验证码482913" has to match.
const TOKEN_CHAR = '[A-Za-z0-9\\u00C0-\\u024F\\u0370-\\u04FF]'

function codeRegex(code) {
    const chars = Array.from(String(code || '').replace(/[\s-]/g, ''))
    if (chars.length < 4 || chars.length > 16) return null
    const body = chars
        .map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[\\s-]{0,3}')
    return new RegExp(`(?<!${TOKEN_CHAR})${body}(?!${TOKEN_CHAR})`, 'g')
}

export function findMarks(text, code) {
    if (typeof text !== 'string' || !text || text.length > MAX_TEXT) return []
    const found = []
    for (const match of text.matchAll(ADDRESS_RE)) {
        if (found.length >= MAX_MARKS) break
        found.push({ start: match.index, end: match.index + match[0].length, kind: 'address', value: match[0] })
    }
    const pattern = codeRegex(code)
    if (pattern) {
        const addresses = found.slice()
        let count = 0
        for (const match of text.matchAll(pattern)) {
            if (count >= MAX_MARKS) break
            const start = match.index
            const end = start + match[0].length
            if (addresses.some((a) => start < a.end && end > a.start)) continue
            found.push({ start, end, kind: 'code', value: String(code) })
            count += 1
        }
    }
    return found.sort((a, b) => a.start - b.start).slice(0, MAX_MARKS)
}

function trimUrl(raw) {
    let url = raw.replace(/[.,;:!?\]}]+$/, '')
    while (url.endsWith(')') && url.split('(').length < url.split(')').length) {
        url = url.slice(0, -1).replace(/[.,;:!?\]}]+$/, '')
    }
    return url
}

export function splitPlainText(text, code) {
    const source = String(text || '')
    const plain = (value) => ({ kind: 'text', text: value, value })
    if (source.length > MAX_TEXT) return [plain(source)]

    const spans = []
    for (const match of source.matchAll(URL_RE)) {
        if (spans.length >= MAX_MARKS) break
        const url = trimUrl(match[0])
        spans.push({ start: match.index, end: match.index + url.length, kind: 'url', value: url })
    }
    const urls = spans.slice()
    for (const mark of findMarks(source, code)) {
        if (!urls.some((u) => mark.start < u.end && mark.end > u.start)) spans.push(mark)
    }
    spans.sort((a, b) => a.start - b.start)

    const parts = []
    let at = 0
    for (const span of spans) {
        if (span.start > at) parts.push(plain(source.slice(at, span.start)))
        parts.push({ kind: span.kind, text: source.slice(span.start, span.end), value: span.value })
        at = span.end
    }
    if (at < source.length) parts.push(plain(source.slice(at)))
    return parts
}
