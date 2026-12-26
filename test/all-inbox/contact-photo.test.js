const test = require('node:test')
const assert = require('node:assert/strict')
const { contactPhoto } = require('../../renderer/all-inbox/contact-photo')

test('a same-chat photo stays visible until its replacement loads', t => {
    const list = []
    const holder = {
        childNodes: list,
        prepend(node) { node.parentNode = this; list.unshift(node) },
        querySelector(selector) {
            return list.find(n => n.src && (!selector.includes('replacement') || n.dataset.replacement))
        }
    }
    function node() {
        return {
            style: {}, dataset: {}, getAttribute(k) { return this[k] },
            remove() {
                if (list.includes(this)) list.splice(list.indexOf(this), 1)
                this.parentNode = null
            }
        }
    }
    const original = global.document
    t.after(() => { global.document = original })
    global.document = { createElement: node, createTextNode: () => ({ ...node(), nodeType: 3 }) }
    const show = id => contactPhoto(holder, 'blob:' + id, 'A')
    show(1)
    const first = list[0]
    first.onload()
    show(1)
    assert.equal(list[0], first)
    show(2)
    const late = list[0]
    show(3)
    late.onload()
    assert.equal(list[1], first)
    assert.equal(first.style.display, '')
    list[0].onload()
    assert.equal(list.length, 1)
    assert.equal(list[0].src, 'blob:3')
})
