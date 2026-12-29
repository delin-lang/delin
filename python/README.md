# Delin for Python

`delin` parses, formats, and converts [Delin](https://delin-lang.github.io/delin/) static data files on Python 3.10 and later. It uses only the standard library at runtime.

```sh
python -m pip install delin
```

## Read and write data

```python
import delin

source = "server.port:8080 # local\nserver.tls:false\n"
config = delin.loads(source)
assert config == {"server": {"port": 8080, "tls": False}}

config["server"]["port"] = 8443
assert delin.dumps(config) == "server: { port: 8443, tls: false }\n"
```

Use `load(fp)` with a text stream or a UTF-8 binary stream. Use `dump(obj, fp)` with a text stream. Both leave the stream open.

Objects map to insertion-ordered dictionaries with string keys. Arrays map to lists. Scalars map to `str`, `bool`, `int`, `float`, and `None`. Integers must fit in a signed 128-bit value. Floats must be finite and retain a decimal point or exponent when written. Both signs of floating-point zero render as `0.0`.

## Format a document

```python
import delin

source = "server.port:8080 # local\n"
doc = delin.parse_document(source)
assert doc.implicit_root
assert doc.value["server"]["port"] == 8080
assert str(doc) == delin.format_str(source) == "server.port: 8080 # local\n"
```

Use `format_str(s)` to preserve comments, dotted paths, block strings, and the choice of root braces. Formatting collapses consecutive blank lines to one. Use `dumps(obj)` to serialize data after editing it. Nonempty root dictionaries render without braces.

Delin and JSON parsing reject duplicate keys, unpaired surrogates, and nesting beyond `MAX_DEPTH` (128). Each container counts toward the limit, including the implicit root and intermediate objects in dotted paths. A `DelinDecodeError` provides `msg`, `kind`, one-based `lineno` and `colno`, and a zero-based character offset `pos`. Printing the exception shows the source line and a caret.

## Convert JSON

```python
import delin

text = '{"port":8080,"ratio":1e2}'
data = delin.from_json(text)
assert delin.to_json(data) == '{"port":8080,"ratio":100.0}'
assert delin.format_json(text) == "port: 8080\nratio: 100.0\n"
```

`from_json(s)` requires strict JSON. `format_json(s)` converts strict JSON directly to Delin. Pass `pretty=True` to `to_json(obj)` for two-space indentation.

For command-line usage (`check`, `fmt`, `to-json`, `from-json`), use the standalone `delin-cli` tool from the [Delin](https://delin-lang.github.io/delin/) repository.
