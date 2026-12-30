import io
import math
import pickle
import unittest
from enum import Enum
from pathlib import Path

import delin

SUITE = Path(__file__).resolve().parents[2] / "conformance"


class Package(unittest.TestCase):
    def test_type_marker(self):
        self.assertTrue((Path(delin.__file__).parent / "py.typed").is_file())


class Values(unittest.TestCase):
    def test_streams_and_order(self):
        source = 'z.b: true\na: "Ω"\nz.a: false'
        value = delin.load(io.BytesIO(source.encode()))
        self.assertEqual(delin.load(io.StringIO(source)), value)
        self.assertEqual(delin.to_json(value), '{"z":{"b":true,"a":false},"a":"Ω"}')
        output = io.StringIO()
        self.assertIsNone(delin.dump(value, output))
        self.assertEqual(output.getvalue(), 'z: { b: true, a: false }\na: "Ω"\n')
        with self.assertRaises(UnicodeDecodeError):
            delin.load(io.BytesIO(b"# \xff"))

    def test_numeric_kinds_and_spelling(self):
        source = "[true,false,-0,-0.0,1e2,1e+20,1e-05,1e-4,5e-324]"
        expected = "[true,false,0,0.0,100.0,1e20,1e-5,0.0001,5e-324]"
        for decode in (delin.loads, delin.from_json):
            values = decode(source)
            self.assertEqual([type(v) for v in values], [bool, bool, int] + [float] * 6)
            self.assertEqual(delin.to_json(values), expected)
            self.assertEqual(delin.dumps(values), expected.replace(",", ", ") + "\n")

    def test_numeric_limits(self):
        low, high = -(2**127), 2**127 - 1
        for decode in (delin.loads, delin.from_json):
            self.assertEqual(decode(f"[{low},{high}]"), [low, high])
            for text in (str(low - 1), str(high + 1), "9" * 5000, "1e500", "-1e500"):
                with self.subTest(text=text[:40]), self.assertRaises(delin.DelinDecodeError) as ctx:
                    decode(text)
                self.assertEqual(ctx.exception.kind, "NumberOutOfRange")

    def test_compact(self):
        value = {
            "server": {"tls": {"cert": "/a"}},
            "items": [{"id": 1, "ok": True}, {"id": 2, "ok": False}],
        }
        output = io.StringIO()
        delin.dump(value, output, compact=True)
        self.assertEqual(
            output.getvalue(), 'server.tls.cert:"/a",items:[{id:1,ok:true},{id:2,ok:false}]'
        )
        for obj, expected in (
            ({"a": {"b": {}}, "k": {"a": 1, "b": 2}, "$x-y": []}, "a.b:{},k:{a:1,b:2},$x-y:[]"),
            ({"a.b": {"": "x\ny"}}, r'"a.b"."":"x\ny"'),
            ([{"a": {"b": 1}}], "[{a.b:1}]"),
            ({}, "{}"),
            (True, "true"),
        ):
            self.assertEqual(delin.dumps(obj, compact=True), expected)

    def test_compact_folded_depth(self):
        value = 0
        for _ in range(delin.MAX_DEPTH):
            value = {"a": value}
        self.assertEqual(delin.dumps(value, compact=True), "a." * (delin.MAX_DEPTH - 1) + "a:0")
        with self.assertRaises(ValueError):
            delin.dumps({"a": value}, compact=True)

    def test_invalid_python_values(self):
        for encode in (delin.dumps, delin.to_json, lambda obj: delin.dumps(obj, compact=True)):
            for value in (2**127, -(2**127) - 1, math.inf, -math.inf, math.nan, "\ud800\n"):
                with self.subTest(value=value), self.assertRaises(ValueError):
                    encode({"a": [value]})
            for value in ({1: "key"}, b"bytes", {"set"}):
                with self.subTest(value=value), self.assertRaises(TypeError):
                    encode(value)

    def test_json_and_delin_share_scalar_rules(self):
        for ws in (" ", "\t", "\r", "\r\n", "\n"):
            source = '{"":' + ws + r'"\uD83D\uDE00","ratio":3.0}'
            for decode in (delin.loads, delin.from_json):
                self.assertEqual(decode('{"a":1,' + ws + '"b":2}'), {"a": 1, "b": 2})
                self.assertEqual(decode(source), {"": "😀", "ratio": 3.0})
            self.assertEqual(delin.dumps(delin.from_json(source)), '"": "😀"\nratio: 3.0\n')

        invalid = (
            r'"\uDC00"',
            r'"\uD800\u0041"',
            r'"\u12"',
            r'"\x20"',
            '"\ud800"',
            '"\t"',
            '"unfinished',
            "\ufeffnull",
            "+1",
            ".5",
            "1.",
            "1e",
            "1_2",
            "01",
            "NaN",
            "Infinity",
        )
        for text in invalid:
            for decode in (delin.loads, delin.from_json):
                with (
                    self.subTest(text=text, decode=decode),
                    self.assertRaises(delin.DelinDecodeError),
                ):
                    decode(text)

    def test_standalone_cr(self):
        for source in ("a: 1 # note\rb: 2", "\\\\one\r\\\\two"):
            with self.assertRaises(delin.DelinDecodeError) as ctx:
                delin.loads(source)
            error = ctx.exception
            self.assertEqual(error.kind, "ControlChar")
            self.assertEqual(error.msg, "unescaped control character U+000D")
            pos = source.index("\r")
            self.assertEqual((error.lineno, error.colno, error.pos), (1, pos + 1, pos))
        self.assertEqual(delin.loads("\\\\one\r\n\r\\\\two"), "one\ntwo")

    def test_json_rejects_extensions(self):
        for text in (
            "",
            "# comment\n1",
            "{a:1}",
            "a.b:2",
            "[1,]",
            '{"a":1,}',
            r"\\raw",
            '{"a":1\n"b":2}',
            '{"a"."b":2}',
        ):
            with self.subTest(text=text):
                delin.loads(text)
                with self.assertRaises(delin.DelinDecodeError):
                    delin.from_json(text)
        with self.assertRaises(delin.DelinDecodeError) as ctx:
            delin.from_json(r'{"a":1,"\u0061":{}}')
        self.assertEqual(ctx.exception.kind, "DuplicateKey")

    def test_depth_includes_implicit_root_and_folded_paths(self):
        limit = delin.MAX_DEPTH
        for left, right in (("[", "]"), ('{"a":', "}")):
            source = left * limit + "0" + right * limit
            value = delin.from_json(source)
            self.assertEqual(delin.loads(delin.dumps(value)), value)
            self.assertEqual(delin.to_json(value), source)
            for decode in (delin.loads, delin.from_json):
                with self.assertRaises(delin.DelinDecodeError) as ctx:
                    decode(left + source + right)
                self.assertEqual(ctx.exception.kind, "DepthLimitExceeded")
            for encode in (delin.dumps, delin.to_json):
                with self.assertRaises(ValueError):
                    encode([value])

        for child in ([], {}, {"a": "x\ny"}):
            nested = child
            for _ in range(limit):
                nested = [nested]
            with self.assertRaises(ValueError):
                delin.dumps(nested)

        path = "a." * (limit - 1) + "b"
        folded = delin.loads(path + ":0")
        self.assertEqual(delin.loads(delin.dumps(folded)), folded)
        for text in (path + ".c:0", path + ":[]"):
            with self.assertRaises(delin.DelinDecodeError) as ctx:
                delin.loads(text)
            self.assertEqual(ctx.exception.kind, "DepthLimitExceeded")

    def test_conflict_kinds_and_locations(self):
        for source, kind in (
            ('a.b:1\na."b":2', "DuplicateKey"),
            ("a:[]\na.b:1", "PathConflict"),
            ("a.b:1\na:2", "PathConflict"),
            ("a:{}\na.b:1", "ReopenedExplicitObject"),
            ("a.b:1\na:{}", "ReopenedExplicitObject"),
        ):
            with self.subTest(source=source), self.assertRaises(delin.DelinDecodeError) as ctx:
                delin.loads(source)
            self.assertEqual(ctx.exception.kind, kind)

        source = '# Ω\r\n{\r\t"😀":1, "😀":2}'
        with self.assertRaises(delin.DelinDecodeError) as ctx:
            delin.loads(source)
        error = ctx.exception
        self.assertEqual((error.lineno, error.colno, error.pos), (2, 11, source.rindex('"😀"')))
        self.assertEqual(error.msg, 'duplicate key "😀"')
        self.assertEqual(
            str(error),
            'duplicate key "😀" at 2:11\n2 | { \t"😀":1, "😀":2}\n  |   \t       ^^^\n'
            'note: previous definition here at 2:4\n2 | { \t"😀":1, "😀":2}\n  |   \t^^^',
        )
        unpickled = pickle.loads(pickle.dumps(error))
        self.assertEqual(str(unpickled), str(error))
        self.assertEqual(
            (unpickled.msg, unpickled.kind, unpickled.pos, unpickled.lineno, unpickled.colno),
            (error.msg, error.kind, error.pos, error.lineno, error.colno),
        )

    def test_keys_and_comments(self):
        class Key(str, Enum):
            PORT = "port"

        value = {"server": {Key.PORT: 80}}
        text = delin.dumps(value)
        self.assertEqual(text, "server: { port: 80 }\n")
        self.assertEqual(delin.loads(text), value)

        self.assertEqual(
            delin.loads('# top\ntrue."a.b":1\nnull:false'), {"true": {"a.b": 1}, "null": False}
        )
        self.assertIs(delin.loads("true"), True)
        self.assertEqual(delin.loads(" \r\n\t\n"), {})
        self.assertEqual(delin.loads("# comment"), {})
        for source in ("a .b:1", "a. b:1", "a:1 b:2", "a:1,,b:2"):
            with self.subTest(source=source), self.assertRaises(delin.DelinDecodeError):
                delin.loads(source)
        for source, kind in (
            ("# bad\x7f", "ControlChar"),
            ("1 # bad\ud800", "UnexpectedChar"),
            ("\\\\bad\x01", "ControlChar"),
            (r"a: \\inline", "InvalidBlockString"),
        ):
            with self.subTest(source=source), self.assertRaises(delin.DelinDecodeError) as ctx:
                delin.loads(source)
            self.assertEqual(ctx.exception.kind, kind)


class Layout(unittest.TestCase):
    def test_roots_and_blocks(self):
        self.assertEqual(delin.dumps({}), "{}\n")
        self.assertEqual(delin.dumps("a\n"), "\\\\a\n\\\\\n")
        self.assertEqual(delin.dumps("a\r\n"), '"a\\r\\n"\n')
        self.assertEqual(delin.dumps({"a": "x\ny"}), "a:\n  \\\\x\n  \\\\y\n")
        self.assertEqual(delin.dumps(["x\ny", 1]), "[\n  \\\\x\n  \\\\y\n  ,\n  1,\n]\n")

    def test_inline_limits(self):
        self.assertEqual(delin.dumps({"a": {"b": {"c": 1}}}), "a: { b: { c: 1 } }\n")
        self.assertEqual(delin.dumps([[1], [], {}]), "[\n  [1],\n  [],\n  {},\n]\n")
        text = "😀" * 73
        self.assertEqual(delin.dumps({"a": [text]}), f'a: ["{text}"]\n')
        self.assertEqual(delin.dumps({"a": [text + "x"]}), f'a: [\n  "{text}x",\n]\n')

    def test_hugged_objects(self):
        value = [{"a": [[1]]}, {"b": [[2]]}]
        self.assertEqual(
            delin.dumps(value),
            "[{\n  a: [\n    [1],\n  ]\n}, {\n  b: [\n    [2],\n  ]\n}]\n",
        )


@unittest.skipUnless(SUITE.is_dir(), "shared fixtures require the repository checkout")
class Conformance(unittest.TestCase):
    def test_valid(self):
        inputs = sorted((SUITE / "valid").glob("*.dln"))
        self.assertTrue(inputs)
        for path in inputs:
            with self.subTest(case=path.stem):
                source = path.read_bytes().decode()
                expected = path.with_suffix(".json").read_bytes().decode()
                value = delin.loads(source)
                self.assertEqual(delin.to_json(value, pretty=True) + "\n", expected)
                compact = delin.dumps(value, compact=True)
                self.assertEqual(delin.loads(compact), value)
                self.assertNotRegex(compact, r"[\r\n]")
                self.assertLessEqual(len(compact.encode()), len(delin.to_json(value).encode()))
                encoded = delin.dumps(value)
                decoded = delin.loads(encoded)
                self.assertEqual(decoded, value)
                self.assertEqual(delin.dumps(decoded), encoded)
                converted = delin.dumps(delin.from_json(expected))
                self.assertEqual(
                    delin.to_json(delin.loads(converted), pretty=True) + "\n", expected
                )

    def test_invalid(self):
        inputs = sorted((SUITE / "invalid").glob("*.dln"))
        self.assertTrue(inputs)
        for path in inputs:
            with self.subTest(case=path.stem), self.assertRaises(delin.DelinDecodeError):
                delin.loads(path.read_bytes().decode())


if __name__ == "__main__":
    unittest.main()
