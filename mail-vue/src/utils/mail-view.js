export const VIEW_MODES = ['page', 'right', 'bottom']
export const RATIO_MIN = 0.25
export const RATIO_MAX = 0.75

// 列表窄于此值时,桌面单行布局的发件人列和主题会挤在一起。
const COMPACT_LIST_WIDTH = 1000

// 按内容区实测尺寸推导实际可用的模式;只决定展示,不改用户偏好。
export function resolveViewMode(preference, width, height) {
    if (preference === 'right' && width >= 960) return 'right'
    if ((preference === 'right' || preference === 'bottom') && height >= 560 && width >= 600) return 'bottom'
    return 'page'
}

export function clampRatio(value) {
    if (!Number.isFinite(value)) return 0.5
    return Math.min(RATIO_MAX, Math.max(RATIO_MIN, value))
}

export function isCompactList(mode, width, ratio) {
    if (mode === 'page') return false
    return (mode === 'right' ? width * ratio : width) < COMPACT_LIST_WIDTH
}
