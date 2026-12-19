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

	let name = `Mesh.Web-${process.platform}-${process.arch}-${version}.zip`
	let asset = release.assets.find(asset => asset.name === name)
	if (!asset) {return false}

	let directory = fs.mkdtempSync(path.join(parent, "meshweb-"))
	let zipPath = path.join(directory, name)

	let download = await fetch(asset.browser_download_url)
	if (!download.ok) {return false}
	await pipeline(download.body, fs.createWriteStream(zipPath))

	return zipPath

}

async function mac() {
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
async function windows() {
	let exePath = app.getPath("exe")
	let appPath = path.dirname(exePath)
	let exeName = path.basename(exePath)

	if (!/^Mesh[. ]Web(?:-win32-x64)?(?:-[\d.]+)?$/i.test(path.basename(appPath))) {return false}

	let zipPath = await download(path.dirname(appPath))
	if (!zipPath) {return false}

	let directory = path.dirname(zipPath)
	let extracted = path.join(directory, "extracted")
	let priorApp = path.join(directory, "previous")

	fs.mkdirSync(extracted)
	execFileSync("tar.exe", ["-xf", zipPath, "-C", extracted])

	let newApp = extracted
	if (!fs.existsSync(path.join(newApp, exeName))) {
		for (let folder of fs.readdirSync(extracted)) {
			let candidate = path.join(extracted, folder)

			if (fs.existsSync(path.join(candidate, exeName))) {
				newApp = candidate
				break
			}
		}
	}
	if (!fs.existsSync(path.join(newApp, exeName))) {return false}

	let commands = `
    $ErrorActionPreference = "Stop"
    Write-Host "Installer started"

    function moveWithRetry($source, $destination) {
        for ($i = 0; $i -lt 30; $i++) {
            try {
                Move-Item -LiteralPath $source -Destination $destination -ErrorAction Stop
                return
            }
            catch {
                Write-Host $_.Exception.Message -ForegroundColor Yellow
                if ($i -eq 29) { throw }
                Start-Sleep -Seconds 1
            }
        }
    }

    try {
        Write-Host "Waiting for Mesh Web to exit"

        $process = Get-Process -Id $env:meshPid -ErrorAction SilentlyContinue

        if ($process) {
            Wait-Process -InputObject $process -Timeout 60
        }

        Write-Host "Moving original application"
        moveWithRetry $env:meshApp $env:meshPrior

        try {
            Write-Host "Installing new application"
            moveWithRetry $env:meshNew $env:meshApp
        }
        catch {
            Write-Host "Restoring original application"
            moveWithRetry $env:meshPrior $env:meshApp
            throw
        }

        Write-Host "Launching Mesh Web"
        Start-Process -FilePath $env:meshExe -WorkingDirectory $env:meshApp

        Write-Host "Update completed" -ForegroundColor Green
    }
    catch {
        Write-Host $_ -ForegroundColor Red
    }
`

	let encoded = Buffer.from(commands, "utf16le").toString("base64")

	execFileSync("cmd.exe", [
		"/d",
		"/c",
		`start "Mesh Web Updater" powershell.exe -NoProfile -EncodedCommand ${encoded}`
	], {
		windowsVerbatimArguments: true,
		windowsHide: false,
		stdio: "ignore",
		cwd: directory,
		env: {
			...process.env,
			meshPid: String(process.pid),
			meshApp: appPath,
			meshPrior: priorApp,
			meshNew: newApp,
			meshExe: exePath
		}
	})

	app.quit()
	return true
}

async function update() {
	if ((process.arch === "arm64" || process.arch === "x64") && process.platform === "darwin") {return await mac()}
	if (process.arch === "x64" && process.platform === "win32") {return await windows()}
	return false
}

module.exports = {
	update
}