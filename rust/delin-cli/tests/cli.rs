use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

struct TempDir(PathBuf);

impl TempDir {
    fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("delin-{}-{name}", std::process::id()));
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn run(&self, args: &[&str], input: &str, code: i32) -> String {
        let mut child = Command::new(env!("CARGO_BIN_EXE_delin"))
            .current_dir(&self.0)
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(input.as_bytes())
            .unwrap();
        let output = child.wait_with_output().unwrap();
        assert_eq!(output.status.code(), Some(code), "{args:?}: {output:?}");
        String::from_utf8(output.stdout).unwrap()
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn check_and_fmt_only_write_when_requested() {
    let dir = TempDir::new("fmt");
    let file = dir.0.join("service.dln");
    fs::write(&file, "port:80").unwrap();
    dir.run(&["check", "service.dln"], "", 0);
    dir.run(&["check"], "[1\n2]", 1);
    assert_eq!(dir.run(&["fmt", "service.dln"], "", 0), "port: 80\n");
    dir.run(&["fmt", "--check", "service.dln"], "", 1);
    assert_eq!(fs::read_to_string(&file).unwrap(), "port:80");
    dir.run(&["fmt", "--write", "service.dln"], "", 0);
    assert_eq!(fs::read_to_string(&file).unwrap(), "port: 80\n");
    dir.run(&["fmt", "--check", "service.dln"], "", 0);
}

#[test]
fn json_commands_agree_on_files_and_stdin() {
    let dir = TempDir::new("json");
    let dln = "port: 80\n";
    let compact = "{\"port\":80}\n";
    let pretty = "{\n  \"port\": 80\n}\n";
    fs::write(dir.0.join("service.dln"), dln).unwrap();
    fs::write(dir.0.join("service.json"), compact).unwrap();
    for (file, input) in [("service.dln", ""), ("-", dln)] {
        assert_eq!(dir.run(&["to-json", file], input, 0), pretty);
        assert_eq!(dir.run(&["to-json", "--compact", file], input, 0), compact);
    }
    assert_eq!(dir.run(&["from-json", "service.json"], "", 0), dln);
    assert_eq!(dir.run(&["from-json"], pretty, 0), dln);
    for flag in ["-c", "--compact"] {
        assert_eq!(
            dir.run(&["from-json", flag, "service.json"], "", 0),
            "port:80\n"
        );
        assert_eq!(dir.run(&["from-json", flag], pretty, 0), "port:80\n");
    }
}

#[test]
fn usage_errors_are_distinct_from_missing_files() {
    let dir = TempDir::new("errors");
    dir.run(&["fmt", "--check", "--write", "service.dln"], "", 2);
    dir.run(&["to-json", "--unknown"], "", 2);
    dir.run(&["check", "missing.dln"], "", 1);
}
