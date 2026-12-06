async function newTab(url = "mesh://search", useTor = false) {
	let webview = document.createElement("webview")
	webview.className = "page"
	webview.setAttribute("preload", "./webview.js")
	webview.setAttribute("allowpopups", "")
	webview.setAttribute("webpreferences", "disableDialogs=no")
	if (useTor) {webview.setAttribute("partition", "tor")}
	document.getElementById("pages").appendChild(webview)

	let icon = document.createElement("img")
	icon.className = "tabIcon"
	let tabIcon = document.createElement("div")
	tabIcon.className = "tab"
	tabIcon.draggable = true
	let title = document.createElement("p")
	title.innerText = "New Tab"
	let closeBtn = document.createElement("button")
	closeBtn.className = "tabBtn"
	closeBtn.innerText = "×"

	tabIcon.appendChild(icon)
	tabIcon.appendChild(title)
	tabIcon.appendChild(closeBtn)

	document.getElementById("tabIcons").insertBefore(tabIcon, document.getElementById("newTabBtn"))

	let tab = {webview, tabIcon, title, "mesh": false, "url": url, useTor}

	tabIcon.addEventListener("click", () => {
		selectTab(tab)
	})
	tabIcon.addEventListener("dragstart", () => {
		draggedTab = tab
		selectTab(draggedTab)
	})
	tabIcon.addEventListener("dragover", (event) => {
		event.preventDefault()
		event.clientY = 32
	})
	tabIcon.addEventListener("drop", (event) => {
		event.preventDefault()

		if (!draggedTab || draggedTab === tab) {return}

		let from = tabs.indexOf(draggedTab)
		let to = tabs.indexOf(tab)

		tabs.splice(from, 1)
		tabs.splice(to, 0, draggedTab)
		for (let t of tabs) {
			document.getElementById("tabIcons").insertBefore(t.tabIcon, document.getElementById("newTabBtn"))
		}
	})
	tabIcon.addEventListener("dragend", () => {
		draggedTab = null
	})

	closeBtn.addEventListener("click", event => {
		event.stopPropagation()
		deleteTab(tab)
	})

	webview.addEventListener("page-favicon-updated", async event => {
		if (!event.favicons.length ) {return}
		let faviconUrl = event.favicons[0]
		if (tab.useTor) {
			icon.src = await webview.executeJavaScript(`
                (async () => {
                    const response = await fetch(${JSON.stringify(faviconUrl)})
                    const blob = await response.blob()

                    return await new Promise((resolve, reject) => {
                        const reader = new FileReader()
                        reader.onload = () => resolve(reader.result)
                        reader.onerror = reject
                        reader.readAsDataURL(blob)
                    })
                })()`)
		}
		else {
			icon.src = faviconUrl
		}
	})
	webview.addEventListener("page-title-updated", event => {
		title.innerText = event.title || "New Tab"
	})
	webview.addEventListener("did-navigate", async (event) => {
		if (!tab.mesh) {tab.url = event.url}
		if (tab !== activeTab) { return }
		await updateUrl(event.url)

		let historyUrl = activeTab.mesh ? urlInput.value : event.url
		if (event.url !== "" && !event.url.startsWith("file://")) {
			run(`require("./js/storage.js").addHistory(${JSON.stringify(historyUrl)})`)
		}
	})
	webview.addEventListener("ipc-message", event => {
		if (tab !== activeTab) { return }
		if (event.channel === "ui:setUrl") {
			parseUrlInput(event.args[0])
		}
	})
	webview.addEventListener("did-navigate-in-page", (event) => {
		if (!tab.mesh) {tab.url = event.url}
		if (tab !== activeTab) {return}
		if (!event.isMainFrame) {return}
		updateUrl(event.url)
	})
	webview.addEventListener("will-navigate", (event) => {
		if (isMeshUrl(event.url)) {
			event.preventDefault()
			parseUrlInput(event.url)
			return
		}
		const currentHost = new URL(webview.getURL()).hostname
		const nextHost = new URL(event.url).hostname
		if (currentHost !== nextHost) {
			tab.mesh = false
			tab.meshDomain = null
			tab.url = event.url
		}
	})
	webview.addEventListener("did-fail-load", (event) => {
		if (!event.isMainFrame || event.errorCode === -3) {return}
		if (tab !== activeTab) {return}
		setMainPageUrl(`error?name=${encodeURIComponent(event.validatedURL)}&reason=${encodeURIComponent(event.errorDescription)}`)
	})
	webview.addEventListener("did-start-loading", () => {
		icon.classList.add("loading")
	})
	webview.addEventListener("did-stop-loading", () => {
		icon.classList.remove("loading")
	})
	webview.addEventListener("focus", () => {
		infoPopup.hidePopover()
	})

	tabs.push(tab)
	selectTab(tab)

	urlInput.value = url
	await parseUrlInput(url)

	webview.addEventListener("dom-ready", async () => {
		if (activeTab === tab) {
			tab.webview.focus()
		}

		void webview.executeJavaScript(`
                window.prompt = function(message, defaultValue = "") {
                    if (defaultValue !== "") {
                        return defaultValue
                    }
                    return null
                }
                true
            `)

		let wantsDark = await webview.executeJavaScript(`
                (() => {
                    let style = getComputedStyle(document.documentElement)
                    let meta = document.querySelector('meta[name="color-scheme"]')

                    return style.colorScheme.includes("dark") ||
                           meta?.content.includes("dark") ||
                           false
                })()`)
		if (wantsDark) {
			void webview.insertCSS(`html, body {background-color: #0d1116;}`)
		}
		else {
			void webview.insertCSS(`html, body {background-color: white;}`)
		}
	})
}
function selectTab(tab) {
	activeTab = tab
	activeTab.webview.focus()

	for (let t of tabs) {
		t.webview.style.display = t === tab ? "flex" : "none"
		t.tabIcon.classList.toggle("active", t === tab)
	}

	page = tab.webview
	updateUrl(page.src)
}
async function deleteTab(tab) {
	closed.push(tab.url)
	let index = tabs.indexOf(tab)
	if (index === -1) {return}

	let wasActive = tab === activeTab
	tab.webview.remove()
	tab.tabIcon.remove()
	tabs.splice(index, 1)

	if (tabs.length === 0) {
		if (await isOnlyWindow()) {void newTab()}
		else {closeWindow()}
		return
	}

	if (wasActive) {
		selectTab(tabs[Math.min(index, tabs.length-1)])
	}
}

function saveTabs() {
	let savedTabs = tabs.map(tab => {return tab.url})

	localStorage.setItem("tabs", JSON.stringify(savedTabs))
}
async function loadTabs() {
	let savedTabs = JSON.parse(localStorage.getItem("tabs") || "[]")
	if (savedTabs.length === 0) {
		await newTab()
		return
	}
	let addSyncTab = true
	for (let url of savedTabs) {
		console.log(url)
		if (url.endsWith("/mainPage/sync.html")) {addSyncTab = false}

		if (url.endsWith("/mainPage/search.html") || url.endsWith("/mainPage/sync.html")) {continue}
		await newTab(url)
	}
	if (addSyncTab) {
		await newTab("mesh://sync")
	}
	else {
		await newTab()
	}
}

function updateInfo() {
	if (activeTab.webview.src.startsWith("file://")) {
		document.getElementById("popupInfoText").innerHTML = `Internal page`
		return
	}
	document.getElementById("popupInfoText").innerHTML = `
            ${activeTab.useTor ? "Connected using Tor": "Normal connection"}<br>
            ${activeTab.mesh ? `
            <a class="link" onclick="parseUrlInput('mesh://domain?name=${encodeURIComponent(activeTab.meshDomain.split('://')[1])}')">View Registration</a><br>
            ${activeTab.meshDomain}<br>
            →${activeTab.webview.src}
            `:""}
        `
}