import { afterEach, describe, expect, it } from 'vitest'
import { allowMailKey } from './keyboard-guard.js'

const press = (target, key = ' ', extra = {}) => ({ key, target, ...extra })

function html(markup) {
    document.body.innerHTML = markup
    return document.body.querySelector('[data-t]')
}

describe('mail list shortcut guard', () => {
    afterEach(() => {
        document.body.innerHTML = ''
    })

    it('takes its keys on plain content', () => {
        const target = html('<div data-t></div>')
        for (const key of [' ', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape']) {
            expect(allowMailKey(press(target, key))).toBe(true)
        }
        expect(allowMailKey(press(target, 'a'))).toBe(false)
        expect(allowMailKey(press(null))).toBe(true)
    })

    it.each([
        '<input data-t>', '<input type="checkbox" data-t>', '<textarea data-t></textarea>', '<select data-t></select>',
        '<div contenteditable="true"><p data-t></p></div>', '<button data-t></button>', '<button><span data-t></span></button>',
        '<a href="#x" data-t></a>', '<ul role="menu"><li data-t></li></ul>', '<li role="menuitem" data-t></li>',
        '<div role="separator" tabindex="0" data-t></div>'
    ])('leaves Space to %s', markup => {
        expect(allowMailKey(press(html(markup)))).toBe(false)
    })

    it('still closes with Escape while a button has focus, but not from a text field', () => {
        expect(allowMailKey(press(html('<button data-t></button>'), 'Escape'))).toBe(true)
        expect(allowMailKey(press(html('<input data-t>'), 'Escape'))).toBe(false)
    })

    it.each([
        { isComposing: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true },
        { repeat: true }, { defaultPrevented: true }
    ])('ignores Space with %j', extra => {
        expect(allowMailKey(press(html('<div data-t></div>'), ' ', extra))).toBe(false)
    })

    // Shift+空格 = 往上翻一页;其余键带 Shift 是别的操作(如 Shift+↓ 扩选),不接管。
    it('takes Shift only with Space', () => {
        const target = html('<div data-t></div>')
        expect(allowMailKey(press(target, ' ', { shiftKey: true }))).toBe(true)
        for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'Escape']) {
            expect(allowMailKey(press(target, key, { shiftKey: true }))).toBe(false)
        }
    })

    it('allows held arrows', () => {
        expect(allowMailKey(press(null, 'ArrowDown', { repeat: true }))).toBe(true)
    })

    it.each([
        '<div role="dialog"></div>', '<div class="el-message-box"></div>', '<div class="el-image-viewer__wrapper"></div>',
        '<div class="el-popper el-dropdown__popper"></div>', '<div class="el-popper el-select__popper"></div>',
        '<div class="send"><div class="write-box"></div></div>'
    ])('yields to an open layer %s, not to a hidden one', markup => {
        document.body.innerHTML = markup
        expect(allowMailKey(press(document.body))).toBe(false)
        document.body.firstElementChild.style.display = 'none'
        expect(allowMailKey(press(document.body))).toBe(true)
    })

    it('does not count our own preview dialog, but counts layers opened inside it', () => {
        document.body.innerHTML = '<div role="dialog"><div id="own"></div></div>'
        const own = document.getElementById('own')
        expect(allowMailKey(press(own), own)).toBe(true)
        own.innerHTML = '<div class="el-image-viewer__wrapper"></div>'
        expect(allowMailKey(press(own), own)).toBe(false)
    })
})

describe('a layer that is already closing', () => {
    it('no longer blocks the key', () => {
        document.body.innerHTML = '<div class="el-dropdown__popper el-zoom-in-top-leave-active"></div>'
        expect(allowMailKey(press(document.body, 'ArrowDown'))).toBe(true)
        document.body.innerHTML = ''
    })
})
