/**
 * Which addresses outbound requests (webhook deliveries, deck downloads) may reach. Anything
 * private, loopback, link-local, shared, reserved, multicast or documentation-only is refused,
 * including IPv4 addresses embedded in IPv6 (mapped, NAT64, 6to4, Teredo). Pure.
 */
import { isIP } from "node:net";

type Cidr4 = [number, number, number, number, number];

const BLOCKED_V4: Cidr4[] = [
  [0, 0, 0, 0, 8], // "this" network
  [10, 0, 0, 0, 8], // private
  [100, 64, 0, 0, 10], // carrier-grade NAT
  [127, 0, 0, 0, 8], // loopback
  [169, 254, 0, 0, 16], // link-local (includes cloud metadata)
  [172, 16, 0, 0, 12], // private
  [192, 0, 0, 0, 24], // IETF protocol assignments
  [192, 0, 2, 0, 24], // documentation
  [192, 88, 99, 0, 24], // 6to4 relay anycast
  [192, 168, 0, 0, 16], // private
  [198, 18, 0, 0, 15], // benchmarking
  [198, 51, 100, 0, 24], // documentation
  [203, 0, 113, 0, 24], // documentation
  [224, 0, 0, 0, 4], // multicast
  [240, 0, 0, 0, 4], // reserved and broadcast
];

function v4ToInt(parts: readonly number[]): number {
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function parseV4(ip: string): number[] | null {
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 255) ? parts : null;
}

function isPublicV4(parts: readonly number[]): boolean {
  const value = v4ToInt(parts);
  return !BLOCKED_V4.some(([a, b, c, d, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) >>> 0 === (v4ToInt([a, b, c, d]) & mask) >>> 0;
  });
}

/** Expands an IPv6 address to eight 16-bit groups; null when it isn't one. */
export function expandV6(ip: string): number[] | null {
  let address = ip.split("%")[0]!.toLowerCase();
  const lastColon = address.lastIndexOf(":");
  if (lastColon === -1) return null;
  // A trailing dotted IPv4 part (::ffff:192.0.2.1) becomes two hex groups.
  const tail = address.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseV4(tail);
    if (!v4) return null;
    const high = ((v4[0]! << 8) | v4[1]!).toString(16);
    const low = ((v4[2]! << 8) | v4[3]!).toString(16);
    address = `${address.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const split = (s: string) => (s === "" ? [] : s.split(":"));
  const left = split(halves[0]!);
  const right = halves.length === 2 ? split(halves[1]!) : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...left, ...new Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...right];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

function embeddedV4(g: readonly number[]): number[] {
  return [g[6]! >> 8, g[6]! & 0xff, g[7]! >> 8, g[7]! & 0xff];
}

function isPublicV6(g: readonly number[]): boolean {
  const allZeroUntil = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (allZeroUntil(8)) return false; // unspecified
  if (allZeroUntil(7) && g[7] === 1) return false; // loopback
  if (allZeroUntil(5) && g[5] === 0xffff) return isPublicV4(embeddedV4(g)); // IPv4-mapped
  if (allZeroUntil(6)) return false; // deprecated IPv4-compatible
  if (g[0] === 0x64 && g[1] === 0xff9b) return false; // NAT64
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return false; // discard-only
  if (g[0] === 0x2001 && g[1]! < 0x200) return false; // IETF special purpose, incl. Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return false; // documentation
  if (g[0] === 0x2002) return false; // 6to4
  if ((g[0]! & 0xfe00) === 0xfc00) return false; // unique local
  if ((g[0]! & 0xffc0) === 0xfe80) return false; // link-local
  if ((g[0]! & 0xffc0) === 0xfec0) return false; // site-local (deprecated)
  if ((g[0]! & 0xff00) === 0xff00) return false; // multicast
  return true;
}

/** True only for globally routable unicast addresses. Anything unparseable is refused. */
export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip.split("%")[0]!);
  if (family === 4) {
    const parts = parseV4(ip);
    return parts !== null && isPublicV4(parts);
  }
  if (family === 6) {
    const groups = expandV6(ip);
    return groups !== null && isPublicV6(groups);
  }
  return false;
}

/** Loopback only: what a developer's local listener runs on. */
export function isLoopbackAddress(ip: string): boolean {
  const family = isIP(ip.split("%")[0]!);
  if (family === 4) return parseV4(ip)?.[0] === 127;
  if (family === 6) {
    const g = expandV6(ip);
    return g !== null && g.slice(0, 7).every((x) => x === 0) && g[7] === 1;
  }
  return false;
}
