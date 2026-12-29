import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { useUiStore } from '@/store/ui.js'
import { useUserStore } from '@/store/user.js'
import { useAccountStore } from '@/store/account.js'
import { useEmailStore } from '@/store/email.js'
import { useSettingStore } from '@/store/setting.js'
import en from '@/i18n/en.js'

const size = vi.hoisted(() => ({}))
vi.mock('@vueuse/core', async importOriginal => {
    const { ref } = await import('vue')
    size.width = ref(1400)
    size.height = ref(800)
    return { ...await importOriginal(), useElementSize: () => size }
})

const push = vi.hoisted(() => vi.fn())
vi.mock('@/router/index.js', () => ({ default: { push } }))
vi.mock('@/websocket/client.js', () => ({
    allEmailWs: { start: vi.fn(), stop: vi.fn(), sync: vi.fn(), retryNow: vi.fn() },
    isAutoRefreshEnabled: () => false
}))
vi.mock('@/request/all-email.js', () => ({
    allEmailList: vi.fn(), allEmailDelete: vi.fn(), allEmailBatchDelete: vi.fn(), allEmailLatest: vi.fn()
}))
vi.mock('@/request/star.js', () => ({ starAdd: vi.fn(), starCancel: vi.fn() }))
vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', template: '<span />' } }))
vi.mock('@/components/email-scroll/action-tip.vue', () => ({
    default: { props: ['label'], template: '<span :data-tip="label"><slot /></span>' }
}))

const list = vi.hoisted(() => ({ scrollToId: null, loadMore: null, emailList: null }))
vi.mock('@/components/email-scroll/index.vue', async () => {
    const { reactive } = await import('vue')
    return {
        default: {
            name: 'emailScroll',
            props: { compact: Boolean, activeId: Number, keyboardNav: Boolean },
            inheritAttrs: false,
            emits: ['jump'],
            setup(props, { expose }) {
                list.emailList = reactive([1, 2, 3].map(emailId => ({ emailId, subject: 'S' + emailId, checked: false })))
                list.scrollToId = vi.fn()
                list.loadMore = vi.fn()
                expose({
                    emailList: list.emailList, scrollToId: list.scrollToId, loadMore: list.loadMore,
                    refreshList: vi.fn(), addItem: vi.fn(), firstLoad: false, latestEmail: null
                })
                return { rows: list.emailList }
            },
            template: `<div class="list-stub"><slot name="first" />
              <div v-for="row in rows" :key="row.emailId" class="row" :data-id="row.emailId" @click="$emit('jump', row)">
                <label class="el-checkbox"><input type="checkbox" v-model="row.checked" @click.stop /></label>
              </div></div>`
        }
    }
})
// pageScroll 的结果由用例设定;calls 记录哪封信、哪个方向。
const detail = vi.hoisted(() => ({ result: 'end', calls: [] }))
vi.mock('@/components/mail-detail/index.vue', () => ({
    default: {
        name: 'MailDetail',
        props: ['summary', 'source', 'embedded'],
        emits: ['close', 'removed', 'open-page', 'frame-key'],
        setup(props, { expose }) {
            expose({
                pageScroll: direction => {
                    detail.calls.push([props.summary.emailId, direction])
                    return detail.result
                }
            })
        },
        template: '<div class="detail-stub">{{ summary.subject }}</div>'
    }
}))

setActivePinia(createPinia())
const { default: AllEmail } = await import('@/views/all-email/index.vue')

let wrapper
let pinia
async function mountView() {
    wrapper = mount(AllEmail, {
        attachTo: document.body,
        global: {
            plugins: [pinia, createI18n({ legacy: false, locale: 'en', messages: { en } })],
            mocks: {},
            stubs: {
                'el-dialog': {
                    props: ['modelValue'],
                    template: '<div v-if="modelValue" class="dialog-stub" role="dialog"><slot /><slot name="footer" /></div>'
                },
                'el-dropdown': { emits: ['command'], template: '<div class="dropdown-stub"><slot /><slot name="dropdown" /></div>' },
                'el-dropdown-menu': { template: '<div><slot /></div>' },
                'el-dropdown-item': { template: '<div><slot /></div>' },
                'el-input': true, 'el-date-picker': true, 'el-select': true, 'el-option': true, 'el-button': true
            }
        }
    })
    await flushPromises()
    return wrapper
}

const row = id => wrapper.find(`.row[data-id="${id}"]`)
const activeId = () => wrapper.findComponent({ name: 'emailScroll' }).props('activeId')
const pane = () => wrapper.find('.pane-area .detail-stub')

beforeEach(() => {
    vi.clearAllMocks()
    detail.result = 'end'
    detail.calls = []
    if (size.width) {
        size.width.value = 1400
        size.height.value = 800
    }
    pinia = createPinia()
    setActivePinia(pinia)
    useUserStore().user = { userId: 1, permKeys: ['*'] }
    useSettingStore().settings = { addEmail: 0, manyEmail: 0 }
})

afterEach(() => {
    wrapper?.unmount()
    document.body.innerHTML = ''
})

describe('all-email view modes', () => {
    it('keeps page mode as before: a row click routes to the content page', async () => {
        await mountView()
        await row(2).trigger('click')
        expect(push).toHaveBeenCalledWith({ name: 'content', params: { mailbox: 'all-mail' } })
        expect(useEmailStore().contentData.delType).toBe('physics')
        expect(wrapper.find('[role="separator"]').exists()).toBe(false)
    })

    it('split mode shows the mail in the pane without routing', async () => {
        useUiStore().mailViewMode = 'right'
        await mountView()
        expect(wrapper.find('.pane-area').text()).toContain(en.mailPaneEmpty)
        await row(2).trigger('click')
        expect(push).not.toHaveBeenCalled()
        expect(pane().text()).toBe('S2')
        expect(activeId()).toBe(2)
        expect(wrapper.findComponent({ name: 'emailScroll' }).props('compact')).toBe(true)
        wrapper.findComponent({ name: 'MailDetail' }).vm.$emit('close')
        await flushPromises()
        expect(pane().exists()).toBe(false)
    })

    it('opens the full page from the pane header', async () => {
        useUiStore().mailViewMode = 'right'
        await mountView()
        await row(2).trigger('click')
        wrapper.findComponent({ name: 'MailDetail' }).vm.$emit('open-page')
        expect(push).toHaveBeenCalledOnce()
        expect(useEmailStore().contentData.email.emailId).toBe(2)
    })

    it('degrades by measured size, keeps the preference and the current row', async () => {
        useUiStore().mailViewMode = 'right'
        await mountView()
        await row(2).trigger('click')
        size.width.value = 700
        await flushPromises()
        expect(wrapper.find('[role="separator"]').attributes('aria-orientation')).toBe('horizontal')
        size.width.value = 500
        await flushPromises()
        expect(wrapper.find('[role="separator"]').exists()).toBe(false)
        expect(wrapper.find('.dialog-stub').exists()).toBe(false)
        expect(activeId()).toBe(2)
        expect(useUiStore().mailViewMode).toBe('right')
        expect(wrapper.find('[data-tip*="' + en.mailViewNarrow + '"]').exists()).toBe(true)
    })

    it('ignores the 0x0 measurement of a detached keep-alive page', async () => {
        useUiStore().mailViewMode = 'right'
        await mountView()
        await row(2).trigger('click')
        size.width.value = 0
        size.height.value = 0
        await flushPromises()
        expect(pane().text()).toBe('S2')
    })

    it('resizes with the keyboard inside 25-75% and remembers it per direction', async () => {
        useUiStore().mailViewMode = 'right'
        await mountView()
        const handle = wrapper.find('[role="separator"]')
        expect(handle.attributes('aria-valuenow')).toBe('50')
        await handle.trigger('keydown', { key: 'ArrowLeft' })
        expect(useUiStore().mailSplitRatio.right).toBeCloseTo(0.48)
        await handle.trigger('keydown', { key: 'End' })
        await handle.trigger('keydown', { key: 'ArrowRight' })
        expect(handle.attributes('aria-valuenow')).toBe('75')
        expect(useUiStore().mailSplitRatio.bottom).toBe(0.5)
    })

    it('clears the pane when the mail is gone or the account switches', async () => {
        useUiStore().mailViewMode = 'right'
        await mountView()
        await row(2).trigger('click')
        list.emailList.splice(1, 1)
        await flushPromises()
        expect(pane().exists()).toBe(false)
        expect(activeId()).toBe(0)
        await row(3).trigger('click')
        useAccountStore().currentAccountId = 5
        await flushPromises()
        expect(pane().exists()).toBe(false)
        expect(activeId()).toBe(0)
    })
})

function key(name, init = {}, target = document.body) {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
}

const overlay = () => wrapper.find('.dialog-stub .detail-stub')
const tick = async (ms = 0) => {
    await vi.advanceTimersByTimeAsync(ms)
    await flushPromises()
}

describe('all-email keyboard', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    async function mountAt(id, mode = 'page') {
        useUiStore().mailViewMode = mode
        await mountView()
        list.emailList[id - 1].checked = true
        await flushPromises()
        list.emailList[id - 1].checked = false
        await flushPromises()
    }

    it('a checked row does not take the position back when new mail arrives', async () => {
        await mountView()
        list.emailList[0].checked = true
        await flushPromises()
        key(' ')
        key('ArrowDown')
        await tick(200)
        expect(activeId()).toBe(2)
        list.emailList.unshift({ emailId: 9, subject: 'S9', checked: false })
        list.emailList.push({ emailId: 10, subject: 'S10', checked: false })
        await flushPromises()
        expect(activeId()).toBe(2)
        expect(overlay().text()).toBe('S2')
    })

    it('Space opens the preview for the current row, then pages and reads on to the next mail', async () => {
        await mountAt(2)
        expect(activeId()).toBe(2)
        expect(key(' ').defaultPrevented).toBe(true)
        await tick()
        expect(overlay().text()).toBe('S2')
        expect(wrapper.findAllComponents({ name: 'MailDetail' })).toHaveLength(1)
        expect(detail.calls).toEqual([])

        detail.result = 'scrolled'
        expect(key(' ').defaultPrevented).toBe(true)
        await tick()
        expect(overlay().text()).toBe('S2')
        expect(detail.calls).toEqual([[2, 1]])

        detail.result = 'end'
        key(' ')
        await tick()
        expect(overlay().text()).toBe('S3')
        expect(activeId()).toBe(3)
        expect(list.scrollToId).toHaveBeenLastCalledWith(3)
        expect(push).not.toHaveBeenCalled()
    })

    it('Space at the end of the last loaded mail asks for the next page and stays put; a loading body is not skipped', async () => {
        await mountAt(3)
        key(' ')
        await tick()
        list.loadMore.mockClear()
        key(' ')
        await tick()
        expect(overlay().text()).toBe('S3')
        expect(activeId()).toBe(3)
        expect(list.loadMore).toHaveBeenCalledOnce()
        list.emailList.push({ emailId: 4, subject: 'S4', checked: false })
        await flushPromises()
        key(' ')
        await tick()
        expect(overlay().text()).toBe('S4')

        key('Escape')
        await tick()
        key('ArrowUp')
        key(' ')
        await tick()
        detail.result = 'busy'
        key(' ')
        await tick()
        expect(overlay().text()).toBe('S3')
    })

    it('Shift+Space pages up and never moves to another mail', async () => {
        await mountAt(2)
        key(' ')
        await tick()
        expect(key(' ', { shiftKey: true }).defaultPrevented).toBe(true)
        await tick()
        expect(detail.calls).toEqual([[2, -1]])
        expect(overlay().text()).toBe('S2')
        expect(activeId()).toBe(2)
    })

    it('Space while an arrow move is pending shows that mail at once', async () => {
        await mountAt(1)
        key(' ')
        await tick()
        key('ArrowDown')
        await tick(30)
        key(' ')
        await tick()
        expect(overlay().text()).toBe('S2')
        expect(detail.calls).toEqual([])
    })

    it('Shift+Space while an arrow move is pending pages up the shown mail and keeps the arrow schedule', async () => {
        await mountAt(1)
        key(' ')
        await tick()
        key('ArrowDown')
        await tick(30)
        key(' ', { shiftKey: true })
        await tick()
        expect(overlay().text()).toBe('S1')
        expect(detail.calls).toEqual([[1, -1]])
        await tick(120)
        expect(overlay().text()).toBe('S2')
    })

    it('arrows move the highlight at once and load only the mail they stop on', async () => {
        await mountAt(1)
        key(' ')
        await tick()
        key('ArrowDown')
        await tick(30)
        key('ArrowDown', { repeat: true })
        await tick(30)
        expect(activeId()).toBe(3)
        expect(overlay().text()).toBe('S1')
        await tick(120)
        expect(overlay().text()).toBe('S3')
        expect(list.scrollToId.mock.calls.map(c => c[0])).toEqual([2, 3])
        expect(list.loadMore).toHaveBeenCalled()
        key('ArrowUp')
        await tick(120)
        expect(overlay().text()).toBe('S2')
    })

    it('Space in a split opens the current row and reads on; Enter opens the page; Escape closes', async () => {
        await mountAt(2, 'right')
        expect(pane().exists()).toBe(false)
        key(' ')
        await tick()
        expect(pane().text()).toBe('S2')
        key(' ')
        await tick()
        expect(pane().text()).toBe('S3')
        expect(activeId()).toBe(3)
        wrapper.findComponent({ name: 'MailDetail' }).vm.$emit('frame-key', { key: ' ', shiftKey: true, repeat: false })
        await tick()
        expect(detail.calls).toEqual([[2, 1], [3, -1]])
        await row(2).trigger('click')
        await tick()
        key('Escape')
        await tick()
        expect(pane().exists()).toBe(false)
        key('Enter')
        expect(push).toHaveBeenCalledOnce()
        expect(useEmailStore().contentData.email.emailId).toBe(2)
    })

    it('does nothing from inputs, dialogs or with no current row', async () => {
        await mountView()
        expect(key(' ').defaultPrevented).toBe(false)
        list.emailList[0].checked = true
        await flushPromises()
        const input = document.body.appendChild(document.createElement('input'))
        key(' ', {}, input)
        const dialog = document.body.appendChild(document.createElement('div'))
        dialog.setAttribute('role', 'dialog')
        key(' ')
        await tick()
        expect(overlay().exists()).toBe(false)
        dialog.remove()
        key(' ')
        await tick()
        expect(overlay().text()).toBe('S1')
    })

    it('handles keys forwarded from the mail frame', async () => {
        await mountAt(2, 'right')
        await row(2).trigger('click')
        wrapper.findComponent({ name: 'MailDetail' }).vm.$emit('frame-key', { key: 'Escape', shiftKey: false, repeat: false })
        await tick()
        expect(pane().exists()).toBe(false)
    })

    it('stops listening while the kept-alive page is inactive', async () => {
        const { defineComponent, h, KeepAlive, ref } = await import('vue')
        const show = ref(true)
        const Host = defineComponent({
            setup: () => () => h(KeepAlive, null, { default: () => show.value ? h(AllEmail) : h('div') })
        })
        wrapper = mount(Host, {
            attachTo: document.body,
            global: {
                plugins: [pinia, createI18n({ legacy: false, locale: 'en', messages: { en } })],
                stubs: { 'el-dialog': true, 'el-dropdown': true, 'el-input': true, 'el-date-picker': true, 'el-select': true, 'el-button': true }
            }
        })
        await flushPromises()
        list.emailList[0].checked = true
        await flushPromises()
        expect(key('Enter').defaultPrevented).toBe(true)
        show.value = false
        await flushPromises()
        expect(key('Enter').defaultPrevented).toBe(false)
        expect(push).toHaveBeenCalledOnce()
        show.value = true
        await flushPromises()
        expect(key('Enter').defaultPrevented).toBe(true)
    })
})

describe('all-email add mailbox entry', () => {
    it.each([
        [['*'], 0, 0, true], [['all-email:query'], 0, 0, false], [['account:add'], 0, 0, true],
        [['*'], 1, 0, false], [['*'], 0, 1, false]
    ])('perm %j addEmail=%i manyEmail=%i shown=%s', async (permKeys, addEmail, manyEmail, shown) => {
        useUserStore().user = { userId: 1, permKeys }
        useSettingStore().settings = { addEmail, manyEmail }
        await mountView()
        expect(wrapper.find('.add-mailbox').exists()).toBe(shown)
        if (shown) {
            await wrapper.find('.add-mailbox').trigger('click')
            expect(useUiStore().addAccountOpen).toBe(true)
        }
    })
})
