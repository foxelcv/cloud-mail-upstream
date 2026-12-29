import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@/i18n/en.js'
import LinkConfirmPanel from './LinkConfirmPanel.vue'
import LinkConfirmDialog from './LinkConfirmDialog.vue'

const wrappers = []

function mountWith(component, props) {
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
    const wrapper = mount(component, { props, attachTo: document.body, global: { plugins: [i18n] } })
    wrappers.push(wrapper)
    return wrapper
}

afterEach(() => {
    while (wrappers.length) wrappers.pop().unmount()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('LinkConfirmPanel', () => {
    const url = 'https://paypal.com@evil.test:8443/path?q=1#h'

    it('shows the whole address with the real host emphasised', () => {
        const panel = mountWith(LinkConfirmPanel, { url })
        expect(panel.get('[data-link-url]').text()).toBe(url)
        expect(panel.get('[data-link-url] strong').text()).toBe('evil.test')
        expect(panel.find('[data-link-punycode]').exists()).toBe(false)
    })

    it('names the punycode form of an internationalised domain', () => {
        const panel = mountWith(LinkConfirmPanel, { url: 'https://xn--pypal-4ve.test/' })
        expect(panel.get('[data-link-punycode]').text()).toContain('xn--pypal-4ve.test')
    })

    it('opens only on the button, without opener or referrer', async () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null)
        const panel = mountWith(LinkConfirmPanel, { url })
        expect(open).not.toHaveBeenCalled()
        await panel.get('[data-link-go]').trigger('click')
        expect(open).toHaveBeenCalledWith(url, '_blank', 'noopener,noreferrer')
        await panel.get('[data-link-cancel]').trigger('click')
        expect(panel.emitted('cancel')).toHaveLength(1)
    })

    it('copies, and falls back to a visible field when the clipboard is unusable', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        vi.stubGlobal('navigator', { clipboard: { writeText } })
        const panel = mountWith(LinkConfirmPanel, { url })
        await panel.get('[data-link-copy]').trigger('click')
        await flushPromises()
        expect(writeText).toHaveBeenCalledWith(url)
        expect(panel.get('[role="status"]').text()).toBe(en.linkConfirmCopied)

        writeText.mockRejectedValue(new Error('denied'))
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        await panel.get('[data-link-copy]').trigger('click')
        await flushPromises()
        expect(panel.get('[role="status"]').text()).toBe(en.linkConfirmCopyManual)
        expect(panel.get('textarea').classes()).toContain('is-visible')
        expect(panel.get('textarea').element.value).toBe(url)
    })
})

describe('LinkConfirmDialog', () => {
    it('gets out of the way once the link has been opened', () => {
        vi.spyOn(window, 'open').mockImplementation(() => null)
        const wrapper = mountWith(LinkConfirmDialog, { url: 'https://ex.test/' })
        document.querySelector('[data-link-go]').click()
        expect(window.open).toHaveBeenCalledTimes(1)
        expect(wrapper.emitted('close')).toHaveLength(1)
    })

    it('is a modal dialog that takes focus, traps Tab and closes on Escape', async () => {
        const opener = document.body.appendChild(document.createElement('button'))
        opener.focus()
        const wrapper = mountWith(LinkConfirmDialog, { url: 'https://ex.test/' })
        await flushPromises()
        const dialog = document.querySelector('[role="dialog"]')
        expect(dialog.getAttribute('aria-modal')).toBe('true')
        expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
        expect(dialog.contains(document.activeElement)).toBe(true)

        const press = (key, shiftKey = false) => {
            const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
            document.activeElement.dispatchEvent(event)
            return event
        }
        const buttons = [...dialog.querySelectorAll('button')]
        buttons.at(-1).focus()
        expect(press('Tab').defaultPrevented).toBe(true)
        expect(document.activeElement).toBe(buttons[0])
        expect(press('Tab', true).defaultPrevented).toBe(true)
        expect(document.activeElement).toBe(buttons.at(-1))

        const outer = vi.fn()
        window.addEventListener('keydown', outer)
        press('Escape')
        window.removeEventListener('keydown', outer)
        expect(outer).not.toHaveBeenCalled()
        expect(wrapper.emitted('close')).toHaveLength(1)

        wrapper.unmount()
        wrappers.pop()
        expect(document.activeElement).toBe(opener)
    })
})
