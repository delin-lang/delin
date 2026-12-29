import sys

import delin

args = sys.argv[1:]
if len(args) != 1 or args[0] not in ("to-json", "fmt", "from-json"):
    print("Expected one command: to-json, fmt, or from-json", file=sys.stderr)
    sys.exit(2)

try:
    source = sys.stdin.buffer.read().decode("utf-8")
    if args[0] == "to-json":
        output = delin.to_json(delin.loads(source), pretty=True) + "\n"
    elif args[0] == "fmt":
        output = delin.format_str(source)
    else:
        output = delin.format_json(source)
    sys.stdout.buffer.write(output.encode("utf-8"))
except ValueError as error:
    print(error, file=sys.stderr)
    sys.exit(1)
