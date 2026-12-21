import { findBookmark, findPage, resolveTarget, targetOption } from './targets.js'

/** Commands that also work for a page shown only on a projector */
const PAGE_LEVEL = new Set(['play', 'stop', 'togglePlay', 'jumpStart', 'jumpEnd', 'toggleDirection', 'speedUp', 'speedDown', 'setSpeed', 'gotoBookmark'])

const SIMPLE = {
	play: ['Play', 'play'],
	stop: ['Stop', 'stop'],
	toggle_play: ['Play / Stop', 'togglePlay'],
	speed_up: ['Speed: faster', 'speedUp'],
	speed_down: ['Speed: slower', 'speedDown'],
	scroll_up: ['Scroll up one step', 'scrollUp'],
	scroll_down: ['Scroll down one step', 'scrollDown'],
	jump_start: ['Jump to start', 'jumpStart'],
	jump_end: ['Jump to end', 'jumpEnd'],
	toggle_direction: ['Change scroll direction', 'toggleDirection'],
	next_page: ['Next page', 'nextPage'],
	prev_page: ['Previous page', 'prevPage'],
	toggle_preview: ['Toggle preview / edit mode', 'togglePreview'],
	toggle_mirror_x: ['Toggle horizontal mirroring', 'toggleMirrorX'],
	toggle_mirror_y: ['Toggle vertical mirroring', 'toggleMirrorY'],
}

function uniqueNames(clients, key) {
	const names = new Set()
	for (const client of clients) for (const item of client.status?.[key] ?? []) names.add(item.name)
	return [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((name) => ({ id: name, label: name }))
}

/**
 * Sends a command to everything the target resolves to. `valueFor(client)`
 * supplies a per-instance value (e.g. the bookmark id behind a bookmark name).
 */
export function sendCommand(self, target, command, valueFor = () => undefined) {
	const clients = self.connection?.clients ?? []
	for (const output of resolveTarget(clients, target)) {
		if (output.projectorId && !PAGE_LEVEL.has(command)) continue
		const value = valueFor(output.client)
		if (value === null) continue
		self.connection.send({
			type: 'control:command',
			command,
			value,
			targetInstanceId: output.client.instanceId,
			projectorId: output.projectorId ?? undefined,
		})
	}
}
export function UpdateActions(self) {
	const clients = self.connection?.clients ?? []
	const target = targetOption(clients)
	const actions = {}

	for (const [id, [name, command]] of Object.entries(SIMPLE)) {
		actions[id] = {
			name,
			options: [target],
			callback: async (event) => sendCommand(self, event.options.target, command),
		}
	}

	actions.set_speed = {
		name: 'Set speed',
		options: [target, { id: 'speed', type: 'number', label: 'Speed (0–300)', default: 80, min: 0, max: 300, step: 0.5, range: true }],
		callback: async (event) => sendCommand(self, event.options.target, 'setSpeed', () => Number(event.options.speed)),
	}

	actions.set_rotation = {
		name: 'Set rotation',
		options: [
			target,
			{
				id: 'rotation',
				type: 'dropdown',
				label: 'Rotation',
				default: 0,
				choices: [
					{ id: 0, label: '0°' },
					{ id: 90, label: '90°' },
					{ id: 180, label: '180°' },
					{ id: 270, label: '−90°' },
				],
			},
		],
		callback: async (event) => sendCommand(self, event.options.target, 'setRotation', () => Number(event.options.rotation)),
	}

	actions.goto_page = {
		name: 'Show page',
		options: [
			target,
			{
				id: 'page',
				type: 'dropdown',
				label: 'Page',
				default: '#1',
				choices: uniqueNames(clients, 'pages'),
				allowCustom: true,
				tooltip: 'Page name, or its position written as #1, #2 …',
			},
		],
		callback: async (event) => {
			for (const output of resolveTarget(self.connection?.clients ?? [], event.options.target)) {
				const page = findPage(output.client, event.options.page)
				if (!page) continue
				self.connection.send({
					type: 'control:page',
					targetInstanceId: output.client.instanceId,
					pageId: page.id,
					projectorId: output.projectorId ?? undefined,
				})
			}
		},
	}

	actions.goto_bookmark = {
		name: 'Jump to bookmark',
		options: [
			target,
			{ id: 'bookmark', type: 'dropdown', label: 'Bookmark', default: '', choices: uniqueNames(clients, 'bookmarks'), allowCustom: true },
		],
		callback: async (event) => sendCommand(self, event.options.target, 'gotoBookmark', (client) => findBookmark(client, event.options.bookmark)?.id ?? null),
	}

	self.setActionDefinitions(actions)
}
