const WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const CHECK_CODES = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']

export function normalizeIdCard(value) {
  return String(value ?? '')
    .replace(/\s+/g, '')
    .toUpperCase()
}

export function formatIdCard(value) {
  const raw = normalizeIdCard(value)
  if (/^\d{17}[\dX]$/.test(raw)) {
    return `${raw.slice(0, 6)} ${raw.slice(6, 14)} ${raw.slice(14)}`
  }
  if (/^\d{15}$/.test(raw)) {
    return `${raw.slice(0, 6)} ${raw.slice(6, 12)} ${raw.slice(12)}`
  }
  return raw
}

function isValidDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(year, month - 1, day)
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  )
}

export function parseIdCard(value) {
  const raw = normalizeIdCard(value)
  const info = {
    raw,
    length: raw.length,
    format: '',
    valid: false,
    addressCode: '',
    birthYear: null,
    birthMonth: null,
    birthDay: null,
    gender: 'unknown',
    sequenceCode: '',
    checkCode: '',
    checkValid: null,
    error: '',
  }
  if (!raw) return info

  if (/^\d{17}[\dX]$/.test(raw)) {
    info.format = '18'
    info.addressCode = raw.slice(0, 6)
    const year = parseInt(raw.slice(6, 10), 10)
    const month = parseInt(raw.slice(10, 12), 10)
    const day = parseInt(raw.slice(12, 14), 10)
    if (!isValidDate(year, month, day)) {
      info.error = '出生日期无效'
      return info
    }
    info.birthYear = year
    info.birthMonth = month
    info.birthDay = day
    info.sequenceCode = raw.slice(14, 17)
    info.gender =
      parseInt(info.sequenceCode[2], 10) % 2 === 1 ? 'male' : 'female'
    info.checkCode = raw.slice(17, 18)
    let sum = 0
    for (let i = 0; i < 17; i++) {
      sum += parseInt(raw[i], 10) * WEIGHTS[i]
    }
    const expected = CHECK_CODES[sum % 11]
    info.checkValid = expected === info.checkCode
    info.valid = info.checkValid
    if (!info.checkValid) info.error = '校验码不正确'
    return info
  }

  if (/^\d{15}$/.test(raw)) {
    info.format = '15'
    info.addressCode = raw.slice(0, 6)
    const year = 1900 + parseInt(raw.slice(6, 8), 10)
    const month = parseInt(raw.slice(8, 10), 10)
    const day = parseInt(raw.slice(10, 12), 10)
    if (!isValidDate(year, month, day)) {
      info.error = '出生日期无效'
      return info
    }
    info.birthYear = year
    info.birthMonth = month
    info.birthDay = day
    info.sequenceCode = raw.slice(12, 15)
    info.gender =
      parseInt(info.sequenceCode[2], 10) % 2 === 1 ? 'male' : 'female'
    info.checkCode = ''
    info.checkValid = null
    info.valid = true
    return info
  }

  info.error = '身份证号应为18位（或旧版15位）'
  return info
}
