/**
 * SafeMailRenderer document builder.
 *
 * Sandbox choice (AC-SEC-07 / AC-SEC-09, partly superseded by
 * docs/architecture/ADR-mail-body-frame-same-origin.md):
 *   allow-popups — target=_blank can open a tab
 *   allow-popups-to-escape-sandbox — that tab is a normal page
 *   allow-same-origin — the host can intercept clicks and mark copyable values
 *   never allow-scripts: together with allow-same-origin it voids the sandbox
 *
 * Link confirmation does not depend on the host listeners (WebKit 218086 never fires
 * them): external links are rewritten to the /link page before the frame sees them.
 *
 * Remote images load by default (AC-SEC-23). The sender can see
 * visitor IP, time, and User-Agent. Accepted product trade-off.
 * Auto-height is out of scope: it would need scripts in the frame.
 * Over-wide tables: there is no script-free equivalent of the old
 * host `zoom`. A 600px table in a narrower pane scrolls horizontally.
 */

export const IFRAME_SANDBOX =
    'allow-popups allow-popups-to-escape-sandbox allow-same-origin'

export const INNER_CSP = "script-src 'none'"

export const DEFAULT_FRAME_HEIGHT = '72vh'
export const EXPANDED_FRAME_HEIGHT = '90vh'

const CSP_META =
    `<meta http-equiv="Content-Security-Policy" content="${INNER_CSP}">`

const VIEWPORT_META =
    '<meta name="viewport" content="width=device-width, initial-scale=1">'

const FRAME_STYLE =
    '<style>html,body{margin:0;padding:8px;overflow:auto}img{max-width:100%;height:auto}</style>'

export function hasMeaningfulText(text) {
    return typeof text === 'string' && text.trim().length > 0
}

export function hasMeaningfulHtml(html) {
    return typeof html === 'string' && html.trim().length > 0
}

export function resolveView({ text, html, mode, preferredDefault = 'text' } = {}) {
    const hasText = hasMeaningfulText(text)
    const hasHtml = hasMeaningfulHtml(html)
    const wanted = preferredDefault === 'html' ? 'html' : 'text'
    if (!hasText && !hasHtml) {
        return { view: 'empty', notice: null, defaultMode: wanted }
    }
    if (!hasText && hasHtml) {
        return { view: 'html', notice: 'noPlainText', defaultMode: 'html' }
    }
    const effective = (mode === 'html' || mode === 'text') ? mode : wanted
    if (effective === 'html' && hasHtml) {
        return { view: 'html', notice: null, defaultMode: wanted }
    }
    return { view: 'text', notice: null, defaultMode: wanted }
}

// Same-origin made links inside a nested frame navigable; <template> may carry a
// declarative shadow root that DOMParser leaves inert but the frame would attach.
const REMOVED_ELEMENTS = 'base,iframe,frame,object,embed,template'
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const XLINK_NS = 'http://www.w3.org/1999/xlink'

// The canonical address, or '' when it must not be a link. There is deliberately no
// base URL: in srcdoc a relative address would resolve against this application.
export function safeHref(raw) {
    let value = String(raw ?? '').replace(/[\t\n\r]/g, '').trim()
    if (value.startsWith('//')) value = `https:${value}`
    let parsed
    try {
        parsed = new URL(value)
    } catch {
        return ''
    }
    return LINK_PROTOCOLS.has(parsed.protocol) ? parsed.href : ''
}

export function isWebUrl(url) {
    return /^https?:/i.test(url)
}

export function confirmUrl(url, origin = window.location.origin) {
    return `${origin}/link#${encodeURIComponent(url)}`
}

function allElements(doc) {
    return [...doc.querySelectorAll('*')]
}

function isLink(el) {
    return el.localName === 'a' || el.localName === 'area'
}

// SMIL can point an SVG link somewhere else without any script.
function isHrefAnimation(el) {
    return (el.localName === 'animate' || el.localName === 'set')
        && /href/i.test(el.getAttribute('attributeName') || '')
}

function linkAttributes(el) {
    return [...el.attributes].filter((attr) => (
        attr.name === 'href' || attr.name === 'xlink:href'
        || (attr.namespaceURI === XLINK_NS && attr.localName === 'href')
    ))
}

function rewriteLink(el, linkConfirm, origin) {
    let original = ''
    // href wins over xlink:href when an SVG link carries both.
    const attrs = linkAttributes(el).sort((a, b) => (a.name === 'href' ? -1 : b.name === 'href' ? 1 : 0))
    for (const attr of attrs) {
        const url = safeHref(attr.value)
        if (!url) {
            el.removeAttributeNode(attr)
        } else if (linkConfirm && isWebUrl(url)) {
            original = original || url
            attr.value = confirmUrl(url, origin)
        } else {
            attr.value = url
        }
    }
    el.removeAttribute('ping')
    el.removeAttribute('attributionsrc')
    el.setAttribute('target', '_blank')
    const rel = new Set((el.getAttribute('rel') || '').toLowerCase().split(/\s+/).filter(Boolean))
    rel.add('noopener')
    rel.add('noreferrer')
    el.setAttribute('rel', [...rel].join(' '))
    if (original) el.setAttribute('data-safe-link', original)
}

function sanitize(doc, linkConfirm, origin) {
    doc.querySelectorAll(REMOVED_ELEMENTS).forEach((el) => el.remove())
    for (const el of allElements(doc)) {
        if (isHrefAnimation(el)) {
            el.remove()
            continue
        }
        // Reserved for the host: a mail must not be able to name its own targets.
        el.removeAttribute('data-safe-link')
        el.removeAttribute('data-mail-copy')
        if (isLink(el)) rewriteLink(el, linkConfirm, origin)
    }
}

// Serialising and parsing again is not guaranteed to give the same tree, so the string
// the frame will actually parse is checked once more.
function assertClean(srcdoc, linkConfirm, origin) {
    const doc = new DOMParser().parseFromString(srcdoc, 'text/html')
    const clean = !doc.querySelector(REMOVED_ELEMENTS) && allElements(doc).every((el) => {
        if (isHrefAnimation(el)) return false
        if (!isLink(el)) return true
        return linkAttributes(el).every((attr) => {
            const url = safeHref(attr.value)
            if (!url) return false
            return !linkConfirm || !isWebUrl(url) || attr.value.startsWith(`${origin}/link#`)
        })
    })
    if (!clean) {
        throw new Error('SAFE_MAIL_SRCDOC_UNSTABLE')
    }
}

export function buildSrcdoc(html, { linkConfirm = true, origin = window.location.origin } = {}) {
    if (typeof html !== 'string') {
        throw new Error('SAFE_MAIL_SRCDOC_INVALID')
    }
    const doc = new DOMParser().parseFromString(html, 'text/html')
    sanitize(doc, linkConfirm, origin)
    doc.head.insertAdjacentHTML('afterbegin', CSP_META + VIEWPORT_META + FRAME_STYLE)

    let doctype = ''
    if (doc.doctype) {
        doctype = new XMLSerializer().serializeToString(doc.doctype)
    } else if (!/<(html|head)[\s>]/i.test(html)) {
        doctype = '<!DOCTYPE html>'
    }
    const srcdoc = doctype + doc.documentElement.outerHTML
    assertClean(srcdoc, linkConfirm, origin)
    return srcdoc
}

export function tryBuildSrcdoc(html, options) {
    try {
        return { ok: true, srcdoc: buildSrcdoc(html, options) }
    } catch (err) {
        console.error('[SafeMailRenderer] srcdoc build failed', err)
        return { ok: false, srcdoc: '', error: err }
    }
}

export function isSafeSandbox(sandbox) {
    const tokens = String(sandbox || '').trim().split(/\s+/).filter(Boolean)
    return !tokens.includes('allow-scripts')
}

export function supportsSrcdoc() {
    if (typeof document === 'undefined') return true
    return 'srcdoc' in document.createElement('iframe')
}
