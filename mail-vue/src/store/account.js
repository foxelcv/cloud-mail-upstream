    import { defineStore } from 'pinia'

export const useAccountStore = defineStore('account', {
    state: () => ({
        currentAccountId: 0,
        currentAccount: {},
        // 全局“添加邮箱”弹窗刚建好的账号,左侧列表监听后插入。
        addedAccount: null
    })
})