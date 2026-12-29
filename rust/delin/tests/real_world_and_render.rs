use delin::{from_json, parse, render_value, to_json_pretty};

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
