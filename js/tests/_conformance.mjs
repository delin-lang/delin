import { readFileSync } from "node:fs";
import { format, formatJson, toJsonPretty } from "../src/index.mjs";

const args = process.argv.slice(2);
const [command] = args;
if (args.length !== 1 || !["to-json", "fmt", "from-json"].includes(command)) {
  console.error("Expected one command: to-json, fmt, or from-json");
  process.exitCode = 2;
} else {
  try {
    const input = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(0));
    if (command === "to-json") {
      process.stdout.write(toJsonPretty(input) + "\n");
    } else if (command === "fmt") {
      process.stdout.write(format(input));
    } else {
      process.stdout.write(formatJson(input));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
