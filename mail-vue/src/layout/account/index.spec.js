import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useAccountStore } from '@/store/account.js'
import { useUiStore } from '@/store/ui.js'
import { useUserStore } from '@/store/user.js'
import { useSettingStore } from '@/store/setting.js'
import en from '@/i18n/en.js'

vi.mock('@iconify/vue', () => ({ Icon: { name: 'Icon', template: '<span />' } }))
vi.mock('@/request/account.js', () => ({
    accountList: vi.fn(async () => [{ accountId: 1, email: 'main@example.com' }]),
    accountDelete: vi.fn(), accountSetName: vi.fn(), accountSetAllReceive: vi.fn(), accountSetAsTop: vi.fn()
}))

const { default: AccountPanel } = await import('@/layout/account/index.vue')

describe('account panel', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useUserStore().user = { userId: 1, permKeys: ['*'], account: { accountId: 1 } }
        useSettingStore().settings = {}
    })

    it('opens the shared dialog and appends a new mailbox exactly once', async () => {
        const wrapper = mount(AccountPanel, {
            global: {
                plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
                directives: { perm: () => {}, infiniteScroll: () => {} }
            }
        })
        await vi.waitFor(() => expect(wrapper.text()).toContain('main@example.com'))
        await wrapper.find('.add').trigger('click')
        expect(useUiStore().addAccountOpen).toBe(true)
        expect(wrapper.find('.add-email-turnstile').exists()).toBe(false)

        const added = { accountId: 2, email: 'new@example.com' }
        useAccountStore().addedAccount = added
        await flushPromises()
        useAccountStore().addedAccount = { ...added }
        await flushPromises()
        expect(wrapper.findAll('.account').map(n => n.text())).toEqual(['main@example.com', 'new@example.com'])
    })

    it('mounts the single dialog instance in the main layout', () => {
        const main = readFileSync(resolve(__dirname, '../main/index.vue'), 'utf8')
        expect(main.match(/<AddAccountDialog\b/g)).toHaveLength(1)
        expect(readFileSync(resolve(__dirname, 'index.vue'), 'utf8')).not.toContain('AddAccountDialog')
    })
})
