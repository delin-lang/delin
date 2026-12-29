use std::fs;
use std::path::{Path, PathBuf};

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
        let doc = delin_edit::parse(&dln).unwrap_or_else(|err| panic!("{case}: {err}"));
        let expected = delin::parse(&dln).unwrap_or_else(|err| panic!("{case}: {err}"));
        assert_eq!(doc.value(), &expected, "{case}");

        let formatted = delin_edit::format_str(&dln).unwrap_or_else(|err| panic!("{case}: {err}"));
        assert_eq!(
            delin_edit::format_str(&formatted),
            Ok(formatted.clone()),
            "{case}"
        );
        assert_eq!(delin::parse(&formatted), Ok(expected.clone()), "{case}");
        assert_eq!(
            delin_edit::render_document(&delin_edit::Document::from_value(expected.clone())),
            delin::render_value(&expected),
            "{case}"
        );
    }
}

#[test]
fn invalid() {
    for path in cases("invalid") {
        let case = path.display();
        let dln = read(&path);
        let err_data = delin::parse(&dln).unwrap_err();
        let err_edit = delin_edit::parse(&dln).unwrap_err();
        assert_eq!(err_edit.kind(), err_data.kind(), "{case}");
        assert_eq!(err_edit.span(), err_data.span(), "{case}");
        assert_eq!(err_edit.related_span(), err_data.related_span(), "{case}");
        assert!(delin_edit::format_str(&dln).is_err(), "{case}");
    }
}
