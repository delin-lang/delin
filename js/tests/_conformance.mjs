import { readFileSync } from "node:fs";
import { fromJson, parse, stringify, toJsonPretty } from "../src/index.mjs";

const args = process.argv.slice(2);
const [command] = args;
if (args.length !== 1 || !["to-json", "from-json"].includes(command)) {
  console.error("Expected one command: to-json or from-json");
  process.exitCode = 2;
} else {
  try {
    const input = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(0));
    const options = { intMode: "bigint", floatMode: "decimal", objectMode: "map" };
    if (command === "to-json") {
      process.stdout.write(toJsonPretty(parse(input, options)) + "\n");
    } else {
      process.stdout.write(stringify(fromJson(input, options)));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
