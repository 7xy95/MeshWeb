async function loadTheme() {
	let theme
	if (window.mesh) {
		theme = await window.mesh.get("global.settings.theme")
	}
	else {
		theme = await get("global.settings.theme")
	}

	for (let [name, color] of Object.entries(theme || {})) {
		document.documentElement.style.setProperty(`--${name}`, color)
	}
}

function changeTheme(theme) {
	let code = `global.settings.theme = ${JSON.stringify(theme)}`
	if (window.mesh) {
		window.mesh.run(code)
	}
	else {
		run(code)
	}
}

function setDefaultTheme() {
	changeTheme({
		background: "#1c1c1c",
		surface: "#2c2c2c",
		hover: "#353535",
		active: "#3b3b3b",
		border: "#444444",
		text: "#dfe6ed",
		accent: "#1e90ff",
		success: "#008000",
		error: "#ff0000"
	})
}

function setLightTheme() {
	changeTheme({
		background: "#ffffff",
		surface: "#eaf0f8",
		hover: "#dce5f2",
		active: "#e0e8f3",
		border: "#c5d2e3",
		text: "#242b38",
		accent: "#0078d4",
		success: "#16803c",
		error: "#d32f2f"
	})
}

void loadTheme()
setInterval(loadTheme, 500)