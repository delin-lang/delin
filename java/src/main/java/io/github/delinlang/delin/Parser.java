package io.github.delinlang.delin;

import static io.github.delinlang.delin.DelinException.Kind.*;

import io.github.delinlang.delin.Lexer.Token;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Recursive descent with one token of lookahead for implicit root objects. */
final class Parser {
  private final Lexer lexer;
  private Token current;
  private int lastLine;

  Parser(String source, boolean json) {
    lexer = new Lexer(source, json);
    current = lexer.next();
  }

  private Token take() {
    Token token = current;
    lastLine = lexer.line;
    current = lexer.next();
    return token;
  }

  private DelinException fail(Token token, String message) {
    return new DelinException(token.is("eof") ? UnexpectedEof : Syntax, message,
        lexer.source, token.start, token.end, null);
  }

  private void checkDepth(Token token, int depth) {
    if (depth > Delin.MAX_DEPTH) {
      throw new DelinException(DepthLimitExceeded, "maximum nesting depth exceeded",
          lexer.source, token.start, token.end, null);
    }
  }

  Value parse() {
    if (!lexer.json && current.is("eof")) return Value.object(new LinkedHashMap<>());
    Token first = take();
    if (!lexer.json && (first.is("bare") || first.is("quoted"))
        && (current.is(":") || current.is(".") && first.end == current.start)) {
      return object(1, first);
    }
    Value root = value(first, 0);
    if (!current.is("eof")) throw fail(current, "expected end of input");
    return root;
  }

  private Value value(Token token, int depth) {
    switch (token.kind) {
      case "{":
        checkDepth(token, depth + 1);
        return object(depth + 1, null);
      case "[":
        checkDepth(token, depth + 1);
        List<Value> values = new ArrayList<>();
        while (!current.is("]")) {
          values.add(value(take(), depth + 1));
          separator("]");
        }
        take();
        return Value.array(values);
      case "bare":
        switch (token.value.asString()) {
          case "true": return Value.of(true);
          case "false": return Value.of(false);
          case "null": return Value.NULL;
          default: throw fail(token, "expected a value");
        }
      case "quoted":
      case "block":
      case "number":
        return token.value;
      default:
        throw fail(token, "expected a value");
    }
  }

  private void separator(String closing) {
    if (current.is(",")) {
      take();
      if (lexer.json && current.is(closing)) throw fail(current, "unexpected trailing comma");
    } else if (!current.is(closing)) {
      if (closing.equals("]") || lexer.json) throw fail(current, "expected a comma or " + closing);
      if (current.line == lastLine) throw fail(current, "expected a comma or line break");
    }
  }

  private Value object(int depth, Token first) {
    String closing = first == null ? "}" : "eof";
    Scope root = new Scope();
    while (first != null || !current.is(closing)) {
      Token key = first == null ? take() : first;
      first = null;
      int level = depth;
      Scope scope = root;
      while (true) {
        if (!key.is("quoted") && (lexer.json || !key.is("bare"))) throw fail(key, "expected a key");
        if (!current.is(".")) break;
        if (key.end != current.start) throw fail(current, "expected '.' immediately after key");
        checkDepth(current, ++level);
        Token dot = take();
        if (dot.end != current.start) throw fail(current, "expected key immediately after '.'");
        scope = scope.insert(key, null).children;
        key = take();
      }
      if (!current.is(":")) throw fail(current, "expected ':' after key");
      take();
      scope.insert(key, value(take(), level));
      separator(closing);
    }
    if (closing.equals("}")) take();
    return root.finish();
  }

  // A null Java value denotes an implicit prefix. Explicit objects close their
  // scope before insertion, so only prefixes can accept additional children.
  private final class Definition {
    final Token token;
    final Value value;
    final Scope children;

    Definition(Token token, Value value) {
      this.token = token;
      this.value = value;
      children = value == null ? new Scope() : null;
    }

    boolean object() {
      return children != null || value.kind() == Value.Kind.OBJECT;
    }
  }

  private final class Scope {
    final Map<String, Definition> entries = new LinkedHashMap<>();

    Definition insert(Token token, Value value) {
      String key = token.value.asString();
      Definition old = entries.get(key);
      if (old == null) {
        Definition added = new Definition(token, value);
        entries.put(key, added);
        return added;
      }
      if (old.children != null && value == null) return old;
      boolean object = value == null || value.kind() == Value.Kind.OBJECT;
      DelinException.Kind kind;
      if (lexer.json || old.children == null && value != null && old.object() == object) {
        kind = DuplicateKey;
      } else if (old.object() && object) {
        kind = ReopenedExplicitObject;
      } else {
        kind = PathConflict;
      }
      throw new DelinException(kind, kind + " at key " + Renderer.quote(key),
          lexer.source, token.start, token.end,
          new DelinException.Span(lexer.source, old.token.start, old.token.end));
    }

    Value finish() {
      Map<String, Value> result = new LinkedHashMap<>();
      entries.forEach((key, def) ->
          result.put(key, def.children == null ? def.value : def.children.finish()));
      return Value.object(result);
    }
  }
}
