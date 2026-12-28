#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { format, formatJson, parseDocument, toJson, toJsonPretty } from "../src/index.mjs";

const help = `Usage:
  delin check [FILE...]
  delin fmt [FILE]
  delin fmt --check [FILE...]
  delin fmt -w | --write FILE...
  delin to-json [-c | --compact] [FILE]
  delin from-json [FILE]
  delin -h | --help
  delin -V | --version

Omit FILE or use - to read stdin, except for fmt --write, which requires file paths.
Use -- to end option parsing.
fmt writes to stdout by default. Use --check to verify formatting
or --write to update files in place.`;

function usageError(message) {
  console.error(`delin: ${message}`);
  process.exitCode = 2;
}

function main([command, ...args]) {
  if (command === undefined) return usageError("missing command (see --help)");
  if (command === "-h" || command === "--help") return console.log(help);
  if (command === "-V" || command === "--version") {
    const manifest = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    return console.log("delin " + JSON.parse(manifest).version);
  }
  if (!["check", "fmt", "to-json", "from-json"].includes(command)) {
    return usageError(`unknown command: ${command}`);
  }

  const files = [];
  let check = false;
  let write = false;
  let compact = false;
  let options = true;
  for (const arg of args) {
    if (!options || arg === "-" || !arg.startsWith("-")) files.push(arg);
    else if (arg === "--") options = false;
    else if (arg === "-h" || arg === "--help") return console.log(help);
    else if (command === "fmt" && arg === "--check") check = true;
    else if (command === "fmt" && (arg === "-w" || arg === "--write")) write = true;
    else if (command === "to-json" && (arg === "-c" || arg === "--compact")) compact = true;
    else return usageError(`${command}: unknown option ${arg}`);
  }

  if (!files.length) files.push("-");
  if (command === "fmt") {
    if (check && write) return usageError("fmt: --check and --write cannot be combined");
    if (write && files.includes("-")) return usageError("fmt --write requires file paths and does not accept stdin");
    if (!check && !write && files.length > 1) return usageError("fmt accepts at most one file without --check or --write");
  } else if (command !== "check" && files.length > 1) {
    return usageError(`${command} accepts at most one file`);
  }

  const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const file of files) {
    try {
      const input = utf8.decode(readFileSync(file === "-" ? 0 : file));
      switch (command) {
        case "check":
          parseDocument(input);
          break;
        case "fmt": {
          const output = format(input);
          if (check) {
            if (output !== input) throw new Error("not formatted");
          } else if (write) {
            if (output !== input) writeFileSync(file, output);
          } else {
            process.stdout.write(output);
          }
          break;
        }
        case "to-json":
          process.stdout.write((compact ? toJson(input) : toJsonPretty(input)) + "\n");
          break;
        case "from-json":
          process.stdout.write(formatJson(input));
          break;
      }
    } catch (error) {
      console.error(`${file === "-" ? "<stdin>" : file}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

main(process.argv.slice(2));
