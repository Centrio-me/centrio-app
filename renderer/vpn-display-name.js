const COUNTRY_ALIASES = {
    CZ: ['Czech Republic'],
    GB: ['UK', 'Great Britain'],
    MK: ['Macedonia'],
    NL: ['The Netherlands'],
    US: ['USA', 'United States of America'],
}

const RUSSIAN_CITIES = {
    DE: [['Frankfurt am Main', 'Франкфурт-на-Майне'], ['Frankfurt', 'Франкфурт']],
    EE: [['Tallinn', 'Таллин']],
    NL: [['Amsterdam', 'Амстердам']],
    PL: [['Warszawa', 'Варшава'], ['Warsaw', 'Варшава']],
}

const INITIAL_FLAG = /^[\u{1F1E6}-\u{1F1FF}]{2}/u
const INITIAL_SHIELD = /^🛡[\uFE0E\uFE0F]?/u
const COUNTRY_SEPARATOR = /\s*(?:[·|:–—]|\s+-\s+)\s*/u
const NODE_SEPARATOR = /\s*[·|]\s*|\s+[–—-]\s+/u
const regionNames = (locale, style) => new Intl.DisplayNames(locale, { type: 'region', style, fallback: 'none' })
const englishNames = regionNames('en', 'long')
const shortEnglishNames = regionNames('en', 'short')

function key(value) {
    return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
}

function countryAndNode(label, aliases) {
    const separator = COUNTRY_SEPARATOR.exec(label)
    if (separator && aliases.has(key(label.slice(0, separator.index)))) {
        return label.slice(separator.index + separator[0].length)
    }
    if (aliases.has(key(label))) return ''

    // A bare two-letter code may be a word in a custom label. Require a delimiter for it.
    const words = label.split(/\s+/u)
    for (let count = words.length - 1; count > 0; count--) {
        const prefix = words.slice(0, count).join(' ')
        if (prefix.length > 2 && aliases.has(key(prefix))) return words.slice(count).join(' ')
    }
    return null
}

function translateCity(cityAndVariant, code, locale) {
    if (!/^ru(?:-|$)/i.test(locale)) return cityAndVariant
    const text = cityAndVariant.toLowerCase()
    for (const [source, translated] of RUSSIAN_CITIES[code] || []) {
        const remainder = cityAndVariant.slice(source.length)
        if (text.startsWith(source.toLowerCase()) && /^(?:$|[\s#(])/u.test(remainder)) return translated + remainder
    }
    return cityAndVariant
}

function formatVpnDisplayName(label, iso2, locale) {
    if (typeof label !== 'string') return ''
    const original = label.trim()
    if (typeof iso2 !== 'string' || !/^[a-z]{2}$/i.test(iso2)) return original
    const code = iso2.toUpperCase()
    const english = englishNames.of(code)
    if (!english || code === 'ZZ') return original

    let body = original
    let shield = INITIAL_SHIELD.exec(body)?.[0]
    if (shield) body = body.slice(shield.length).trimStart()
    const flag = INITIAL_FLAG.exec(body)?.[0]
    if (flag) {
        const flagCode = [...flag].map(letter => String.fromCharCode(letter.codePointAt(0) - 0x1f1e6 + 65)).join('')
        if (flagCode !== code) return original
        body = body.slice(flag.length).trimStart()
        if (!shield) {
            shield = INITIAL_SHIELD.exec(body)?.[0]
            if (shield) body = body.slice(shield.length).trimStart()
        }
    }

    let language
    let display
    const style = code === 'HK' ? 'short' : 'long'
    try {
        language = Intl.getCanonicalLocales(typeof locale === 'string' ? locale : 'en')[0]
        display = regionNames(language, style)
    } catch {
        language = 'en'
        display = code === 'HK' ? shortEnglishNames : englishNames
    }
    const country = display.of(code) || english
    const aliases = new Set([code, english, shortEnglishNames.of(code), country, ...(COUNTRY_ALIASES[code] || [])]
        .filter(Boolean).map(key))
    const node = countryAndNode(body, aliases)
    if (node === null) return original

    const parts = node.split(NODE_SEPARATOR).map(part => part.trim().replace(/\s+/gu, ' ')).filter(Boolean)
    if (parts.length) parts[0] = translateCity(parts[0], code, language || 'en')
    const region = shield ? shield + ' ' + country : country
    return [region, ...parts].join(' · ')
}

module.exports = { formatVpnDisplayName }