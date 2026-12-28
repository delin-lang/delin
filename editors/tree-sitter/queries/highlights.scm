(bare_key) @property
(quoted_key) @property
((bare_key) @property.builtin
  (#match? @property.builtin "^\\$"))

(string) @string
(block_content) @string
(block_marker) @punctuation.special
(escape_sequence) @string.escape

(integer) @number
(float) @number.float
(boolean) @boolean
(null) @constant.builtin
(comment) @comment

["{" "}" "[" "]"] @punctuation.bracket
[":" "," "."] @punctuation.delimiter
