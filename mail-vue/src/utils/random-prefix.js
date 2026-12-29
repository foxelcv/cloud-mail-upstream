const LETTERS = 'abcdefghijklmnopqrstuvwxyz'
const CHARS = LETTERS + '0123456789'

// 丢弃落在余数段的字节,避免取模偏置。
function pick(chars) {
    const limit = 256 - 256 % chars.length
    const buffer = new Uint8Array(1)
    do crypto.getRandomValues(buffer)
    while (buffer[0] >= limit)
    return chars[buffer[0] % chars.length]
}

export function randomPrefix(minLength) {
    const length = Math.max(10, Number(minLength) || 0)
    let prefix = pick(LETTERS)
    while (prefix.length < length) prefix += pick(CHARS)
    return prefix
}
