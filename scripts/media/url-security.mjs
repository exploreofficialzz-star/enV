import dns from "node:dns/promises";
import net from "node:net";

function mappedIpv4FromIpv6(address) {
  const normalized = String(address).toLowerCase();
  if (!net.isIPv6(normalized)) return null;
  const marker = normalized.lastIndexOf("::ffff:");
  if (marker < 0) return null;
  const tail = normalized.slice(marker + 7);
  if (net.isIPv4(tail)) return tail;
  const groups = normalized.split(":");
  if (groups.length < 2) return null;
  const last = groups[groups.length - 2];
  const last2 = groups[groups.length - 1];
  if (!/^[0-9a-f]{1,4}$/.test(last) || !/^[0-9a-f]{1,4}$/.test(last2)) return null;
  const value = BigInt(`0x${last}${last2}`);
  return `${Number((value >> 24n) & 255n)}.${Number((value >> 16n) & 255n)}.${Number((value >> 8n) & 255n)}.${Number(value & 255n)}`;
}

/** Expand any valid IPv6 text form (compressed or not) into eight 16-bit groups. */
function ipv6Groups(address) {
  const text = String(address).toLowerCase().split("%")[0];
  if (!net.isIPv6(text)) return null;
  let head = text;
  let tail = "";
  if (text.includes("::")) [head, tail] = text.split("::");
  const toGroups = (part) => (part ? part.split(":") : []);
  const left = toGroups(head);
  const right = toGroups(tail);
  // A trailing dotted IPv4 occupies two groups.
  const expandV4 = (groups) => groups.flatMap((group) => {
    if (!group.includes(".")) return [group];
    const [a, b, c, d] = group.split(".").map(Number);
    return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
  });
  const l = expandV4(left);
  const r = expandV4(right);
  const missing = 8 - l.length - r.length;
  if (missing < 0) return null;
  return [...l, ...Array(text.includes("::") ? missing : 0).fill("0"), ...r].map((group) => parseInt(group || "0", 16));
}

export function isPrivateIp(address) {
  const normalized = String(address).toLowerCase();
  const mapped = mappedIpv4FromIpv6(normalized);
  if (mapped) return isPrivateIp(mapped);
  if (net.isIPv4(normalized)) {
    const [a, b] = normalized.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||        // carrier-grade NAT, often internal infrastructure
      (a === 169 && b === 254) ||                  // link-local, including cloud metadata services
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && Number(normalized.split(".")[2]) === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||     // benchmarking range
      a >= 224;                                    // multicast and reserved
  }
  if (net.isIPv6(normalized)) {
    const groups = ipv6Groups(normalized);
    if (!groups) return true;
    const [first] = groups;
    const embeddedV4 = `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;
    // IPv4-mapped (::ffff:a.b.c.d) and NAT64 (64:ff9b::/96) carry an IPv4 address: judge that.
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) return isPrivateIp(embeddedV4);
    if (first === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((group) => group === 0)) return isPrivateIp(embeddedV4);
    return groups.slice(0, 6).every((group) => group === 0) || // ::, ::1 and IPv4-compatible forms
      (first & 0xfe00) === 0xfc00 ||                // unique local fc00::/7
      (first & 0xffc0) === 0xfe80 ||                // link-local fe80::/10
      (first & 0xff00) === 0xff00;                  // multicast
  }
  return true;
}

export async function assertPublicHostname(rawHostname) {
  // URL#hostname keeps the brackets of an IPv6 literal ("[::1]"), which net.isIP() does not
  // recognise; without stripping them the literal would be handed to DNS instead of being
  // judged as the address it is.
  const hostname = String(rawHostname || "").replace(/^\[|\]$/g, "");
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error("Private or local network addresses are not allowed.");
    return;
  }
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some((record) => isPrivateIp(record.address))) {
    throw new Error("The target host resolves to a private or local network address.");
  }
}
