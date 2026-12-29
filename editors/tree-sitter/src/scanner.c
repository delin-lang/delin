#include "tree_sitter/parser.h"

enum TokenType {
  NL_BEFORE_BLOCK,
  BLOCK_CONT,
  BLOCK_END,
  BLOCK_MARKER,
  BLOCK_CONTENT,
  MEMBER_SEP_NEWLINE,
  ERROR_SENTINEL,
};

void *tree_sitter_delin_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_delin_external_scanner_destroy(void *payload) {
  (void)payload;
}

unsigned tree_sitter_delin_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_delin_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

static bool is_hws(int32_t c) {
  return c == ' ' || c == '\t' || c == '\r';
}

static bool is_block_char(int32_t c) {
  return c == '\t' || (c >= 0x20 && c <= 0x7E) || c >= 0x80;
}

// Leave each comment to the grammar so lookahead never rescans a run of comments.
static void skip_plain_ws(TSLexer *lexer, bool *saw_newline) {
  while (is_hws(lexer->lookahead) || lexer->lookahead == '\n') {
    if (lexer->lookahead == '\n') *saw_newline = true;
    lexer->advance(lexer, false);
  }
}

// Reject a lone CR before the grammar can skip it as whitespace.
static bool mark_block_token(TSLexer *lexer) {
  lexer->mark_end(lexer);
  if (lexer->lookahead != '\r') return true;
  lexer->advance(lexer, false);
  return lexer->lookahead == '\n';
}

static bool scan_marker(TSLexer *lexer) {
  if (lexer->lookahead != '\\') return false;
  lexer->advance(lexer, false);
  if (lexer->lookahead != '\\') return false;
  lexer->advance(lexer, false);
  return true;
}

bool tree_sitter_delin_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  (void)payload;
  if (valid_symbols[ERROR_SENTINEL]) return false;

  if (valid_symbols[BLOCK_MARKER]) {
    while (is_hws(lexer->lookahead) || lexer->lookahead == '\n') {
      lexer->advance(lexer, true);
    }
    if (!scan_marker(lexer)) return false;
    if (!mark_block_token(lexer)) return false;
    lexer->result_symbol = BLOCK_MARKER;
    return true;
  }

  if (valid_symbols[BLOCK_CONTENT] && is_block_char(lexer->lookahead)) {
    do {
      lexer->advance(lexer, false);
    } while (is_block_char(lexer->lookahead));
    if (!mark_block_token(lexer)) return false;
    lexer->result_symbol = BLOCK_CONTENT;
    return true;
  }

  // Keep these tokens zero-width so a block's final line break can separate members.
  lexer->mark_end(lexer);
  bool saw_newline = false;

  if (valid_symbols[NL_BEFORE_BLOCK]) {
    skip_plain_ws(lexer, &saw_newline);
    if (!saw_newline || lexer->eof(lexer) || !scan_marker(lexer)) return false;
    lexer->result_symbol = NL_BEFORE_BLOCK;
    return true;
  }

  // End the block before the grammar can consume an intervening comment.
  if (valid_symbols[BLOCK_CONT] || valid_symbols[BLOCK_END]) {
    if (lexer->lookahead == '\r') {
      lexer->advance(lexer, false);
      if (lexer->lookahead != '\n') return false;
    }
    if (!lexer->eof(lexer) && lexer->lookahead != '\n') return false;
    if (valid_symbols[BLOCK_CONT] && lexer->lookahead == '\n') {
      lexer->advance(lexer, false);
      while (is_hws(lexer->lookahead)) lexer->advance(lexer, false);
      if (scan_marker(lexer)) {
        lexer->result_symbol = BLOCK_CONT;
        return true;
      }
    }
    if (!valid_symbols[BLOCK_END]) return false;
    lexer->result_symbol = BLOCK_END;
    return true;
  }

  if (valid_symbols[MEMBER_SEP_NEWLINE]) {
    skip_plain_ws(lexer, &saw_newline);
    if (!saw_newline || lexer->eof(lexer)) return false;
    if (lexer->lookahead == ',' || lexer->lookahead == '}' || lexer->lookahead == '#') return false;
    lexer->result_symbol = MEMBER_SEP_NEWLINE;
    return true;
  }
  return false;
}
