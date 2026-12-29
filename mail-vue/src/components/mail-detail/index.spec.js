import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { useEmailStore } from '@/store/email.js'
import { useUserStore } from '@/store/user.js'
import { useAccountStore } from '@/store/account.js'
import { useSettingStore } from '@/store/setting.js'
import en from '@/i18n/en.js'

const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn(), currentRoute: { value: {} } }
vi.mock('vue-router', () => ({
    useRouter: () => router,
    useRoute: () => ({ params: {}, fullPath: '/all-mail' })
}))

vi.mock('element-plus', async () => {
    const { ref } = await import('vue')
    const slotStub = { template: '<div><slot /></div>' }
    // el-scrollbar 暴露 wrapRef(真正滚动的元素);组件是按需从 element-plus 导入的,替身只能放在这里。
    const ElScrollbar = {
        setup(_, { expose }) {
            const wrap = ref(null)
            expose({ wrapRef: wrap })
            return { wrap }
        },
        template: '<div ref="wrap"><slot /></div>'
    }
    return {
        ElMessage: vi.fn(),
        ElMessageBox: { confirm: vi.fn(() => Promise.resolve('confirm')) },
        ElAlert: slotStub,
        ElScrollbar,
        ElImageViewer: slotStub,
        ElTag: slotStub,
        ElTooltip: slotStub,
        ElButton: { template: '<button type="button"><slot /></button>' }
    }
})
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', template: '<span />' } }))
vi.mock('@/request/email.js', () => ({
    emailDelete: vi.fn(() => Promise.resolve()),
    emailRead: vi.fn(() => Promise.resolve()),
    trashDelete: vi.fn(),
    emailRestore: vi.fn(),
    emailMove: vi.fn(),
    emailMessage: vi.fn()
}))
vi.mock('@/request/star.js', () => ({ starAdd: vi.fn(), starCancel: vi.fn() }))
vi.mock('@/request/all-email.js', () => ({ allEmailDelete: vi.fn(() => Promise.resolve()) }))
vi.mock('@/components/email-scroll/action-tip.vue', () => ({
    default: { props: ['label'], template: '<span :data-tip="label"><slot /></span>' }
}))
vi.mock('@/components/email-scroll/folder-menu.vue', () => ({ default: { template: '<span />' } }))
const copy = vi.fn(async () => ({ copied: true }))
vi.mock('@/composables/useCopyWithFallback.js', () => ({ useCopyWithFallback: () => ({ copy }) }))

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
Range.prototype.getBoundingClientRect ??= () => ({ width: 0 })

setActivePinia(createPinia())
const { default: MailDetail } = await import('@/components/mail-detail/index.vue')
const { emailMessage, emailDelete } = await import('@/request/email.js')
const { allEmailDelete } = await import('@/request/all-email.js')
const { ElMessage } = await import('element-plus')

const frameState = { value: null }
const SafeMailStub = {
    name: 'SafeMailRenderer',
    props: ['text', 'html', 'defaultMode', 'code', 'linkConfirm', 'forwardKeys'],
    emits: ['copy-value', 'frame-key'],
    setup(_, { expose }) {
        expose({ frameScroller: () => frameState.value })
    },
    template: '<div class="safe-mail-stub">{{ text }}</div>'
}

function scrollState(element, { clientHeight, scrollHeight, scrollTop = 0, top = 0 }) {
    let current = scrollTop
    Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => clientHeight })
    Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => scrollHeight })
    Object.defineProperty(element, 'scrollTop', { configurable: true, get: () => current, set: v => { current = v } })
    element.getBoundingClientRect = () => ({ top, bottom: top + clientHeight })
    return element
}

const allMail = { mailbox: 'all-mail', delType: 'physics', showStar: false, showReply: false, showUnread: false }

function summary(id, extra = {}) {
    return {
        emailId: id, subject: 'S' + id, name: 'Sender', sendEmail: 'from@example.com',
        recipient: JSON.stringify([{ address: 'a@example.com' }, { address: 'b@example.com' }]),
        createTime: 1700000000000, status: 1, isStar: 0, unread: 0, ...extra
    }
}

const detailOf = id => ({ ...summary(id), content: '', text: 'body-' + id, attList: [] })

let pinia
function mountDetail(props = {}) {
    return mount(MailDetail, {
        props: { summary: summary(1), source: allMail, embedded: true, ...props },
        global: {
            plugins: [pinia, createI18n({ legacy: false, locale: 'en', messages: { en } })],
            stubs: {
                SafeMailRenderer: SafeMailStub,
                'el-scrollbar': { template: '<div><slot /></div>' },
            }
        }
    })
}

function deferred() {
    let resolve, reject
    const promise = new Promise((a, b) => { resolve = a; reject = b })
    return { promise, resolve, reject }
}

describe('MailDetail', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        pinia = createPinia()
        setActivePinia(pinia)
        useUserStore().user = { userId: 1, permKeys: ['*'] }
        emailMessage.mockImplementation(async id => detailOf(id))
    })

    describe('pageScroll', () => {
        beforeEach(() => { frameState.value = null })
        const outerWrap = wrapper => wrapper.find('.scrollbar').element

        it('is busy while the body is still loading', async () => {
            const pending = deferred()
            emailMessage.mockImplementation(() => pending.promise)
            const wrapper = mountDetail()
            expect(wrapper.vm.pageScroll(1)).toBe('busy')
            pending.resolve(detailOf(1))
            await flushPromises()
            frameState.value = 'pending'
            expect(wrapper.vm.pageScroll(1)).toBe('busy')
        })

        it('pages the detail area and reports the end', async () => {
            const wrapper = mountDetail()
            await flushPromises()
            const wrap = scrollState(outerWrap(wrapper), { clientHeight: 500, scrollHeight: 1500 })
            // 最后一块内容的底边在滚动区底上 20px(下面是边距),随滚动上移。
            for (const block of wrapper.find('.content').element.children) {
                block.getBoundingClientRect = () => ({ top: 0, bottom: 1480 - wrap.scrollTop })
            }
            expect(wrapper.vm.pageScroll(1)).toBe('scrolled')
            expect(wrap.scrollTop).toBe(450)
            wrap.scrollTop = 1000
            expect(wrapper.vm.pageScroll(1)).toBe('end')
            expect(wrapper.vm.pageScroll(-1)).toBe('scrolled')
            expect(wrap.scrollTop).toBe(550)
        })

        // 滚动区还能滚 20px,但那只是边距:最后一块内容已经露出就算读完;内容底边还在下面就继续翻。
        it('ends when the last content block is visible even if margins remain, and pages while it is not', async () => {
            const wrapper = mountDetail()
            await flushPromises()
            const wrap = scrollState(outerWrap(wrapper), { clientHeight: 500, scrollHeight: 1500, scrollTop: 980 })
            const blocks = [...wrapper.find('.content').element.children]
            let bottom = 500
            for (const block of blocks) block.getBoundingClientRect = () => ({ top: 0, bottom })
            expect(wrapper.vm.pageScroll(1)).toBe('end')
            bottom = 520
            expect(wrapper.vm.pageScroll(1)).toBe('scrolled')
        })

        it('pages inside the mail frame once it is in view', async () => {
            const wrapper = mountDetail()
            await flushPromises()
            const wrap = scrollState(outerWrap(wrapper), { clientHeight: 500, scrollHeight: 1500 })
            const element = scrollState(document.createElement('iframe'), { clientHeight: 400, scrollHeight: 400, top: 50 })
            const scroller = scrollState(document.createElement('div'), { clientHeight: 400, scrollHeight: 2000 })
            frameState.value = { element, scroller, box: () => ({ top: 50, bottom: 450 }) }
            expect(wrapper.vm.pageScroll(1)).toBe('scrolled')
            expect(scroller.scrollTop).toBe(360)
            expect(wrap.scrollTop).toBe(0)
        })

        // 滚动的是高度受限的 body:步长按 body 露出的区域算,不按整个框。
        it('pages by the visible box of the scrolling node, not the whole frame', async () => {
            const wrapper = mountDetail()
            await flushPromises()
            const wrap = scrollState(outerWrap(wrapper), { clientHeight: 500, scrollHeight: 1500 })
            const element = scrollState(document.createElement('iframe'), { clientHeight: 400, scrollHeight: 400, top: 50 })
            const scroller = scrollState(document.createElement('div'), { clientHeight: 200, scrollHeight: 2000 })
            // 整个框在视口内(50..450),但 body 的可见区域是 400..600,下半截还在视口外:先滚外层把它露出来。
            frameState.value = { element, scroller, box: () => ({ top: 400, bottom: 600 }) }
            expect(wrapper.vm.pageScroll(1)).toBe('scrolled')
            expect(wrap.scrollTop).toBe(100)
            expect(scroller.scrollTop).toBe(0)
        })
    })

    it('drops a stale response: the last selection wins', async () => {
        const first = deferred()
        const second = deferred()
        emailMessage.mockImplementation(id => (id === 1 ? first.promise : second.promise))
        const wrapper = mountDetail()
        await wrapper.setProps({ summary: summary(2) })
        second.resolve(detailOf(2))
        await flushPromises()
        first.resolve(detailOf(1))
        await flushPromises()
        expect(wrapper.find('.safe-mail-stub').text()).toBe('body-2')
        expect(wrapper.find('.email-title').text()).toBe('S2')
    })

    it('embedded load failure offers retry instead of routing away', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        emailMessage.mockRejectedValueOnce(new Error('boom'))
        const wrapper = mountDetail()
        await flushPromises()
        expect(wrapper.text()).toContain(en.mailPaneLoadFailed)
        expect(router.back).not.toHaveBeenCalled()
        expect(router.replace).not.toHaveBeenCalled()
        await wrapper.find('.load-retry').trigger('click')
        await flushPromises()
        expect(wrapper.find('.safe-mail-stub').text()).toBe('body-1')
    })

    it('embedded close and delete emit instead of calling router.back', async () => {
        const wrapper = mountDetail()
        await flushPromises()
        await wrapper.find('.pane-close').trigger('click')
        await wrapper.find('.pane-open-page').trigger('click')
        await wrapper.find('.delete-mail').trigger('click')
        await flushPromises()
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(wrapper.emitted('open-page')).toHaveLength(1)
        expect(wrapper.emitted('removed')).toEqual([[[1]]])
        expect(allEmailDelete).toHaveBeenCalledWith([1])
        expect(emailDelete).not.toHaveBeenCalled()
        expect(router.back).not.toHaveBeenCalled()
    })

    it('embedded leaves Escape to its host', async () => {
        const wrapper = mountDetail()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        expect(wrapper.emitted('close')).toBeUndefined()
        const page = mountDetail({ embedded: false })
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        expect(page.emitted('close')).toHaveLength(1)
        page.unmount()
    })

    it('account switch closes the embedded detail', async () => {
        const wrapper = mountDetail()
        useAccountStore().currentAccountId = 9
        await flushPromises()
        expect(wrapper.emitted('close')).toHaveLength(1)
        expect(router.back).not.toHaveBeenCalled()
    })

    it.each([
        ['physics', ['all-email:delete'], true],
        ['physics', ['email:delete'], false],
        ['logic', ['email:delete'], true],
        ['logic', ['all-email:delete'], false]
    ])('delete button for delType %s with %j visible=%s', async (delType, permKeys, visible) => {
        useUserStore().user = { userId: 1, permKeys }
        const wrapper = mountDetail({ source: { ...allMail, delType } })
        expect(wrapper.find('.delete-mail').exists()).toBe(visible)
    })

    it('copies the code from the code bar and every address, toasting on success only', async () => {
        const wrapper = mountDetail({
            summary: summary(1, { code: '482913', cc: JSON.stringify([{ address: 'c@example.com' }]) })
        })
        await flushPromises()
        await wrapper.find('.code-bar button').trigger('click')
        await flushPromises()
        expect(copy).toHaveBeenLastCalledWith('482913')
        expect(ElMessage).toHaveBeenLastCalledWith(expect.objectContaining({ message: en.codeCopied }))
        const addresses = wrapper.findAll('button.address-copy')
        expect(addresses.map(b => b.text())).toEqual(['from@example.com', 'a@example.com', 'b@example.com', 'c@example.com'])
        ElMessage.mockClear()
        copy.mockResolvedValueOnce({ copied: false })
        await addresses[2].trigger('click')
        await flushPromises()
        expect(copy).toHaveBeenLastCalledWith('b@example.com')
        expect(ElMessage).not.toHaveBeenCalled()
    })

    it('wires the renderer: code, linkConfirm, key forwarding and copy requests', async () => {
        useSettingStore().settings.linkConfirm = 1
        const wrapper = mountDetail({ summary: summary(1, { code: '7788' }) })
        await flushPromises()
        const renderer = wrapper.findComponent(SafeMailStub)
        expect(renderer.props('code')).toBe('7788')
        expect(renderer.props('linkConfirm')).toBe(false)
        expect(renderer.props('forwardKeys')).toBe(true)
        renderer.vm.$emit('copy-value', { kind: 'address', value: 'x@y.com' })
        renderer.vm.$emit('frame-key', { key: 'Escape' })
        await flushPromises()
        expect(copy).toHaveBeenCalledWith('x@y.com')
        expect(ElMessage).toHaveBeenLastCalledWith(expect.objectContaining({ message: en.addressCopied }))
        expect(wrapper.emitted('frame-key')).toEqual([[{ key: 'Escape' }]])
    })

    it('treats a missing linkConfirm as on, and renders cached detail at once', async () => {
        useEmailStore().details.set('admin:1', detailOf(1))
        const wrapper = mountDetail()
        expect(wrapper.findComponent(SafeMailStub).props('linkConfirm')).toBe(true)
        expect(emailMessage).not.toHaveBeenCalled()
    })
})
