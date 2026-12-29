import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, describe, expect, it } from 'vitest'
import en from '@/i18n/en.js'
import SafeMailRenderer from './index.vue'

const wrappers = []

function mountMail(props) {
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
    const wrapper = mount(SafeMailRenderer, {
        props,
        attachTo: document.body,
        global: {
            plugins: [i18n],
            stubs: {
                'el-button': { template: '<button type="button" @click="$emit(\'click\')"><slot /></button>' },
                'el-alert': { props: ['title'], template: '<div>{{ title }}</div>' }
            }
        }
    })
    wrappers.push(wrapper)
    return wrapper
}

// jsdom does not render srcdoc, so the built document is written into the frame by hand
// and load is replayed.
async function loadFrame(wrapper) {
    const frame = wrapper.get('iframe').element
    const built = new DOMParser().parseFromString(wrapper.get('iframe').attributes('srcdoc'), 'text/html')
    const doc = frame.contentDocument
    doc.head.innerHTML = built.head.innerHTML
    doc.body.innerHTML = built.body.innerHTML
    await wrapper.get('iframe').trigger('load')
    return doc
}

function fire(target, type, init = {}) {
    const view = target.ownerDocument.defaultView
    const Ctor = type.startsWith('key') ? view.KeyboardEvent : view.MouseEvent
    const event = new Ctor(type, { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
}

const dialog = () => document.body.querySelector('[role="dialog"]')

const HTML = {
    html: '<p>code 482913 <a href="https://ex.test/go"><b>open</b></a> help@ex.test</p>',
    defaultMode: 'html'
}

afterEach(() => {
    while (wrappers.length) wrappers.pop().unmount()
    document.body.innerHTML = ''
})

describe('link confirmation in the HTML body', () => {
    it('rewrites links by default and leaves them direct when turned off', () => {
        const on = mountMail(HTML).get('iframe').attributes('srcdoc')
        expect(on).toContain(`${window.location.origin}/link#`)
        const off = mountMail({ ...HTML, linkConfirm: false }).get('iframe').attributes('srcdoc')
        expect(off).not.toContain('/link#')
        expect(off).toContain('href="https://ex.test/go"')
    })

    it.each([['click', 0], ['auxclick', 1]])('intercepts %s and shows the original address', async (type, button) => {
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        const event = fire(doc.querySelector('b'), type, { button })
        await flushPromises()
        expect(event.defaultPrevented).toBe(true)
        expect(dialog().textContent).toContain('https://ex.test/go')
    })

    it('leaves the right button alone', async () => {
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        expect(fire(doc.querySelector('b'), 'auxclick', { button: 2 }).defaultPrevented).toBe(false)
        expect(dialog()).toBeNull()
    })

    it('closes on Escape, returns focus to the link and closes when the mail changes', async () => {
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        const link = doc.querySelector('a')
        fire(link.querySelector('b'), 'click')
        await flushPromises()
        expect(dialog().contains(document.activeElement)).toBe(true)
        fire(document.activeElement, 'keydown', { key: 'Escape' })
        await flushPromises()
        expect(dialog()).toBeNull()
        expect(doc.activeElement).toBe(link)

        fire(link, 'click')
        await flushPromises()
        await wrapper.setProps({ html: '<p>other</p>' })
        expect(dialog()).toBeNull()
    })
})

describe('copyable values in the HTML body', () => {
    it('marks the code and addresses and emits copy-value on click and keyboard', async () => {
        const wrapper = mountMail({ ...HTML, code: '482913' })
        const doc = await loadFrame(wrapper)
        const [code, address] = doc.querySelectorAll('mark[data-mail-copy]')
        expect(code.title).toBe(en.copyCodeTip)
        fire(code, 'click')
        fire(address, 'keydown', { key: 'Enter' })
        expect(wrapper.emitted('copy-value')).toEqual([
            [{ kind: 'code', value: '482913' }],
            [{ kind: 'address', value: 'help@ex.test' }]
        ])
    })
})

describe('frame-key', () => {
    it('stays silent and keeps default scrolling unless forwardKeys is set', async () => {
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        expect(fire(doc.body, 'keydown', { key: ' ' }).defaultPrevented).toBe(false)
        expect(wrapper.emitted('frame-key')).toBeUndefined()
    })

    it('forwards the four keys and prevents default only for Escape and space', async () => {
        const wrapper = mountMail({ ...HTML, forwardKeys: true })
        const doc = await loadFrame(wrapper)
        const prevented = ['Escape', ' ', 'ArrowUp', 'ArrowDown', 'a']
            .map((key) => fire(doc.body, 'keydown', { key }).defaultPrevented)
        expect(prevented).toEqual([true, true, false, false, false])
        expect(wrapper.emitted('frame-key').map(([e]) => e.key)).toEqual(['Escape', ' ', 'ArrowUp', 'ArrowDown'])
        expect(wrapper.emitted('frame-key')[0][0]).toEqual({ key: 'Escape', shiftKey: false, repeat: false })
    })

    it('does not take over keys typed into a field or chords', async () => {
        const wrapper = mountMail({ html: '<input>', defaultMode: 'html', forwardKeys: true })
        const doc = await loadFrame(wrapper)
        fire(doc.querySelector('input'), 'keydown', { key: ' ' })
        fire(doc.body, 'keydown', { key: 'ArrowUp', ctrlKey: true })
        expect(wrapper.emitted('frame-key')).toBeUndefined()
    })
})

describe('frameScroller', () => {
    it('reports pending until the frame loads, then hands out its scrolling element', async () => {
        const wrapper = mountMail(HTML)
        expect(wrapper.vm.frameScroller()).toBe('pending')
        const doc = await loadFrame(wrapper)
        const found = wrapper.vm.frameScroller()
        expect(found.element).toBe(wrapper.get('iframe').element)
        expect(found.scroller).toBe(doc.scrollingElement || doc.documentElement)
    })

    // 切到纯文本再切回 HTML 会新建一个框:它还没 load,不能沿用上一个框的「已加载」。
    it('reports pending again for a frame rebuilt after switching views', async () => {
        const wrapper = mountMail({ ...HTML, text: 'plain' })
        await loadFrame(wrapper)
        const [plain, html] = wrapper.findAll('.safe-mail-toggle button')
        await plain.trigger('click')
        await html.trigger('click')
        expect(wrapper.vm.frameScroller()).toBe('pending')
        await loadFrame(wrapper)
        expect(wrapper.vm.frameScroller()).not.toBe('pending')
    })

    // 邮件样式 html,body{height:100%} 加上注入的 overflow:auto,滚动的是 body 不是根。
    it('hands out the body when the body is what scrolls', async () => {
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        const root = doc.scrollingElement || doc.documentElement
        Object.defineProperty(root, 'scrollHeight', { configurable: true, get: () => 600 })
        Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => 600 })
        Object.defineProperty(doc.body, 'scrollHeight', { configurable: true, get: () => 2600 })
        Object.defineProperty(doc.body, 'clientHeight', { configurable: true, get: () => 600 })
        doc.body.style.overflowY = 'auto'
        expect(wrapper.vm.frameScroller().scroller).toBe(doc.body)
    })

    // 同一个模板里根还带着注入的 8px 内边距,也能滚 24px:选可滚范围大的那个。
    it('prefers the body when both scroll but the body holds the mail', async () => {
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        const root = doc.scrollingElement || doc.documentElement
        Object.defineProperty(root, 'scrollHeight', { configurable: true, get: () => 624 })
        Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => 600 })
        Object.defineProperty(doc.body, 'scrollHeight', { configurable: true, get: () => 3200 })
        Object.defineProperty(doc.body, 'clientHeight', { configurable: true, get: () => 600 })
        doc.body.style.overflowY = 'auto'
        expect(wrapper.vm.frameScroller().scroller).toBe(doc.body)
    })

    // 发件人把 body 设成 overflow:visible:内容溢出不等于 body 能滚,选它空格会原地不动,交给根。
    it('keeps the root when the body overflows but cannot scroll', async () => {
        // jsdom 不把正文框里的样式表层叠进计算样式,用行内样式声明;真实浏览器的层叠由 e2e 覆盖。
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        const root = doc.scrollingElement || doc.documentElement
        Object.defineProperty(root, 'scrollHeight', { configurable: true, get: () => 624 })
        Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => 600 })
        Object.defineProperty(doc.body, 'scrollHeight', { configurable: true, get: () => 3200 })
        Object.defineProperty(doc.body, 'clientHeight', { configurable: true, get: () => 600 })
        doc.body.style.overflowY = 'visible'
        expect(wrapper.vm.frameScroller().scroller).toBe(root)
    })

    // 宿主坐标下滚动节点的可见区域:根就是整个框;body 按它在框内的位置换算,并裁到框内。
    it('reports the visible box of the scrolling node in host coordinates', async () => {
        const wrapper = mountMail(HTML)
        const doc = await loadFrame(wrapper)
        const frame = wrapper.get('iframe').element
        frame.getBoundingClientRect = () => ({ top: 50, bottom: 700 })
        expect(wrapper.vm.frameScroller().box()).toEqual({ top: 50, bottom: 700 })
        const root = doc.scrollingElement || doc.documentElement
        Object.defineProperty(root, 'scrollHeight', { configurable: true, get: () => 600 })
        Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => 600 })
        Object.defineProperty(doc.body, 'scrollHeight', { configurable: true, get: () => 3200 })
        Object.defineProperty(doc.body, 'clientHeight', { configurable: true, get: () => 500 })
        doc.body.style.overflowY = 'auto'
        doc.body.getBoundingClientRect = () => ({ top: 100, bottom: 600 })
        expect(wrapper.vm.frameScroller().box()).toEqual({ top: 150, bottom: 650 })
    })

    it('has no frame in the plain text view', () => {
        expect(mountMail({ text: 'hello', defaultMode: 'text' }).vm.frameScroller()).toBeNull()
    })
})

describe('plain text view', () => {
    const text = 'code 482913\nsee https://ex.test/p?a=<b> mail help@ex.test'

    it('keeps the text, marks values and sends links through confirmation', async () => {
        const wrapper = mountMail({ text, code: '482913' })
        const pre = wrapper.get('pre')
        expect(pre.element.textContent).toBe(text)
        const link = pre.get('a')
        expect(link.attributes('href')).toBe(`${window.location.origin}/link#${encodeURIComponent('https://ex.test/p?a=')}`)
        await link.trigger('click')
        await flushPromises()
        expect(dialog().textContent).toContain('https://ex.test/p?a=')
        await pre.get('mark[data-mail-copy="code"]').trigger('click')
        await pre.get('mark[data-mail-copy="address"]').trigger('keydown', { key: 'Enter' })
        expect(wrapper.emitted('copy-value').map(([e]) => e.kind)).toEqual(['code', 'address'])
    })

    it('links directly when confirmation is off', () => {
        const link = mountMail({ text, linkConfirm: false }).get('pre a')
        expect(link.attributes('href')).toBe('https://ex.test/p?a=')
        expect(link.attributes('rel')).toBe('noopener noreferrer')
        expect(link.attributes('target')).toBe('_blank')
    })

    it('never renders markup from the text', () => {
        const wrapper = mountMail({ text: '<img src=x onerror=alert(1)>' })
        expect(wrapper.find('pre img').exists()).toBe(false)
    })
})
