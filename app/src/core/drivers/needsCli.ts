import type { DriverFactory } from "@shared/agentHost";
import { NotInstalled } from "@shared/agentInstalls";
import type { PackagedAgent } from "@shared/agents";
import { isExecutable } from "../agent/cli";

/** A driver that says its agent isn't installed instead of failing to start a program that isn't there. */
export const needsCli = (agent: PackagedAgent, executable: string, driver: DriverFactory): DriverFactory => (start, host) =>
  (isExecutable(executable) ? driver(start, host) : Promise.reject(new NotInstalled(agent)));
