let info = []

function addInfo(name, params="") {
	let formatted = ""
	if (name === "register") {
		formatted = `Domain ${params[0]} registered with difficulty 
		${Number(global.getDomainDifficulty(params[0])).toFixed(2)}`
	}
	if (name === "change") {
		formatted = `Domain ${params[0]} changed endpoint to ${params[3]} (Difficulty: 
		${Number(global.getDomainDifficulty(params[0])).toFixed(2)})`
	}
	if (name === "addPeer") {
		formatted = `Added peer: ${params}`
	}
	if (name === "removePeer") {
		formatted = `Removed peer: ${params}`
	}
	if (name === "sync") {
		formatted = `Synchronised with network`
	}
	info.unshift([Date.now(), formatted])

	if (info.length > 20) {
		info.pop()
	}
}

function getInfo() {
	return info
}

let priorNodes = new Set(global.allNodes)

setInterval(() => {
	let currentNodes = new Set(global.allNodes)
	for (let node of currentNodes) {
		if (!priorNodes.has(node)) {
			addInfo("addPeer", node)
		}
	}
	for (let node of priorNodes) {
		if (!currentNodes.has(node)) {
			addInfo("removePeer", node)
		}
	}
	priorNodes = currentNodes
}, 500)


module.exports = {
	addInfo,
	getInfo
}