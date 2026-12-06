const direct = require("../direct")

async function get(nodeUrl, request, timeout=3, giveStatus=false) {
	if (typeof nodeUrl !== "string") {return null}
	if (nodeUrl.startsWith("quic://")) {
		try {
			let response = await direct.request(nodeUrl + request, "GET", null, timeout)
			if (!response.ok) {
				return giveStatus ? response.status : null
			}
			return await response.json()
		}
		catch {
			return null
		}
	}

	let controller = new AbortController()
	let timer = setTimeout(() => controller.abort(), timeout*1000)
	try {
		let response = await fetch(nodeUrl + request, {
			method: "GET",
			headers: {"Content-Type": "application/json"},
			signal: controller.signal
		})
		if (!response.ok) {
			if (giveStatus) {
				return response.status
			}
			else {
				return null
			}
		}

		return await response.json()
	}
	catch (error) {
		return null
	}
	finally {
		clearTimeout(timer)
	}
}

async function post(nodeUrl, request, data) {
	if (nodeUrl.startsWith("quic://")) {
		return direct.request(nodeUrl + request, "POST", data)
	}
	return fetch(nodeUrl + request, {
		method: "POST",
		headers: {
			"Content-Type": "application/json"
		},
		body: JSON.stringify(data)
	})
}

module.exports = {get, post}