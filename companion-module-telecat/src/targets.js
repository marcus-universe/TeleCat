/**
 * Targets of an action or feedback.
 *
 * Instances are addressed by their NAME (set in the TeleCat dashboard), because
 * the internal instance id changes whenever TeleCat is restarted:
 *   "*"                    every instance
 *   "Studio A"             main window of the instance named "Studio A"
 *   "Studio A::<id>"       projector <id> of that instance
 */
export const ALL = '*'
const SEP = '::'

export function targetChoices(clients) {
	const choices = [{ id: ALL, label: 'All TeleCat instances' }]
	const seen = new Set()
	for (const client of clients) {
		if (seen.has(client.instanceName)) continue
		seen.add(client.instanceName)
		choices.push({ id: client.instanceName, label: client.instanceName })
		for (const projector of client.status?.projectors ?? []) {
			choices.push({ id: `${client.instanceName}${SEP}${projector.id}`, label: `${client.instanceName} – ${projector.name}` })
		}
	}
	return choices
}

export function targetOption(clients) {
	return {
		id: 'target',
		type: 'dropdown',
		label: 'Target',
		default: ALL,
		choices: targetChoices(clients),
		allowCustom: true,
		tooltip: 'Instance name as shown in TeleCat. Custom values are allowed, so buttons keep working while an instance is offline.',
	}
}

/**
 * @returns {{ client: object, projectorId: string | null }[]} outputs the target currently resolves to
 */
export function resolveTarget(clients, target) {
	const value = String(target ?? ALL)
	if (value === ALL || value === '') return clients.map((client) => ({ client, projectorId: null }))
	const [name, projectorId] = value.split(SEP)
	return clients.filter((client) => client.instanceName === name).map((client) => ({ client, projectorId: projectorId ?? null }))
}

/** Live values of one output: the main window, or the page a projector shows */
export function outputState(output) {
	const status = output.client.status
	if (!status) return null
	const pages = status.pages ?? []
	if (!output.projectorId) {
		const page = pages.find((p) => p.id === status.pageId)
		return { playing: !!status.playing, speed: status.speed, direction: status.direction !== false, pageId: status.pageId, pageName: page?.name ?? '' }
	}
	const projector = (status.projectors ?? []).find((p) => p.id === output.projectorId)
	const page = pages.find((p) => p.id === projector?.pageId)
	if (!projector || !page) return null
	return { playing: !!page.playing, speed: page.speed, direction: page.direction !== false, pageId: page.id, pageName: page.name }
}

/** Page of an instance by name, or by position written as "#2" */
export function findPage(client, nameOrIndex) {
	const pages = client.status?.pages ?? []
	const text = String(nameOrIndex ?? '').trim()
	const index = /^#(\d+)$/.exec(text)
	if (index) return pages[Number(index[1]) - 1] ?? null
	return pages.find((p) => p.name === text) ?? pages.find((p) => p.name.toLowerCase() === text.toLowerCase()) ?? null
}

export function findBookmark(client, name) {
	const text = String(name ?? '').trim().toLowerCase()
	return (client.status?.bookmarks ?? []).find((b) => b.name.toLowerCase() === text) ?? null
}
