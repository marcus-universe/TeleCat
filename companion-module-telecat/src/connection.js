/**
 * Connection to a TeleCat sync server (desktop app with sharing enabled, or the
 * Docker server): logs in if a password is set, joins the session channel
 * (`/ws`) as a remote and keeps the list of TeleCat instances with their live
 * status. Reconnects on its own.
 */
const RECONNECT_MS = 3000
/** Every login costs the server a password hash: do not repeat a rejected one every few seconds */
const AUTH_RETRY_MS = 30000

export class TelecatConnection {
	/**
	 * @param {{ host: string, port: number, password?: string, instanceId: string, name: string }} options
	 * @param {{ onStatus: (state: 'connecting'|'ok'|'auth'|'error', message?: string) => void, onClients: (clients: object[]) => void, log?: (level: string, message: string) => void }} handlers
	 */
	constructor(options, handlers) {
		this.options = options
		this.handlers = handlers
		this.ws = null
		this.timer = null
		this.closed = false
		this.clients = []
		/** Login token, reused for reconnects; null = log in first */
		this.token = null
		this.joined = false
	}

	get httpBase() {
		const host = this.options.host.includes(':') && !this.options.host.startsWith('[') ? `[${this.options.host}]` : this.options.host
		return `http://${host}:${this.options.port}`
	}

	start() {
		this.closed = false
		this.connect()
	}

	stop() {
		this.closed = true
		clearTimeout(this.timer)
		if (this.ws) {
			this.ws.onclose = null
			try {
				this.ws.close()
			} catch {
				// already closed
			}
		}
		this.ws = null
	}

	retry(delay = RECONNECT_MS) {
		clearTimeout(this.timer)
		if (!this.closed) this.timer = setTimeout(() => this.connect(), delay)
	}

	/** Logs in; false if that failed or the connection was stopped meanwhile */
	async login() {
		try {
			const res = await fetch(`${this.httpBase}/api/auth`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ password: this.options.password ?? '' }),
				signal: AbortSignal.timeout(5000),
			})
			if (this.closed) return false
			if (res.status === 401) {
				this.handlers.onStatus('auth', 'Wrong password')
				this.retry(AUTH_RETRY_MS)
				return false
			}
			if (!res.ok) throw new Error(`HTTP ${res.status}`)
			this.token = (await res.json()).token ?? ''
			return !this.closed
		} catch (error) {
			if (this.closed) return false
			this.handlers.onStatus('error', `TeleCat not reachable at ${this.httpBase} (${error.message})`)
			this.retry()
			return false
		}
	}

	async connect() {
		if (this.closed) return
		this.handlers.onStatus('connecting')
		if (this.token === null && !(await this.login())) return

		const url = `${this.httpBase.replace(/^http/, 'ws')}/ws${this.token ? `?token=${encodeURIComponent(this.token)}` : ''}`
		const ws = new WebSocket(url)
		this.ws = ws
		ws.onopen = () => {
			ws.send(
				JSON.stringify({
					type: 'session:join',
					instanceId: this.options.instanceId,
					instanceName: this.options.name,
					role: 'control',
					client: 'companion',
				}),
			)
		}
		ws.onmessage = (event) => {
			let data
			try {
				data = JSON.parse(typeof event.data === 'string' ? event.data : '')
			} catch {
				return
			}
			if (data.type === 'session:joined') {
				this.joined = true
				this.handlers.onStatus('ok')
			}
			if ((data.type === 'session:joined' || data.type === 'clients:list') && Array.isArray(data.clients)) {
				this.clients = data.clients.filter((c) => c.role !== 'control')
				this.handlers.onClients(this.clients)
			}
			if (data.type === 'session:kicked') this.handlers.log?.('warn', 'Disconnected by the TeleCat server')
		}
		ws.onclose = () => {
			if (this.ws !== ws) return
			this.ws = null
			// Closed before joining: the token may be outdated (password changed), so log in again
			if (!this.joined) this.token = null
			this.joined = false
			this.clients = []
			this.handlers.onClients(this.clients)
			if (!this.closed) {
				this.handlers.onStatus('error', 'Connection lost')
				this.retry()
			}
		}
		ws.onerror = () => {
			// onclose follows and schedules the reconnect
		}
	}

	/** @param {object} message */
	send(message) {
		if (this.ws?.readyState !== WebSocket.OPEN) return false
		this.ws.send(JSON.stringify(message))
		return true
	}
}
