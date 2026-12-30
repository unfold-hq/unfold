import { isIP } from 'node:net';

/** Why Unfold stores no repository of a forge at some address: where the forge has to be, and what is there instead. */
export type ForgeAddressRefusal = { needs: string; found: string };

const internalSuffixes = ['.local', '.localhost', '.internal', '.lan', '.home.arpa', '.svc', '.cluster.local', '.corp', '.intranet'];

/** A host Unfold never reaches for a stored repository: an IP address, a name without a dot, or a name only a private network resolves. */
export function internalHost(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return isIP(name) !== 0 || !name.includes('.') || name === 'localhost' || internalSuffixes.some(suffix => name.endsWith(suffix));
}

/** Why no repository at `address` can be stored, the same for a forge's own address as for one of its repositories; null when it can. */
export function forgeAddressRefusal(address: string): ForgeAddressRefusal | null {
  const { protocol, port, host, hostname } = new URL(address);
  if (protocol !== 'https:') return { needs: 'at an HTTPS address', found: `${host} is reached without HTTPS` };
  if (port) return { needs: 'on the standard HTTPS port', found: `${hostname} uses port ${port}` };
  return internalHost(hostname) ? { needs: 'on a public host name', found: `${hostname} is an IP address or a name only your own network knows` } : null;
}
