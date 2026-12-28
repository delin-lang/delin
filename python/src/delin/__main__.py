"""Delin command-line tool."""

import sys
from contextlib import suppress
from dataclasses import dataclass, field
from pathlib import Path

from . import format_json, format_str, loads, to_json

_HELP = """Usage:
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
or --write to update files in place.
"""


@dataclass
class _Command:
    name: str
    files: list[str] = field(default_factory=list)
    check: bool = False
    write: bool = False
    compact: bool = False


def _parse(args: list[str]) -> _Command:
    if not args:
        raise ValueError("missing command (see --help)")
    name = args[0]
    if name in ("-h", "--help"):
        return _Command("help")
    if name in ("-V", "--version"):
        return _Command("version")
    if name not in ("check", "fmt", "to-json", "from-json"):
        raise ValueError(f"unknown command: {name}")

    cmd = _Command(name)
    rest = iter(args[1:])
    for arg in rest:
        if arg == "--":
            cmd.files.extend(rest)
            break
        if arg in ("-h", "--help"):
            return _Command("help")
        if name == "fmt" and arg == "--check":
            cmd.check = True
        elif name == "fmt" and arg in ("-w", "--write"):
            cmd.write = True
        elif name == "to-json" and arg in ("-c", "--compact"):
            cmd.compact = True
        elif arg.startswith("-") and arg != "-":
            raise ValueError(f"{name}: unknown option {arg}")
        else:
            cmd.files.append(arg)

    if name == "fmt":
        if cmd.check and cmd.write:
            raise ValueError("fmt: --check and --write cannot be combined")
        if cmd.write and (not cmd.files or "-" in cmd.files):
            raise ValueError("fmt --write requires file paths and does not accept stdin")
        if not cmd.check and not cmd.write and len(cmd.files) > 1:
            raise ValueError("fmt accepts at most one file without --check or --write")
    elif name != "check" and len(cmd.files) > 1:
        raise ValueError(f"{name} accepts at most one file")
    return cmd


def _write_stdout(data: bytes) -> None:
    try:
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()
    except OSError:
        # Prevent a second failed flush at interpreter shutdown from changing the exit code.
        with suppress(OSError):
            sys.stdout.buffer.close()
        raise


def _process(cmd: _Command, path: str) -> None:
    data = sys.stdin.buffer.read() if path == "-" else Path(path).read_bytes()
    source = data.decode("utf-8")
    if cmd.name == "check":
        loads(source)
        return
    if cmd.name == "fmt":
        output = format_str(source)
        if cmd.check or cmd.write:
            if output != source:
                if cmd.check:
                    raise ValueError("not formatted")
                Path(path).write_bytes(output.encode("utf-8"))
            return
    elif cmd.name == "to-json":
        output = to_json(loads(source), pretty=not cmd.compact) + "\n"
    else:
        output = format_json(source)
    _write_stdout(output.encode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    """Return 0 on success, 1 for input errors or 2 for invalid arguments."""
    try:
        cmd = _parse(sys.argv[1:] if argv is None else argv)
    except ValueError as error:
        print(f"delin: {error}", file=sys.stderr)
        return 2

    if cmd.name in ("help", "version"):
        try:
            _write_stdout(_HELP.encode("utf-8") if cmd.name == "help" else b"delin 0.1.0\n")
        except OSError as error:
            print(f"delin: {error}", file=sys.stderr)
            return 1
        return 0

    status = 0
    for path in cmd.files or ["-"]:
        try:
            _process(cmd, path)
        except (OSError, ValueError) as error:
            label = "<stdin>" if path == "-" else path
            print(f"{label}: {error}", file=sys.stderr)
            status = 1
    return status


if __name__ == "__main__":
    sys.exit(main())
