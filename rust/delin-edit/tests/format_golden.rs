use std::fs;
use std::path::Path;

use delin::from_json;
use delin_edit::{Document, format_str, parse, render_document};

#[test]
fn golden_files() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut paths: Vec<_> = fs::read_dir(root.join("tests/golden"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.to_string_lossy().ends_with(".fmt.dln"))
        .collect();
    paths.sort();
    assert_eq!(paths.len(), 24);

    for path in paths {
        let stem = path
            .file_name()
            .unwrap()
            .to_str()
            .unwrap()
            .strip_suffix(".fmt.dln")
            .unwrap();
        let golden = fs::read_to_string(&path).unwrap();
        assert_eq!(format_str(&golden), Ok(golden.clone()), "{stem}");
        let doc = parse(&golden).unwrap();
        assert_eq!(
            render_document(&Document::from_value(doc.value().clone())),
            delin::render_value(doc.value()),
            "{stem}"
        );

        let source = root
            .join("../../conformance/valid")
            .join(format!("{stem}.dln"));
        if source.exists() {
            let raw = fs::read_to_string(source).unwrap();
            assert_eq!(format_str(&raw), Ok(golden), "{stem}");
            assert_eq!(delin::parse(&raw), Ok(doc.into_value()), "{stem}");
        }
    }
}

#[test]
fn explicit_root_braces_are_preserved() {
    assert_format(
        r#"{"":"\uD83D\uDE00","200":[true,null]}"#,
        "{ \"\": \"😀\", \"200\": [true, null] }\n",
    );
}

#[test]
fn sparse_service_paths_preserve_comments_and_one_blank_line() {
    let source = r#"# listeners
server.http: {port:80} # public


server.internal: # private
  {port:8080}
a.b.c: "value"
# end"#;
    let doc = parse(source).unwrap();
    assert_eq!(
        doc.value(),
        &from_json(
            r#"{"server":{"http":{"port":80},"internal":{"port":8080}},"a":{"b":{"c":"value"}}}"#
        )
        .unwrap()
    );
    let rendered = render_document(&doc);
    assert_eq!(
        rendered,
        r#"# listeners
server.http: { port: 80 } # public

server.internal: # private
  { port: 8080 }
a.b.c: "value"
# end
"#
    );
    let reparsed = parse(&rendered).unwrap();
    assert_eq!(reparsed.value(), doc.value());
    assert_eq!(render_document(&reparsed), rendered);
}

#[test]
fn only_dots_outside_quotes_fold_paths() {
    let input = r#""a"."b": 1
"a.b": 1"#;
    let expected = from_json(r#"{"a":{"b":1},"a.b":1}"#).unwrap();
    assert_eq!(delin::parse(input).unwrap(), expected);
    assert_eq!(format_str(input).unwrap(), "a.b: 1\n\"a.b\": 1\n");
}

fn assert_format(input: &str, expected: &str) {
    let formatted = format_str(input).unwrap();
    assert_eq!(formatted, expected);
    assert_eq!(
        delin::parse(&formatted).unwrap(),
        delin::parse(input).unwrap()
    );
    assert_eq!(format_str(&formatted).unwrap(), formatted);
}

#[test]
fn catalog_preserves_raw_lines_and_keeps_comments_out_of_strings() {
    let catalog = r#"table.events: {
  columns: [
    { name: "time", data_type: "timestamp" },
    {
      name: "service"
      data_type: "string"
      index: { kind: "btree", options: { unique: false } }
    },
  ]
  order_by: ["service", "time"]
}
view.recent: {
  sql:
    \\SELECT service, time
    \\FROM events
    \\
  pattern:
    \\\d+\.\d+
}
a: "x\ny" # note
"#;
    assert_format(catalog, catalog);
    let value = delin::parse(catalog).unwrap();
    let view = value.get("view").unwrap().get("recent").unwrap();
    assert_eq!(
        view.get("sql").unwrap().as_str(),
        Some("SELECT service, time\nFROM events\n")
    );
    assert_eq!(view.get("pattern").unwrap().as_str(), Some(r"\d+\.\d+"));
    assert_eq!(value.get("a").unwrap().as_str(), Some("x\ny"));
}

#[test]
fn inline_objects_allow_one_level_of_flat_objects() {
    let volumes = "volumes: [\n  { name: \"config\", configMap: { name: \"config\" } },\n]\n";
    assert_format(volumes, volumes);
    let placement =
        "placement: { capacityClassRef: { name: \"data-query-v1\" }, exclusive: true }\n";
    assert_format(placement, placement);

    assert_format("{ a: { b: { c: 1 } } }", "{\n  a: { b: { c: 1 } }\n}\n");
    assert_format(
        "root: { a: { b: { c: 1 } } }",
        "root: {\n  a: { b: { c: 1 } }\n}\n",
    );
    assert_format(
        "placement: { capacityClassRef: { name: \"data-query-production-v1\" }, exclusive: true }",
        "placement: {\n  capacityClassRef: { name: \"data-query-production-v1\" }\n  exclusive: true\n}\n",
    );
    assert_format(
        "{ a: { b: 1 # note\n} }",
        "{\n  a: {\n    b: 1 # note\n  }\n}\n",
    );
}

#[test]
fn nested_object_arrays_hug_at_each_level() {
    assert_format(
        "groups: [{nodes:[{http:{listen:{port:80}}},{http:{listen:{port:81}}}]},{nodes:[{http:{listen:{port:82}}},{http:{listen:{port:83}}}]}]",
        "groups: [{
  nodes: [{
    http: { listen: { port: 80 } }
  }, {
    http: { listen: { port: 81 } }
  }]
}, {
  nodes: [{
    http: { listen: { port: 82 } }
  }, {
    http: { listen: { port: 83 } }
  }]
}]
",
    );
}

#[test]
fn element_trivia_or_inline_objects_require_separate_brackets() {
    for (separator, expected) in [("\n# next\n", "  # next\n"), ("\n\n", "\n")] {
        assert_format(
            &format!("[{{a:{{b:{{x:1}}}}}},{separator}{{a:{{b:{{x:2}}}}}}]"),
            &format!(
                "[\n  {{\n    a: {{ b: {{ x: 1 }} }}\n  }},\n{expected}  {{\n    a: {{ b: {{ x: 2 }} }}\n  }},\n]\n"
            ),
        );
    }
    assert_format(
        "[{a:{b:{x:1}}},{a:2}]",
        "[\n  {\n    a: { b: { x: 1 } }\n  },\n  { a: 2 },\n]\n",
    );
}

#[test]
fn raw_array_separators_never_become_string_content() {
    let input = r"[
\\first
,
\\second
]";
    assert_format(
        input,
        r"[
  \\first
  ,
  \\second
]
",
    );
    assert_eq!(
        delin::parse(input).unwrap(),
        from_json(r#"["first","second"]"#).unwrap()
    );
}
