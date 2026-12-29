import { describe, expect, it } from 'vitest'
import { clampRatio, isCompactList, resolveViewMode } from './mail-view.js'

describe('effective mail view mode', () => {
    it.each([
        ['page', 1920, 1000, 'page'],
        ['right', 960, 400, 'right'],
        ['right', 959, 560, 'bottom'],
        ['right', 959, 559, 'page'],
        ['right', 599, 900, 'page'],
        ['bottom', 600, 560, 'bottom'],
        ['bottom', 1920, 559, 'page'],
        ['bottom', 599, 900, 'page'],
        ['right', 0, 0, 'page'],
        ['unknown', 1920, 1000, 'page']
    ])('%s at %ix%i -> %s', (preference, width, height, expected) => {
        expect(resolveViewMode(preference, width, height)).toBe(expected)
    })

    it('clamps the split ratio to 25-75%', () => {
        expect([0.1, 0.25, 0.6, 0.9, undefined, NaN].map(clampRatio)).toEqual([0.25, 0.25, 0.6, 0.75, 0.5, 0.5])
    })

    it('compacts the list only when a split leaves it narrow', () => {
        expect(isCompactList('page', 700, 0.5)).toBe(false)
        expect(isCompactList('right', 1600, 0.5)).toBe(true)
        expect(isCompactList('right', 2400, 0.5)).toBe(false)
        expect(isCompactList('bottom', 1200, 0.5)).toBe(false)
        expect(isCompactList('bottom', 800, 0.5)).toBe(true)
    })
})
