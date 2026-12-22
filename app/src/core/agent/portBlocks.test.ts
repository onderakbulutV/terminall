import { createServer, type AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { portEnv, PortBlocks } from "./portBlocks";

describe("the ports of steps that run side by side", () => {
  it("are a range for each, never the same one twice until it is given back", async () => {
    const ports = new PortBlocks(async () => true);
    const [a, b] = await Promise.all([ports.take(), ports.take()]);
    expect([a, b]).toEqual([42_000, 42_010]);
    ports.release(a);
    expect(await ports.take()).toBe(42_000);
  });

  it("leave out a range with a port something else uses", async () => {
    const ports = new PortBlocks(async (port) => port !== 42_007);
    expect(await ports.take()).toBe(42_010);
    expect(await new PortBlocks(async () => false).take()).toBe(0);
  });

  it("are looked up on this machine, and told to the step's processes", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const busy = (server.address() as AddressInfo).port;
    const real = new PortBlocks();
    const open = (real as unknown as { open: (port: number) => Promise<boolean> }).open;
    expect(await open(busy)).toBe(false);
    await new Promise((resolve) => server.close(resolve));
    expect(await open(busy)).toBe(true);
    expect(portEnv(42_010)).toEqual({ TERMINALL_PORT: "42010", TERMINALL_PORT_LAST: "42019" });
    expect(portEnv(0)).toEqual({});
  });
});
