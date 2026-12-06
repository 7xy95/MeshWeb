const { ipcRenderer } = require("electron")
ipcRenderer.on("ui:set", (event, data) => {
	let e = document.getElementById(data.id)
	if (!e) {return}
	e[data.property] = data.value
})
ipcRenderer.on("ui:style", (event, data) => {
	let e = document.getElementById(data.id)
	if (!e) {return}
	e.style[data.property] = data.value
})
ipcRenderer.on("ui:call", (event, data) => {
	let fn = window[data.functionName]
	if (typeof fn !== "function") {
		console.log("function not known: " + data.functionName)
		return
	}
	fn(...data.args)
})
ipcRenderer.on("new-tab-url", async (event, url) => {
	await startup
	await newTab(url)
})
function run(code) {
	ipcRenderer.send("main:run", code)
}
async function get(code) {
	return await ipcRenderer.invoke("main:get", code)
}
async function getSettings() {
	return await get('global.settings')
}
async function isOnlyWindow() {
	return await get("require('electron').BrowserWindow.getAllWindows().length === 1")
}
async function getBookmarks() {
	return await get('global.bookmarks')
}
function closeWindow() {
	run("require('electron').BrowserWindow.getFocusedWindow()?.close()")
}


window.addEventListener("error", (error) => {
	console.log(error)
})
window.addEventListener("unhandledrejection", (error) => {
	console.log(error)
})