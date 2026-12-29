import {onActivated, onDeactivated, onMounted, onUnmounted} from 'vue'
import {allowMailKey} from '@/utils/keyboard-guard.js'

// handlers 按 key 取处理函数(收到事件,可读 shiftKey);返回 false 表示没用上这个键,保留浏览器默认行为。
export function useMailKeyboard(handlers, ownLayer) {
    function onKeydown(event) {
        if (!allowMailKey(event, ownLayer.value)) return
        if (handlers[event.key]?.(event) !== false) event.preventDefault?.()
    }

    const listen = () => window.addEventListener('keydown', onKeydown)
    const unlisten = () => window.removeEventListener('keydown', onKeydown)

    // 页面被 keep-alive:失活时必须摘掉监听,否则别的列表也会响应这些键。
    onMounted(listen)
    onActivated(listen)
    onDeactivated(unlisten)
    onUnmounted(unlisten)

    // 正文框内的按键由渲染器转发过来,走同一套判断。
    return function onFrameKey({key, shiftKey, repeat}) {
        onKeydown({key, shiftKey, repeat, target: null})
    }
}
