async function updateUrl(u) {
	if (!u) {return}
	checkForRemoveBookmark()
	let url = new URL(u)
	if (url.protocol === "file:" && url.pathname.endsWith(".html") && url.pathname.includes("mainPage/")) {
		let name = url.pathname.match(/mainPage\/([^/]+)\.html$/)[1]
		let params = u.split(".html?")[1]
		if (!params) {
			urlInput.value = `mesh://${name}`
		}
		else {
			name = `mesh://${name}?${params}`
			urlInput.value = name
		}
		return
	}
	if (activeTab.mesh) {
		if (activeTab.meshDomain) {
			let meshUrl = new URL(activeTab.meshDomain)
			let endpointUrl = new URL(u)
			let basePath = new URL(activeTab.meshEndpoint).pathname.replace(/\/$/, "")
			let endpointPath = endpointUrl.pathname

			meshUrl.pathname = endpointPath.startsWith(basePath + "/")
				? endpointPath.slice(basePath.length)
				: endpointPath === basePath ? "/" : endpointPath
			meshUrl.search = endpointUrl.search
			meshUrl.hash = endpointUrl.hash

			urlInput.value = meshUrl.href
		}
		else {
			urlInput.value = await get(`global.endpointToDomain(${JSON.stringify(u)})`)
		}
		// if (activeTab.webview.src !== u) {
		// 	activeTab.webview.src = u
		// }
	}
	else {
		if (await get(`global.endpointToDomain(${JSON.stringify(u)})`) !== activeTab.meshDomain) {
			activeTab.mesh = false
		}
		urlInput.value = u
	}

	if (isMeshUrl(urlInput.value)) {
		let d = urlInput.value
		d = d.replaceAll("https://", "").replaceAll("http://", "")
		d = d.split("/")[0]
	}
}
async function parseUrlInput(url) {
	let targetTab = activeTab
	async function setSrc(domain) {
		let targetUrl = new URL(domain)
		let isOnion = targetUrl.hostname.endsWith(".onion")
		if (isOnion && !activeTab.useTor) {
			let exists = await ipcRenderer.invoke("tor:setup")
			if (!exists) {
				setMainPageUrl("usesTor")
				return
			}
			let oldTab = activeTab
			await newTab(domain, true)
			activeTab.mesh = oldTab.mesh
			activeTab.meshDomain = oldTab.meshDomain
			activeTab.meshEndpoint = oldTab.meshEndpoint
			activeTab.url = oldTab.url
			await deleteTab(oldTab)
			await updateUrl(activeTab.webview.getURL())
			selectTab(activeTab)
			return
		}
		if ((await getSettings()).blockHTTP && domain.startsWith("http://") && !isOnion) {
			setMainPageUrl("endpointBlocked")
			return
		}
		targetTab.webview.src = domain
	}
	activeTab.mesh = isMeshUrl(url)
	activeTab.url = url
	if (url.startsWith("file://")) {
		targetTab.webview.src = url
		return
	}
	if (url.startsWith("mesh://")) {
		setMainPageUrl(url.slice(7))
		return
	}

	if (!url.startsWith("http://") && !url.startsWith("https://")) {
		url = "https://" + url
	}

	if (isMeshUrl(url)) {
		activeTab.meshDomain = url
		let [domain, warning, key] = await get(`global.domainToEndpoint(${JSON.stringify(url)}, true)`)
		if (domain === undefined) {
			setMainPageUrl(`error?name=${encodeURIComponent(url)}&reason=NO_ENDPOINT`)
			return
		}
		if (warning) {
			setMainPageUrl(`domainChanged?name=${encodeURIComponent(domain)}&url=${encodeURIComponent(url)}&key=${encodeURIComponent(key)}`)
			return
		}
		if (domain.endsWith("/")) {domain = domain.slice(0, domain.length-1)}
		if (domain === url) {
			setMainPageUrl(`notFound?name=${domain}`)
		}
		else if (domain.startsWith("mesh://")) {
			setMainPageUrl(domain.slice(7))
		}
		else {
			let meshPath = new URL(url).pathname
			let baseEndpoint = new URL(domain)
			if (meshPath !== "/" && baseEndpoint.pathname.endsWith(meshPath)) {
				baseEndpoint.pathname = baseEndpoint.pathname.slice(0, -meshPath.length) || "/"
			}
			activeTab.meshEndpoint = baseEndpoint.href
			await setSrc(domain)
		}
	}
	else if (url.includes(".") && !url.includes(" ")) {
		await setSrc(url)
	}
	else if (url === "https://") {
		setMainPageUrl("search")
	}
	else {
		await parseUrlInput(`${(await getSettings()).searchEngine}q=${encodeURIComponent(url.slice(8))}`)
	}
}
function setMainPageUrl(url) {
	let [pageName, query] = url.split("?")
	let path = `./mainPage/${pageName}.html`

	if (query) {path += "?" + query}

	page.src = new URL(path, window.location.href).href
}
function isMeshUrl(url) {
	try {
		url = url.includes("://")
			? new URL(url)
			: new URL("https://" + url)

		return url.hostname.endsWith(".mesh")
	}
	catch {
		return false
	}
}