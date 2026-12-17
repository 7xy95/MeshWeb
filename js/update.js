const {execFileSync, spawn} = require("node:child_process")
const {app} = require("electron")
const {once} = require("node:events")
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")
const {pipeline} = require("node:stream/promises")

async function download(parent = os.tmpdir()) {
	let response = await fetch("https://api.github.com/repos/7xy95/MeshWeb/releases/latest")
	if (!response.ok) {return false}

	let release = await response.json()
	let version = release.tag_name.replace(/^v/, "")

	let name = `Mesh.Web-darwin-${process.arch}-${version}.zip`
	let asset = release.assets.find(asset => asset.name === name)
	if (!asset) {return false}

	let directory = fs.mkdtempSync(path.join(parent, "meshweb-"))
	let zipPath = path.join(directory, name)

	let download = await fetch(asset.browser_download_url)
	if (!download.ok) {return false}
	await pipeline(download.body, fs.createWriteStream(zipPath))

	return zipPath

}

async function update() {
	if (process.arch !== "arm64" && process.arch !== "x64") {return false}
	if (process.platform !== "darwin") {return false}

	let appPath = path.resolve(app.getPath("exe"), "../../..")
	let zipPath = await download(path.dirname(appPath))
	if (!zipPath) {return false}

	let directory = path.dirname(zipPath)
	let newApp = path.join(directory, "Mesh Web.app")
	let priorApp = path.join(directory, "previous.app")

	execFileSync("ditto", ["-x", "-k", zipPath, directory])
	if (!fs.existsSync(newApp)) {return false}

	let installer = spawn("/bin/sh", ["-c", `
        while kill -0 "$1" 2>/dev/null; do
            sleep 1
        done

        mv "$2" "$4" || exit 1
        mv "$3" "$2" || { mv "$4" "$2"; exit 1; }
        open "$2"
    `, "installer", String(process.pid), appPath, newApp, priorApp], {
		detached: true,
		stdio: "ignore"
	})
	await once(installer, "spawn")
	installer.unref()
	app.quit()
	return true
}

module.exports = {
	update
}