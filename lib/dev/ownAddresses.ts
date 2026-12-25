import type { NetworkInterfaceInfo } from "node:os";

/** The IPv4 addresses by which other computers reach this machine, out of what `os.networkInterfaces()` reports. */
export function ownAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string[] {
  return Object.values(interfaces)
    .flatMap((addresses) => addresses ?? [])
    .filter(({ family, internal }) => family === "IPv4" && !internal)
    .map(({ address }) => address);
}
