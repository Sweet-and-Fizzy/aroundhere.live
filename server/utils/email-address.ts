// One plain address. Anything a mail program could read as a name with an
// address in brackets, or as several addresses, is refused: each spelling would
// count as a new address and get round the limit on mail to one person. So are
// a dot at the end, most invisible characters and look-alike forms of a letter.
const ONE_ADDRESS = /^[^\s@<>(),;:"\\\p{C}]+@[^\s@<>(),;:"\\\p{C}]+\.[^\s@<>(),;:"\\.\p{C}]+$/u

export function isEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && value.normalize('NFKC') === value.normalize('NFC') && ONE_ADDRESS.test(value.trim())
}
