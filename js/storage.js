const path = require("path")
const fs = require("fs")

const dataDir = process.env.userPath
const session = path.join(dataDir, "domains.json")
const peers = path.join(dataDir, "peers.json")
const history = path.join(dataDir, "history.json")
const settings = path.join(dataDir, "settings.json")
const domainKeys = path.join(dataDir, "domainKeys.json")
const bookmarks = path.join(dataDir, "bookmarks.json")

function getDomains() {
	try {
		if (!fs.existsSync(session)) {
			fs.writeFileSync(session, "[]")
		}
		let domains = JSON.parse(fs.readFileSync(session, "utf-8"))
		let result = []
		for (let domain of domains) {
			result.push(require("./optimise.js").revertDomain(domain))
		}
		return result
	}
	catch {
		return []
	}
}
function saveDomains() {
	let n = []
	for (let domain of global.domains) {
		n.push(require("./optimise.js").optimiseDomain(domain))
	}
	fs.writeFileSync(session, JSON.stringify(n))
}

function getBookmarks() {
	try {
		if (!fs.existsSync(bookmarks)) {
			fs.writeFileSync(bookmarks, "{}")
		}
		return JSON.parse(fs.readFileSync(bookmarks, "utf-8"))
	}
	catch {
		return {}
	}
}
function saveBookmarks() {
	fs.writeFileSync(bookmarks, JSON.stringify(global.bookmarks))
}

function getPeers() {
	try {
		if (!fs.existsSync(peers)) {
			fs.writeFileSync(peers, JSON.stringify(global.initialNodes))
		}
		return JSON.parse(fs.readFileSync(peers, "utf-8"))
	}
	catch {
		return global.initialNodes
	}
}
function savePeers() {
	fs.writeFileSync(peers, JSON.stringify(global.allNodes))
}

function getDomainKeys() {
	try {
		if (!fs.existsSync(domainKeys)) {
			fs.writeFileSync(domainKeys, JSON.stringify({}))
		}
		return JSON.parse(fs.readFileSync(domainKeys, "utf-8"))
	}
	catch {
		return {}
	}
}
function addDomainKey(domain, key) {
	let domains = getDomainKeys()
	domains[domain] = key
	fs.writeFileSync(domainKeys, JSON.stringify(domains))
}

function getSettings() {
	let defaultSettings = {
		"searchEngine": "https://www.google.com/search?",
		"saveHistory": true,
		"encryptDNS": false,
		"blockAds": true,
		"blockHTTP": false,
		"clearHistoryOnExit": false,
		"clearDataOnExit": false,
		"restoreTabsAfterRestart": true,
		"allowCamera": false,
		"allowMicrophone": false,
		"allowLocation": false,
		"allowNotification": false,
		"domainOwnerChangedWarning": true,
		"alwaysUseTor": false,
		"theme": {
			background: "#1c1c1c",
			surface: "#2c2c2c",
			hover: "#353535",
			active: "#3b3b3b",
			border: "#444444",
			text: "#dfe6ed",
			accent: "#1e90ff",
			success: "#008000",
			error: "#ff0000"
		}
	}
	try {
		if (!fs.existsSync(settings)) {
			fs.writeFileSync(settings, JSON.stringify(defaultSettings))
		}
		let s = JSON.parse(fs.readFileSync(settings, "utf-8"))
		if (!s.theme) {
			s.theme = defaultSettings.theme
		}
		if (!s.alwaysUseTor) {
			s.alwaysUseTor = defaultSettings.alwaysUseTor
		}
		return s
	}
	catch {
		return defaultSettings
	}
}
function saveSettings() {
	fs.writeFileSync(settings, JSON.stringify(global.settings))
}

function getHistory() {
	try {
		if (!fs.existsSync(history)) {
			fs.writeFileSync(history, "{}")
		}
		return JSON.parse(fs.readFileSync(history, "utf-8"))
	}
	catch {
		return {}
	}
}
function saveHistory() {
	fs.writeFileSync(history, JSON.stringify(global.searchHistory))
}
function addHistory(url) {
	if (!global.settings.saveHistory) {return}
	if (!checkUrl(url)) {return}
	if (url.includes("://")) {
		url = url.split("://")[1]
	}
	if (url.includes("www.")) {
		url = url.split("www.")[1]
	}
	let search = global.searchHistory[url]
	if (search) { global.searchHistory[url] += 1 }
	else { global.searchHistory[url] = 1 }
}
function clearHistory() {
	global.searchHistory = {}
	fs.writeFileSync(history, JSON.stringify({}))
}

function checkUrl(url) {
	if (url.startsWith("mesh://")) {return false}
	if (url.length > 128) {return false}
	if (url.includes("accounts.google.com/")) {return false}
	if (url.includes("google.com/search")) {return false}
	return true
}

module.exports = {
	getDomains,
	saveDomains,
	getPeers,
	savePeers,
	getHistory,
	getDomainKeys,
	addDomainKey,
	saveHistory,
	getSettings,
	saveSettings,
	addHistory,
	clearHistory,
	getBookmarks,
	saveBookmarks
}