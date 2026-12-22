const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

// Use the real conversation flow with an isolated clock. No live tickets, AI calls, mail or pushes.
const script = new vm.Script(fs.readFileSync(path.join(__dirname, '../src/lib/support-bot.js'), 'utf8'))
const answer = (reply, action = 'answer') => ({ action, reply })
const client = (body, id = 'a') => ({ id, body, isAdmin: false, attachments: [] })
const staff = (body, isBot = false) => ({ id: 'b', body, isAdmin: true, isBot })

function setup(t, responses, messages = [client('Как работает данная кнопка?')]) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10000 })
    const ticket = { id: 'one', subject: 'скриншот', category: 'question', userId: 'u', status: 'OPEN', botStage: null }
    const requests = [], sent = [], pushes = []
    const db = {
        ticket: {
            findUnique: async () => ({ ...ticket, messages: messages.slice() }),
            update: async ({ data }) => Object.assign(ticket, data),
            updateMany: async ({ where, data }) => {
                for (const [field, expected] of Object.entries(where)) {
                    if (field === 'messages') {
                        if (messages.some(m => !expected.none.id.notIn.includes(m.id))) return { count: 0 }
                    } else if (String(ticket[field]) !== String(expected)) return { count: 0 }
                }
                Object.assign(ticket, data)
                return { count: 1 }
            }
        },
        ticketMessage: {
            findMany: async () => messages.slice(),
            create: async ({ data }) => {
                const message = { id: 'reply', ...data }
                messages.push(message)
                return message
            }
        },
        user: { findUnique: async () => ({ plan: 'FREE', createdAt: new Date() }) },
        $transaction: async work => typeof work === 'function' ? work(db) : Promise.all(work)
    }
    const deps = {
        axios: { post: async (_url, data) => {
            requests.push(data.messages[1].content)
            const response = responses.shift()
            const value = typeof response === 'function' ? response() : response
            return { data: { choices: [{ message: { content: JSON.stringify(value) } }] } }
        } },
        '../utils/prisma': db,
        './support-handoff': require('../src/lib/support-handoff'),
        './support-knowledge': { KNOWLEDGE: '' },
        './ticket-files': { readFile: () => null },
        './org': { getOrgSummaryForUser: async () => null },
        './email': { sendTicketReplyEmail: async (_user, _ticket, text) => sent.push(text) },
        './admin-push': { sendAdminPush: async push => pushes.push(push) },
        './telegram-bot': {}
    }
    const module = { exports: {} }
    script.runInNewContext({ module, require: id => deps[id], process: { env: { AGENTPLATFORM_API_KEY: 'test' } },
        Date, setTimeout, clearTimeout, console: { log() {}, error: console.error } })
    const bot = module.exports
    async function advance(ms) {
        t.mock.timers.tick(ms)
        await new Promise(resolve => setImmediate(resolve))
    }
    return { bot, messages, ticket, requests, sent, pushes, advance,
        submit: () => bot.maybeAutoAnswerNewTicket(ticket, messages[0].body),
        follow: () => bot.maybeContinueBotConversation(ticket),
        ask: () => bot.classifyAndMaybeAnswer(ticket, messages, { allowClarify: true }) }
}

for (const [name, text] of [
    ['too long', 'Вот подробности. '.repeat(27)],
    ['verbose', 'Теперь можно попробовать следующий вариант. '.repeat(6)],
    ['questionnaire', 'Где кнопка? Какая версия? Какая система?'],
    ['compound question', 'В каком мессенджере и где именно не открывается чат?'],
    ['checklist', '1) Уточните версию\n2) Пришлите фото\n3) Укажите ОС']
]) {
    test('rewrite a ' + name + ' reply as a single usable turn without cutting the text', async t => {
        const next = 'Нажмите на камеру на панели. Снимок попадёт в буфер обмена.'
        const s = setup(t, [answer(text), answer(next)])
        assert.equal((await s.ask()).reply, next)
    })
}

test('do not ask the same question once a customer has answered it', async t => {
    const next = 'Нажмите на камеру на панели мессенджеров.'
    const s = setup(t, [answer('Как называется кнопка?', 'clarify'), answer(next)],
        [client('Как ей пользоваться?'), staff('Как называется кнопка?', true), client('Скриншот', 'c')])
    assert.equal((await s.ask()).reply, next)
})

test('thanks with an unresolved problem must not close the ticket', async t => {
    const s = setup(t, [answer('Пожалуйста!', 'resolved'), answer('Что происходит при нажатии?', 'clarify')],
        [staff('Нажмите на скрепку.', true), client('Спасибо, но файл всё равно не отправляется')])
    assert.equal((await s.ask()).action, 'clarify')
})

test('a topic label without a question cannot be treated as confirmation', async t => {
    const s = setup(t, [answer('Пожалуйста!', 'resolved'), answer('Нажмите на камеру.')],
        [staff('Как называется кнопка?', true), client('Скриншот')])
    assert.equal((await s.ask()).action, 'answer')
})

test('a simple thank you after an answer gets a short sign-off, no new interrogation', async t => {
    const s = setup(t, [answer('Пожалуйста! Какая у вас ОС?', 'resolved')],
        [client('Можно дублировать сообщения на почту?'), staff('Автопересылки пока нет.', true), client('Спасибо!', 'c')])
    const result = await s.ask()
    assert.equal(result.action, 'resolved')
    assert.doesNotMatch(result.reply, /[?？]/)
    assert.ok(result.reply.length < 60)
})

test('a thanks following another unresolved message must not close that message', async t => {
    const s = setup(t, [answer('Пожалуйста!', 'resolved'), answer('Что видите после нажатия?', 'clarify')],
        [staff('Нажмите на камеру', true), client('У меня её нет'), client('Спасибо', 'c')])
    assert.equal((await s.ask()).action, 'clarify')
})

test('if a rewrite fails, give a short handoff and keep the case open for a person', async t => {
    const s = setup(t, [answer('Где? Что?'), answer('Подробности. '.repeat(60))])
    const turn = s.follow()
    await s.advance(4000)
    await s.advance(4000)
    await turn
    assert.equal(s.requests.length, 2)
    assert.equal(s.sent.length, 1)
    assert.match(s.sent[0], /специалист/)
    assert.equal(s.ticket.status, 'OPEN')
    assert.equal(s.ticket.botStage, 'ESCALATED')
    assert.equal(s.pushes.length, 1)
})

test('a clarification must not be followed by an automatic closure on bare thanks', async t => {
    const s = setup(t, [answer('Пожалуйста!', 'resolved')], [client('Не вижу кнопку'), staff('Где вы её искали?', true), client('Спасибо', 'c')])
    const result = await s.ask()
    assert.equal(result.action, 'answer')
    assert.doesNotMatch(result.reply, /[?？]/)
})

test('an explicit resolution in French closes normally instead of an unrelated escalation', async t => {
    const s = setup(t, [answer('Avec plaisir !', 'resolved')], [staff('Essayez de rouvrir cet onglet.', true), client('Ça fonctionne, merci !')])
    assert.equal((await s.ask())?.action, 'resolved')
})

test('multiple consecutive messages yield a single reply using the full question', async t => {
    const s = setup(t, [answer('Нажмите на значок камеры.')])
    const first = s.submit()
    await s.advance(1000)
    assert.equal(s.requests.length, 0)
    s.messages.push(client('В настройках есть расширение «Скриншот»', 'c'))
    const second = s.follow()
    await s.advance(1200)
    assert.equal(s.requests.length, 0)
    await s.advance(3000)
    await s.advance(3000)
    await Promise.all([first, second])
    assert.equal(s.requests.length, 1)
    assert.match(s.requests[0], /данная кнопка/)
    assert.match(s.requests[0], /расширение/)
    assert.equal(s.sent.length, 1)
    assert.equal(s.ticket.status, 'ANSWERED')
    assert.equal(s.ticket.typingBy, null)
})

for (const event of ['staff reply', 'customer follow-up', 'closed']) {
    test('discard a generated reply overtaken by ' + event, async t => {
        const s = setup(t, [() => {
            if (event === 'closed') s.ticket.status = 'CLOSED'
            else s.messages.push(event === 'staff reply' ? staff('Уточню') : client('Дополнение', 'c'))
            return answer('Устаревший ответ')
        }])
        const turn = s.follow()
        await s.advance(4000)
        await s.advance(4000)
        await turn
        assert.equal(s.requests.length, 1)
        assert.equal(s.sent.length, 0)
        assert.equal(s.messages.filter(m => m.isBot).length, 0)
        assert.equal(s.ticket.typingBy, null)
    })
}

test('a request for a human is not lost when the customer adds another sentence', async t => {
    const s = setup(t, [answer('Какая версия?')], [client('Позовите оператора'), client('Я уже это пробовал', 'c')])
    const turn = s.follow()
    await s.advance(4000)
    await s.advance(4000)
    await turn
    assert.equal(s.ticket.botStage, 'HUMAN_REQUESTED')
    assert.equal(s.ticket.status, 'OPEN')
    assert.equal(s.pushes.length, 1)
    assert.equal(s.sent.length, 1)
    assert.doesNotMatch(s.sent[0], /\?/)
})

test('after a human joined, even a late new-ticket callback stays silent', async t => {
    const s = setup(t, [answer('Лишний ответ')], [client('Помогите'), staff('Разбираюсь'), client('Спасибо', 'c')])
    const turn = s.submit()
    await s.advance(4000)
    await turn
    assert.equal(s.requests.length, 0)
    assert.equal(s.sent.length, 0)
})
