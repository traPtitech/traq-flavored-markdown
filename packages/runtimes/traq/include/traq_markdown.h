#ifndef TRAQ_MARKDOWN_H
#define TRAQ_MARKDOWN_H

/* Generated from the Rust C ABI. Do not edit. */

#include <stdarg.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#define TFM_MODE_DOCUMENT 0u
#define TFM_MODE_INLINE 1u
#define TFM_ABI_ID "f555b7d892735cb8c7bd79e59ca3a257a8271cc45ba20755f612ed94de6aa95d"

/**
 * Opaque to the caller. All mutable parse state is local to each call.
 */
typedef struct TfmGrammar TfmGrammar;

typedef struct TfmParser TfmParser;

typedef struct TfmProcessor TfmProcessor;

/**
 * Each result owns len read-only bytes. Documents begin with TFMB,
 * composite replies with TFMR. JSON replies carry one ok or error field.
 * Results survive subsequent calls and handle destruction. Release every result,
 * including errors, exactly once with tfm_buffer_free. Never use free().
 */
typedef struct TfmBuffer {
  const uint8_t *data;
  size_t len;
} TfmBuffer;

#ifdef __cplusplus
extern "C" {
#endif // __cplusplus

/**
 * Returns a NUL-terminated ABI ID owned by the loaded library.
 * Compare it with TFM_ABI_ID before calling any other entry point.
 */
const char *tfm_abi_id(void);

/**
 * # Safety
 * Pass an unmodified buffer returned by this library exactly once, after all
 * readers have finished. A null buffer is also accepted.
 */
void tfm_buffer_free(struct TfmBuffer buffer);

/**
 * Returns contractId (SHA-256), the AST layout, grammar catalog and limits.
 */
struct TfmBuffer tfm_contract(void);

/**
 * Pass (NULL, 0) for traQ v1 or pass a GrammarConfiguration JSON object.
 * Success returns {"ok":null} and writes a new handle. Failure writes NULL.
 *
 * # Safety
 * A non-null out_grammar must point to a writable, aligned pointer slot distinct
 * from the configuration. Non-null input must be readable and immutable for
 * configuration_len bytes for the duration of this call.
 */
struct TfmBuffer tfm_grammar_create(const uint8_t *configuration,
                                    size_t configuration_len,
                                    struct TfmGrammar **out_grammar);

/**
 * # Safety
 * Pass NULL or a live grammar returned by tfm_grammar_create exactly once.
 * Wait for calls using this grammar to finish. Prepared parsers remain usable.
 */
void tfm_grammar_free(struct TfmGrammar *grammar);

/**
 * Parses raw UTF-8 Markdown, including embedded NUL bytes. Pass TFM_MODE_DOCUMENT
 * or TFM_MODE_INLINE. Returns a standalone TFMB document with UTF-8 byte spans.
 *
 * # Safety
 * Keep the grammar and source byte range live and immutable during this call.
 */
struct TfmBuffer tfm_parse(const struct TfmGrammar *grammar,
                           const uint8_t *source,
                           size_t source_len,
                           uint32_t mode);

/**
 * Parses raw UTF-8 Markdown in the given mode. Returns TFMR with the prepared
 * document and syntax sections and a JSON results array, including [] for zero jobs.
 *
 * # Safety
 * Keep the parser and source byte range live and immutable during this call.
 */
struct TfmBuffer tfm_parse_prepared(const struct TfmParser *parser,
                                    const uint8_t *source,
                                    size_t source_len,
                                    uint32_t mode);

/**
 * Parses Markdown and returns TFMR containing a TFMB document and binary syntax.
 * Uses the same source and mode as tfm_parse.
 *
 * # Safety
 * Keep the grammar and source byte range live and immutable during this call.
 */
struct TfmBuffer tfm_parse_with_syntax(const struct TfmGrammar *grammar,
                                       const uint8_t *source,
                                       size_t source_len,
                                       uint32_t mode);

/**
 * Prepares an immutable parser from ParserOptions JSON with ordered jobs
 * and a document mode of "omit", "plain", or "withSyntax".
 * Success returns {"ok":null} and writes a new handle. Failure writes NULL.
 *
 * # Safety
 * Keep the grammar and options live and immutable for this call. A non-null
 * out_parser must be a writable, aligned pointer slot distinct from both.
 */
struct TfmBuffer tfm_parser_create(const struct TfmGrammar *grammar,
                                   const uint8_t *options,
                                   size_t options_len,
                                   struct TfmParser **out_parser);

/**
 * # Safety
 * Pass NULL or a live parser returned by tfm_parser_create exactly once.
 * All calls using this parser must have completed before freeing it.
 */
void tfm_parser_free(struct TfmParser *parser);

/**
 * Evaluates one standalone TFMB document and returns a TFMR results section.
 *
 * # Safety
 * Keep the processor and document byte range live and immutable during this call.
 */
struct TfmBuffer tfm_process(const struct TfmProcessor *processor,
                             const uint8_t *document,
                             size_t document_len);

/**
 * Prepares ordered jobs for existing TFMB documents. Pass ProcessorOptions
 * JSON with a jobs array. Success writes a new handle and
 * returns {"ok":null}. Failure writes NULL.
 *
 * # Safety
 * Keep options readable and immutable during this call. A non-null out_processor
 * must be a writable, aligned pointer slot distinct from options.
 */
struct TfmBuffer tfm_processor_create(const uint8_t *options,
                                      size_t options_len,
                                      struct TfmProcessor **out_processor);

/**
 * # Safety
 * Pass NULL or a live processor returned by tfm_processor_create exactly once,
 * after all calls using it have completed.
 */
void tfm_processor_free(struct TfmProcessor *processor);

#ifdef __cplusplus
}  // extern "C"
#endif  // __cplusplus

#endif  /* TRAQ_MARKDOWN_H */
