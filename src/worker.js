export { TeleprompterSession } from './durable-object.js'

export default {
	async fetch(request, env) {
		const url = new URL(request.url)
		const path = url.pathname
		const hostname = url.hostname
		const ALLOWED_DOMAIN = 'gotp.goinnovation.ai'

		// Block requests not from the allowed domain
		if (hostname !== ALLOWED_DOMAIN && hostname !== 'localhost' && hostname !== '127.0.0.1') {
			return new Response('Forbidden', { status: 403 })
		}

		// CORS headers — restrict to allowed domain only
		const corsHeaders = {
			'Access-Control-Allow-Origin': `https://${ALLOWED_DOMAIN}`,
			'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type',
		}

		if (request.method === 'OPTIONS') {
			return new Response(null, { headers: corsHeaders })
		}

		try {
			// Static pages from R2
			if (path === '/login') {
				return serveFromR2(env, 'login.html', 'text/html')
			}
			if (path === '/' || path === '/admin') {
				// Check auth — redirect to login if no valid session
				const user = await getAuthUser(request, env)
				if (!user) {
					return Response.redirect(new URL('/login', url.origin).toString(), 302)
				}
				return serveFromR2(env, 'admin.html', 'text/html')
			}
			if (path === '/tp') {
				return serveFromR2(env, 'tp.html', 'text/html')
			}
			if (path.startsWith('/assets/')) {
				const key = path.slice(1)
				const ext = key.split('.').pop()
				const mimeTypes = {
					'js': 'application/javascript',
					'css': 'text/css',
					'png': 'image/png',
					'svg': 'image/svg+xml',
					'ico': 'image/x-icon',
					'woff2': 'font/woff2',
				}
				return serveFromR2(env, key, mimeTypes[ext] || 'application/octet-stream')
			}

			// WebSocket upgrade for session sync
			if (path.startsWith('/ws/')) {
				const sessionCode = (path.split('/')[2] || '').toUpperCase()
				if (!sessionCode) {
					return jsonResponse({ error: 'Session code required' }, 400, corsHeaders)
				}
				const id = env.TELEPROMPTER_SESSION.idFromName(sessionCode)
				const stub = env.TELEPROMPTER_SESSION.get(id)
				return stub.fetch(request)
			}

			// Auth API Routes (public)
			if (path.startsWith('/api/auth/')) {
				return handleAuthAPI(request, env, path, corsHeaders)
			}

			// Protected API Routes
			if (path.startsWith('/api/')) {
				const user = await getAuthUser(request, env)
				if (!user) {
					return jsonResponse({ error: 'Não autenticado' }, 401, corsHeaders)
				}
				return handleAPI(request, env, path, corsHeaders, user)
			}

			return jsonResponse({ error: 'Not found' }, 404, corsHeaders)
		} catch (err) {
			console.error('Worker error:', err)
			return jsonResponse({ error: err.message }, 500, corsHeaders)
		}
	},
}

// ─── Auth Helpers ───

async function hashPassword(password) {
	const encoder = new TextEncoder()
	const data = encoder.encode(password)
	const hashBuffer = await crypto.subtle.digest('SHA-256', data)
	return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('')
}

function generateCode4Digits() {
	return String(Math.floor(1000 + Math.random() * 9000))
}

function generateToken() {
	const bytes = new Uint8Array(32)
	crypto.getRandomValues(bytes)
	return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('')
}

function getSessionToken(request) {
	const cookieHeader = request.headers.get('Cookie') || ''
	const match = cookieHeader.match(/gotp_session=([a-f0-9]+)/)
	return match ? match[1] : null
}

async function getAuthUser(request, env) {
	const token = getSessionToken(request)
	if (!token) return null

	const session = await env.DB.prepare(
		'SELECT * FROM auth_sessions WHERE id = ? AND expires_at > datetime(\'now\')'
	).bind(token).first()
	if (!session) return null

	const user = await env.DB.prepare(
		'SELECT id, name, email, verified FROM users WHERE id = ?'
	).bind(session.user_id).first()
	return user
}

function setSessionCookie(token, maxAgeSec = 60 * 60 * 24 * 7) {
	return `gotp_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSec}`
}

async function sendVerificationEmail(env, email, name, code) {
	const html = `
		<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 40px 20px;">
			<div style="text-align: center; margin-bottom: 32px;">
				<h1 style="color: #00aaff; font-size: 28px; letter-spacing: 4px; margin: 0;">GoTP</h1>
				<p style="color: #888; font-size: 14px; margin-top: 4px;">Teleprompter Service</p>
			</div>
			<div style="background: #12121a; border: 1px solid #2a2a3a; border-radius: 12px; padding: 32px; text-align: center;">
				<p style="color: #e8e8f0; font-size: 16px; margin: 0 0 8px;">Olá, <strong>${name}</strong>!</p>
				<p style="color: #888899; font-size: 14px; margin: 0 0 24px;">Seu código de verificação é:</p>
				<div style="background: #0a0a0f; border: 2px solid #00aaff; border-radius: 8px; padding: 16px; display: inline-block;">
					<span style="font-size: 36px; font-weight: 700; letter-spacing: 12px; color: #00aaff; font-family: 'Courier New', monospace;">${code}</span>
				</div>
				<p style="color: #888899; font-size: 13px; margin-top: 24px;">Este código expira em <strong style="color: #ffaa33;">10 minutos</strong>.</p>
			</div>
			<p style="color: #555; font-size: 12px; text-align: center; margin-top: 24px;">Se você não solicitou este código, ignore este email.</p>
		</div>
	`

	const response = await fetch('https://ey8liy6n59.execute-api.us-east-1.amazonaws.com/v1/emails', {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${env.GOMAIL_API_KEY}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			from: 'GoTP <noreply@goinnovation.ai>',
			to: [email],
			subject: `${code} — Código de verificação GoTP`,
			html,
			tags: [{ name: 'category', value: 'transactional' }],
		}),
	})

	if (!response.ok) {
		const err = await response.text()
		console.error('GoMail error:', err)
		throw new Error('Falha ao enviar email de verificação')
	}

	return response.json()
}

// ─── Auth API Routes ───

async function handleAuthAPI(request, env, path, corsHeaders) {
	const method = request.method

	// POST /api/auth/register
	if (path === '/api/auth/register' && method === 'POST') {
		const body = await request.json()
		const { name, email, password } = body

		if (!name || !email || !password) {
			return jsonResponse({ error: 'Nome, email e senha são obrigatórios' }, 400, corsHeaders)
		}

		if (password.length < 6) {
			return jsonResponse({ error: 'Senha deve ter pelo menos 6 caracteres' }, 400, corsHeaders)
		}

		const emailLower = email.toLowerCase().trim()

		// Check if user already exists
		const existing = await env.DB.prepare('SELECT id, verified FROM users WHERE email = ?').bind(emailLower).first()

		if (existing && existing.verified) {
			return jsonResponse({ error: 'Este email já está cadastrado' }, 409, corsHeaders)
		}

		const passwordHash = await hashPassword(password)
		let userID

		if (existing && !existing.verified) {
			// Update existing unverified user
			userID = existing.id
			await env.DB.prepare(
				'UPDATE users SET name = ?, password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?'
			).bind(name.trim(), passwordHash, userID).run()
		} else {
			// Create new user
			userID = crypto.randomUUID().slice(0, 16).replace(/-/g, '')
			await env.DB.prepare(
				'INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)'
			).bind(userID, name.trim(), emailLower, passwordHash).run()
		}

		// Invalidate old codes
		await env.DB.prepare(
			'UPDATE verification_codes SET used = 1 WHERE user_id = ? AND used = 0'
		).bind(userID).run()

		// Generate and send verification code
		const code = generateCode4Digits()
		const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)

		await env.DB.prepare(
			'INSERT INTO verification_codes (id, user_id, code, expires_at) VALUES (?, ?, ?, ?)'
		).bind(crypto.randomUUID().slice(0, 16).replace(/-/g, ''), userID, code, expiresAt).run()

		await sendVerificationEmail(env, emailLower, name.trim(), code)

		return jsonResponse({ message: 'Código de verificação enviado para seu email', userID }, 201, corsHeaders)
	}

	// POST /api/auth/verify
	if (path === '/api/auth/verify' && method === 'POST') {
		const body = await request.json()
		const { userID, code } = body

		if (!userID || !code) {
			return jsonResponse({ error: 'ID do usuário e código são obrigatórios' }, 400, corsHeaders)
		}

		const verification = await env.DB.prepare(
			'SELECT * FROM verification_codes WHERE user_id = ? AND code = ? AND used = 0 AND expires_at > datetime(\'now\')'
		).bind(userID, code).first()

		if (!verification) {
			return jsonResponse({ error: 'Código inválido ou expirado' }, 400, corsHeaders)
		}

		// Mark code as used and user as verified
		await env.DB.prepare('UPDATE verification_codes SET used = 1 WHERE id = ?').bind(verification.id).run()
		await env.DB.prepare('UPDATE users SET verified = 1, updated_at = datetime(\'now\') WHERE id = ?').bind(userID).run()

		// Create auth session
		const token = generateToken()
		const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)
		await env.DB.prepare(
			'INSERT INTO auth_sessions (id, user_id, expires_at) VALUES (?, ?, ?)'
		).bind(token, userID, expiresAt).run()

		const user = await env.DB.prepare('SELECT id, name, email FROM users WHERE id = ?').bind(userID).first()

		const headers = new Headers({
			'Content-Type': 'application/json',
			'Set-Cookie': setSessionCookie(token),
			...corsHeaders,
		})

		return new Response(JSON.stringify({ message: 'Conta verificada com sucesso', user }), {
			status: 200,
			headers,
		})
	}

	// POST /api/auth/resend-code
	if (path === '/api/auth/resend-code' && method === 'POST') {
		const body = await request.json()
		const { userID } = body

		if (!userID) {
			return jsonResponse({ error: 'ID do usuário é obrigatório' }, 400, corsHeaders)
		}

		const user = await env.DB.prepare('SELECT id, name, email FROM users WHERE id = ?').bind(userID).first()
		if (!user) {
			return jsonResponse({ error: 'Usuário não encontrado' }, 404, corsHeaders)
		}

		// Invalidate old codes
		await env.DB.prepare(
			'UPDATE verification_codes SET used = 1 WHERE user_id = ? AND used = 0'
		).bind(userID).run()

		// Generate new code
		const code = generateCode4Digits()
		const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)

		await env.DB.prepare(
			'INSERT INTO verification_codes (id, user_id, code, expires_at) VALUES (?, ?, ?, ?)'
		).bind(crypto.randomUUID().slice(0, 16).replace(/-/g, ''), userID, code, expiresAt).run()

		await sendVerificationEmail(env, user.email, user.name, code)

		return jsonResponse({ message: 'Novo código enviado' }, 200, corsHeaders)
	}

	// POST /api/auth/login
	if (path === '/api/auth/login' && method === 'POST') {
		const body = await request.json()
		const { email, password } = body

		if (!email || !password) {
			return jsonResponse({ error: 'Email e senha são obrigatórios' }, 400, corsHeaders)
		}

		const emailLower = email.toLowerCase().trim()
		const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(emailLower).first()

		if (!user) {
			return jsonResponse({ error: 'Email ou senha incorretos' }, 401, corsHeaders)
		}

		const passwordHash = await hashPassword(password)
		if (user.password_hash !== passwordHash) {
			return jsonResponse({ error: 'Email ou senha incorretos' }, 401, corsHeaders)
		}

		if (!user.verified) {
			// Send new verification code
			await env.DB.prepare(
				'UPDATE verification_codes SET used = 1 WHERE user_id = ? AND used = 0'
			).bind(user.id).run()

			const code = generateCode4Digits()
			const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)

			await env.DB.prepare(
				'INSERT INTO verification_codes (id, user_id, code, expires_at) VALUES (?, ?, ?, ?)'
			).bind(crypto.randomUUID().slice(0, 16).replace(/-/g, ''), user.id, code, expiresAt).run()

			await sendVerificationEmail(env, user.email, user.name, code)

			return jsonResponse({
				error: 'Conta não verificada. Novo código enviado.',
				needsVerification: true,
				userID: user.id,
			}, 403, corsHeaders)
		}

		// Create auth session
		const token = generateToken()
		const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().replace('T', ' ').slice(0, 19)
		await env.DB.prepare(
			'INSERT INTO auth_sessions (id, user_id, expires_at) VALUES (?, ?, ?)'
		).bind(token, user.id, expiresAt).run()

		const headers = new Headers({
			'Content-Type': 'application/json',
			'Set-Cookie': setSessionCookie(token),
			...corsHeaders,
		})

		return new Response(JSON.stringify({
			message: 'Login realizado com sucesso',
			user: { id: user.id, name: user.name, email: user.email },
		}), {
			status: 200,
			headers,
		})
	}

	// GET /api/auth/me
	if (path === '/api/auth/me' && method === 'GET') {
		const user = await getAuthUser(request, env)
		if (!user) {
			return jsonResponse({ error: 'Não autenticado' }, 401, corsHeaders)
		}
		return jsonResponse({ user }, 200, corsHeaders)
	}

	// POST /api/auth/logout
	if (path === '/api/auth/logout' && method === 'POST') {
		const token = getSessionToken(request)
		if (token) {
			await env.DB.prepare('DELETE FROM auth_sessions WHERE id = ?').bind(token).run()
		}

		const headers = new Headers({
			'Content-Type': 'application/json',
			'Set-Cookie': 'gotp_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0',
			...corsHeaders,
		})

		return new Response(JSON.stringify({ message: 'Logout realizado' }), {
			status: 200,
			headers,
		})
	}

	return jsonResponse({ error: 'Auth route not found' }, 404, corsHeaders)
}

// ─── Protected API Routes ───

async function handleAPI(request, env, path, corsHeaders, user) {
	const method = request.method

	// Sessions
	if (path === '/api/sessions' && method === 'POST') {
		const body = await request.json()
		const code = generateSessionCode()
		await env.DB.prepare(
			'INSERT INTO sessions (id, script_id) VALUES (?, ?)'
		).bind(code, body.scriptID || null).run()
		return jsonResponse({ code }, 201, corsHeaders)
	}

	if (path.match(/^\/api\/sessions\/[a-z0-9]+$/) && method === 'GET') {
		const code = path.split('/').pop()
		const session = await env.DB.prepare(
			'SELECT * FROM sessions WHERE id = ? AND expires_at > datetime(\'now\')'
		).bind(code).first()
		if (!session) {
			return jsonResponse({ error: 'Session not found or expired' }, 404, corsHeaders)
		}
		return jsonResponse(session, 200, corsHeaders)
	}

	// Scripts CRUD — filtered by user_id
	if (path === '/api/scripts' && method === 'GET') {
		const { results } = await env.DB.prepare(
			'SELECT id, title, font_size, scroll_speed, created_at, updated_at FROM scripts WHERE user_id = ? ORDER BY updated_at DESC'
		).bind(user.id).all()
		return jsonResponse(results, 200, corsHeaders)
	}

	if (path === '/api/scripts' && method === 'POST') {
		const body = await request.json()
		if (!body.title || !body.content) {
			return jsonResponse({ error: 'Title and content are required' }, 400, corsHeaders)
		}
		const id = crypto.randomUUID().slice(0, 16).replace(/-/g, '')
		await env.DB.prepare(
			'INSERT INTO scripts (id, title, content, font_size, scroll_speed, user_id) VALUES (?, ?, ?, ?, ?, ?)'
		).bind(id, body.title, body.content, body.fontSize || 72, body.scrollSpeed || 50, user.id).run()
		return jsonResponse({ id }, 201, corsHeaders)
	}

	if (path.match(/^\/api\/scripts\/[a-z0-9]+$/) && method === 'GET') {
		const id = path.split('/').pop()
		const script = await env.DB.prepare('SELECT * FROM scripts WHERE id = ? AND user_id = ?').bind(id, user.id).first()
		if (!script) {
			return jsonResponse({ error: 'Script not found' }, 404, corsHeaders)
		}
		return jsonResponse(script, 200, corsHeaders)
	}

	if (path.match(/^\/api\/scripts\/[a-z0-9]+$/) && method === 'PUT') {
		const id = path.split('/').pop()
		const body = await request.json()
		await env.DB.prepare(
			'UPDATE scripts SET title = ?, content = ?, font_size = ?, scroll_speed = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?'
		).bind(body.title, body.content, body.fontSize || 72, body.scrollSpeed || 50, id, user.id).run()
		return jsonResponse({ id }, 200, corsHeaders)
	}

	if (path.match(/^\/api\/scripts\/[a-z0-9]+$/) && method === 'DELETE') {
		const id = path.split('/').pop()
		await env.DB.prepare('DELETE FROM scripts WHERE id = ? AND user_id = ?').bind(id, user.id).run()
		return jsonResponse({ ok: true }, 200, corsHeaders)
	}

	return jsonResponse({ error: 'API route not found' }, 404, corsHeaders)
}

async function serveFromR2(env, key, contentType) {
	const object = await env.R2.get(key)
	if (!object) {
		return new Response('Not found', { status: 404 })
	}
	return new Response(object.body, {
		headers: {
			'Content-Type': contentType,
			'Cache-Control': 'public, max-age=3600',
		},
	})
}

function jsonResponse(data, status = 200, corsHeaders = {}) {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			'Content-Type': 'application/json',
			...corsHeaders,
		},
	})
}

function generateSessionCode() {
	const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
	let code = ''
	for (let i = 0; i < 6; i++) {
		code += chars[Math.floor(Math.random() * chars.length)]
	}
	return code
}
