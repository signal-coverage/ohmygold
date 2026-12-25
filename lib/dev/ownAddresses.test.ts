import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { ownAddresses } from "@/lib/dev/ownAddresses";

const address = (address: string, family: "IPv4" | "IPv6", internal = false) => ({ address, family, internal }) as NetworkInterfaceInfo;

describe("ownAddresses", () => {
  it("gives the IPv4 addresses the machine has on its networks, and nothing else", () => {
    const interfaces = {
      "Loopback Pseudo-Interface 1": [address("::1", "IPv6", true), address("127.0.0.1", "IPv4", true)],
      "Wi-Fi": [address("fe80::1", "IPv6"), address("192.168.1.20", "IPv4")],
      Ethernet: [address("10.0.0.5", "IPv4")],
      Unused: undefined,
    };

    expect(ownAddresses(interfaces)).toEqual(["192.168.1.20", "10.0.0.5"]);
  });

  it("gives none on a machine with no network", () => {
    expect(ownAddresses({})).toEqual([]);
  });
});
