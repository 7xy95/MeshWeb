const dgram = require("node:dgram")
const stun = require("@msimerson/stun")
const selfsigned = require("selfsigned")
const dns = require("node:dns/promises")
let socket = null
let stop = null

async function discover() {
	let {address} = await dns.lookup("stun.l.google.com", {
		family: 4
	})
	let response = await stun.request(`${address}:19302`, {
		socket,
		timeout: 500,
		retries: 3
	})
	return response.getXorAddress()
}

async function start(requestHandler) {
	socket = dgram.createSocket("udp4")
	socket.on("error", error => {
		console.log(error)
	})
	const quico = await import("quico")
	await new Promise((resolve, reject) => {
		socket.once("error", reject)
		socket.bind(0, "0.0.0.0", () => {
			socket.off("error", reject)
			resolve()
		})
	})
	let endpoint = await discover()
	let credentials = await selfsigned.generate([
		{ name: "commonName", value: "meshweb" }
	])

	let server = quico.createServer({
		key: credentials.private,
		cert: credentials.cert,
		socket,
		http1: false,
		http2: false,
		validateAddress: true
	}, requestHandler)

	socket.on("message", (data, sender) => {
		if (data.length >= 20 &&
			(data[0] & 0xc0) === 0 &&
			data.readUInt32BE(4) === 0x2112a442) return

		server.handlePacket(data, sender)
	})
	await new Promise(resolve => {
		server.listen(socket.address().port, "0.0.0.0", resolve)
	})
	let timer = setInterval(() => {
		discover().catch(console.error)
	}, 15000)

	stop = async () => {
		clearInterval(timer)
		await new Promise(resolve => {
			server.close(resolve)
			server.closeAllConnections()
		})
		socket.close()
		socket = null
	}

	return `quic://${endpoint.address}:${endpoint.port}/`
}

async function request(url, method="GET", body=null, timeout=3) {
	const quico = await import("quico")
	let target = new URL(url)

	return new Promise((resolve, reject) => {
		let req = quico.request({
			hostname: target.hostname,
			port: Number(target.port),
			path: target.pathname + target.search,
			method,
			http1: false,
			http2: false,
			rejectUnauthorized: false,
			headers: {
				"content-type": "application/json"
			}
		}, res => {
			let data = []
			res.on("data", chunk => {
				data.push(Buffer.from(chunk))
			})
			res.on("error", reject)
			res.on("end", () => {
				clearTimeout(timer)
				resolve({
					status: res.statusCode,
					ok: res.statusCode >= 200 && res.statusCode < 300,
					json: async () => JSON.parse(
						Buffer.concat(data).toString()
					)
				})
			})
		})
		let timer = setTimeout(() => {
			reject(new Error(`QUIC timeout, ${method}, ${url}`))
			req.destroy()
		}, timeout * 1000)

		req.on("error", error => {
			clearTimeout(timer)
			reject(error)
		})

		req.on("close", () => clearTimeout(timer))
		req.end(body === null ? undefined : JSON.stringify(body))
	})
}

module.exports = {
	start,
	request,
	stop: async () => {
		if (stop) {
			await stop()
			stop = null
		}
		else if (socket) {
			try {socket.close()}
			catch {}
			socket = null
		}
	}
}