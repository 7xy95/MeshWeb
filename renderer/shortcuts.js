ipcRenderer.on("shortcut", (event, input) => {
	if (input.type !== "keyDown" || input.isAutoRepeat) {return}
	if (!(input.control || input.meta)) {return}
	let key = input.key.toLowerCase()
	if (key === "t" && input.shift) {
		newTab(closed[closed.length-1])
		closed.pop()
	}
	else if (key === "t") {
		window.focus()
		newTab()
	}
	else if (key === "w") {
		deleteTab(activeTab)
	}
	else if (key === "r") {
		page.reload()
	}
	else if (key === "l") {
		urlInput.focus()
		urlInput.select()
	}
	else if (key === "d") {
		newTab(activeTab.url)
	}
	else if (key >= "1" && key <= "8") {
		let i = Number(key)-1
		if (tabs[i]) {
			window.focus()
			selectTab(tabs[i])
		}
	}
	else if (key === "9") {
		window.focus()
		selectTab(tabs[tabs.length-1])
	}
})