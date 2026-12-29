import {useUserStore} from "@/store/user.js";
import {useSettingStore} from "@/store/setting.js";
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from '@/store/email.js'
import {loginUserInfo} from "@/request/my.js";
import {permsToRouter} from "@/perm/perm.js";
import router from "@/router";
import {websiteConfig} from "@/request/setting.js";
import i18n from "@/i18n/index.js";

export function detectPreferredLang(storedLang, navigatorLanguage = '') {
    if (storedLang) {
        return storedLang
    }
    const lang = String(navigatorLanguage || '').split('-')[0]
    return lang === 'zh' ? 'zh' : 'en'
}

export function isAnonymousShareVisit(pathname = '', token = '') {
    return !token && /(?:^|\/)s\/[^/]+/i.test(String(pathname || ''))
}

// Exact path: a mail folder may also be named "link".
export function isLinkConfirmVisit(pathname = '') {
    return /^\/link\/?$/i.test(String(pathname || ''))
}

export async function init() {
    document.title = '\u200B'

    const settingStore = useSettingStore();

    const token = localStorage.getItem('token');
    settingStore.lang = detectPreferredLang(settingStore.lang, navigator.language)

    i18n.global.locale.value = settingStore.lang

    // The confirm page needs no site settings or user, signed in or not.
    if (isLinkConfirmVisit(window.location.pathname) || isAnonymousShareVisit(window.location.pathname, token)) {
        return
    }

    const [setting] = await Promise.all([
        websiteConfig(),
        token ? initUser().catch(error => console.error(error)) : null
    ])
    settingStore.settings = setting
    settingStore.domainList = setting.domainList
    document.title = setting.title
}

export async function initUser() {
    const emailStore = useEmailStore()
    const accountStore = useAccountStore()
    emailStore.folders = []
    emailStore.foldersLoaded = false
    const [user] = await Promise.all([
        loginUserInfo(),
        emailStore.loadFolders().catch(error => console.error(error))
    ])
    accountStore.currentAccountId = user.account.accountId
    accountStore.currentAccount = user.account
    useUserStore().user = user
    for (const route of permsToRouter(user.permKeys)) {
        router.addRoute('layout', route)
    }
}
