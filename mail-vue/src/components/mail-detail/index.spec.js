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

vi.mock('element-plus', () => {
    const slotStub = { template: '<div><slot /></div>' }
    return {
        ElMessage: vi.fn(),
        ElMessageBox: { confirm: vi.fn(() => Promise.resolve('confirm')) },
        ElAlert: slotStub,
        ElScrollbar: slotStub,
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

const SafeMailStub = {
    name: 'SafeMailRenderer',
    props: ['text', 'html', 'defaultMode', 'code', 'linkConfirm', 'forwardKeys'],
    emits: ['copy-value', 'frame-key'],
    template: '<div class="safe-mail-stub">{{ text }}</div>'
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
