const {get, post} = require("./requests")
const logs = require("../nodeLogs.js")

let checking = false
let prefixIndex = 0

async function getNodes() {
	async function g(node) {
		try {
			let res = await get(node, "peers")
			let nodes = res.peers
			for (let n of nodes) {
				if (!global.allNodes.includes(n) && n !== global.tunnelUrl) {
					global.allNodes.push(n)
				}
			}
			return true
		}
		catch (error) {return false}
	}
	if (global.allNodes.length === 0) {global.allNodes = [...global.initialNodes]}
	for (let i = 0; i<3; i++) {
		await g(global.allNodes[Math.floor(Math.random()*(global.allNodes.length))])
	}
}
async function shareUrl() {
	for (let i = 0; i<5; i++) {
		let randNode = global.allNodes[Math.floor(Math.random()*(global.allNodes.length))]
		if (randNode === undefined) {console.log("no nodes"); continue}
		void post(randNode, "node", {
			node: global.tunnelUrl
		}).catch(console.log)
	}
}

async function broadcastDomain(domain, n=15) {
	let randN = [...global.allNodes]
		.sort(() => Math.random() - 0.5)
		.slice(0, n)
	for (let node of randN) {
		void post(node, "domain", {
			domain: domain
		}).catch(console.log)
	}
}
async function broadcastNode(nodeUrl) {
	let randN = [...global.allNodes]
		.sort(() => Math.random() - 0.5)
		.slice(0, 15)
	for (let node of randN) {
		void post(node, "node", {
			node: nodeUrl
		}).catch(console.log)
	}
}

async function checkAllNodes(once=false) {
	if (checking) {return}
	checking = true
	while (true) {
		try {
			let results = await Promise.all(
				global.allNodes.map(async node => {
					let data = await get(node, "online", 6)
					return {node: node, data: data}
				})
			)

			for (let r of results) {
				if (!r.data || !r.data.ok) {
					let i = global.allNodes.indexOf(r.node)
					if (i !== -1) {
						global.allNodes.splice(i, 1)
					}
				}
			}
			if (once) {checking = false; return}
			if (Math.random() < 0.5) {
				void shareUrl()
				void getNodes()
			}
			let port = require("../networking.js").getPort()
			let localHash = await get(`http://127.0.0.1:${port}/`, "hash")
			let otherHash = await get(global.allNodes[Math.floor(Math.random()*global.allNodes.length)], "hash")
			if (localHash?.hash && otherHash?.hash) {
				if (localHash.hash === otherHash.hash) {
					require("../sync.js").updateLastSync()
					logs.addInfo("sync")
				}
				else {
					if (global.domains.length < 4096) {
						void require("../sync.js").sync([""], false)
					}
					else {
						const chars = ['a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q','r','s',
							't','u','v','w','x','y','z','-','.','1','2','3','4','5','6','7','8','9','0']
						let picked = chars[prefixIndex % chars.length]
						prefixIndex++
						void require("../sync.js").sync([picked], false)
					}
				}
			}

			await global.sleep(30000)
		}
		catch {}
	}
}

module.exports = {
	getNodes,
	shareUrl,
	broadcastDomain,
	broadcastNode,
	checkAllNodes
}