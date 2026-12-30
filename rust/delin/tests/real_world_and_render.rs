use delin::{from_json, parse, render_value, render_value_compact, to_json, to_json_pretty};

#[test]
fn schema_keywords_round_trip_through_json_as_bare_keys() {
    let schema = r##"$schema: "https://json-schema.org/draft/2020-12/schema"
$ref: "#/$defs/service-id"
$defs: { service-id: { type: "string" } }
"##;
    let value = parse(schema).unwrap();
    let decoded = from_json(&to_json_pretty(&value)).unwrap();
    let rendered = render_value(&decoded);
    assert_eq!(rendered, schema);
    assert_eq!(parse(&rendered).unwrap(), value);
}

#[test]
fn compact_layout() {
    for (json, expected) in [
        (
            r#"{"server":{"tls":{"cert":"/a"}},"items":[{"id":1,"ok":true},{"id":2,"ok":false}]}"#,
            r#"server.tls.cert:"/a",items:[{id:1,ok:true},{id:2,ok:false}]"#,
        ),
        (
            r#"{"a":{"b":{}},"k":{"a":1,"b":2},"$x-y":[]}"#,
            "a.b:{},k:{a:1,b:2},$x-y:[]",
        ),
        (r#"{"a.b":{"":"x\ny"}}"#, r#""a.b"."":"x\ny""#),
        (r#"[{"a":{"b":1}}]"#, "[{a.b:1}]"),
        ("{}", "{}"),
        ("true", "true"),
    ] {
        assert_eq!(render_value_compact(&from_json(json).unwrap()), expected);
    }
}

#[test]
fn compact_round_trips_valid_fixtures() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../conformance/valid");
    if !dir.exists() && std::env::var_os("CI").is_none() {
        return;
    }
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if !path.extension().is_some_and(|ext| ext == "dln") {
            continue;
        }
        let value = parse(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let compact = render_value_compact(&value);
        assert!(!compact.contains(['\n', '\r']), "{}", path.display());
        assert!(compact.len() <= to_json(&value).len(), "{}", path.display());
        assert_eq!(parse(&compact), Ok(value), "{}", path.display());
    }
}

fn assert_render(input: &str, expected: &str) {
    let value = parse(input).unwrap();
    let rendered = render_value(&value);
    assert_eq!(rendered, expected);
    assert_eq!(parse(&rendered), Ok(value));
}

#[test]
fn inline_objects_allow_one_level_of_flat_objects() {
    assert_render("root:{a:{b:1}}", "root: { a: { b: 1 } }\n");
    assert_render("root:{a:{b:{c:1}}}", "root: {\n  a: { b: { c: 1 } }\n}\n");
}

#[test]
fn multiline_object_arrays_hug_the_brackets() {
    assert_render(
        "[{a:{b:{x:1}}},{a:{b:{x:2}}}]",
        "[{\n  a: { b: { x: 1 } }\n}, {\n  a: { b: { x: 2 } }\n}]\n",
    );
}

#[test]
fn printable_multiline_strings_use_blocks() {
    assert_render(r#""first\nsecond""#, "\\\\first\n\\\\second\n");
    assert_render(
        r#"text: "first\nsecond\n""#,
        "text:\n  \\\\first\n  \\\\second\n  \\\\\n",
    );
}

#[test]
fn empty_objects_and_quoted_keys_round_trip() {
    assert_render("{}", "{}\n");
    assert_render(
        r#"{"a-b":1,"a.b":2,"200":3,"":4}"#,
        "a-b: 1\n\"a.b\": 2\n\"200\": 3\n\"\": 4\n",
    );
}
