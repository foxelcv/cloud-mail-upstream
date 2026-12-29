import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { useUserStore } from '@/store/user.js'
import en from '@/i18n/en.js'

vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', template: '<span />' } }))
vi.mock('@/components/email-scroll/action-tip.vue', () => ({ default: { template: '<span><slot /></span>' } }))
vi.mock('@/components/email-scroll/folder-menu.vue', () => ({ default: { template: '<span />' } }))
const copy = vi.fn(async () => ({ copied: true }))
vi.mock('@/composables/useCopyWithFallback.js', () => ({ useCopyWithFallback: () => ({ copy }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('element-plus', async importOriginal => ({ ...await importOriginal(), ElMessage: toast }))

setActivePinia(createPinia())
const { default: EmailScroll } = await import('@/components/email-scroll/index.vue')

const mails = () => [
    { emailId: 3, type: 0, subject: 'in', name: 'n', code: '482913', toEmail: 'to@example.com', sendEmail: 'other@x.com', createTime: 1700000000000 },
    { emailId: 2, type: 1, subject: 'out', name: 'n', toEmail: 'peer@x.com', sendEmail: 'me@example.com', createTime: 1700000000000 }
]

let wrapper
async function mountList(props = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    useUserStore().user = { userId: 1, permKeys: ['*'] }
    wrapper = mount(EmailScroll, {
        attachTo: document.body,
        props: {
            type: 'all-email',
            showUserInfo: true,
            getEmailList: async () => ({ list: mails(), total: 2, latestEmail: { emailId: 3 } }),
            ...props
        },
        global: { plugins: [pinia, createI18n({ legacy: false, locale: 'en', messages: { en } })], directives: { perm: () => {} } }
    })
    await vi.waitFor(() => expect(wrapper.findAll('.email-row[data-checked]').length).toBeGreaterThan(1))
    return wrapper
}

const rows = () => wrapper.findAll('.email-row[data-checked]')
// 虚拟列表只在外层给总高度:2 封邮件 + 1 行“没有更多”。
const rowHeight = () => parseInt(wrapper.find('.virtual > div').element.style.height) / 3 + 'px'

describe('email list', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        window.innerWidth = 1920
    })

    afterEach(() => {
        wrapper.unmount()
        document.body.innerHTML = ''
    })

    it.each([['all-email', '65px', '132px'], ['email', '48px', '83px']])(
        '%s keeps today’s row height unless compact is forced', async (type, normal, compact) => {
            await mountList({ type })
            expect(rowHeight()).toBe(normal)
            expect(wrapper.classes()).not.toContain('compact')
            expect(wrapper.find('.is-active').exists()).toBe(false)
            await wrapper.setProps({ compact: true })
            expect(wrapper.classes()).toContain('compact')
            expect(rowHeight()).toBe(compact)
        })

    it('shares one mixin between the media query and forced compact, with matching heights', () => {
        const source = readFileSync(resolve(__dirname, 'index.vue'), 'utf8')
        expect(source).toMatch(/@media \(max-width: 1366px\) \{\s*@include compact-rows;/)
        expect(source).toMatch(/\.email-container\.compact \{\s*@include compact-rows;/)
        const mixin = source.slice(source.indexOf('@mixin compact-rows'), source.indexOf('@mixin desktop-reset'))
        expect(mixin).toContain('height: 83px')
        expect(mixin).toContain('height: 132px')
    })

    it('highlights the current row by emailId', async () => {
        await mountList({ activeId: 2 })
        expect(rows().map(r => r.classes('is-active'))).toEqual([false, true])
    })

    it('copies the code from a real button without opening the mail', async () => {
        await mountList()
        const chip = wrapper.find('button.code-tag')
        expect(chip.attributes('title')).toBe(en.copyCodeTip)
        await chip.trigger('click')
        await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: en.codeCopied })))
        expect(copy).toHaveBeenCalledWith('482913')
        expect(wrapper.emitted('jump')).toBeUndefined()
    })

    it('copies the displayed address in all-mail, keeping search highlight', async () => {
        await mountList({ searchParams: { text: 'example', type: 'account' } })
        const buttons = wrapper.findAll('button.address-copy')
        expect(buttons.map(b => b.text())).toEqual(['to@example.com', 'me@example.com'])
        expect(buttons[0].find('mark.search-hit').exists()).toBe(true)
        await buttons[0].trigger('click')
        await buttons[1].trigger('click')
        await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: en.addressCopied })))
        expect(copy.mock.calls.map(c => c[0])).toEqual(['to@example.com', 'me@example.com'])
        expect(wrapper.emitted('jump')).toBeUndefined()
        expect(wrapper.vm.emailList.some(item => item.checked)).toBe(false)
    })

    it('keeps the checkbox toggle for row clicks while mails are checked', async () => {
        await mountList()
        await rows()[0].find('input[type="checkbox"]').setValue(true)
        await rows()[1].trigger('click')
        expect(wrapper.vm.emailList.map(item => item.checked)).toEqual([true, true])
        expect(wrapper.emitted('jump')).toBeUndefined()
    })

    it.each([[true, 1, false], [true, 0, true], [false, 1, true]])(
        'keyboardNav=%s click detail=%i leaves checkbox focus=%s', async (keyboardNav, detail, focused) => {
            await mountList({ keyboardNav })
            const input = rows()[0].find('input[type="checkbox"]').element
            input.focus()
            rows()[0].find('.el-checkbox').element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
            await new Promise(done => setTimeout(done, 10))
            expect(document.activeElement === input).toBe(focused)
        })

    it('scrolls a hidden row into view', async () => {
        await mountList()
        const container = wrapper.find('.virtual').element
        Object.defineProperty(container, 'clientHeight', { value: 65, configurable: true })
        wrapper.vm.scrollToId(2)
        expect(container.scrollTop).toBe(65)
        wrapper.vm.scrollToId(3)
        expect(container.scrollTop).toBe(0)
    })
})
