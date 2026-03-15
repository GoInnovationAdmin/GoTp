export class TeleprompterSession {
	constructor(state, env) {
		this.state = state
		this.env = env
		this.sessions = new Map() // ws -> { type: 'admin' | 'tp' }
		this.currentState = {
			action: 'stop',       // 'play', 'pause', 'stop'
			text: '',
			fontSize: 72,
			scrollSpeed: 50,
			scrollPosition: 0,
			countdown: 0,
			margins: 10,
		}
	}

	async fetch(request) {
		const url = new URL(request.url)
		const upgradeHeader = request.headers.get('Upgrade')

		if (!upgradeHeader || upgradeHeader !== 'websocket') {
			return new Response('Expected WebSocket', { status: 426 })
		}

		const clientType = url.searchParams.get('type') || 'tp'
		const pair = new WebSocketPair()
		const [client, server] = Object.values(pair)

		this.state.acceptWebSocket(server, [clientType])

		// Send current state to new connection
		server.send(JSON.stringify({
			type: 'state',
			data: this.currentState,
		}))

		// Send connection status (including this new socket) to all
		const allSockets = this.state.getWebSockets()
		const adminCount = this.state.getWebSockets('admin').length
		const tpCount = this.state.getWebSockets('tp').length
		const statusMsg = JSON.stringify({
			type: 'connectionStatus',
			data: { admins: adminCount, teleprompters: tpCount },
		})
		for (const s of allSockets) {
			try { s.send(statusMsg) } catch (e) {}
		}

		return new Response(null, {
			status: 101,
			webSocket: client,
		})
	}

	async webSocketMessage(ws, message) {
		try {
			const msg = JSON.parse(message)
			const tags = this.state.getTags(ws)
			const isAdmin = tags.includes('admin')

			switch (msg.type) {
				case 'setText':
					if (isAdmin) {
						this.currentState.text = msg.data.text || ''
						this.broadcast({ type: 'setText', data: { text: this.currentState.text } })
					}
					break

				case 'setFontSize':
					if (isAdmin) {
						this.currentState.fontSize = msg.data.fontSize
						this.broadcast({ type: 'setFontSize', data: { fontSize: this.currentState.fontSize } })
					}
					break

				case 'setScrollSpeed':
					if (isAdmin) {
						this.currentState.scrollSpeed = msg.data.scrollSpeed
						this.broadcast({ type: 'setScrollSpeed', data: { scrollSpeed: this.currentState.scrollSpeed } })
					}
					break

				case 'setMargins':
					if (isAdmin) {
						this.currentState.margins = msg.data.margins
						this.broadcast({ type: 'setMargins', data: { margins: this.currentState.margins } })
					}
					break

				case 'play':
					if (isAdmin) {
						if (this.currentState.action === 'stop') {
							// Start with countdown
							this.currentState.countdown = msg.data?.countdown || 3
							this.currentState.action = 'countdown'
							this.broadcast({ type: 'countdown', data: { seconds: this.currentState.countdown } })

							// Countdown timer handled client-side, admin sends 'playNow' after countdown
						} else if (this.currentState.action === 'pause') {
							this.currentState.action = 'play'
							this.broadcast({ type: 'play', data: {} })
						}
					}
					break

				case 'playNow':
					if (isAdmin) {
						this.currentState.action = 'play'
						this.broadcast({ type: 'play', data: {} })
					}
					break

				case 'pause':
					if (isAdmin) {
						this.currentState.action = 'pause'
						this.broadcast({ type: 'pause', data: {} })
					}
					break

				case 'stop':
					if (isAdmin) {
						this.currentState.action = 'stop'
						this.currentState.scrollPosition = 0
						this.broadcast({ type: 'stop', data: {} })
					}
					break

				case 'seek':
					if (isAdmin) {
						this.broadcastToType('tp', { type: 'seek', data: { progress: msg.data.progress } })
					}
					break

				case 'viewportSize':
					if (!isAdmin) {
						this.currentState.tpViewport = msg.data
						this.broadcastToType('admin', { type: 'viewportSize', data: msg.data })
					}
					break

				case 'scrollPosition':
					// Sync scroll position from tp back to admin for progress tracking
					this.currentState.scrollPosition = msg.data.position
					this.broadcastToType('admin', {
						type: 'scrollPosition',
						data: { position: msg.data.position, progress: msg.data.progress, textFraction: msg.data.textFraction },
					})
					break

				case 'ping':
					ws.send(JSON.stringify({ type: 'pong' }))
					this.broadcastConnectionStatus()
					break
			}
		} catch (err) {
			console.error('WebSocket message error:', err)
		}
	}

	async webSocketClose(ws, code, reason) {
		ws.close(code, reason)
		this.broadcastConnectionStatus()
	}

	async webSocketError(ws, error) {
		console.error('WebSocket error:', error)
		ws.close(1011, 'Internal error')
		this.broadcastConnectionStatus()
	}

	broadcast(message) {
		const json = JSON.stringify(message)
		const sockets = this.state.getWebSockets()
		for (const ws of sockets) {
			try {
				ws.send(json)
			} catch (err) {
				// Socket probably closed
			}
		}
	}

	broadcastToType(type, message) {
		const json = JSON.stringify(message)
		const sockets = this.state.getWebSockets(type)
		for (const ws of sockets) {
			try {
				ws.send(json)
			} catch (err) {
				// Socket probably closed
			}
		}
	}

	broadcastConnectionStatus() {
		const allSockets = this.state.getWebSockets()
		const adminCount = this.state.getWebSockets('admin').length
		const tpCount = this.state.getWebSockets('tp').length

		const status = {
			type: 'connectionStatus',
			data: { admins: adminCount, teleprompters: tpCount },
		}

		const json = JSON.stringify(status)
		for (const ws of allSockets) {
			try {
				ws.send(json)
			} catch (err) {
				// Socket probably closed
			}
		}
	}
}
