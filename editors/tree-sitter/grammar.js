function stringBody($) {
  return repeat(choice(
    alias(token.immediate(prec(1, /[^\x00-\x1F"\\]+/)), $.string_content),
    $.escape_sequence,
  ));
}

module.exports = grammar({
  name: 'delin',

  extras: $ => [/[ \t\r\n]+/, $.comment],

  word: $ => $.bare_key,

  externals: $ => [
    $._nl_before_block,
    $._block_cont,
    $._block_end,
    $.block_marker,
    $._block_content,
    $._member_sep_newline,
    $._error_sentinel,
  ],

  rules: {
    document: $ => optional(choice($._root_value, $.implicit_object)),

    _root_value: $ => choice(
      $.object,
      $.array,
      $.string,
      $.integer,
      $.float,
      $.boolean,
      $.null,
      $.block_string,
    ),

    implicit_object: $ => seq(
      $.member,
      repeat(seq($._member_sep, $.member)),
      optional(','),
    ),

    object: $ => seq(
      '{',
      optional(seq($.member, repeat(seq($._member_sep, $.member)), optional(','))),
      '}',
    ),

    _member_sep: $ => choice(',', $._member_sep_newline),

    member: $ => choice(
      seq(field('key', $.path), ':', field('value', $._inline_value)),
      seq(field('key', $.path), ':', $._nl_before_block, field('value', $.block_string)),
    ),

    path: $ => seq($._key, repeat(seq(token.immediate('.'), $._immediate_key))),

    _key: $ => choice(
      $.bare_key,
      alias('true', $.bare_key),
      alias('false', $.bare_key),
      alias('null', $.bare_key),
      alias($.string, $.quoted_key),
    ),

    _immediate_key: $ => choice(
      alias(token.immediate(/[A-Za-z_$][A-Za-z0-9_$-]*/), $.bare_key),
      alias($._immediate_quoted_key, $.quoted_key),
    ),

    _immediate_quoted_key: $ => seq(token.immediate('"'), stringBody($), token.immediate('"')),

    bare_key: $ => /[A-Za-z_$][A-Za-z0-9_$-]*/,

    array: $ => seq(
      '[',
      optional(seq($._array_element, repeat(seq(',', $._array_element)), optional(','))),
      ']',
    ),

    _array_element: $ => choice($._inline_value, seq($._nl_before_block, $.block_string)),

    _inline_value: $ => choice(
      $.object,
      $.array,
      $.string,
      $.integer,
      $.float,
      $.boolean,
      $.null,
    ),

    block_string: $ => seq($.block_line, repeat(seq($._block_cont, $.block_line)), $._block_end),

    block_line: $ => seq($.block_marker, optional(alias($._block_content, $.block_content))),

    string: $ => seq('"', stringBody($), token.immediate('"')),

    escape_sequence: $ => token.immediate(seq('\\', choice(/["\\/bfnrt]/, /u[0-9a-fA-F]{4}/))),

    integer: $ => /-?(?:0|[1-9][0-9]*)/,

    float: $ => /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+(?:[eE][+-]?[0-9]+)?|[eE][+-]?[0-9]+)/,

    boolean: $ => choice('true', 'false'),

    null: $ => 'null',

    comment: $ => token(seq('#', /[^\x00-\x08\x0A-\x0C\x0E-\x1F\x7F]*/)),
  },
});
