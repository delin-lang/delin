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
    assert_eq!(
        delin::to_string_compact(&Rule::Sample { rate: 0.125 }).unwrap(),
        "Sample.rate:0.125"
    );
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
    assert_eq!(delin::parse(&text).unwrap(), value);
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
