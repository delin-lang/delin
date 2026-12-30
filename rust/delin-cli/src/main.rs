//! Zero-dependency command-line interface for Delin (`delin`).
//!
//! Supported commands:
//! - `delin check [FILE...]` — validate `.dln` syntax and conflict rules (reads `stdin` if omitted or `-`).
//! - `delin fmt [--check] [-w|--write] [FILE...]` — format `.dln` documents canonically.
//! - `delin to-json [-c|--compact] [FILE]` — convert `.dln` to RFC 8259 JSON.
//! - `delin from-json [-c|--compact] [FILE]` — convert RFC 8259 JSON to idiomatic `.dln`.
//! - `delin --help` / `-h` — print usage information.
//! - `delin --version` / `-V` — print `delin <version>`.

use std::process::ExitCode;

/// Parsed command-line tool subcommand and flags.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Command {
    Check {
        files: Vec<String>,
    },
    Fmt {
        check: bool,
        write: bool,
        files: Vec<String>,
    },
    ToJson {
        compact: bool,
        file: Option<String>,
    },
    FromJson {
        compact: bool,
        file: Option<String>,
    },
    Help,
    Version,
}

/// Parses `std::env::args` arguments (excluding `argv[0]`) into a [`Command`].
fn parse_args<I>(args: I) -> Result<Command, String>
where
    I: IntoIterator<Item = String>,
{
    let mut args = args.into_iter();
    let command = args.next().ok_or("missing command (see --help)")?;
    match command.as_str() {
        "-h" | "--help" => return Ok(Command::Help),
        "-V" | "--version" => return Ok(Command::Version),
        "check" | "fmt" | "to-json" | "from-json" => {}
        _ => return Err(format!("unknown command: {command}")),
    }

    let mut files = Vec::new();
    let mut check = false;
    let mut write = false;
    let mut compact = false;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--" => {
                files.extend(args);
                break;
            }
            "-h" | "--help" => return Ok(Command::Help),
            "--check" if command == "fmt" => check = true,
            "-w" | "--write" if command == "fmt" => write = true,
            "-c" | "--compact" if matches!(command.as_str(), "to-json" | "from-json") => {
                compact = true
            }
            flag if flag.starts_with('-') && flag != "-" => {
                return Err(format!("{command}: unknown option {flag}"));
            }
            _ => files.push(arg),
        }
    }

    match command.as_str() {
        "check" => Ok(Command::Check { files }),
        "fmt" => {
            if check && write {
                return Err("fmt: --check and --write cannot be combined".into());
            }
            if write && (files.is_empty() || files.iter().any(|file| file == "-")) {
                return Err("fmt --write requires file paths and does not accept stdin".into());
            }
            if !check && !write && files.len() > 1 {
                return Err("fmt accepts at most one file without --check or --write".into());
            }
            Ok(Command::Fmt {
                check,
                write,
                files,
            })
        }
        _ if files.len() > 1 => Err(format!("{command} accepts at most one file")),
        "to-json" => Ok(Command::ToJson {
            compact,
            file: files.pop(),
        }),
        _ => Ok(Command::FromJson {
            compact,
            file: files.pop(),
        }),
    }
}

/// Executes a parsed [`Command`], returning the process [`ExitCode`].
fn run(cmd: Command) -> ExitCode {
    match cmd {
        Command::Help => {
            println!(
                "Usage:
  delin check [FILE...]
  delin fmt [FILE]
  delin fmt --check [FILE...]
  delin fmt -w | --write FILE...
  delin to-json [-c | --compact] [FILE]
  delin from-json [-c | --compact] [FILE]
  delin -h | --help
  delin -V | --version

Omit FILE or use - to read stdin, except for fmt --write, which requires file paths.
Use -- to end option parsing.
fmt writes to stdout by default. Use --check to verify formatting
or --write to update files in place."
            );
            ExitCode::SUCCESS
        }
        Command::Version => {
            println!("delin {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Command::Check { files } => process_inputs(files, |_, src| {
            delin::parse(src).map_err(|err| err.attach_source(src).to_string())?;
            Ok(())
        }),
        Command::Fmt {
            check,
            write,
            files,
        } => process_inputs(files, |path, src| {
            let formatted =
                delin_edit::format_str(src).map_err(|err| err.attach_source(src).to_string())?;
            if check {
                if formatted != src {
                    return Err("not formatted".into());
                }
            } else if write {
                if formatted != src {
                    std::fs::write(path, formatted).map_err(|err| err.to_string())?;
                }
            } else {
                print!("{formatted}");
            }
            Ok(())
        }),
        Command::ToJson { compact, file } => {
            process_inputs(file.into_iter().collect(), |_, src| {
                let value = delin::parse(src).map_err(|err| err.attach_source(src).to_string())?;
                if compact {
                    println!("{}", delin::to_json(&value));
                } else {
                    println!("{}", delin::to_json_pretty(&value));
                }
                Ok(())
            })
        }
        Command::FromJson { compact, file } => {
            process_inputs(file.into_iter().collect(), |_, src| {
                let value =
                    delin::from_json(src).map_err(|err| err.attach_source(src).to_string())?;
                if compact {
                    println!("{}", delin::render_value_compact(&value));
                } else {
                    print!("{}", delin::render_value(&value));
                }
                Ok(())
            })
        }
    }
}

fn main() -> ExitCode {
    match parse_args(std::env::args().skip(1)) {
        Ok(cmd) => run(cmd),
        Err(msg) => {
            eprintln!("delin: {msg}");
            ExitCode::from(2)
        }
    }
}

fn process_inputs(
    mut files: Vec<String>,
    process: impl Fn(&str, &str) -> Result<(), String>,
) -> ExitCode {
    if files.is_empty() {
        files.push("-".into());
    }
    let mut status = ExitCode::SUCCESS;
    for path in files {
        let (label, input) = if path == "-" {
            ("<stdin>", std::io::read_to_string(std::io::stdin()))
        } else {
            (path.as_str(), std::fs::read_to_string(&path))
        };
        if let Err(err) = input
            .map_err(|err| err.to_string())
            .and_then(|src| process(&path, &src))
        {
            eprintln!("{label}: {err}");
            status = ExitCode::from(1);
        }
    }
    status
}
