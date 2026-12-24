import { lookup } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'

export type AddressPolicy = (address: string) => boolean

const notPublic = new BlockList()

// BlockList also applies the IPv4 ranges to IPv4-mapped IPv6 addresses.
for (const [network, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
] as const) {
    notPublic.addSubnet(network, prefix, 'ipv4')
}

// The ranges inside global unicast that do not lead to a public host.
for (const [network, prefix] of [
    ['2001::', 23],
    ['2001:db8::', 32],
    ['2002::', 16],
    ['3fff::', 20],
] as const) {
    notPublic.addSubnet(network, prefix, 'ipv6')
}

// Only 2000::/3 is public IPv6: loopback, link-local, unique local,
// multicast, NAT64 and mapped addresses are all outside it.
const globalUnicast = new BlockList()
globalUnicast.addSubnet('2000::', 3, 'ipv6')

export const isPublicAddress: AddressPolicy = (address) => {
    const family = isIP(address)
    if (family === 4) return !notPublic.check(address, 'ipv4')
    if (family !== 6) return false
    return (
        globalUnicast.check(address, 'ipv6') &&
        !notPublic.check(address, 'ipv6')
    )
}

function notPublicError(): Error & { code: string } {
    return Object.assign(new Error('Address is not public'), {
        code: 'EADDRNOTPUBLIC',
    })
}

/**
 * `lookup` for http and https requests: the address is checked when the socket
 * connects, so a later DNS answer cannot replace an approved one.
 */
export function createPublicLookup(
    isAllowed: AddressPolicy = isPublicAddress,
): LookupFunction {
    return (hostname, options, callback) => {
        lookup(hostname, { ...options, all: true }, (error, addresses) => {
            if (error) return callback(error, [])
            if (
                addresses.length === 0 ||
                !addresses.every(({ address }) => isAllowed(address))
            ) {
                return callback(notPublicError(), [])
            }
            if (options.all) return callback(null, addresses)
            callback(null, addresses[0].address, addresses[0].family)
        })
    }
}

/**
 * Throws unless `url` is http(s) and, when its host is an IP address, an
 * allowed one. Node never calls `lookup` for an IP address.
 */
export function assertPublicUrl(url: string, isAllowed: AddressPolicy): URL {
    const target = new URL(url)
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        throw new Error('Only http and https links are supported')
    }
    const host = target.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) && !isAllowed(host)) throw notPublicError()
    return target
}

/** Request options that keep a connection on allowed addresses. */
export function publicRequestOptions(
    isAllowed: AddressPolicy,
    signal: AbortSignal,
    headers?: http.RequestOptions['headers'],
): http.RequestOptions {
    // A pooled socket would be reused without a lookup, hence no agent.
    return {
        agent: false,
        lookup: createPublicLookup(isAllowed),
        signal,
        headers,
    }
}

/** A GET that stays on allowed addresses and does not follow redirects. */
export async function getFromPublicHost(
    url: string,
    isAllowed: AddressPolicy,
    signal: AbortSignal,
    headers?: http.RequestOptions['headers'],
): Promise<http.IncomingMessage> {
    const target = assertPublicUrl(url, isAllowed)
    const client = target.protocol === 'http:' ? http : https
    const options = publicRequestOptions(isAllowed, signal, headers)
    return new Promise((resolve, reject) => {
        client.get(target, options, resolve).on('error', reject)
    })
}
