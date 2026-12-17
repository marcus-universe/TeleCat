/**
 * Protocol test without Companion: runs the module's connection, actions,
 * feedbacks and variables against a real TeleCat server, with two simulated
 * TeleCat instances.  TELECAT_URL=http://host:port node test/protocol.test.js
 */
import assert from 'node:assert/strict'
import { UpdateActions } from '../src/actions.js'
import { TelecatConnection } from '../src/connection.js'
import { resolveTarget } from '../src/targets.js'

const base = new URL(process.env.TELECAT_URL ?? 'http://127.0.0.1:4000')
const password = process.env.TELECAT_PASSWORD ?? ''
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(test, what, ms = 4000) {
	const end = Date.now() + ms
	while (Date.now() < end) {
		if (test()) return
		await sleep(40)
	}
	assert.fail(`timeout: ${what}`)
}

/** Minimal TeleCat instance: joins, reports a status, records the commands it gets */
async function fakeInstance(name, status) {
	const auth = await fetch(new URL('/api/auth', base), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
	const { token } = await auth.json()
	const ws = new WebSocket(`${base.origin.replace(/^http/, 'ws')}/ws${token ? `?token=${token}` : ''}`)
	const received = []
	await new Promise((resolve, reject) => {
		ws.onopen = resolve
		ws.onerror = reject
	})
	ws.onmessage = (event) => {
		const data = JSON.parse(event.data)
		if (data.type?.startsWith('control:')) received.push(data)
	}
	ws.send(JSON.stringify({ type: 'session:join', instanceId: `test-${name}-${Date.now()}`, instanceName: name, role: 'host', projectId: 'test-project' }))
	const report = (next) => ws.send(JSON.stringify({ type: 'session:status', status: Object.assign(status, next) }))
	report({})
	return { received, report, close: () => ws.close() }
}

const pages = [
	{ id: 'p1', name: 'Intro', playing: false, speed: 80, direction: true },
	{ id: 'p2', name: 'Interview', playing: false, speed: 60, direction: true },
]
const a = await fakeInstance('Test A', { pageId: 'p1', playing: false, speed: 80, direction: true, pages, bookmarks: [{ id: 'b1', name: 'Teil 2', pageId: 'p1' }], projectors: [{ id: 'pr1', name: 'Projektor 1', pageId: 'p2', followsMain: false, open: true }] })
const b = await fakeInstance('Test B', { pageId: 'p2', playing: false, speed: 60, direction: true, pages, bookmarks: [], projectors: [] })

// The module side, with a stand-in for Companion's InstanceBase
const states = []
const self = { connection: null, setActionDefinitions: (defs) => (self.actions = defs) }
self.connection = new TelecatConnection(
	{ host: base.hostname, port: Number(base.port) || 80, password, instanceId: `companion-test-${Date.now()}`, name: 'Companion (test)' },
	{ onStatus: (state, message) => states.push([state, message]), onClients: () => UpdateActions(self) },
)
self.connection.start()
const mine = () => self.connection.clients.filter((c) => c.instanceName.startsWith('Test '))
await until(() => mine().length === 2 && mine().every((c) => c.status), 'both instances listed with status')
assert.equal(states.at(-1)[0], 'ok')

const run = (id, options) => self.actions[id].callback({ options })
const last = (inst, n = 1) => inst.received.slice(-n)

// One instance only
await run('play', { target: 'Test A' })
await until(() => a.received.length === 1, 'A gets play')
assert.equal(a.received[0].command, 'play')
await sleep(200)
assert.equal(b.received.length, 0, 'B must not get a command for A')

// All instances, with a value
await run('set_speed', { target: '*', speed: 55 })
await until(() => a.received.length === 2 && b.received.length === 1, 'both get setSpeed')
assert.deepEqual([last(a)[0].command, last(a)[0].value, last(b)[0].value], ['setSpeed', 55, 55])

// Projector of A: addressed with projectorId; step scrolling is not sent to projectors
await run('toggle_play', { target: 'Test A::pr1' })
await until(() => a.received.length === 3, 'A gets the projector command')
assert.equal(last(a)[0].projectorId, 'pr1')
await run('scroll_down', { target: 'Test A::pr1' })
await sleep(250)
assert.equal(a.received.length, 3, 'scroll steps are skipped for projectors')

// Page by name and by position
await run('goto_page', { target: 'Test B', page: 'Intro' })
await until(() => b.received.length === 2, 'B gets control:page')
assert.deepEqual([last(b)[0].type, last(b)[0].pageId], ['control:page', 'p1'])
await run('goto_page', { target: 'Test A', page: '#2' })
await until(() => a.received.length === 4, 'A gets control:page')
assert.equal(last(a)[0].pageId, 'p2')

// Bookmark by name: only instances that have it get the command
await run('goto_bookmark', { target: '*', bookmark: 'teil 2' })
await until(() => a.received.length === 5, 'A gets gotoBookmark')
assert.deepEqual([last(a)[0].command, last(a)[0].value], ['gotoBookmark', 'b1'])
await sleep(200)
assert.equal(b.received.length, 2, 'B has no such bookmark')

// Status changes reach the module (feedbacks and variables read them)
a.report({ playing: true, speed: 55 })
await until(() => resolveTarget(mine(), 'Test A')[0]?.client.status.playing === true, 'status update for A')
assert.equal(resolveTarget(mine(), 'Test A')[0].client.status.speed, 55)

// Unknown target: nothing is sent, nothing throws
await run('stop', { target: 'Nobody' })

a.close()
await until(() => mine().length === 1, 'A leaves the list')
b.close()
self.connection.stop()
console.log('ok – connection, targets, actions, pages, bookmarks, status')
process.exit(0)
