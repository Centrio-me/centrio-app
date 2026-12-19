'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const L = require('../renderer/studio-layout')
const {toolId} = require('../renderer/split-members')
const Tree = require('../renderer/split-tree')
const [inbox,notes,todos,pm]=['inbox','notes','todos','passwords'].map(toolId)
const canUse = id=>['wa','tg',notes,todos,inbox,pm].includes(id)
function layout(mode,slots,tree) {return L.plan({mode,slots,tree},'tg',canUse)}
test('Workspace can put the real webview on either side while keeping logical zone zero',()=>{
    for (const [mode,slots] of [['duo',[notes,'wa']],['stack',[notes,inbox,'tg']],['trio',[null,'tg',pm]],['quad',[inbox,todos,notes,pm]],['duo',[todos,notes]]]) {
        const p=layout(mode,slots)
        const state={activeTabId:p.anchor,splitMode:true,splitLayout:p.layout,splitZoneIds:[p.anchor,...p.secondary],
            splitOrder:p.order,splitPrimaryTool:p.primary}
        assert.deepEqual(L.members(state),slots)
        assert.equal(p.anchor,slots.find(v=>['wa','tg'].includes(v))||'tg')
        if(p.tree) assert.equal(Tree.countLeaves(p.tree),slots.length)
    }
})
test('Drop swaps existing panes, inserts new ones at the edge and fills gaps before expanding',()=>{
    assert.deepEqual(L.dropTarget([inbox,notes],1,todos,.97).slots,[inbox,notes,todos])
    assert.deepEqual(L.dropTarget([inbox,notes],0,todos,.12).slots,[todos,inbox,notes])
    assert.deepEqual(L.dropTarget([inbox,notes],1,todos,.38).slots,[inbox,todos])
    assert.deepEqual(L.dropTarget([inbox,notes],0,notes,.9).slots,[notes,inbox])
    assert.deepEqual(L.dropTarget([null,notes],0,todos,.05).slots,[todos,notes])
    assert.equal(L.dropTarget([inbox,notes,todos,'wa'],3,pm,.98).action,'replace')
    assert.equal(L.dropTarget([inbox,notes],1,notes,.5),null)
    assert.equal(L.dropTarget([notes,'tg'],-1,notes,.4),null)
})
test('Workspace rejects unavailable, repeated or malformed selections before changing any views',()=>{
    for(const ids of [[notes,notes],[notes,'blocked'],[null,null],['tg'],['tg',notes,pm]]) assert.equal(layout('duo',ids),null)
    assert.equal(layout('duo',['tg',notes],L.defaultTree('trio')),null)
    assert.equal(L.plan({mode:'duo',slots:['tg',notes]},'removed',canUse),null)
    for (const order of [[0,0],[0,2],[0,-1],['0',1],[0]]) assert.deepEqual(L.project(['a','b'],order),['a','b'])
    assert.deepEqual(L.project(['a','b'],[1,0]),['b','a'])
})
test('Centrio panes use the concept proportions, including the two stacked panels',()=>{
    assert.deepEqual(Tree.treeRects(L.defaultTree('stack')).map(r=>[r.width,r.height]),[[64,100],[36,50],[36,50]])
    assert.deepEqual(Tree.treeRects(L.defaultTree('duo')).map(r=>r.width),[69,31])
})
