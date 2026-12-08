const crypto = require("node:crypto")

const MIN_DIFFICULTY = 31
const MAX_SEQ_NUM = 65536n
const MAX_NONCE = 2n**64n - 1n

function sha256(data) {
    return BigInt("0x" + crypto.createHash("sha256").update(data).digest().toString("hex"))
}

function validDomain(value) {
    return /^[a-z0-9.-]+$/.test(value) && !value.includes("..") && !value.startsWith(".")
}

function validInteger(value, max) {
    return typeof value === "string"
        && value.length <= max.toString().length
        && /^(0|[1-9][0-9]*)$/.test(value)
        && BigInt(value) <= max
}

function verifyDomain(domain, alreadyRegistered, registrationIndex=null) {
    try {
        if (!Array.isArray(domain) || domain.length !== 6) {return false}
        if (!domain.every(value => typeof value === "string")) {return false}
        if (!validDomain(domain[0])) {return false}
        if (domain[0].length > 64 || domain[3].length > 192) {return false}
        if (!domain[0].endsWith(".mesh")) {return false}
        if (domain[0].length <= 5) {return false}
        if (!validInteger(domain[2], MAX_NONCE)) {return false}
        if (!validInteger(domain[4], MAX_SEQ_NUM)) {return false}

        let hash = sha256(domain[0] + domain[1] + domain[2])
        let target = 1n << BigInt(256 - MIN_DIFFICULTY)

        if (hash >= target) return false
        if (alreadyRegistered) {
            let otherDomain = global.domains[registrationIndex]

            if (otherDomain[1] !== domain[1]) {
                let otherHash = sha256(otherDomain[0] + otherDomain[1] + otherDomain[2])
                if (otherHash <= hash) {return false}
            }
            else if (BigInt(domain[4]) <= BigInt(otherDomain[4])) {return false}
        }

        let data = domain[0] +"|"+ domain[3] +"|"+ domain[4]

        return crypto.verify(
            null,
            Buffer.from(data),
            domain[1],
            Buffer.from(domain[5], "hex")
        )
    }
    catch (error) {
        console.log(error)
        return false
    }
}

module.exports = {
    verifyDomain,
    sha256
}