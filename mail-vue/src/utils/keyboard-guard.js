const KEYS = [' ', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape']
// 正在输入或操作表单控件:一个键都不接管。
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
// 焦点在可操作控件上:空格/回车/方向键是它自己的,只有 Esc 仍用于关闭预览。
const CONTROLS = 'button, a[href], [role="button"], [role="menu"], [role="menuitem"], [role="separator"], [role="checkbox"]'
const LAYERS = '[role="dialog"], [role="alertdialog"], .el-message-box, .el-image-viewer__wrapper, '
    + '.el-dropdown__popper, .el-select__popper, .el-popover, .el-picker__popper, .write-box'

function isShown(element) {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
        // 正在播放收起动画的浮层已经关了,不能再吞掉这一下按键。
        if ([...node.classList].some(name => name.endsWith('-leave-active'))) return false
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden') return false
        if (node.getAttribute('aria-hidden') === 'true') return false
    }
    return true
}

// ownLayer 是自己的预览浮层内容:承载它的对话框不算“挡路”,它内部再开的图片查看器仍算。
export function allowMailKey(event, ownLayer) {
    const {key, target} = event
    if (!KEYS.includes(key)) return false
    if (event.defaultPrevented || event.isComposing) return false
    if (event.ctrlKey || event.metaKey || event.altKey) return false
    // Shift+空格 = 往上翻一页;别的键带 Shift 是另外的操作(扩选等),不接管。
    if (event.shiftKey && key !== ' ') return false
    if (key === ' ' && event.repeat) return false
    if (target?.closest?.(TYPING)) return false
    if (key !== 'Escape' && target?.closest?.(CONTROLS)) return false
    return ![...document.querySelectorAll(LAYERS)]
        .some(layer => !(ownLayer && layer.contains(ownLayer)) && isShown(layer))
}
