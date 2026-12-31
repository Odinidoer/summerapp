export function normalizePhone(value) {
  let digits = String(value ?? '').replace(/\D+/g, '')
  if (digits.length === 13 && digits.startsWith('86')) {
    digits = digits.slice(2)
  }
  return digits
}

export function isValidPhone(value) {
  return /^1[3-9]\d{9}$/.test(normalizePhone(value))
}

export function formatPhone(value) {
  const raw = normalizePhone(value)
  if (raw.length === 11) {
    return `${raw.slice(0, 3)} ${raw.slice(3, 7)} ${raw.slice(7)}`
  }
  return String(value ?? '')
}
