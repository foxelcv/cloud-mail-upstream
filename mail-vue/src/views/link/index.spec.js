import { readFileSync } from 'node:fs'
import path from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@/i18n/en.js'
import LinkView from './index.vue'

let wrapper

function visit(hash) {
    window.history.replaceState(window.history.state, '', `/link${hash}`)
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
    wrapper = mount(LinkView, { global: { plugins: [i18n] } })
    return wrapper
}

afterEach(() => {
    wrapper.unmount()
    vi.restoreAllMocks()
})

describe('/link confirm page', () => {
    it('shows the address from the fragment and never navigates on its own', async () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null)
        const before = window.history.length
        visit(`#${encodeURIComponent('https://ex.test/a?b=1#c')}`)
        await flushPromises()
        expect(wrapper.get('[data-link-url]').text()).toBe('https://ex.test/a?b=1#c')
        expect(open).not.toHaveBeenCalled()
        expect(window.location.pathname).toBe('/link')
        expect(window.history.length).toBe(before)
    })

    it.each([
        '',
        '#',
        `#${encodeURIComponent('javascript:alert(1)')}`,
        `#${encodeURIComponent('data:text/html,x')}`,
        `#${encodeURIComponent('mailto:a@ex.test')}`,
        `#${encodeURIComponent('/inbox')}`,
        '#%E0%A4%A'
    ])('rejects %j', (hash) => {
        visit(hash)
        expect(wrapper.get('[data-link-invalid]').text()).toBe(en.linkConfirmInvalid)
        expect(wrapper.find('[data-link-go]').exists()).toBe(false)
    })

    it('follows a fragment change', async () => {
        visit('#bad')
        window.history.replaceState(window.history.state, '', `/link#${encodeURIComponent('http://ex.test/')}`)
        window.dispatchEvent(new HashChangeEvent('hashchange'))
        await flushPromises()
        expect(wrapper.get('[data-link-url]').text()).toBe('http://ex.test/')
    })

    it('is served uncached, without referrer, unindexed and under a tight CSP', () => {
        const headers = readFileSync(path.join(process.cwd(), 'public/_headers'), 'utf8').replace(/\r/g, '')
        const block = headers.split('\n/link\n')[1].split('\n\n')[0]
        expect(block).toContain('Cache-Control: no-store')
        expect(block).toContain('Referrer-Policy: no-referrer')
        expect(block).toContain('X-Robots-Tag: noindex')
        expect(block).toContain("default-src 'none'")
        expect(block).toContain("script-src 'self';")
        expect(block).toContain("frame-ancestors 'none'")
    })
})
