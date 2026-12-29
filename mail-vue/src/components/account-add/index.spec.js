import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { useUiStore } from '@/store/ui.js'
import { useUserStore } from '@/store/user.js'
import { useAccountStore } from '@/store/account.js'
import { useSettingStore } from '@/store/setting.js'
import en from '@/i18n/en.js'

vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', template: '<span />' } }))
vi.mock('@/request/account.js', () => ({ accountAdd: vi.fn() }))
vi.mock('@/request/my.js', () => ({ loginUserInfo: vi.fn(async () => ({ userId: 1, permKeys: ['*'] })) }))
const copy = vi.fn(async () => ({ copied: true }))
vi.mock('@/composables/useCopyWithFallback.js', () => ({ useCopyWithFallback: () => ({ copy }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('element-plus', async importOriginal => ({ ...await importOriginal(), ElMessage: toast }))

const { default: AddAccountDialog } = await import('@/components/account-add/index.vue')
const { accountAdd } = await import('@/request/account.js')

let wrapper
async function open() {
    wrapper = mount(AddAccountDialog, {
        attachTo: document.body,
        global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] }
    })
    useUiStore().openAddAccount()
    await flushPromises()
}

const input = () => wrapper.find('.prefix-input input')

describe('add mailbox dialog', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        setActivePinia(createPinia())
        useUserStore().user = { userId: 1, permKeys: ['*'] }
        useUserStore().refreshUserInfo = vi.fn()
        const setting = useSettingStore()
        setting.settings = { addEmailVerify: 1, minEmailPrefix: 12 }
        setting.domainList = ['@example.com', '@example.org']
    })

    afterEach(() => {
        wrapper.unmount()
        document.body.innerHTML = ''
    })

    it('offers every domain, randomises a long enough prefix and previews the address', async () => {
        await open()
        expect(wrapper.findAllComponents({ name: 'ElOption' }).map(o => o.props('value'))).toEqual(['@example.com', '@example.org'])
        expect(wrapper.findComponent({ name: 'ElSelect' }).props('filterable')).toBe(true)
        await wrapper.find('.random-prefix').trigger('click')
        expect(input().element.value).toMatch(/^[a-z][a-z0-9]{11}$/)
        expect(wrapper.find('.address-preview').text()).toContain(input().element.value + '@example.com')
    })

    it('submits once on double submit, then notifies, refreshes and offers to copy', async () => {
        let resolve
        accountAdd.mockReturnValue(new Promise(done => { resolve = done }))
        await open()
        await input().setValue('abcdefghijkl')
        await input().trigger('keyup', { key: 'Enter' })
        await wrapper.find('.add-submit').trigger('click')
        await input().trigger('keyup', { key: 'Enter' })
        expect(accountAdd).toHaveBeenCalledOnce()
        expect(accountAdd).toHaveBeenCalledWith('abcdefghijkl@example.com', '')

        const account = { accountId: 7, email: 'abcdefghijkl@example.com', addVerifyOpen: true }
        resolve(account)
        await flushPromises()
        expect(useAccountStore().addedAccount).toStrictEqual(account)
        expect(useUserStore().refreshUserInfo).toHaveBeenCalledOnce()
        expect(useSettingStore().settings.addVerifyOpen).toBe(true)
        expect(useUiStore().addAccountOpen).toBe(false)

        const message = mount({ render: () => toast.mock.calls.at(-1)[0].message })
        expect(message.text()).toContain('abcdefghijkl@example.com')
        await message.find('button').trigger('click')
        expect(copy).toHaveBeenCalledWith('abcdefghijkl@example.com')
    })

    it('rejects a too short prefix without a request', async () => {
        await open()
        await input().setValue('short')
        await wrapper.find('.add-submit').trigger('click')
        expect(accountAdd).not.toHaveBeenCalled()
    })
})
