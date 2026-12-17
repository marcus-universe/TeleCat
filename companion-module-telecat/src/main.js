import { InstanceBase, InstanceStatus, Regex, runEntrypoint } from '@companion-module/base'
import { randomUUID } from 'node:crypto'
import { UpdateActions } from './actions.js'
import { TelecatConnection } from './connection.js'
import { UpdateFeedbacks } from './feedbacks.js'
import { UpdatePresets } from './presets.js'
import { UpgradeScripts } from './upgrades.js'
import { UpdateVariables } from './variables.js'

const DEFAULT_PORT = 4000

class TelecatInstance extends InstanceBase {
	async init(config) {
		this.config = config
		this.connection = null
		this.variableSignature = ''
		this.choiceSignature = ''
		// One id per Companion connection, so reconnects replace the old session on the server
		this.remoteId = `companion-${randomUUID()}`
		this.refreshDefinitions(true)
		UpdatePresets(this)
		this.connect()
	}

	async destroy() {
		this.connection?.stop()
		this.connection = null
	}

	async configUpdated(config) {
		this.config = config
		this.connect()
	}

	/** Host and port from the discovered device ("ip:port"), else the manual fields */
	endpoint() {
		const found = String(this.config.bonjourHost ?? '')
		if (found) {
			const cut = found.lastIndexOf(':')
			if (cut > 0) return { host: found.slice(0, cut), port: Number(found.slice(cut + 1)) || DEFAULT_PORT }
			return { host: found, port: DEFAULT_PORT }
		}
		const host = String(this.config.host ?? '').trim()
		return host ? { host, port: Number(this.config.port) || DEFAULT_PORT } : null
	}

	connect() {
		this.connection?.stop()
		this.connection = null
		const endpoint = this.endpoint()
		if (!endpoint) {
			this.updateStatus(InstanceStatus.BadConfig, 'Choose a TeleCat instance or enter its address')
			this.refreshDefinitions(true)
			return
		}
		this.connection = new TelecatConnection(
			{ ...endpoint, password: this.config.password, instanceId: this.remoteId, name: `Companion (${this.label})` },
			{
				onStatus: (state, message) => {
					if (state === 'ok') this.updateStatus(InstanceStatus.Ok)
					else if (state === 'connecting') this.updateStatus(InstanceStatus.Connecting)
					else if (state === 'auth') this.updateStatus(InstanceStatus.BadConfig, message)
					else this.updateStatus(InstanceStatus.ConnectionFailure, message)
				},
				onClients: () => this.refreshDefinitions(false),
				log: (level, message) => this.log(level, message),
			},
		)
		this.connection.start()
	}

	/**
	 * Status updates arrive often (speed, play state): feedbacks and variable
	 * values follow each one, dropdown choices are only rebuilt when the names
	 * of instances, pages, bookmarks or projectors changed.
	 */
	refreshDefinitions(force) {
		const clients = this.connection?.clients ?? []
		const signature = JSON.stringify(
			clients.map((c) => [c.instanceName, (c.status?.pages ?? []).map((p) => p.name), (c.status?.bookmarks ?? []).map((b) => b.name), (c.status?.projectors ?? []).map((p) => [p.id, p.name])]),
		)
		if (force || signature !== this.choiceSignature) {
			this.choiceSignature = signature
			UpdateActions(this)
			UpdateFeedbacks(this)
		}
		UpdateVariables(this)
		this.checkFeedbacks()
	}

	getConfigFields() {
		return [
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'TeleCat',
				value:
					'In TeleCat open Settings → Controls → Companion and switch on access. TeleCat instances on this network are then listed below. If discovery is not available (e.g. Docker without host network), choose "Manual" and enter the address shown there.',
			},
			{ type: 'bonjour-device', id: 'bonjourHost', label: 'TeleCat instance', width: 12 },
			{
				type: 'textinput',
				id: 'host',
				label: 'Address (IP or host name)',
				width: 8,
				regex: Regex.HOSTNAME,
				isVisible: (options) => !options.bonjourHost,
			},
			{
				type: 'number',
				id: 'port',
				label: 'Port',
				width: 4,
				default: DEFAULT_PORT,
				min: 1,
				max: 65535,
				isVisible: (options) => !options.bonjourHost,
			},
			{
				type: 'textinput',
				id: 'password',
				label: 'Password (only if one is set in TeleCat)',
				width: 12,
			},
		]
	}
}

runEntrypoint(TelecatInstance, UpgradeScripts)
