// The main process's entry: a one-off job from the command line (--report, --json) prints and quits without a
// window; otherwise the app starts.
import { oneOffFrom } from "../core/cli/args";
import { startApp } from "./app";
import { runOneOffCommand } from "./cli";

const job = oneOffFrom(process.argv);
if (job) runOneOffCommand(job);
else startApp();
