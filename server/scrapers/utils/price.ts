const dollars = (amount: number) => `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`

/** "Free", "$15" or "$15 - $20", from the lowest and highest of a show's prices. */
export function priceRange(prices: number[]): string | undefined {
  const given = prices.filter(Number.isFinite)
  if (given.length === 0) return undefined
  const low = Math.min(...given)
  const high = Math.max(...given)
  const from = low === 0 ? 'Free' : dollars(low)
  return high === low ? from : `${from} - ${dollars(high)}`
}
