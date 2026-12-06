const {spawn} = require("node:child_process")
const {app} = require("electron")
const path = require("path")
const direct = require("../direct.js")
const {get} = require("./requests.js")
const {requestHandler} = require("./routes.js")
const {getNodes, shareUrl, checkAllNodes} = require("./peers.js")


let tunnelProcess = null
let tunnelUrl = null
let lastContact = 0
let udpWorks = false

function getTunnelPath(name="tunnel") {
	if (process.platform === "win32") {
		if (app.isPackaged) {
			return path.join(process.resourcesPath, "bin", "win-x64", `${name}.exe`)
		}

		return path.join(__dirname, "..", "..", "bin", "win-x64", `${name}.exe`)
	}
	if (process.platform === "darwin" && process.arch === "arm64") {
		if (app.isPackaged) {
			return path.join(process.resourcesPath, "bin", "mac-arm64", name)
		}

		return path.join(__dirname, "..", "..", "bin", "mac-arm64", name)
	}
	if (process.platform === "darwin" && process.arch === "x64") {
		if (app.isPackaged) {
			return path.join(process.resourcesPath, "bin", "mac-x64", name)
		}

		return path.join(__dirname, "..", "..", "bin", "mac-x64", name)
	}
}

async function startConnection() {
	lastContact = Date.now()
	try {
		tunnelUrl = await direct.start(requestHandler)
		global.tunnelUrl = tunnelUrl
		console.log(`URL! Can you find it?: ${tunnelUrl}`)

		await getNodes()
		await checkAllNodes(true)
		await shareUrl()
		void require("../sync.js").sync()
		global.connected = true
		void checkTunnel(async () => {
			await direct.stop()

			tunnelUrl = null
			global.tunnelUrl = null

			if (udpWorks) {
				udpWorks = false
				console.log("udp works, so trying udp again")
				void startConnection()
				return
			}
			startTunnel()
		})
	}
	catch (error) {
		console.log(`It is very sad, but direct connection failed: ${error}`)
		await direct.stop().catch(console.error)
		tunnelUrl = null
		global.tunnelUrl = null
		startTunnel()
	}
}

async function checkTunnel(onFail) {
	let currentUrl = tunnelUrl
	let fails = 0
	let initial = Date.now()
	while (currentUrl === tunnelUrl && currentUrl) {
		console.log(Date.now() - lastContact)
		try {
			let response
			if (currentUrl.startsWith("quic://")) {
				// await get(currentUrl, "online", 5)
				if (global.allNodes.length < 1) {
					lastContact = Date.now()
					await sleep(5000)
					continue
				}
				if (Date.now() - lastContact >= 75000) {
					global.connected = false
					await onFail()
					return
				}
				if (Date.now() - initial > 100000) {
					udpWorks = true
				}

				await sleep(5000)
				continue
			}
			else {
				response = await get(currentUrl, "online", 5)
			}
			if (!response?.ok) {
				fails++
				console.log(response)
				if (fails >= 3) {
					console.log(`Tunnel restarted, ${tunnelUrl}`)
					if (currentUrl !== tunnelUrl) return
					global.connected = false
					await onFail()
					return
				}
			}
			else {
				fails = 0
			}
		}
		catch (error) {
			console.log(error)
			fails++
			if (fails >= 3) {
				console.log(`Tunnel restarted, ${tunnelUrl}`)
				if (currentUrl !== tunnelUrl) return
				global.connected = false
				await onFail()
				return
			}
		}
		await sleep(15000)
	}
}

function startTunnel(provider = process.platform === "win32" ? "cloudflared" : "bore") {
	let gotUrl = false
	let isChecking = false
	global.connected = false
	let port = require("../networking.js").getPort()

	if (tunnelProcess) {return}
	if (!port) {return}
	let tunnelTimeout = setTimeout(() => {
		if (!gotUrl && tunnelProcess) {
			tunnelProcess.kill()
		}
	}, 60000)
	async function tunnelOutput(text) {
		console.log(text)
		if (!gotUrl) {
			let match = text.match(provider === "bore" ? /https:\/\/[a-zA-Z0-9-]+\.trybore\.com/ : /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/)
			if (!match) {
				return
			}
			tunnelUrl = match[0] + "/"
			global.tunnelUrl = tunnelUrl
			console.log(`tunnel url: ${tunnelUrl}`)
			gotUrl = true
			clearTimeout(tunnelTimeout)
			await getNodes()
			await checkAllNodes(true)
			void require("../sync.js").sync()
			if (provider === "bore") {
				void checkTunnel(() => {
					tunnelProcess?.kill()
				})
				await shareUrl()
				global.connected = true
			}
			if (provider === "cloudflared" && !isChecking) {
				isChecking = true
				await sleep(20_000)
				void checkTunnel(() => {
					tunnelProcess?.kill()
				})
				void shareUrl()
				global.connected = true
			}
		}
	}

	const pty = require("node-pty")
	function onTunnelExit(code) {
		console.log(`${provider} tunnel closed: ${code}`)

		clearTimeout(tunnelTimeout)
		tunnelProcess = null
		tunnelUrl = null
		global.tunnelUrl = null

		setTimeout(() => {
			void startConnection()
		}, 5000)
	}
	if (provider === "cloudflared") {
		tunnelProcess = spawn(
			getTunnelPath("cloudflared"),
			[
				"tunnel",
				"--protocol",
				"http2",
				"--url",
				`http://127.0.0.1:${port}`
			],
			{windowsHide: true}
		)
		tunnelProcess.stdout.on("data", data => {
			void tunnelOutput(data.toString())
		})

		tunnelProcess.stderr.on("data", data => {
			void tunnelOutput(data.toString())
		})

		tunnelProcess.on("error", error => {
			console.error("Cloudflared error:", error)
		})

		tunnelProcess.on("close", code => {
			onTunnelExit(code)
		})
	}
	else if (provider === "bore") {
		tunnelProcess = pty.spawn(
			getTunnelPath("tunnel"),
			[`-u=http://127.0.0.1:${port}`],
			{
				name: "xterm-256color",
				cols: 160,
				rows: 24
			}
		)

		tunnelProcess.onData(data => {
			void tunnelOutput(data)
		})
		tunnelProcess.onExit(({exitCode}) => {
			onTunnelExit(exitCode)
		})
	}
}

function updateLastContact() {
	lastContact = Date.now()
}

module.exports = {
	startConnection,
	updateLastContact
}