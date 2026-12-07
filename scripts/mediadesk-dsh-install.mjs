#!/usr/bin/env node
import { installMediaDeskDshPlugin } from "../packages/dsh-plugin/src/install.ts";

const FLAG_ALIASES = {
  "--dsh-home": "dshHome",
  "--api-key": "apiKey",
  "--server-url": "serverUrl",
  "--bundle": "bundlePath",
};

const USAGE = `Usage: mediadesk-dsh-install [options]

Configure the MediaDesk DSH plugin under $DSH_HOME so DeepSeek Harness can call
the four MediaDesk tools against the localhost companion API.

Options:
  --dsh-home <path>     Override the DSH home (default: $DSH_HOME or ~/.dsh)
  --api-key <key>       Use a specific localhost API key (default: generated)
  --server-url <url>    Companion server URL (default: http://127.0.0.1:47890)
  --bundle <path>       Copy a prebuilt plugin bundle as the entry (default: source shim)
  -h, --help            Show this help
`;

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    const equals = arg.indexOf("=");
    const flag = equals === -1 ? arg : arg.slice(0, equals);
    const inline = equals === -1 ? undefined : arg.slice(equals + 1);
    const key = FLAG_ALIASES[flag];
    if (!key) {
      throw new Error(`Unknown option: ${arg}`);
    }
    const value = inline ?? argv[index + 1];
    if (value === undefined || value.length === 0) {
      throw new Error(`Missing value for ${flag}`);
    }
    if (inline === undefined) index += 1;
    options[key] = value;
  }
  return options;
}

try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(USAGE);
    process.exit(0);
  }
  const result = installMediaDeskDshPlugin(options);
  process.stdout.write(
    `${JSON.stringify(
      {
        dshHome: result.dshHome,
        configFile: result.paths.configFile,
        manifest: result.paths.manifestFile,
        entry: result.paths.entryFile,
        serverUrl: result.plugin.serverUrl,
        apiKey: result.apiKey,
        tools: result.plugin.tools,
        launchSpec: result.launchSpec,
      },
      null,
      2,
    )}\n`,
  );
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`mediadesk-dsh-install failed: ${message}\n`);
  process.exit(1);
}
