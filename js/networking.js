const http = require("node:http")
const { spawn } = require("node:child_process")
const { app, net } = require("electron")
const path = require("path")
const direct = require("./direct.js")

let server = null
let port = null
let tunnelProcess = null
let tunnelUrl = null
global.connected = false

async function get(nodeUrl, request, timeout=3, giveStatus=false) {
    if (typeof nodeUrl !== "string") {return null}
    if (nodeUrl.startsWith("quic://")) {
        try {
            let response = await direct.request(nodeUrl + request, "GET", null, timeout)
            if (!response.ok) {
                return giveStatus ? response.status : null
            }
            return await response.json()
        }
        catch {
            return null
        }
    }

    let controller = new AbortController()
    let timer = setTimeout(() => controller.abort(), timeout*1000)
    try {
        let response = await fetch(nodeUrl + request, {
            method: "GET",
            headers: {"Content-Type": "application/json"},
            signal: controller.signal
        })
        if (!response.ok) {
            if (giveStatus) {
                return response.status
            }
            else {
                return null
            }
        }

        return await response.json()
    }
    catch (error) {
        return null
    }
    finally {
        clearTimeout(timer)
    }
}
async function post(nodeUrl, request, data) {
    if (nodeUrl.startsWith("quic://")) {
        return direct.request(nodeUrl + request, "POST", data)
    }
    return fetch(nodeUrl + request, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
    })
}

async function getNodes() {
    async function g(node) {
        try {
            let res = await get(node, "peers")
            let nodes = res.peers
            for (let n of nodes) {
                if (!global.allNodes.includes(n) && n !== tunnelUrl) {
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
            node: tunnelUrl
        }).catch(console.log)
    }
}
async function checkUrl() {
    let response = await get(tunnelUrl, "online")
    if (response === null && tunnelProcess) {
        tunnelProcess.kill()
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

function getTunnelPath(name="tunnel") {
    if (process.platform === "win32") {
        if (app.isPackaged) {
            return path.join(process.resourcesPath, "bin", "win-x64", `${name}.exe`)
        }

        return path.join(__dirname, "..", "bin", "win-x64", `${name}.exe`)
    }
    if (process.platform === "darwin" && process.arch === "arm64") {
        if (app.isPackaged) {
            return path.join(process.resourcesPath, "bin", "mac-arm64", name)
        }

        return path.join(__dirname, "..", "bin", "mac-arm64", name)
    }
    if (process.platform === "darwin" && process.arch === "x64") {
        if (app.isPackaged) {
            return path.join(process.resourcesPath, "bin", "mac-x64", name)
        }

        return path.join(__dirname, "..", "bin", "mac-x64", name)
    }
}

let lastContact = 0
let udpWorks = false
async function runServer() {
    let requests = new Map()
    function readBody(req, maxSize) {
        return new Promise((resolve, reject) => {
            let body = ""
            let size = 0
            let done = false
            req.on("data", chunk => {
                if (done) {return}
                body += chunk.toString()
                size += chunk.length
                if (size > maxSize) {
                    done = true
                    reject(new Error("Body too large"))
                    return
                }
            })
            req.on("end", () => {
                if (!done) {
                    resolve(body)
                }
            })
            req.on("error", reject)
        })
    }
    function sendJSON(res, statusCode, data) {
        res.writeHead(statusCode, {
            "Content-Type": "application/json"
        })
        res.end(JSON.stringify(data))
    }
    function rateLimit(req) {
        let ip = req.httpVersion === "3.0"
            ? req.socket?.remoteAddress || req.connection?.remoteAddress
            : req.headers["cf-connecting-ip"] || req.socket?.remoteAddress

        ip ||= "unknown"
        let now = Date.now()
        let entry = requests.get(ip)
        if (!entry || now - entry.start > 1000) {
            entry = {start: now, count: 0}
            requests.set(ip, entry)
        }
        return ++entry.count > 30
    }
    if (server) {return}

    async function requestHandler(req, res) {
        try {
            let version = 1
            if (req.url.startsWith("/v2/")) {
                version = 2
                req.url = req.url.slice(3)
            }
            if (rateLimit(req)) {
                sendJSON(res, 429, {
                    ok: false,
                    error: "Too Many Requests"
                })
                return
            }
            if (req.httpVersion === "3.0") {
                lastContact = Date.now()
            }

            function manageChars(req) {
                let u = new URL(req.url, "http://localhost")
                let chars = JSON.parse(u.searchParams.get("chars"))
                if (!Array.isArray(chars) || chars.length > 64 ||
                    chars.some(char => typeof char !== "string" || char.length > 256)) {
                    sendJSON(res, 400, {
                        ok: false,
                        error: "Invalid prefixes"
                    })
                    return null
                }

                let matches = []
                for (let char of chars) {
                    matches.push(...domains.filter((d) => d[0].startsWith(char)))
                }
                return matches
            }
            if (req.method === "GET" && req.url === "/routes") {
                sendJSON(res, 200, {
                    ok: true,
                    routes: JSON.stringify(["/peers", "/online", "/routes",
                        "/hash", "/hash?chars", "/v2/hash", "/v2/hash?chars",
                        "/domains", "/domains?chars", "/domains?name", "/domains?key",
                        "/v2/domains", "/v2/domains?chars", "/v2/domains?name", "/v2/domains?key"])
                })
                return
            }
            if (req.method === "GET" && req.url === "/peers") {
                sendJSON(res, 200, {
                    ok: true,
                    peers: global.allNodes
                })
                return
            }
            if (req.method === "GET" && req.url === "/online") {
                sendJSON(res, 200, {
                    ok: true
                })
                return
            }
            if (req.method === "GET" && req.url === "/hash") {
                global.sortDomains()
                let domains = []
                if (version >= 2) {
                    for (let domain of global.domains) {
                        domains.push(require("./optimise").optimiseDomain(domain))
                    }
                }
                else {
                    domains = global.domains
                }
                sendJSON(res, 200, {
                    ok: true,
                    hash: require("crypto").createHash("sha256").update(JSON.stringify(domains)).digest("hex")
                })
                return
            }
            if (req.method === "GET" && req.url.startsWith("/hash?chars")) {
                global.sortDomains()
                let matches = manageChars(req)
                if (matches === null) return
                let domains = []
                if (version >= 2) {
                    for (let domain of matches) {
                        domains.push(require("./optimise").optimiseDomain(domain))
                    }
                }
                else {
                    domains = matches
                }
                sendJSON(res, 200, {
                    ok: true,
                    hash: require("crypto").createHash("sha256").update(JSON.stringify(domains)).digest("hex")
                })
                return
            }
            if (req.method === "GET" && req.url === "/domains") {
                sendJSON(res, 200, {
                    ok: true,
                    domains: global.domains
                })
                return
            }
            if (req.method === "GET" && req.url.startsWith("/domains?chars")) {
                let matches = manageChars(req)
                if (matches === null) return
                if (matches.length > 2048) {
                    sendJSON(res, 422, {
                        ok: false,
                        error: "Too Many Matching Domains",
                        matches: matches.length,
                        limit: 2048
                    })
                    return
                }
                let domains = []
                if (version >= 2) {
                    for (let domain of matches) {
                        domains.push(require("./optimise").optimiseDomain(domain))
                    }
                }
                else {
                    domains = matches
                }
                sendJSON(res, 200, {
                    ok: true,
                    domains: domains
                })
                return
            }
            if (req.method === "GET" && req.url.startsWith("/domains?name")) {
                let u = new URL(req.url, "http://localhost")
                let name = u.searchParams.get("name")
                let domain = global.domains.find((d) => d[0] === name)
                if (!domain) {
                    sendJSON(res, 404, {
                        ok: false,
                        error: "Domain Not Found"
                    })
                    return
                }
                if (version >= 2) {
                    domain = require("./optimise").optimiseDomain(domain)
                }
                sendJSON(res, 200, {
                    ok: true,
                    domain: domain
                })
                return
            }
            if (req.method === "GET" && req.url.startsWith("/domains?key")) {
                let u = new URL(req.url, "http://localhost")
                let key = u.searchParams.get("key")
                if (version >= 2) {
                    key = require("node:crypto").createPublicKey({
                        key: {kty: "OKP", crv: "Ed25519", x: key},
                        format: "jwk"
                    }).export({format: "pem", type: "spki"})
                }
                let domains = global.domains.filter((d) => d[1] === key)
                let d = []
                if (version >= 2) {
                    for (let domain of domains) {
                        d.push(require("./optimise").optimiseDomain(domain))
                    }
                }
                else {
                    d = domains
                }
                sendJSON(res, 200, {
                    ok: true,
                    domains: d
                })
                return
            }

            async function parsePOST(req, res, maxSize) {
                let body = null
                try {
                    body = await readBody(req, maxSize)
                }
                catch (error) {
                    sendJSON(res, 413, {
                        ok: false,
                        error: "Request body too large"
                    })
                    return "return"
                }
                let data = null
                try {
                    data = JSON.parse(body)
                    return data
                }
                catch (error) {
                    sendJSON(res, 400, {
                        ok: false,
                        error: "Invalid JSON"
                    })
                    return "return"
                }
            }
            if (req.method === "POST" && req.url === "/domain") {
                let data = await parsePOST(req, res, 1024)
                if (data === "return") {return}

                sendJSON(res, 200, { ok: true })

                let valid = global.newDomain(data.domain)
                if (!valid) {return}

                void broadcastDomain(data.domain, 8)
                return
            }
            if (req.method === "POST" && req.url === "/node") {
                let data = await parsePOST(req, res, 1024)
                if (data === "return") {return}
                try {
                    let url = new URL(data.node)
                    if (url.protocol !== "https:" && url.protocol !== "quic:") {return}
                }
                catch (error) {return}

                sendJSON(res, 200, {
                    ok: true
                })
                if (global.allNodes.includes(data.node) || data.node === tunnelUrl) {return}
                let online = await get(data.node, "online")
                if (!online?.ok || global.allNodes.includes(data.node)) {return}

                global.allNodes.push(data.node)
                void broadcastNode(data.node)
                return
            }

            sendJSON(res, 404, {
                ok: false,
                error: "Invalid Endpoint"
            })
        }
        catch (error) {
            sendJSON(res, 500, {
                ok: false,
                error: error
            })
        }
    }

    server = http.createServer({
        maxHeaderSize: 2048
    }, requestHandler)

    async function startConnection() {
        lastContact = Date.now()
        try {
            tunnelUrl = await direct.start(requestHandler)
            global.tunnelUrl = tunnelUrl
            console.log(`URL! Can you find it?: ${tunnelUrl}`)

            await getNodes()
            await checkAllNodes(true)
            await shareUrl()
            void require("./sync.js").sync()
            global.connected = true
            void checkTunnel(async () => {
                await direct.stop()

                tunnelUrl = null
                global.tunnelUrl = null

                if (udpWorks) {
                    udpWorks = false
                    console.log("udp works, so trying udp again")
                    void startConnection()
                    return
                }
                startTunnel()
            })
        }
        catch (error) {
            console.log(`It is very sad, but direct connection failed: ${error}`)
            await direct.stop().catch(console.error)
            tunnelUrl = null
            global.tunnelUrl = null
            startTunnel()
        }
    }

    let isSpecial = false
    server.listen(isSpecial ? 8787 : 0, "127.0.0.1", async () => {
        port = server.address().port
        if (isSpecial) {
            tunnelUrl = "https://node.meshweb.org/"
            global.tunnelUrl = tunnelUrl
            await getNodes()
            await checkAllNodes(true)
            await shareUrl()

            void require("./sync.js").sync()
        }
        else {
            void startConnection()
        }
    })
    function startTunnel(provider = process.platform === "win32" ? "cloudflared" : "bore") {
        let gotUrl = false
        let isChecking = false
        global.connected = false

        if (tunnelProcess) {return}
        if (!port) {return}
        let tunnelTimeout = setTimeout(() => {
            if (!gotUrl && tunnelProcess) {
                tunnelProcess.kill()
            }
        }, 60000)
        async function tunnelOutput(text) {
            console.log(text)
            if (!gotUrl) {
                let match = text.match(provider === "bore" ? /https:\/\/[a-zA-Z0-9-]+\.trybore\.com/ : /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/)
                if (!match) {
                    return
                }
                tunnelUrl = match[0] + "/"
                global.tunnelUrl = tunnelUrl
                console.log(`tunnel url: ${tunnelUrl}`)
                gotUrl = true
                clearTimeout(tunnelTimeout)
                await getNodes()
                await checkAllNodes(true)
                void require("./sync.js").sync()
                if (provider === "bore") {
                    void checkTunnel(() => {
                        tunnelProcess?.kill()
                    })
                    await shareUrl()
                    global.connected = true
                }
                if (provider === "cloudflared" && !isChecking) {
                    isChecking = true
                    await sleep(20_000)
                    void checkTunnel(() => {
                        tunnelProcess?.kill()
                    })
                    void shareUrl()
                    global.connected = true
                }
            }
        }

        const pty = require("node-pty")
        function onTunnelExit(code) {
            console.log(`${provider} tunnel closed: ${code}`)

            clearTimeout(tunnelTimeout)
            tunnelProcess = null
            tunnelUrl = null
            global.tunnelUrl = null

            setTimeout(() => {
                void startConnection()
            }, 5000)
        }
        if (provider === "cloudflared") {
            tunnelProcess = spawn(
                getTunnelPath("cloudflared"),
                [
                    "tunnel",
                    "--protocol",
                    "http2",
                    "--url",
                    `http://127.0.0.1:${port}`
                ],
                {windowsHide: true}
            )
            tunnelProcess.stdout.on("data", data => {
                void tunnelOutput(data.toString())
            })

            tunnelProcess.stderr.on("data", data => {
                void tunnelOutput(data.toString())
            })

            tunnelProcess.on("error", error => {
                console.error("Cloudflared error:", error)
            })

            tunnelProcess.on("close", code => {
                onTunnelExit(code)
            })
        }
        else if (provider === "bore") {
            tunnelProcess = pty.spawn(
                getTunnelPath("tunnel"),
                [`-u=http://127.0.0.1:${port}`],
                {
                    name: "xterm-256color",
                    cols: 160,
                    rows: 24
                }
            )

            tunnelProcess.onData(data => {
                void tunnelOutput(data)
            })
            tunnelProcess.onExit(({exitCode}) => {
                onTunnelExit(exitCode)
            })
        }
    }
}

async function checkTunnel(onFail) {
    let currentUrl = tunnelUrl
    let fails = 0
    let initial = Date.now()
    while (currentUrl === tunnelUrl && currentUrl) {
        console.log(Date.now() - lastContact)
        try {
            let response
            if (currentUrl.startsWith("quic://")) {
                // await get(currentUrl, "online", 5)
                if (global.allNodes.length < 1) {
                    lastContact = Date.now()
                    await sleep(5000)
                    continue
                }
                if (Date.now() - lastContact >= 75000) {
                    global.connected = false
                    await onFail()
                    return
                }
                if (Date.now() - initial > 100000) {
                    udpWorks = true
                }

                await sleep(5000)
                continue
            }
            else {
                response = await get(currentUrl, "online", 5)
            }
            if (!response?.ok) {
                fails++
                console.log(response)
                if (fails >= 3) {
                    console.log(`Tunnel restarted, ${tunnelUrl}`)
                    if (currentUrl !== tunnelUrl) return
                    global.connected = false
                    await onFail()
                    return
                }
            }
            else {
                fails = 0
            }
        }
        catch (error) {
            console.log(error)
            fails++
            if (fails >= 3) {
                console.log(`Tunnel restarted, ${tunnelUrl}`)
                if (currentUrl !== tunnelUrl) return
                global.connected = false
                await onFail()
                return
            }
        }
        await sleep(15000)
    }
}

let checking = false
let prefixIndex = 0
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
            let localHash = await get(`http://127.0.0.1:${port}/`, "hash")
            let otherHash = await get(global.allNodes[Math.floor(Math.random()*global.allNodes.length)], "hash")
            if (localHash?.hash && otherHash?.hash) {
                if (localHash.hash === otherHash.hash) {
                    require("./sync.js").updateLastSync()
                }
                else {
                    if (global.domains.length < 4096) {
                        void require("./sync.js").sync([""], false)
                    }
                    else {
                        const chars = ['a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q','r','s',
                            't','u','v','w','x','y','z','-','.','1','2','3','4','5','6','7','8','9','0']
                        let picked = chars[prefixIndex % chars.length]
                        prefixIndex++
                        void require("./sync.js").sync([picked], false)
                    }
                }
            }

            await global.sleep(30000)
        }
        catch {}
    }
}
function getPort() {
    return port
}

function updateLastContact() {
    lastContact = Date.now()
}

module.exports = {
    runServer,
    checkAllNodes,
    get,
    getPort,
    getNodes,
    broadcastDomain,
    updateLastContact
}