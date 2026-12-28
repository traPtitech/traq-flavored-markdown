#include "traq_markdown.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

static void check_reply(TfmBuffer reply, const char *prefix) {
    assert(reply.data != NULL && reply.len >= strlen(prefix));
    assert(memcmp(reply.data, prefix, strlen(prefix)) == 0);
    fwrite(reply.data, 1, reply.len, stdout);
    putchar('\n');
    tfm_buffer_free(reply);
}

int main(int argc, char **argv) {
    const char *expected_abi = argc > 1 ? argv[1] : TFM_ABI_ID;
    const char *loaded_abi = tfm_abi_id();
    if (loaded_abi == NULL || strcmp(loaded_abi, expected_abi) != 0) {
        fputs("traq_markdown C ABI mismatch\n", stderr);
        return 2;
    }

    const uint8_t source[] = "# Hello **Markdown** :stamp:\0!";
    const uint8_t options[] =
        "{\"document\":\"withSyntax\",\"jobs\":["
        "{\"kind\":\"plainText\",\"options\":{}},"
        "{\"kind\":\"extract\",\"options\":{}},"
        "{\"kind\":\"planReferenceEmbedding\"},"
        "{\"kind\":\"unembedReferences\"}]}";
    TfmGrammar *grammar = NULL;
    TfmParser *parser = NULL;
    TfmProcessor *processor = NULL;
    const uint8_t jobs[] =
        "{\"jobs\":[{\"kind\":\"extract\",\"options\":{}},"
        "{\"kind\":\"plainText\",\"options\":{}}]}";

    check_reply(tfm_contract(), "{\"ok\":");
    check_reply(tfm_grammar_create(NULL, 0, &grammar), "{\"ok\":null}");
    assert(grammar != NULL);
    check_reply(tfm_parser_create(grammar, options, sizeof(options) - 1, &parser), "{\"ok\":null}");
    assert(parser != NULL);

    TfmBuffer document = tfm_parse(grammar, source, sizeof(source) - 1, TFM_MODE_DOCUMENT);
    TfmBuffer syntax = tfm_parse_with_syntax(grammar, source, sizeof(source) - 1, TFM_MODE_INLINE);
    TfmBuffer invalid = tfm_parse(grammar, NULL, 0, UINT32_MAX);
    TfmBuffer ast = tfm_parse(grammar, (const uint8_t *)"**Hello**", 9, TFM_MODE_INLINE);
    tfm_grammar_free(grammar);

    TfmBuffer results = tfm_parse_prepared(parser, source, sizeof(source) - 1, TFM_MODE_DOCUMENT);
    tfm_parser_free(parser);

    check_reply(document, "TFMB");
    check_reply(syntax, "TFMR");
    check_reply(results, "TFMR");
    check_reply(invalid, "{\"error\":");

    check_reply(tfm_processor_create(jobs, sizeof(jobs) - 1, &processor), "{\"ok\":null}");
    assert(processor != NULL);
    TfmBuffer processed = tfm_process(processor, ast.data, ast.len);
    tfm_buffer_free(ast);
    tfm_processor_free(processor);
    check_reply(processed, "TFMR");
    return 0;
}
