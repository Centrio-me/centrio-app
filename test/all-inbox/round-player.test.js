const test = require('node:test')
const assert = require('node:assert/strict')
const { timeLeft, playedPart } = require('../../renderer/all-inbox/round-player')

test('the time left of a round video counts down in whole seconds', () => {
    assert.equal(timeLeft(0, 6.2), '0:07')
    assert.equal(timeLeft(5.5, 6), '0:01')
    assert.equal(timeLeft(6, 6), '0:00')
    assert.equal(timeLeft(0, 65), '1:05')
    assert.equal(timeLeft(0, NaN), '0:00')
})

test('the ring shows the part played, nothing while the length is not known', () => {
    assert.equal(playedPart(3, 6), 50)
    assert.equal(playedPart(9, 6), 100)
    assert.equal(playedPart(1, 0), 0)
    assert.equal(playedPart(1, Infinity), 0)
    assert.equal(playedPart(-1, 6), 0)
})
