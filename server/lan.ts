// Keeping the game on the local network: which address to listen on, and who may connect to it.
import { networkInterfaces } from 'node:os';

export interface LanAddress { name: string; ip: string; bits: number }

const toInt = (ip: string) => ip.split('.').reduce((a, b) => (a << 8) | Number(b), 0) >>> 0;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** home-network addresses only (RFC 1918): these are never routed on the internet */
export function isPrivate(ip: string) {
  if (!IPV4.test(ip)) return false;
  const n = toInt(ip);
  return n >>> 24 === 10 || n >>> 20 === 0xac1 || n >>> 16 === 0xc0a8;
}
export function inSubnet(ip: string, lan: { ip: string; bits: number }) {
  if (!IPV4.test(ip)) return false;
  const mask = lan.bits === 0 ? 0 : (0xffffffff << (32 - lan.bits)) >>> 0;
  return (toInt(ip) & mask) >>> 0 === (toInt(lan.ip) & mask) >>> 0;
}
export const plainIp = (a: string | undefined) => (a ?? '').replace(/^::ffff:/i, '');

// virtual adapters (Hyper-V, WSL, VPNs…) also have private addresses, but other PCs can't reach us there
const VIRTUAL = /vethernet|wsl|hyper-?v|vmware|virtualbox|docker|tailscale|zerotier|wireguard|vpn|tun|tap|loopback|bluetooth/i;

export function lanAddresses(all = networkInterfaces()): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [name, list] of Object.entries(all)) for (const a of list ?? []) {
    if (a.family !== 'IPv4' || a.internal || !isPrivate(a.address) || !a.cidr) continue;
    out.push({ name, ip: a.address, bits: Number(a.cidr.split('/')[1]) });
  }
  return out.sort((a, b) => +VIRTUAL.test(a.name) - +VIRTUAL.test(b.name));
}
export const isVirtual = (a: LanAddress) => VIRTUAL.test(a.name);
