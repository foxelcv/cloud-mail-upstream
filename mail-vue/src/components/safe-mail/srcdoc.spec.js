import assert from 'node:assert/strict'
import { describe, it } from 'vitest'
import {
    IFRAME_SANDBOX,
    INNER_CSP,
    hasMeaningfulText,
    hasMeaningfulHtml,
    resolveView,
    buildSrcdoc,
    tryBuildSrcdoc,
    isSafeSandbox
} from './srcdoc.js'

describe('sandbox tokens (AC-SEC-09, AC-SEC-07 popups)', () => {
    it('never contains allow-scripts and keeps the frame same-origin',
        () => {
            assert.equal(isSafeSandbox(IFRAME_SANDBOX), true)
            const tokens = IFRAME_SANDBOX.trim().split(/\s+/)
            assert.ok(!tokens.includes('allow-scripts'))
            assert.ok(tokens.includes('allow-same-origin'))
            assert.equal(isSafeSandbox(`${IFRAME_SANDBOX} allow-scripts`), false)
        })

    it('includes allow-popups and allow-popups-to-escape-sandbox',
        () => {
            const tokens = IFRAME_SANDBOX.trim().split(/\s+/)
            assert.ok(tokens.includes('allow-popups'))
            assert.ok(tokens.includes('allow-popups-to-escape-sandbox'))
        })
})

describe('resolveView (AC-SEC-01, AC-SEC-24)', () => {
    it('defaults to text when both text and html exist',
        () => {
            const view = resolveView({
                text: 'hello',
                html: '<p>hi</p>'
            })
            assert.equal(view.view, 'text')
            assert.equal(view.defaultMode, 'text')
            assert.equal(view.notice, null)
        })

    it('switches to html when the user asks and html exists',
        () => {
            const view = resolveView({
                text: 'hello',
                html: '<p>hi</p>',
                mode: 'html'
            })
            assert.equal(view.view, 'html')
        })

    it('uses sandboxed html plus notice when text is missing',
        () => {
            const view = resolveView({
                text: '   ',
                html: '<p>only html</p>'
            })
            assert.equal(view.view, 'html')
            assert.equal(view.defaultMode, 'html')
            assert.equal(view.notice, 'noPlainText')
        })

    it('keeps html plus notice if user flips to text on html-only mail',
        () => {
            const view = resolveView({
                text: '',
                html: '<p>only html</p>',
                mode: 'text'
            })
            assert.equal(view.view, 'html')
            assert.equal(view.notice, 'noPlainText')
        })

    it('stays on text when html is missing even if mode is html',
        () => {
            const view = resolveView({
                text: 'plain',
                html: '',
                mode: 'html'
            })
            assert.equal(view.view, 'text')
        })

    it('defaults to html when preferredDefault is html and both parts exist',
        () => {
            const view = resolveView({
                text: 'Weekly digest',
                html: '<table><tr><td>Acme Weekly</td></tr></table>',
                preferredDefault: 'html'
            })
            assert.equal(view.view, 'html')
            assert.equal(view.defaultMode, 'html')
            assert.equal(view.notice, null)
        })

    it('keeps share-style text default when preferredDefault is omitted',
        () => {
            const view = resolveView({
                text: 'Weekly digest',
                html: '<table><tr><td>Acme Weekly</td></tr></table>'
            })
            assert.equal(view.view, 'text')
            assert.equal(view.defaultMode, 'text')
        })

    it('still forces html plus notice when text is missing even if preferredDefault is text',
        () => {
            const view = resolveView({
                text: '',
                html: '<p>OTP 482917</p>',
                preferredDefault: 'text'
            })
            assert.equal(view.view, 'html')
            assert.equal(view.defaultMode, 'html')
            assert.equal(view.notice, 'noPlainText')
        })
})

describe('buildSrcdoc (AC-SEC-15, AC-SEC-16)', () => {
    it('wraps a fragment with CSP script-src none',
        () => {
            const doc = buildSrcdoc('<p onclick="alert(1)">hi</p>')
            assert.match(doc, /http-equiv="Content-Security-Policy"/i)
            assert.match(doc, /script-src 'none'/)
            assert.match(doc, /<p onclick="alert\(1\)">hi<\/p>/)
            assert.ok(!doc.includes('<script>'))
        })

    it('injects CSP into an existing document head',
        () => {
            const doc = buildSrcdoc(
                '<!DOCTYPE html><html><head><title>t</title></head><body>x</body></html>'
            )
            assert.match(doc, /<head[^>]*>[\s\S]*script-src 'none'/)
        })

    it('keeps sender script tags as-is while still setting CSP',
        () => {
            const doc = buildSrcdoc('<script>window.pwned=1</script><p>x</p>')
            assert.match(doc, /<script>window\.pwned=1<\/script>/)
            assert.match(doc, /script-src 'none'/)
        })
})

describe('tryBuildSrcdoc (AC-SEC-14)', () => {
    it('returns ok false instead of throwing on invalid input',
        () => {
            const result = tryBuildSrcdoc(null)
            assert.equal(result.ok, false)
            assert.equal(result.srcdoc, '')
        })
})

describe('meaningful fields',
    () => {
        it('treats whitespace-only as empty',
            () => {
                assert.equal(hasMeaningfulText('  \n'), false)
                assert.equal(hasMeaningfulHtml('   '), false)
                assert.equal(hasMeaningfulText('hi'), true)
                assert.equal(hasMeaningfulHtml('<p>x</p>'), true)
            })
    })


const ORIGIN = 'https://mail.test'

function parse(doc) {
    return new DOMParser().parseFromString(doc, 'text/html')
}

function linksOf(doc) {
    return [...parse(doc).querySelectorAll('*')].filter((el) => el.localName === 'a' || el.localName === 'area')
}

function hrefsOf(el) {
    return [el.getAttribute('href'), el.getAttributeNS('http://www.w3.org/1999/xlink', 'href')]
        .filter((value) => value !== null)
}

const HOSTILE_LINKS = [
    '<a href="https://evil.test/1">one</a>',
    '<A HREF=https://evil.test/2>two</A>',
    '<a\nhref\n=\n"https://evil.test/3">three</a>',
    '<a href="&#104;ttps&#58;//evil.test/4">four</a>',
    '<a href=" ht\ttps://evil.test/5 ">five</a>',
    '<a href="//evil.test/6">six</a>',
    '<map name="m"><area href="https://evil.test/7" shape="default"></map>',
    '<svg><a href="https://evil.test/8"><text>eight</text></a></svg>',
    '<svg><a xlink:href="https://evil.test/9"><text>nine</text></a></svg>',
    '<svg><a href="https://ok.test"><set attributeName="href" to="https://evil.test/10"/><animate attributeName="xlink:href" values="https://evil.test/11"/>x</a></svg>',
    '<iframe srcdoc="<a href=https://evil.test/12>x</a>"></iframe>',
    '<object data="https://evil.test/13"></object><embed src="https://evil.test/14">',
    '<div><template shadowrootmode="open"><a href="https://evil.test/15">shadow</a></template></div>'
].join('')

describe('buildSrcdoc link handling', () => {
    it('leaves no direct external link when confirmation is on', () => {
        const doc = buildSrcdoc(HOSTILE_LINKS, { linkConfirm: true, origin: ORIGIN })
        const links = linksOf(doc)
        assert.equal(links.length, 10)
        for (const link of links) {
            for (const href of hrefsOf(link)) {
                assert.ok(href.startsWith(`${ORIGIN}/link#`), href)
            }
            assert.equal(link.getAttribute('target'), '_blank')
            assert.match(link.getAttribute('rel'), /noopener/)
            assert.match(link.getAttribute('rel'), /noreferrer/)
        }
        assert.equal(parse(doc).querySelectorAll('iframe,frame,object,embed,template,set,animate').length, 0)
        assert.ok(!doc.includes('evil.test/12'))
        assert.ok(!doc.includes('evil.test/15'))
    })

    it('keeps the original address for the host and the visible text as sent', () => {
        const doc = buildSrcdoc(
            '<a href="https://ex.test/a?b=1#c" title="t">see <b>here</b></a>',
            { linkConfirm: true, origin: ORIGIN }
        )
        const [link] = linksOf(doc)
        assert.equal(link.getAttribute('data-safe-link'), 'https://ex.test/a?b=1#c')
        assert.equal(link.getAttribute('href'), `${ORIGIN}/link#${encodeURIComponent('https://ex.test/a?b=1#c')}`)
        assert.equal(link.innerHTML, 'see <b>here</b>')
        assert.equal(link.getAttribute('title'), 't')
    })

    it('drops host-reserved attributes and click side channels sent by the mail', () => {
        const doc = buildSrcdoc(
            '<a data-safe-link="https://good.test" ping="https://t.test" href="mailto:a@ex.test">x</a><mark data-mail-copy="code">1</mark>',
            { linkConfirm: true, origin: ORIGIN }
        )
        assert.ok(!doc.includes('data-safe-link'))
        assert.ok(!doc.includes('data-mail-copy'))
        assert.ok(!doc.includes('ping='))
    })

    it('strips every other protocol and relative addresses in both modes', () => {
        const html = [
            '<a href="javascript:alert(1)">1</a>',
            '<a href="JaVa&#x0A;Script:alert(1)">2</a>',
            '<a href="data:text/html,x">3</a>',
            '<a href="file:///c:/x">4</a>',
            '<a href="vbscript:x">5</a>',
            '<a href="/inbox">6</a>',
            '<a href="#top">7</a>',
            '<svg><a xlink:href="javascript:alert(1)">8</a></svg>'
        ].join('')
        for (const linkConfirm of [true, false]) {
            const links = linksOf(buildSrcdoc(html, { linkConfirm, origin: ORIGIN }))
            assert.equal(links.length, 8)
            assert.deepEqual(links.flatMap(hrefsOf), [])
        }
    })

    it('keeps mailto and tel, and leaves http links direct when confirmation is off', () => {
        const doc = buildSrcdoc(
            '<a href="mailto:a@ex.test">m</a><a href="tel:+100">t</a><a href="https://ex.test/x" target="_self" rel="nofollow">h</a>',
            { linkConfirm: false, origin: ORIGIN }
        )
        const links = linksOf(doc)
        assert.deepEqual(links.map((el) => el.getAttribute('href')), ['mailto:a@ex.test', 'tel:+100', 'https://ex.test/x'])
        assert.equal(links[2].getAttribute('target'), '_blank')
        assert.equal(links[2].getAttribute('rel'), 'nofollow noopener noreferrer')
        assert.ok(!doc.includes('data-safe-link'))
    })

    it('removes <base> and keeps doctype, head styles and body attributes', () => {
        const doc = buildSrcdoc(
            '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd"><html lang="fr"><head><base href="https://evil.test/"><style>.x{color:red}</style></head><body bgcolor="#000000" class="x">hi</body></html>'
        )
        assert.ok(doc.startsWith('<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN"'))
        assert.ok(!/<base/i.test(doc))
        assert.match(doc, /<style>\.x\{color:red\}<\/style>/)
        assert.match(doc, /<body bgcolor="#000000" class="x">hi<\/body>/)
        assert.match(doc, /<html lang="fr">/)
    })

    it('does not add a doctype to a full document that had none', () => {
        assert.ok(buildSrcdoc('<html><body>x</body></html>').startsWith('<html>'))
        assert.ok(buildSrcdoc('<p>x</p>').startsWith('<!DOCTYPE html>'))
    })

    it('puts the CSP first even when the mail fakes a head inside a comment', () => {
        const doc = buildSrcdoc('<!-- <head> --><p>x</p>')
        assert.match(doc, /<head><meta http-equiv="Content-Security-Policy"/)
    })
})
