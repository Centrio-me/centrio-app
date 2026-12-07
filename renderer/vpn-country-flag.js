// Two regional indicators form a flag and map to the bundled flag-icons SVG.
const REGIONAL_START = 0x1F1E6
const REGIONAL_END = 0x1F1FF

function splitFlag(raw, anywhere = false) {
    const start = anywhere ? (raw || '').search(/[\u{1F1E6}-\u{1F1FF}]{2}/u) : 0
    if (start < 0) return { emoji: '', label: raw }
    const [first, second] = [...(raw || '').slice(start)]
    const isRegional = letter => letter && letter.codePointAt(0) >= REGIONAL_START && letter.codePointAt(0) <= REGIONAL_END
    if (!isRegional(first) || !isRegional(second)) return { emoji: '', label: raw }
    const emoji = first + second
    const prefix = raw.slice(0, start).trimEnd()
    const suffix = raw.slice(start + emoji.length).trim()
    const label = [prefix, suffix].filter(Boolean).join(' ')
    return { emoji, label: label || raw }
}

function flagCountryCode(emoji) {
    return [...emoji].map(letter => String.fromCharCode(letter.codePointAt(0) - REGIONAL_START + 97)).join('')
}

function flagImgUrl(emoji) {
    return `assets/flags/${flagCountryCode(emoji)}.svg`
}

module.exports = { splitFlag, flagCountryCode, flagImgUrl }
