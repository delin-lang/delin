use delin::{Error, ErrorKind, Position, Span, from_json, parse};

#[test]
fn error_is_pointer_sized() {
    assert_eq!(size_of::<Error>(), size_of::<usize>());
}

#[test]
fn conflicts_point_to_both_colliding_segments() {
    use ErrorKind::{DuplicateKey, PathConflict, ReopenedExplicitObject};

    for (first, second, kind, column, width, previous_width) in [
        (
            "a: 1",
            "\"a\": 2",
            DuplicateKey { key: "a".into() },
            1,
            3,
            1,
        ),
        (
            "a.b: 1",
            "a.b: 2",
            DuplicateKey { key: "b".into() },
            3,
            1,
            1,
        ),
        ("a: 1", "a.b: 2", PathConflict { key: "a".into() }, 1, 1, 1),
        ("a.b: 1", "a: 2", PathConflict { key: "a".into() }, 1, 1, 1),
        ("a: []", "a.b: 2", PathConflict { key: "a".into() }, 1, 1, 1),
        ("a.b: 1", "a: []", PathConflict { key: "a".into() }, 1, 1, 1),
        (
            "server: { http: {} }",
            "server.internal: {}",
            ReopenedExplicitObject {
                key: "server".into(),
            },
            1,
            6,
            6,
        ),
        (
            "server.internal: {}",
            "server: { http: {} }",
            ReopenedExplicitObject {
                key: "server".into(),
            },
            1,
            6,
            6,
        ),
    ] {
        let source = format!("{first}\n{second}");
        let err = parse(&source).unwrap_err();
        let span = |offset, line, len| {
            Span::new(
                Position::new(offset + column - 1, line, column),
                Position::new(offset + column - 1 + len, line, column + len),
            )
        };
        assert_eq!(err.kind(), &kind, "{source}");
        assert_eq!(err.span(), Some(span(first.len() + 1, 2, width)));
        assert_eq!(err.related_span(), Some(span(0, 1, previous_width)));
        let pad = " ".repeat(column - 1);
        assert_eq!(
            err.to_string(),
            format!(
                "{} at 2:{column}\n2 | {second}\n  | {pad}{}\nnote: previous definition here at 1:{column}\n1 | {first}\n  | {pad}{}",
                err.message(),
                "^".repeat(width),
                "^".repeat(previous_width)
            )
        );
    }
}

#[test]
fn explicit_object_has_its_own_folding_scope() {
    assert_eq!(
        parse(r#"server: { http.port: 80, http.host: "x" }"#).unwrap(),
        from_json(r#"{"server":{"http":{"port":80,"host":"x"}}}"#).unwrap()
    );
}

#[test]
fn standalone_cr_is_a_control_character_in_comments_and_block_lines() {
    for input in ["a: 1 # note\rb: 2", "\\\\some text\rmore"] {
        let err = parse(input).unwrap_err();
        assert_eq!(err.kind(), &ErrorKind::ControlChar('\r'));
        assert_eq!(
            err.span(),
            Some(Span::new(
                Position::new(11, 1, 12),
                Position::new(12, 1, 13)
            ))
        );
    }
}

#[test]
fn crlf_in_a_quoted_string_reports_only_the_cr() {
    let input = "\"a\r\nb\"";
    for err in [parse(input).unwrap_err(), from_json(input).unwrap_err()] {
        assert_eq!(err.kind(), &ErrorKind::ControlChar('\r'));
        assert_eq!(
            err.span(),
            Some(Span::new(Position::new(2, 1, 3), Position::new(3, 1, 4)))
        );
    }
}

#[test]
fn standalone_cr_advances_one_column_in_diagnostics() {
    for (input, offset, line, text) in [
        ("[1,\r@]\r\n", 4, 1, "[1, @]"),
        ("[1,\r\n 2,\r@]", 9, 2, " 2, @]"),
    ] {
        for err in [parse(input).unwrap_err(), from_json(input).unwrap_err()] {
            assert_eq!(err.kind(), &ErrorKind::UnexpectedChar('@'));
            assert_eq!(err.span().unwrap().start, Position::new(offset, line, 5));
            assert_eq!(
                err.to_string(),
                format!("{} at {line}:5\n{line} | {text}\n  |     ^", err.message())
            );
        }
    }
}

#[test]
fn syntax_errors_underline_the_unexpected_token() {
    let comma = parse("[1\n2]").unwrap_err();
    assert!(matches!(comma.kind(), ErrorKind::Syntax(_)));
    assert_eq!(
        comma.span(),
        Some(Span::new(Position::new(3, 2, 1), Position::new(4, 2, 2)))
    );
    assert!(comma.to_string().ends_with(" at 2:1\n2 | 2]\n  | ^"));

    let block = parse(r"a: \\foo").unwrap_err();
    assert_eq!(block.kind(), &ErrorKind::InvalidBlockString);
    assert_eq!(
        block.span(),
        Some(Span::new(Position::new(3, 1, 4), Position::new(5, 1, 6)))
    );
    assert_eq!(
        block.to_string(),
        "block string must start on its own line at 1:4\n1 | a: \\\\foo\n  |    ^^"
    );
}
