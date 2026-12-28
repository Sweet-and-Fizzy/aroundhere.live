import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { AGE_RESTRICTIONS } from '../types'

const schema = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../prisma/schema.prisma'), 'utf8')

describe('the age values', () => {
  it('are the ones the database accepts', () => {
    const block = schema.match(/enum AgeRestriction \{([^}]*)\}/)?.[1] ?? ''
    const values = block.split('\n').map(line => line.trim()).filter(Boolean)
    expect([...AGE_RESTRICTIONS]).toEqual(values)
  })

  it('include 16 and over', () => {
    expect(AGE_RESTRICTIONS).toContain('SIXTEEN_PLUS')
  })
})
