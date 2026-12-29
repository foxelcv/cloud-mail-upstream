import {ElMessage} from 'element-plus'
import {useI18n} from 'vue-i18n'
import {useCopyWithFallback} from '@/composables/useCopyWithFallback.js'

export function useCopyToast() {
    const {copy} = useCopyWithFallback()
    const {t} = useI18n()

    return async function copyToast(text, messageKey) {
        try {
            // copied 为 false 时手动选中框已经自己弹出,不能再提示“成功”。
            if ((await copy(text)).copied) {
                ElMessage({message: t(messageKey), type: 'success', plain: true})
            }
        } catch (error) {
            console.error(`${t('copyFailMsg')}:`, error)
            ElMessage({message: t('copyFailMsg'), type: 'error', plain: true})
        }
    }
}
