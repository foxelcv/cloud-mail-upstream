import { describe, expect, it, vi } from 'vitest'
import { randomPrefix } from './random-prefix.js'

describe('random mailbox prefix', () => {
    it('is 10 chars of a-z0-9 starting with a letter', () => {
        const seen = new Set()
        for (let i = 0; i < 500; i++) {
            const prefix = randomPrefix()
            expect(prefix).toMatch(/^[a-z][a-z0-9]{9}$/)
            seen.add(prefix)
        }
        expect(seen.size).toBe(500)
    })

    it('grows to satisfy a longer minimum prefix', () => {
        expect(randomPrefix(4)).toHaveLength(10)
        expect(randomPrefix(16)).toHaveLength(16)
        expect(randomPrefix(undefined)).toHaveLength(10)
    })

    it('rejects bytes that would bias the modulo', () => {
        // 256 % 26 = 22、256 % 36 = 4:顶部的余数段必须丢弃重抽。
        const bytes = [255, 234, 1, 252, 35]
        const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation(buffer => {
            buffer[0] = bytes.length ? bytes.shift() : 0
            return buffer
        })
        expect(randomPrefix()).toBe('b9aaaaaaaa')
        spy.mockRestore()
    })
})
