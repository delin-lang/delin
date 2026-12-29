use delin::{
    Decimal, ErrorKind, Number, Object, Value, from_json, parse, render_value, to_json_pretty,
};

fn assert_json(source: &str, expected: Value) {
    assert_eq!(parse(source).unwrap(), expected, "{source}");
    assert_eq!(from_json(source).unwrap(), expected, "{source}");
}

#[test]
fn json_documents_accept_all_whitespace_and_decode_surrogate_pairs() {
    let compact = r#"{"":"\uD83D\uDE00","200":[true,null]}"#;
    let expected = from_json(r#"{"":"😀","200":[true,null]}"#).unwrap();
    let pretty = to_json_pretty(&expected);
    for input in [compact, &pretty] {
        assert_json(input, expected.clone());
    }
    assert_eq!(parse(&render_value(&expected)), Ok(expected));
    for ws in [" ", "\t", "\r", "\r\n", "\n"] {
        assert_json(
            &format!("{{\"a\":1,{ws}\"b\":2}}"),
            from_json(r#"{"a":1,"b":2}"#).unwrap(),
        );
    }
    for input in [r#""\uD800""#, r#""\uDEAD""#, r#""\uD800\u0041""#] {
        assert!(parse(input).is_err(), "{input}");
        assert!(from_json(input).is_err(), "{input}");
    }
}

#[test]
fn root_scalars_and_implicit_empty_objects() {
    for (input, expected) in [
        ("true", Value::Bool(true)),
        ("false", Value::Bool(false)),
        ("null", Value::Null),
        (r#""hello""#, Value::from("hello")),
        ("42", Value::from(42)),
    ] {
        assert_json(input, expected);
    }
    assert_eq!(parse(r"\\raw").unwrap(), Value::from("raw"));
    for input in ["", "# empty\n# still empty"] {
        assert_eq!(parse(input).unwrap(), Value::Object(Object::new()));
    }
}

#[test]
fn numeric_limits_and_float_identity() {
    assert_json("-0", Value::Number(Number::Int(0)));
    let float = Value::Number(Number::Float(Decimal::new(100.0).unwrap()));
    assert_json("1e2", float.clone());
    assert_eq!(parse(&render_value(&float)).unwrap(), float);
    for n in [i64::MIN as i128, u64::MAX as i128, i128::MIN, i128::MAX] {
        assert_json(&n.to_string(), Value::Number(Number::Int(n)));
    }
    for input in [
        "170141183460469231731687303715884105728",
        "-170141183460469231731687303715884105729",
        "1e500",
    ] {
        assert_eq!(
            parse(input).unwrap_err().kind(),
            &ErrorKind::NumberOutOfRange
        );
        assert_eq!(
            from_json(input).unwrap_err().kind(),
            &ErrorKind::NumberOutOfRange
        );
    }
}

#[test]
fn depth_counts_containers_including_the_implicit_root() {
    for (open, close) in [("[", "]"), (r#"{"a":"#, "}")] {
        let nested = |depth| format!("{}0{}", open.repeat(depth), close.repeat(depth));
        let limit = nested(128);
        assert_eq!(parse(&limit).unwrap(), from_json(&limit).unwrap());
        let too_deep = nested(129);
        assert_eq!(
            parse(&too_deep).unwrap_err().kind(),
            &ErrorKind::DepthLimitExceeded
        );
        assert_eq!(
            from_json(&too_deep).unwrap_err().kind(),
            &ErrorKind::DepthLimitExceeded
        );
    }
    parse(&format!("{}a: 0", "a.".repeat(127))).unwrap();
    assert_eq!(
        parse(&format!("{}a: 0", "a.".repeat(128)))
            .unwrap_err()
            .kind(),
        &ErrorKind::DepthLimitExceeded
    );
}

#[test]
fn strict_json_rejects_extensions_and_duplicate_keys() {
    for input in ["# comment\ntrue", "{a: 1}", "[1,]", r#"{"a":1,}"#, r"\\raw"] {
        parse(input).unwrap();
        assert!(from_json(input).is_err(), "{input}");
    }
    assert_eq!(
        from_json(r#"{"a":1,"\u0061":2}"#).unwrap_err().kind(),
        &ErrorKind::DuplicateKey { key: "a".into() }
    );
}
