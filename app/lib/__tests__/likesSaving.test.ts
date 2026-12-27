import { describe, expect, it, vi } from 'vitest'
import { groupSaves, textSaver } from '../likesSaving'

function deferred() {
  let resolve!: () => void, reject!: (e: Error) => void
  const promise = new Promise<void>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}

describe('text saved on leaving its box', () => {
  it('is not sent when nothing was typed', async () => {
    const save = vi.fn()
    expect(await textSaver(save).leave()).toBe(false)
    expect(save).not.toHaveBeenCalled()
  })

  it('sends what was added while the first save was under way', async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined)
    const words = textSaver(save)
    words.type('one')
    const done = words.leave()
    words.type('one two')
    void words.leave()
    first.resolve()
    expect(await done).toBe(true)
    expect(save.mock.calls).toEqual([['one'], ['one two']])
    expect(words.state.value).toBe('saved')
  })

  it('waits while the person is still typing', async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise)
    const words = textSaver(save)
    words.type('one')
    const done = words.leave()
    words.type('one t')
    first.resolve()
    await done
    expect(save).toHaveBeenCalledTimes(1)
    expect(words.state.value).toBe('idle')
  })

  it('keeps the text and can be tried again after a failure', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined)
    const words = textSaver(save)
    words.type('one')
    expect(await words.leave()).toBe(false)
    expect([words.text.value, words.state.value]).toEqual(['one', 'failed'])
    expect(await words.leave()).toBe(true)
  })

  it('takes in what the account has, unless something typed is unsaved', () => {
    const words = textSaver(vi.fn())
    words.accept('old')
    expect(words.text.value).toBe('old')
    words.type('new')
    words.accept('old')
    expect(words.text.value).toBe('new')
  })
})

describe('several changes saving in one group', () => {
  it('names what failed, whatever is saved after it', () => {
    const g = groupSaves()
    g.start('rock', 'Rock')
    g.finish('rock', false)
    g.start('punk', 'Punk')
    g.finish('punk', true)
    expect([g.state.value, g.problem.value]).toEqual(['failed', 'Rock didn\'t save. Please try again.'])
  })

  it('names several', () => {
    const g = groupSaves()
    for (const [id, name] of [['a', 'Rock'], ['b', 'Punk'], ['c', 'Folk']] as const) {
      g.start(id, name)
      g.finish(id, false)
    }
    expect(g.problem.value).toBe('Rock, Punk and Folk didn\'t save. Please try again.')
  })

  it('forgets a failure once that one is tried again', () => {
    const g = groupSaves()
    g.start('rock', 'Rock')
    g.finish('rock', false)
    g.start('rock', 'Rock')
    expect([g.state.value, g.problem.value]).toEqual(['saving', undefined])
    g.finish('rock', true)
    expect(g.state.value).toBe('saved')
  })

  it('is not saved while another is under way', () => {
    const g = groupSaves()
    g.start('rock', 'Rock')
    g.start('punk', 'Punk')
    g.finish('rock', true)
    expect(g.state.value).toBe('saving')
    g.finish('punk', true)
    expect(g.state.value).toBe('saved')
  })
})
