const http = require("node:http")
const {get} = require("./network/requests.js")
const {getNodes, shareUrl, checkAllNodes,
    broadcastNode, broadcastDomain} = require("./network/peers")
const {requestHandler} = require("./network/routes.js")
const {startConnection, updateLastContact} = require("./network/tunnel")

let server = null
let port = null
global.connected = false
global.tunnelUrl = null

async function runServer() {
    if (server) {return}

    server = http.createServer({
        maxHeaderSize: 2048
    }, requestHandler)

    let isSpecial = false
    server.listen(isSpecial ? 8787 : 0, "127.0.0.1", async () => {
        port = server.address().port
        if (isSpecial) {
            global.tunnelUrl = "https://node.meshweb.org/"
            await getNodes()
            await checkAllNodes(true)
            await shareUrl()

            void require("./sync.js").sync()
        }
        else {
            void startConnection()
        }
    })
}

function getPort() {
    return port
}

module.exports = {
    runServer,
    checkAllNodes,
    get,
    getPort,
    getNodes,
    broadcastDomain,
    updateLastContact,
    broadcastNode
}