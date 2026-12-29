import { defineStore } from 'pinia'

export const useUiStore = defineStore('ui', {
    state: () => ({
        asideShow: window.innerWidth > 1024,
        // 全部邮件的打开方式偏好与分栏比例(列表所占份额)。
        mailViewMode: 'page',
        mailSplitRatio: { right: 0.5, bottom: 0.5 },
        // null 表示用户尚未选择，按当前页面决定是否展开。
        moreOpen: null,
        foldersOpen: null,
        folderEditor: { open: false, id: null, name: '', emailIds: [] },
        accountShow: false,
        addAccountOpen: false,
        backgroundLoading: true,
        changeNotice: 0,
        writerRef: null,
        changePreview: 0,
        previewData: {},
        key: 0,
        dark: false,
        asideCount: {
            email: 0,
            send: 0,
            sysEmail: 0
        }
    }),
    actions: {
        openAddAccount() {
            this.addAccountOpen = true
        },
        openFolderEditor(folder, emailIds = []) {
            this.folderEditor = { open: true, id: folder?.folderId ?? null, name: folder?.name ?? '', emailIds }
        },
        showNotice() {
            this.changeNotice ++
        },
        previewNotice(data) {
            this.previewData = data
            this.changePreview ++
        }
    },
    persist: {
        pick: ['accountShow', 'dark', 'moreOpen', 'foldersOpen', 'mailViewMode', 'mailSplitRatio'],
    },
})
