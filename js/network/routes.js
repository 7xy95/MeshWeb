const {get} = require("./requests.js")

let requests = new Map()
function readBody(req, maxSize) {
	return new Promise((resolve, reject) => {
		let body = ""
		let size = 0
		let done = false
		req.on("data", chunk => {
			if (done) {return}
			body += chunk.toString()
			size += chunk.length
			if (size > maxSize) {
				done = true
				reject(new Error("Body too large"))
				return
			}
		})
		req.on("end", () => {
			if (!done) {
				resolve(body)
			}
		})
		req.on("error", reject)
	})
}
function sendJSON(res, statusCode, data) {
	res.writeHead(statusCode, {
		"Content-Type": "application/json"
	})
	res.end(JSON.stringify(data))
}
function rateLimit(req) {
	let ip = req.httpVersion === "3.0"
		? req.socket?.remoteAddress || req.connection?.remoteAddress
		: req.headers["cf-connecting-ip"] || req.socket?.remoteAddress

	ip ||= "unknown"
	let now = Date.now()
	let entry = requests.get(ip)
	if (!entry || now - entry.start > 1000) {
		entry = {start: now, count: 0}
		requests.set(ip, entry)
	}
	return ++entry.count > 30
}

async function requestHandler(req, res) {
	const { broadcastDomain, broadcastNode, updateLastContact } = require("../networking.js")
	try {
		let version = 1
		if (req.url.startsWith("/v2/")) {
			version = 2
			req.url = req.url.slice(3)
		}
		if (rateLimit(req)) {
			sendJSON(res, 429, {
				ok: false,
				error: "Too Many Requests"
			})
			return
		}
		if (req.httpVersion === "3.0") {
			updateLastContact()
		}

		function manageChars(req) {
			let u = new URL(req.url, "http://localhost")
			let chars = JSON.parse(u.searchParams.get("chars"))
			if (!Array.isArray(chars) || chars.length > 64 ||
				chars.some(char => typeof char !== "string" || char.length > 256)) {
				sendJSON(res, 400, {
					ok: false,
					error: "Invalid prefixes"
				})
				return null
			}

			let matches = []
			for (let char of chars) {
				matches.push(...domains.filter((d) => d[0].startsWith(char)))
			}
			return matches
		}
		if (req.method === "GET" && req.url === "/routes") {
			sendJSON(res, 200, {
				ok: true,
				routes: JSON.stringify(["/peers", "/online", "/routes",
					"/hash", "/hash?chars", "/v2/hash", "/v2/hash?chars",
					"/domains", "/domains?chars", "/domains?name", "/domains?key",
					"/v2/domains", "/v2/domains?chars", "/v2/domains?name", "/v2/domains?key"])
			})
			return
		}
		if (req.method === "GET" && req.url === "/peers") {
			sendJSON(res, 200, {
				ok: true,
				peers: global.allNodes
			})
			return
		}
		if (req.method === "GET" && req.url === "/online") {
			sendJSON(res, 200, {
				ok: true
			})
			return
		}
		if (req.method === "GET" && req.url === "/hash") {
			global.sortDomains()
			let domains = []
			if (version >= 2) {
				for (let domain of global.domains) {
					domains.push(require("../optimise").optimiseDomain(domain))
				}
			}
			else {
				domains = global.domains
			}
			sendJSON(res, 200, {
				ok: true,
				hash: require("crypto").createHash("sha256").update(JSON.stringify(domains)).digest("hex")
			})
			return
		}
		if (req.method === "GET" && req.url.startsWith("/hash?chars")) {
			global.sortDomains()
			let matches = manageChars(req)
			if (matches === null) return
			let domains = []
			if (version >= 2) {
				for (let domain of matches) {
					domains.push(require("../optimise").optimiseDomain(domain))
				}
			}
			else {
				domains = matches
			}
			sendJSON(res, 200, {
				ok: true,
				hash: require("crypto").createHash("sha256").update(JSON.stringify(domains)).digest("hex")
			})
			return
		}
		if (req.method === "GET" && req.url === "/domains") {
			sendJSON(res, 200, {
				ok: true,
				domains: global.domains
			})
			return
		}
		if (req.method === "GET" && req.url.startsWith("/domains?chars")) {
			let matches = manageChars(req)
			if (matches === null) return
			if (matches.length > 2048) {
				sendJSON(res, 422, {
					ok: false,
					error: "Too Many Matching Domains",
					matches: matches.length,
					limit: 2048
				})
				return
			}
			let domains = []
			if (version >= 2) {
				for (let domain of matches) {
					domains.push(require("../optimise").optimiseDomain(domain))
				}
			}
			else {
				domains = matches
			}
			sendJSON(res, 200, {
				ok: true,
				domains: domains
			})
			return
		}
		if (req.method === "GET" && req.url.startsWith("/domains?name")) {
			let u = new URL(req.url, "http://localhost")
			let name = u.searchParams.get("name")
			let domain = global.domains.find((d) => d[0] === name)
			if (!domain) {
				sendJSON(res, 404, {
					ok: false,
					error: "Domain Not Found"
				})
				return
			}
			if (version >= 2) {
				domain = require("../optimise").optimiseDomain(domain)
			}
			sendJSON(res, 200, {
				ok: true,
				domain: domain
			})
			return
		}
		if (req.method === "GET" && req.url.startsWith("/domains?key")) {
			let u = new URL(req.url, "http://localhost")
			let key = u.searchParams.get("key")
			if (version >= 2) {
				key = require("node:crypto").createPublicKey({
					key: {kty: "OKP", crv: "Ed25519", x: key},
					format: "jwk"
				}).export({format: "pem", type: "spki"})
			}
			let domains = global.domains.filter((d) => d[1] === key)
			let d = []
			if (version >= 2) {
				for (let domain of domains) {
					d.push(require("../optimise").optimiseDomain(domain))
				}
			}
			else {
				d = domains
			}
			sendJSON(res, 200, {
				ok: true,
				domains: d
			})
			return
		}

		async function parsePOST(req, res, maxSize) {
			let body = null
			try {
				body = await readBody(req, maxSize)
			}
			catch (error) {
				sendJSON(res, 413, {
					ok: false,
					error: "Request body too large"
				})
				return "return"
			}
			let data = null
			try {
				data = JSON.parse(body)
				return data
			}
			catch (error) {
				sendJSON(res, 400, {
					ok: false,
					error: "Invalid JSON"
				})
				return "return"
			}
		}
		if (req.method === "POST" && req.url === "/domain") {
			let data = await parsePOST(req, res, 1024)
			if (data === "return") {return}

			sendJSON(res, 200, { ok: true })
			try {
				if (!data.domain[1].startsWith("-----BEGIN PUBLIC KEY-----")) {
					data.domain = require("../optimise").revertDomain(data.domain)
				}
			}
			catch {return}
			let valid = global.newDomain(data.domain)
			if (!valid) {return}

			void broadcastDomain(data.domain, 8)
			return
		}
		if (req.method === "POST" && req.url === "/node") {
			let data = await parsePOST(req, res, 1024)
			if (data === "return") {return}
			try {
				let url = new URL(data.node)
				if (url.protocol !== "https:" && url.protocol !== "quic:") {return}
			}
			catch (error) {return}

			sendJSON(res, 200, {
				ok: true
			})
			if (global.allNodes.includes(data.node) || data.node === global.tunnelUrl) {return}
			let online = await get(data.node, "online")
			if (!online?.ok || global.allNodes.includes(data.node)) {return}

			global.allNodes.push(data.node)
			void broadcastNode(data.node)
			return
		}

		sendJSON(res, 404, {
			ok: false,
			error: "Invalid Endpoint"
		})
	}
	catch (error) {
		sendJSON(res, 500, {
			ok: false,
			error: error
		})
	}
}

module.exports = {requestHandler}