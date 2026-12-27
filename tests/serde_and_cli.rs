use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

#[cfg(feature = "serde")]
#[test]
fn serde_round_trips_nested_variants_and_formats_leaf_values() {
    use serde::{Deserialize, Serialize};

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    struct Endpoint {
        port: u16,
        tls: bool,
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    enum Rule {
        Allow,
        Limit(u64),
        Range(i64, i128),
        Sample { rate: f64 },
    }

    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    struct Config {
        endpoint: Option<Endpoint>,
        fallback: Option<Endpoint>,
        query: String,
        rules: Vec<Rule>,
    }

    let config = Config {
        endpoint: Some(Endpoint {
            port: 443,
            tls: true,
        }),
        fallback: None,
        query: "SELECT *\nFROM events".into(),
        rules: vec![
            Rule::Allow,
            Rule::Limit(u64::MAX),
            Rule::Range(i64::MIN, i128::MAX),
            Rule::Sample { rate: 0.125 },
        ],
    };
    let text = delin::to_string(&config).unwrap();
    assert!(text.starts_with(
        r"endpoint: { port: 443, tls: true }
fallback: null
query:
  \\SELECT *
  \\FROM events
"
    ));
    assert_eq!(delin::from_str::<Config>(&text).unwrap(), config);
    let value = delin::to_value(&config).unwrap();
    assert_eq!(delin::parse_value(&text).unwrap(), value);
    assert_eq!(delin::from_value::<Config>(value).unwrap(), config);

    assert!(delin::from_str::<[u8; 2]>("[1, 2, 3]").is_err());
    assert!(delin::from_str::<[i32; 0]>("[1]").is_err());
    assert!(delin::from_str::<(i32, i32)>("[1, 2, 3]").is_err());
    assert!(delin::from_str::<Rule>("Range: [1, 2, 3]").is_err());
}

#[cfg(feature = "serde")]
#[test]
fn serde_serialization_respects_container_depth() {
    use delin::{ErrorKind, MAX_DEPTH, Value};

    let mut value = Value::Null;
    for _ in 0..MAX_DEPTH {
        value = Value::Array(vec![value]);
    }
    assert_eq!(delin::to_value(&value).unwrap(), value);
    assert!(delin::to_string(&value).is_ok());

    let too_deep = Value::Array(vec![value]);
    assert_eq!(
        delin::to_value(&too_deep).unwrap_err().kind(),
        &ErrorKind::DepthLimitExceeded
    );
    assert_eq!(
        delin::to_string(&too_deep).unwrap_err().kind(),
        &ErrorKind::DepthLimitExceeded
    );
}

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
}

#[test]
fn usage_errors_are_distinct_from_missing_files() {
    let dir = TempDir::new("errors");
    dir.run(&["fmt", "--check", "--write", "service.dln"], "", 2);
    dir.run(&["to-json", "--unknown"], "", 2);
    dir.run(&["check", "missing.dln"], "", 1);
}
