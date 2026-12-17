import { outputState } from './targets.js'

/** Variable-safe id of an instance name */
export function slug(name) {
	return (
		String(name)
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_+|_+$/g, '') || 'instance'
	)
}

function instanceValues(client) {
	const state = outputState({ client, projectorId: null })
	return {
		playing: state ? (state.playing ? 'Playing' : 'Stopped') : '',
		speed: state?.speed ?? '',
		page: state?.pageName ?? '',
		project: client.projectName ?? '',
	}
}

const FIELDS = { playing: 'Playback state', speed: 'Speed', page: 'Current page', project: 'Project' }

/** Definitions change with the set of instance names; values on every status update */
export function UpdateVariables(self) {
	const clients = self.connection?.clients ?? []
	const definitions = [
		{ variableId: 'instances', name: 'Number of TeleCat instances online' },
		{ variableId: 'playing_count', name: 'Number of instances currently playing' },
	]
	const values = {
		instances: clients.length,
		playing_count: clients.filter((c) => c.status?.playing).length,
	}
	const seen = new Set()
	for (const client of clients) {
		const id = slug(client.instanceName)
		if (seen.has(id)) continue
		seen.add(id)
		const current = instanceValues(client)
		for (const [field, label] of Object.entries(FIELDS)) {
			definitions.push({ variableId: `${id}_${field}`, name: `${client.instanceName}: ${label}` })
			values[`${id}_${field}`] = current[field]
		}
	}
	const signature = definitions.map((d) => d.variableId).join(',')
	if (signature !== self.variableSignature) {
		self.variableSignature = signature
		self.setVariableDefinitions(definitions)
	}
	self.setVariableValues(values)
}
