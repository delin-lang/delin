use std::fs;
use std::path::{Path, PathBuf};

use delin::{from_json, parse, render_value};

fn cases(group: &str) -> Vec<PathBuf> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../conformance")
        .join(group);
    if !dir.exists() && std::env::var_os("CI").is_none() {
        return Vec::new();
    }
    let mut paths: Vec<_> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "dln"))
        .filter(|path| group == "invalid" || !path.to_string_lossy().ends_with(".fmt.dln"))
        .collect();
    paths.sort();
    assert!(!paths.is_empty(), "{group} cases");
    paths
}

fn read(path: &Path) -> String {
    fs::read_to_string(path).unwrap_or_else(|err| panic!("{}: {err}", path.display()))
}

#[test]
fn valid() {
    for path in cases("valid") {
        let case = path.display();
        let dln = read(&path);
        let json = read(&path.with_extension("json"));
        let expected = from_json(&json).unwrap_or_else(|err| panic!("{case}: {err}"));

        assert_eq!(parse(&dln), Ok(expected.clone()), "{case}");
        assert_eq!(parse(&render_value(&expected)), Ok(expected), "{case}");
    }
}

#[test]
fn invalid() {
    for path in cases("invalid") {
        let dln = read(&path);
        assert!(parse(&dln).is_err(), "parse accepted {}", path.display());
    }
}
