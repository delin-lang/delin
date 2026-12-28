import io
import math
import pickle
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

import delin
from delin.__main__ import main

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

    def test_invalid_python_values(self):
        for encode in (delin.dumps, delin.to_json):
            for value in (2**127, -(2**127) - 1, math.inf, -math.inf, math.nan, "\ud800\n"):
                with self.subTest(value=value), self.assertRaises(ValueError):
                    encode({"a": [value]})
            for value in ({1: "key"}, b"bytes", {"set"}):
                with self.subTest(value=value), self.assertRaises(TypeError):
                    encode(value)

    def test_json_and_delin_share_scalar_rules(self):
        for newline in ("\r", "\r\n", "\n"):
            source = '{"":' + newline + r'"\uD83D\uDE00","ratio":3.0}'
            for decode in (delin.loads, delin.from_json):
                self.assertEqual(decode(source), {"": "😀", "ratio": 3.0})
            self.assertEqual(delin.format_json(source), '"": "😀"\nratio: 3.0\n')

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

        path = "a." * (limit - 1) + "b"
        self.assertEqual(delin.format_str(path + ":0"), path + ": 0\n")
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
        self.assertEqual((error.lineno, error.colno, error.pos), (3, 9, source.rindex('"😀"')))
        self.assertEqual(error.msg, 'duplicate key "😀"')
        self.assertEqual(
            str(error),
            'duplicate key "😀" at 3:9\n3 | \t"😀":1, "😀":2}\n  | \t       ^^^\n'
            'note: previous definition here at 3:2\n3 | \t"😀":1, "😀":2}\n  | \t^^^',
        )
        unpickled = pickle.loads(pickle.dumps(error))
        self.assertEqual(str(unpickled), str(error))
        self.assertEqual(
            (unpickled.msg, unpickled.kind, unpickled.pos, unpickled.lineno, unpickled.colno),
            (error.msg, error.kind, error.pos, error.lineno, error.colno),
        )


class Layout(unittest.TestCase):
    def assert_format(self, source, expected):
        self.assertEqual(delin.format_str(source), expected)
        self.assertEqual(delin.format_str(expected), expected)
        self.assertEqual(delin.loads(expected), delin.loads(source))

    def test_root_disambiguation(self):
        doc = delin.parse_document('# top\ntrue."a.b":1\nnull:false')
        self.assertIsInstance(doc, delin.Document)
        self.assertTrue(doc.implicit_root)
        self.assertEqual(doc.value, {"true": {"a.b": 1}, "null": False})
        self.assertEqual(str(doc), '# top\ntrue."a.b": 1\nnull: false\n')
        self.assertFalse(delin.parse_document("true").implicit_root)
        self.assert_format(" \r\n\t\n", "")
        self.assert_format('# top\n{"a":1}# end', "# top\n{ a: 1 } # end\n")
        self.assertEqual(delin.dumps({}), "{}\n")
        for source in ("a .b:1", "a. b:1", "a:1 b:2", "a:1,,b:2", "# bad\x7f", "\\\\bad\x01"):
            with self.subTest(source=source), self.assertRaises(delin.DelinDecodeError):
                delin.loads(source)

    def test_comments_around_separators(self):
        self.assert_format(
            "a # before\n: # after\n [1 # one\n, # two\n2, # end\n# tail\n]",
            "a: # before\n  # after\n  [\n    1, # one\n    # two\n    2, # end\n    # tail\n  ]\n",
        )
        self.assert_format(
            "[{# a\nx:1}, # next\n{# b\nx:2}]",
            "[\n  {\n    # a\n    x: 1\n  }, # next\n  {\n    # b\n    x: 2\n  },\n]\n",
        )

    def test_raw_lines_and_comments(self):
        self.assert_format(
            '[\r\n\\\\one#\r,\n"two\\nthree",\n\\\\last\n]',
            "[\n  \\\\one#\n  ,\n  \\\\two\n  \\\\three\n  ,\n  \\\\last\n]\n",
        )
        self.assert_format('a:"x\\ny"# note', 'a: "x\\ny" # note\n')
        self.assert_format('"x\\ny"# note', '"x\\ny" # note\n')
        self.assert_format('["x\\ny",# note\n]', '[\n  "x\\ny", # note\n]\n')
        self.assertEqual(delin.dumps("a\n"), "\\\\a\n\\\\\n")
        self.assertEqual(delin.dumps("a\r\n"), '"a\\r\\n"\n')

    def test_inline_limits(self):
        self.assert_format("{a:{b:{c:1}}}", "{\n  a: { b: { c: 1 } }\n}\n")
        self.assert_format("[[1],[],{}]", "[\n  [1],\n  [],\n  {},\n]\n")
        text = "😀" * 73
        self.assert_format(f'a:["{text}"]', f'a: ["{text}"]\n')
        self.assert_format(f'a:["{text}x"]', f'a: [\n  "{text}x",\n]\n')


class CommandLineTool(unittest.TestCase):
    def invoke(self, *args, data=b"", status=0):
        stdin = io.TextIOWrapper(io.BytesIO(data))
        stdout = io.TextIOWrapper(io.BytesIO(), encoding="ascii", newline="\r\n")
        stderr = io.StringIO()
        with patch.object(sys, "stdin", stdin), redirect_stdout(stdout), redirect_stderr(stderr):
            result = main(list(args))
        self.assertEqual(result, status, stderr.getvalue())
        self.assertEqual(bool(stderr.getvalue()), status != 0)
        return stdout.buffer.getvalue()

    def test_standard_streams(self):
        self.assertEqual(self.invoke("fmt", "-", data='a:"Ω"\r\n'.encode()), 'a: "Ω"\n'.encode())
        self.assertEqual(self.invoke("to-json", data=b"a:1"), b'{\n  "a": 1\n}\n')
        self.assertEqual(self.invoke("to-json", "-c", data=b"a:1"), b'{"a":1}\n')
        self.assertEqual(self.invoke("from-json", data=b'{"a":1}'), b"a: 1\n")
        self.assertEqual(self.invoke("check", data=b"a:1"), b"")
        self.invoke("check", data=b"# \xff", status=1)
        self.invoke("fmt", "--check", data=b"a: 1\r\n", status=1)
        self.invoke("fmt", "--check", data=b"a: 1\n")

    def test_file_modes_and_separator(self):
        with (
            patch.object(Path, "read_bytes", return_value=b"a:1"),
            patch.object(Path, "write_bytes", autospec=True) as write,
        ):
            self.invoke("fmt", "--check", "--", "-a.dln", status=1)
            write.assert_not_called()
            self.invoke("fmt", "-w", "--", "-a.dln")
            write.assert_called_once_with(Path("-a.dln"), b"a: 1\n")
        with patch.object(Path, "read_bytes", return_value=b"# \xff"):
            self.invoke("check", "bad.dln", status=1)

    def test_usage(self):
        self.assertEqual(self.invoke("-V"), b"delin 0.1.0\n")
        self.assertEqual(self.invoke("fmt", "-h"), self.invoke("--help"))
        for args in (
            (),
            ("check", "-c"),
            ("fmt", "-w", "-"),
            ("fmt", "--check", "--write", "a"),
            ("fmt", "a", "b"),
            ("from-json", "a", "b"),
        ):
            with self.subTest(args=args):
                self.invoke(*args, status=2)


@unittest.skipUnless(SUITE.is_dir(), "shared fixtures require the repository checkout")
class Conformance(unittest.TestCase):
    def test_valid(self):
        inputs = sorted(
            p for p in (SUITE / "valid").glob("*.dln") if not p.name.endswith(".fmt.dln")
        )
        self.assertTrue(inputs)
        for path in inputs:
            with self.subTest(case=path.stem):
                source = path.read_bytes().decode()
                expected = path.with_suffix(".json").read_bytes()
                formatted = delin.format_str(source)
                self.assertEqual(formatted.encode(), path.with_suffix(".fmt.dln").read_bytes())
                self.assertEqual(delin.format_str(formatted), formatted)
                for text in (source, formatted, delin.format_json(expected.decode())):
                    actual = delin.to_json(delin.loads(text), pretty=True) + "\n"
                    self.assertEqual(actual.encode(), expected)

    def test_invalid(self):
        inputs = sorted((SUITE / "invalid").glob("*.dln"))
        self.assertTrue(inputs)
        for path in inputs:
            with self.subTest(case=path.stem), self.assertRaises(delin.DelinDecodeError):
                delin.loads(path.read_bytes().decode())


if __name__ == "__main__":
    unittest.main()
