use markdown_definitions::PluginDeclaration as Declaration;
use markdown_parser::GrammarBuilder;
use markdown_parser::NodeData;
use markdown_parser::NodeInput;
use markdown_parser::NodeRole;
use markdown_parser::ParseError;
use markdown_parser::ParseLimits;
use markdown_parser::Parser;
use markdown_parser::Span;
use markdown_parser::SyntaxPlugin;
use markdown_parser::ValidationLimits;
use markdown_parser::rules::block::BlockRule;
use markdown_parser::rules::block::BlockStart;
use markdown_parser::rules::block::CompletedBlock;
use markdown_parser::rules::block::DraftNode;
use markdown_parser::rules::inline::InlineAction;
use markdown_parser::rules::inline::InlineMatch;
use markdown_parser::rules::inline::InlineRule;

#[derive(Default)]
struct CustomState(Option<String>);

#[derive(Debug, Clone, PartialEq)]
struct Text(String);

impl NodeData for Text {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Inline) }
    }

    fn payload_bytes(&self) -> usize {
        self.0.len()
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Invalid;

impl NodeData for Invalid {
    fn structure() -> &'static markdown_ast::NodeStructure {
        const { &markdown_ast::NodeStructure::any(NodeRole::Opaque) }
    }

    fn payload_bytes(&self) -> usize {
        0
    }

    fn validate_payload(&self, _: &[NodeInput]) -> Result<(), markdown_ast::PayloadError> {
        let valid = false;

        if valid {
            Ok(())
        } else {
            Err(markdown_ast::PayloadError::new("custom payload invariant"))
        }
    }
}

fn plugin() -> SyntaxPlugin {
    let mut plugin = SyntaxPlugin::new(&Declaration::new("test"));
    plugin.text(Text);

    plugin.add(BlockRule::fallback(|input, _| {
        input
            .leaf(input.start + 1, Text(input.current().into()).into())
            .map(BlockStart::Complete)
    }));

    plugin
}

fn parser(plugin: &SyntaxPlugin) -> Parser {
    let mut builder = GrammarBuilder::new();
    builder.add(plugin).unwrap();
    Parser::new(&builder.build().unwrap())
}

#[test]
fn invalid_plugin_results_never_return_partial_documents() {
    for case in 0..5 {
        let mut plugin = plugin();

        plugin.add(InlineRule::new(b"", move |input, _| {
            let start = input.position;

            let action = match case {
                0 => InlineMatch::literal(start),
                1 => InlineMatch::literal(start + 1),
                2 => InlineMatch::literal(start + 99),
                3 => InlineMatch::leaf(start + 3, Invalid.into()),

                _ => InlineMatch {
                    end: start + 3,
                    action: InlineAction::Node {
                        syntax: None,
                        payload: Text("parent".into()).into(),
                        inhibit_brackets: false,
                        children: vec![NodeInput::leaf(
                            Span { start: 1, end: 2 },
                            Text("bad span".into()),
                        )],
                    },
                },
            };

            Ok(Some(action))
        }));

        assert!(matches!(
            parser(&plugin).parse_inline("日"),
            Err(ParseError::InvalidRuleOutput { .. } | ParseError::InvalidDocument(_))
        ));
    }
}

#[test]
fn malformed_rule_results_report_the_rule_phase_source_position_and_cause() {
    use markdown_parser::ParsePhase;
    let mut implementation = plugin();

    implementation.add(
        InlineRule::new(b"!", |input, _| {
            Ok(Some(InlineMatch::literal(input.position)))
        })
        .named("stuck"),
    );

    let error = parser(&implementation).parse_inline("日\r\n!").unwrap_err();

    assert!(
        matches!(error, ParseError::InvalidRuleOutput { phase: ParsePhase::Inline, rule: Some(ref name), position: 5, ref reason }
        if name == "stuck" && reason.contains("must advance")),
        "{error:?}"
    );

    let mut implementation = plugin();

    implementation.add(
        BlockRule::new(|input, _| Ok(Some(BlockStart::ignore(input.start)))).named("empty-block"),
    );

    let error = parser(&implementation).parse("text").unwrap_err();

    assert!(
        matches!(error, ParseError::InvalidRuleOutput { phase: ParsePhase::Block, rule: Some(ref name), position: 0, ref reason }
        if name == "empty-block" && reason.contains("must advance")),
        "{error:?}"
    );
}

#[test]
fn one_block_start_can_choose_an_immediate_match_leaf_or_container() {
    use markdown_parser::rules::block::{LineIndex, LinePrefix};
    use std::sync::{Arc, Mutex};

    let accepted = Arc::new(Mutex::new(Vec::new()));
    let observed = Arc::clone(&accepted);
    let mut implementation = plugin();

    implementation.add(BlockRule::new(move |input, _| {
        let line = input.current().to_owned();
        let observed = Arc::clone(&observed);

        let observe = move |block: CompletedBlock| {
            block.on_accept(move |_, _| {
                observed.lock().unwrap().push(line);
                Ok(())
            })
        };

        let start = match input.current() {
            ">" => BlockStart::container(move |body, budget| {
                body.prefixed(
                    Text("container".into()).into(),
                    |input, line, _| {
                        Ok(if input.line(line).starts_with('>') {
                            LinePrefix::Strip(1)
                        } else {
                            LinePrefix::Continuation
                        })
                    },
                    budget,
                )
                .map(observe)
            }),
            "continue" => BlockStart::leaf(move |body, _| {
                assert!(body.is_continuation(LineIndex::new(2)));
                Ok(observe(CompletedBlock::ignore(body.lines.end())))
            }),
            _ => BlockStart::Complete(observe(CompletedBlock::ignore(input.start + 1))),
        };

        Ok(Some(start))
    }));

    let document = parser(&implementation).parse(">\n>continue\ntail").unwrap();
    assert_eq!(document.children().count(), 1);
    assert_eq!(*accepted.lock().unwrap(), [">", "", "continue"]);
}

#[test]
fn completed_blocks_preserve_callback_and_detached_marker_order() {
    use markdown_parser::syntax::{MarkerKind, SyntaxMarker};
    use std::sync::{Arc, Mutex};

    fn marker(start: usize) -> SyntaxMarker {
        SyntaxMarker::Marker {
            kind: MarkerKind::Definition,
            spans: vec![Span {
                start,
                end: start + 1,
            }],
        }
    }

    let accepted = Arc::new(Mutex::new(Vec::new()));
    let observed = Arc::clone(&accepted);
    let mut implementation = plugin();

    implementation.add(BlockRule::new(move |_, _| {
        let first = Arc::clone(&observed);
        let second = Arc::clone(&observed);

        Ok(Some(BlockStart::leaf(move |body, _| {
            let end = body.start + 1;
            let start = body.span_until(end)?.start;

            Ok(CompletedBlock::ignore(end)
                .on_accept(move |_, _| {
                    first.lock().unwrap().push(start);
                    Ok(())
                })
                .with_detached_markers(vec![marker(start)])
                .on_accept(move |_, _| {
                    second.lock().unwrap().push(start + 1);
                    Ok(())
                })
                .with_detached_markers(vec![marker(start + 1)]))
        })))
    }));

    let parsed = parser(&implementation).parse_with_syntax("ab\ncd").unwrap();
    assert_eq!(parsed.document().node_count(), 0);
    assert_eq!(*accepted.lock().unwrap(), [0, 1, 3, 4]);
    assert_eq!(
        parsed.detached(),
        [marker(0), marker(1), marker(3), marker(4)]
    );
}

#[test]
fn non_advancing_finishes_report_the_start_rule_at_the_original_position() {
    for container in [false, true] {
        let mut implementation = plugin();

        implementation.add(
            BlockRule::new(move |input, _| {
                if input.current() != "stuck" {
                    return Ok(None);
                }

                let completed = CompletedBlock::ignore(input.start)
                    .on_accept(|_, _| panic!("non-advancing block accepted"));

                let start = if container {
                    BlockStart::container(move |_, _| Ok(completed))
                } else {
                    BlockStart::leaf(move |_, _| Ok(completed))
                };

                Ok(Some(start))
            })
            .named("stalled-finish"),
        );

        let error = parser(&implementation).parse("日\r\nstuck").unwrap_err();

        assert!(
            matches!(
                error,
                ParseError::InvalidRuleOutput {
                    phase: markdown_parser::ParsePhase::Block,
                    rule: Some(ref name),
                    position: 5,
                    ref reason,
                } if name == "stalled-finish" && reason.contains("must advance")
            ),
            "{error:?}"
        );
    }
}

#[test]
fn typed_parent_payloads_see_finalized_children_before_document_validation() {
    let mut implementation = plugin();

    implementation.add(BlockRule::new(|input, _| {
        let end = input.start + 1;
        let span = input.span_until(end)?;
        let leaf = DraftNode::leaf(span, Text("leaf".into()).into());
        let inner = DraftNode::after_children(
            span,
            Text("inner".into()),
            vec![leaf],
            |parent, children| {
                parent.0.push_str(&children[0].payload::<Text>().unwrap().0);
            },
        );

        let outer = DraftNode::after_children(
            span,
            Text("outer".into()),
            vec![inner],
            move |parent, children| {
                assert_eq!(children[0].span(), span);
                assert_eq!(children[0].children().len(), 1);
                parent.0.push_str(&children[0].payload::<Text>().unwrap().0);
            },
        );

        Ok(Some(BlockStart::node(end, outer)))
    }));

    let parser = parser(&implementation);
    let document = parser.parse("x").unwrap();
    let outer = document.first_child().unwrap();

    assert_eq!(outer.payload::<Text>().unwrap().0, "outerinnerleaf");
    assert_eq!(
        outer.first_child().unwrap().payload::<Text>().unwrap().0,
        "innerleaf"
    );

    let limits = ParseLimits {
        document: ValidationLimits {
            payload_bytes: "outerinnerleaf".len(),
            ..ValidationLimits::default()
        },
        ..ParseLimits::default()
    };

    assert!(matches!(
        parser.with_limits(limits).parse("x"),
        Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "payload_bytes"
    ));
}

#[test]
fn invalid_payload_diagnostics_keep_the_original_tree_location() {
    let mut plugin = plugin();

    plugin.add(
        InlineRule::new(b"!", |input, _| {
            Ok(Some(InlineMatch::leaf(input.position + 1, Invalid.into())))
        })
        .named("invalid-payload"),
    );

    let error = parser(&plugin).parse_inline("日!").unwrap_err();

    assert!(
        matches!(error, ParseError::InvalidDocument(ref cause)
        if cause.path == [1] && cause.span == Some(Span { start: 3, end: 4 }) && cause.payload_type.unwrap().ends_with("Invalid") && cause.payload.as_ref().unwrap().expected == "custom payload invariant"),
        "{error:?}"
    );
}

#[test]
fn unmatched_scalars_charge_their_utf8_bytes_and_share_one_literal_token() {
    let source = "aé日😀";
    let scalars = source.chars().count();

    for try_rule in [false, true] {
        let mut implementation = plugin();

        if try_rule {
            implementation.add(InlineRule::new(b"", |_, _| Ok(None)).named("declined"));
        }

        let parser = parser(&implementation);
        let scan_work = source.len() + scalars * (1 + usize::from(try_rule));
        let limits = ParseLimits {
            tokens: 1,
            work: scan_work - 1,
            ..ParseLimits::default()
        };

        let error = parser
            .clone()
            .with_limits(limits)
            .parse_inline(source)
            .unwrap_err();

        assert!(matches!(
            error,
            ParseError::ResourceLimit {
                resource: markdown_parser::ParseResource::Work,
                limit,
                actual: Some(actual),
                validation: None,
            } if limit == limits.work && actual == scan_work
        ));

        // Building one text token and validating its node each cost one more unit.
        let document = parser
            .with_limits(ParseLimits {
                work: scan_work + 2,
                ..limits
            })
            .parse_inline(source)
            .unwrap();

        assert_eq!(document.node_count(), 1);
        let node = document.first_child().unwrap();

        assert_eq!(
            node.span(),
            Span {
                start: 0,
                end: source.len()
            }
        );
        assert_eq!(node.payload::<Text>(), Some(&Text(source.into())));
    }
}

#[test]
fn unpaired_markers_rejoin_literals_before_text_rules_and_trimming_preserves_spans() {
    use markdown_parser::rules::inline::TextRule;

    let mut syntax = plugin();

    syntax.add(InlineRule::new(b"[", |input, _| {
        Ok(Some(InlineMatch {
            end: input.position + 1,
            action: InlineAction::OpenBracket {
                tag: "test",
                inhibit_on_inner: false,
            },
        }))
    }));

    syntax.add(InlineRule::new(b"!", |input, _| {
        assert_eq!(input.trailing_text, "本  ");

        Ok(Some(InlineMatch {
            end: input.position + 1,
            action: InlineAction::TrimmedNode {
                trim: 2,
                payload: Text("!".into()).into(),
                syntax: None,
            },
        }))
    }));

    syntax.add(TextRule::new(|input, _| {
        assert_eq!(input.text(), "日[本");
        Ok(())
    }));

    let parsed = parser(&syntax)
        .parse_inline_with_syntax("日[本  !")
        .unwrap();
    let mut nodes = parsed.document().children();
    let text = nodes.next().unwrap();
    let trimmed = nodes.next().unwrap();

    assert_eq!(text.payload::<Text>().unwrap().0, "日[本");
    assert_eq!(text.span(), Span { start: 0, end: 7 });
    assert_eq!(trimmed.span(), Span { start: 7, end: 10 });
    assert_eq!(
        parsed.syntax_for(trimmed).unwrap().content,
        [trimmed.span()]
    );
}

#[test]
fn invalid_actions_after_unmatched_text_report_the_rule_that_accepted() {
    let mut implementation = plugin();
    implementation.add(InlineRule::new(b"", |_, _| Ok(None)).named("declined"));

    implementation.add(
        InlineRule::new(b"!", |input, _| {
            Ok(Some(InlineMatch {
                end: input.position + 1,
                action: InlineAction::TrimmedNode {
                    trim: 1,
                    payload: Text("!".into()).into(),
                    syntax: None,
                },
            }))
        })
        .named("split-scalar"),
    );

    let error = parser(&implementation)
        .parse_inline("😀\r\n日!")
        .unwrap_err();

    assert!(
        matches!(
            error,
            ParseError::InvalidRuleOutput {
                phase: markdown_parser::ParsePhase::Inline,
                rule: Some(ref name),
                position: 9,
                ..
            } if name == "split-scalar"
        ),
        "{error:?}"
    );
}

#[test]
fn unsuccessful_rules_still_consume_the_work_budget() {
    let mut plugin = plugin();

    plugin.add(InlineRule::new(b"", |_, budget| {
        budget.spend(10)?;
        Ok(None)
    }));

    let parser = parser(&plugin).with_limits(ParseLimits {
        work: 5,
        ..ParseLimits::default()
    });

    assert!(matches!(parser.parse_inline("x"),
        Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "work"));
}

#[test]
fn rule_dispatch_and_accepted_cursor_moves_charge_work_automatically() {
    let mut rejected = plugin();
    rejected.add(InlineRule::new(b"x", |_, _| Ok(None)));

    assert!(
        matches!(parser(&rejected).with_limits(ParseLimits { work: 1, ..ParseLimits::default() }).parse_inline("x"),
        Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "work")
    );

    let mut accepted = plugin();

    accepted.add(InlineRule::new(b"a", |input, _| {
        Ok(Some(InlineMatch::leaf(
            input.source.offset(input.source.text().len())?,
            Text("node".into()).into(),
        )))
    }));

    assert!(
        matches!(parser(&accepted).with_limits(ParseLimits { work: 9, ..ParseLimits::default() }).parse_inline("abcdefgh"),
        Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "work")
    );
}

#[test]
fn parser_charges_plugin_owned_payload_bytes() {
    let plugin = plugin();

    let parser = parser(&plugin).with_limits(ParseLimits {
        document: ValidationLimits {
            payload_bytes: 2,
            ..ValidationLimits::default()
        },
        ..ParseLimits::default()
    });

    assert!(matches!(
        parser.parse_inline("abc"),
        Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "payload_bytes"
    ));
}

#[test]
fn source_helpers_reject_invalid_ranges() {
    for mode in 0..3 {
        let mut plugin = plugin();

        plugin.add(BlockRule::new(move |input, _| {
            let completed = match mode {
                0 => input.leaf(input.start, Text(String::new()).into()),
                1 => input.blocks(
                    input.lines.end() + 1,
                    Text(String::new()).into(),
                    input.start..input.start,
                ),
                _ => input.blocks(
                    markdown_parser::rules::block::LineIndex::new(1),
                    Text(String::new()).into(),
                    markdown_parser::rules::block::LineIndex::new(0)
                        ..markdown_parser::rules::block::LineIndex::new(99),
                ),
            }?;

            Ok(Some(BlockStart::Complete(completed)))
        }));

        assert!(matches!(
            parser(&plugin).parse("text"),
            Err(ParseError::InvalidRuleOutput { .. })
        ));
    }
}

#[test]
fn accepted_block_matches_share_parse_scoped_state_with_inline_rules() {
    let mut plugin = plugin();

    plugin.add(BlockRule::new(|input, _| {
        if let Some(value) = input.current().strip_prefix("def:") {
            let value = value.to_owned();

            let definition = CompletedBlock::ignore(input.start + 1).on_accept(move |state, _| {
                state.get_or_default::<CustomState>().0.get_or_insert(value);
                Ok(())
            });

            return Ok(Some(BlockStart::Complete(definition)));
        }

        let end = input.start + 1;
        let node = DraftNode::inline(
            input.span_until(end)?,
            Text("container".into()).into(),
            input.body(input.start..end)?,
        );

        Ok(Some(BlockStart::node(end, node)))
    }));

    plugin.add(InlineRule::new(b"x", |input, _| {
        let value = input
            .state::<CustomState>()
            .and_then(|state| state.0.clone())
            .unwrap_or_else(|| "missing".into());

        Ok(Some(InlineMatch::leaf(
            input.position + 1,
            Text(value).into(),
        )))
    }));

    let parser = parser(&plugin);
    let with_definition = parser.parse("x\ndef:found").unwrap();

    assert_eq!(
        with_definition
            .children()
            .next()
            .unwrap()
            .children()
            .next()
            .unwrap()
            .payload::<Text>(),
        Some(&Text("found".into()))
    );

    let without_definition = parser.parse("x").unwrap();

    assert_eq!(
        without_definition
            .children()
            .next()
            .unwrap()
            .children()
            .next()
            .unwrap()
            .payload::<Text>(),
        Some(&Text("missing".into()))
    );
}

#[test]
fn rejected_block_matches_do_not_commit_state() {
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    let commits = Arc::new(AtomicUsize::new(0));
    let mut plugin = plugin();

    plugin.add(BlockRule::new({
        let commits = Arc::clone(&commits);

        move |input, _| {
            let commits = Arc::clone(&commits);

            let completed = CompletedBlock::ignore(input.start).on_accept(move |_, _| {
                commits.fetch_add(1, Ordering::Relaxed);
                Ok(())
            });

            Ok(Some(BlockStart::Complete(completed)))
        }
    }));

    assert!(matches!(
        parser(&plugin).parse("x"),
        Err(ParseError::InvalidRuleOutput { .. })
    ));

    assert_eq!(commits.load(Ordering::Relaxed), 0);
}

#[test]
fn block_bodies_cannot_replay_definitions_from_adjacent_lines() {
    for body_start in [0, 2] {
        let mut implementation = plugin();

        implementation.add(
            BlockRule::new(move |input, _| {
                if input.current() == "def" {
                    return Ok(Some(BlockStart::ignore(input.start + 1)));
                }

                let first = markdown_parser::rules::block::LineIndex::new(body_start);
                let block = input.blocks(
                    input.start + 1,
                    Text("outer".into()).into(),
                    first..first + 1,
                )?;

                Ok(Some(BlockStart::Complete(block)))
            })
            .named("outer"),
        );

        let error = parser(&implementation)
            .parse("def\nouter\ndef")
            .unwrap_err();

        assert!(matches!(
            error,
            ParseError::InvalidRuleOutput {
                phase: markdown_parser::ParsePhase::Block,
                rule: Some(ref name),
                position: 4,
                ..
            } if name == "outer"
        ));
    }
}

#[test]
fn projected_blocks_cannot_commit_definitions_outside_their_parent() {
    use markdown_parser::rules::{Budget, ParseState, block::ContainerInput};
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    #[derive(Clone, Copy, Debug)]
    enum Projection {
        Blocks,
        Parsed,
        NestedBlocks,
        NestedParsed,
        WidenedParent,
        Reordered,
    }

    use Projection::*;

    fn project(
        projection: Projection,
        input: &ContainerInput<'_>,
        budget: &mut Budget,
    ) -> Result<CompletedBlock, ParseError> {
        let end = input.start + 1;
        let following = end..end + 1;
        let nested = matches!(projection, NestedBlocks | NestedParsed);
        let span = input.span_until(if matches!(projection, WidenedParent) {
            end + 1
        } else {
            end
        })?;
        let payload = Text(if nested { "inner" } else { "outer" }.into()).into();

        let node = match projection {
            Parsed | NestedParsed => DraftNode::projected(
                span,
                payload,
                input.children(&input.lines[following], &[], budget)?,
            ),
            Reordered => {
                // The endpoints are inside the parent, but the middle fragment is not.
                let line = input.lines[input.start].clone();
                let split = line.start + 1;
                let body = input.source.join(&[
                    line.start..split,
                    input.lines[end].clone(),
                    split..line.end,
                ])?;

                DraftNode::blocks(span, payload, body)
            }
            _ => DraftNode::blocks(span, payload, input.body(following)?),
        };

        if nested {
            let outer = DraftNode::nodes(
                input.span_until(end + 1)?,
                Text("outer".into()).into(),
                vec![node],
            );
            return Ok(CompletedBlock::node(end + 1, outer));
        }

        Ok(CompletedBlock::node(end, node))
    }

    for projection in [
        Blocks,
        Parsed,
        NestedBlocks,
        NestedParsed,
        WidenedParent,
        Reordered,
    ] {
        let commits = Arc::new(AtomicUsize::new(0));
        let observed = Arc::clone(&commits);
        let mut implementation = plugin();

        let rule = BlockRule::new(move |input, _| {
            let observed = Arc::clone(&observed);
            let record = move |_: &mut ParseState, _: &mut Budget| {
                observed.fetch_add(1, Ordering::Relaxed);
                Ok(())
            };

            match input.current() {
                "def" => Ok(Some(BlockStart::Complete(
                    CompletedBlock::ignore(input.start + 1).on_accept(record),
                ))),
                "outer" => Ok(Some(BlockStart::container(move |input, budget| {
                    Ok(project(projection, input, budget)?.on_accept(record))
                }))),
                _ => Ok(Some(BlockStart::ignore(input.start + 1))),
            }
        });
        implementation.add(rule.named("project"));

        let result = parser(&implementation).parse("日\r\nouter\r\ndef\r\n");

        assert_eq!(commits.load(Ordering::Relaxed), 0, "{projection:?}");
        assert!(
            matches!(
                result,
                Err(ParseError::InvalidRuleOutput {
                    phase: markdown_parser::ParsePhase::Block,
                    rule: Some(ref name),
                    position: 5,
                    ref reason,
                }) if name == "project" && reason.contains("must stay within")
            ),
            "{projection:?}: {result:?}"
        );
    }
}

#[test]
fn deferred_block_errors_identify_the_accepting_rule() {
    let mut implementation = plugin();

    implementation.add(
        BlockRule::new(|input, _| {
            if input.current() != "def" {
                return Ok(None);
            }

            let block = CompletedBlock::ignore(input.start + 1)
                .on_accept(|_, _| Err(ParseError::InternalError));

            Ok(Some(BlockStart::Complete(block)))
        })
        .named("definition"),
    );

    let error = parser(&implementation).parse("日\r\ndef").unwrap_err();

    assert!(matches!(
        error,
        ParseError::InvalidRuleOutput {
            phase: markdown_parser::ParsePhase::Block,
            rule: Some(ref name),
            position: 5,
            ..
        } if name == "definition"
    ));
}

#[test]
fn rejected_deep_drafts_release_the_entire_unvalidated_tail() {
    let mut syntax = plugin();

    syntax.add(BlockRule::new(|input, _| {
        let end = input.start + 1;
        let span = input.span_until(end)?;
        let mut draft = DraftNode::leaf(span, Text(String::new()).into());

        for _ in 0..32_768 {
            draft = DraftNode::nodes(span, Text(String::new()).into(), vec![draft]);
        }

        Ok(Some(BlockStart::node(end, draft)))
    }));

    assert!(matches!(
        parser(&syntax).parse("x"),
        Err(ParseError::ResourceLimit {
            resource: markdown_parser::ParseResource::Nesting,
            ..
        })
    ));
}

#[test]
fn nested_drafts_exhaust_work_before_commits() {
    let mut plugin = plugin();

    plugin.add(BlockRule::new(|input, _| {
        let end = input.start + 1;
        let span = input.span_until(end)?;
        let children = (0..32)
            .map(|_| DraftNode::leaf(span, Text("child".into()).into()))
            .collect();

        let parent = DraftNode::nodes(span, Text("parent".into()).into(), children);
        let completed = CompletedBlock::node(end, parent)
            .on_accept(|_, _| panic!("over-budget candidate reached commit"));

        Ok(Some(BlockStart::Complete(completed)))
    }));

    let result = parser(&plugin)
        .with_limits(ParseLimits {
            work: 16,
            ..ParseLimits::default()
        })
        .parse("x");

    assert!(
        matches!(result, Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "work")
    );
}

#[test]
fn accepted_block_commits_obey_the_work_budget() {
    let mut plugin = plugin();

    plugin.add(BlockRule::new(|input, _| {
        let completed =
            CompletedBlock::ignore(input.start + 1).on_accept(|_, budget| budget.spend(10));

        Ok(Some(BlockStart::Complete(completed)))
    }));

    let result = parser(&plugin)
        .with_limits(ParseLimits {
            work: 5,
            ..ParseLimits::default()
        })
        .parse("x");

    assert!(
        matches!(result, Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "work")
    );
}

#[test]
fn final_validation_stops_at_the_remaining_work_budget() {
    use std::sync::atomic::{AtomicUsize, Ordering};

    static CHECKS: AtomicUsize = AtomicUsize::new(0);

    #[derive(Clone, Debug, PartialEq)]
    struct Counted;

    impl NodeData for Counted {
        fn structure() -> &'static markdown_ast::NodeStructure {
            const { &markdown_ast::NodeStructure::any(NodeRole::Opaque) }
        }

        fn payload_bytes(&self) -> usize {
            0
        }

        fn validate_payload(&self, _: &[NodeInput]) -> Result<(), markdown_ast::PayloadError> {
            let valid = {
                CHECKS.fetch_add(1, Ordering::Relaxed);
                true
            };

            if valid {
                Ok(())
            } else {
                Err(markdown_ast::PayloadError::new("custom payload invariant"))
            }
        }
    }

    let mut plugin = plugin();

    plugin.add(InlineRule::new(b"x", |input, _| {
        Ok(Some(InlineMatch {
            end: input.position + 1,
            action: InlineAction::Node {
                syntax: None,
                payload: Text("parent".into()).into(),
                inhibit_brackets: false,
                children: (0..30)
                    .map(|_| NodeInput::leaf(Span { start: 0, end: 0 }, Counted))
                    .collect(),
            },
        }))
    }));

    let result = parser(&plugin)
        .with_limits(ParseLimits {
            work: 20,
            ..ParseLimits::default()
        })
        .parse_inline("x");

    assert!(
        matches!(result, Err(ParseError::ResourceLimit { resource, .. }) if resource.as_str() == "work")
    );

    assert!(CHECKS.load(Ordering::Relaxed) <= 20);
    CHECKS.store(0, Ordering::Relaxed);

    assert!(
        parser(&plugin)
            .with_limits(ParseLimits {
                work: 100,
                ..ParseLimits::default()
            })
            .parse_inline("x")
            .is_ok()
    );

    assert_eq!(CHECKS.load(Ordering::Relaxed), 30);
}

mod text_rules {
    use super::{InlineMatch, InlineRule, ParseError, ParseLimits, Text, parser, plugin};
    use markdown_parser::rules::inline::{TextMatch, TextRule};
    use markdown_parser::source::ViewRange;
    use markdown_parser::{ParsePhase, ParseResource};

    fn atom(range: ViewRange, value: &str) -> TextMatch {
        TextMatch {
            start: range.start,
            end: range.end,
            payload: Text(value.into()).into(),
            children: vec![],
        }
    }

    fn exceeded(resource: ParseResource, limit: usize, actual: usize) -> ParseError {
        ParseError::ResourceLimit {
            resource,
            limit,
            actual: Some(actual),
            validation: None,
        }
    }

    #[test]
    fn each_match_and_preceding_gap_cost_one_additional_token() {
        let mut syntax = plugin();

        syntax.add(TextRule::new(|input, matches| {
            for (index, _) in input.text().match_indices('X') {
                let start = input.range.start + index;
                matches.emit(atom(start..start + 1, "match"))?;
            }

            Ok(())
        }));

        let parser = parser(&syntax);

        let limited = |tokens| {
            parser.clone().with_limits(ParseLimits {
                tokens,
                ..ParseLimits::default()
            })
        };

        let cases = [
            ("ab", 1),
            ("X", 2),
            ("Xb", 2),
            ("aX", 3),
            ("aXb", 3),
            ("XX", 3),
        ];

        for (source, required) in cases {
            limited(required).parse_inline(source).unwrap();
            let error = limited(required - 1).parse_inline(source).unwrap_err();
            assert_eq!(
                error,
                exceeded(ParseResource::Tokens, required - 1, required),
                "{source:?}"
            );
        }
    }

    #[test]
    fn token_exhaustion_stops_the_rule_during_emission() {
        let mut syntax = plugin();

        syntax.add(TextRule::new(|input, matches| {
            let start = input.range.start;
            matches.emit(atom(start..start + 1, "first"))?;
            matches.emit(atom(start + 1..input.range.end, "second"))?;
            panic!("rule continued after exhausting the token budget")
        }));

        let parser = parser(&syntax).with_limits(ParseLimits {
            tokens: 2,
            ..ParseLimits::default()
        });

        let error = parser.parse_inline("ab").unwrap_err();
        assert_eq!(error, exceeded(ParseResource::Tokens, 2, 3));
    }

    #[test]
    fn ignored_spending_errors_preserve_the_first_excess() {
        let mut syntax = plugin();

        syntax.add(TextRule::new(|input, matches| {
            let _ = matches.spend(10);
            let _ = matches.spend(20);
            let _ = matches.emit(atom(input.range.start..input.range.start, "invalid"));
            Ok(())
        }));

        let parser = parser(&syntax).with_limits(ParseLimits {
            work: 8,
            ..ParseLimits::default()
        });

        // One scalar visit, three bytes of advancement and three bytes of text input.
        let error = parser.parse_inline("日").unwrap_err();
        assert_eq!(error, exceeded(ParseResource::Work, 8, 17));
    }

    #[test]
    fn ignored_invalid_ranges_report_the_rule_and_original_literal_start() {
        // Byte offsets within "!a日b!". The first match, when present, covers 日.
        let cases = [
            (false, 0, 1),
            (false, 6, 7),
            (false, 1, 1),
            (false, 6, 1),
            (false, 3, 6),
            (false, 1, 3),
            (true, 1, 2),
            (true, 2, 5),
            (true, 2, 6),
        ];

        for (after_match, start, end) in cases {
            let mut syntax = plugin();

            syntax.add(InlineRule::new(b"!", |input, _| {
                Ok(Some(InlineMatch::leaf(
                    input.position + 1,
                    Text("!".into()).into(),
                )))
            }));

            syntax.add(
                TextRule::new(move |input, matches| {
                    if input.text() != "a日b" {
                        return Ok(());
                    }

                    let base = input.range.start - 1;

                    if after_match {
                        matches.emit(atom(base + 2..base + 5, "日"))?;
                    }

                    let _ = matches.emit(atom(base + start..base + end, "invalid"));
                    let _ = matches.spend(usize::MAX);
                    Ok(())
                })
                .named("bad-text"),
            );

            let error = parser(&syntax).parse_inline("日\r\n!a日b!").unwrap_err();

            assert!(
                matches!(
                    error,
                    ParseError::InvalidRuleOutput {
                        phase: ParsePhase::Text,
                        rule: Some(ref name),
                        position: 6,
                        ..
                    } if name == "bad-text"
                ),
                "{start}..{end}, after_match={after_match}: {error:?}"
            );
        }
    }

    #[test]
    fn later_rules_see_only_literal_gaps_and_their_decoded_text_boundary() {
        let mut syntax = plugin();

        syntax.add(InlineRule::new(b"~", |input, _| {
            Ok(Some(InlineMatch::decoded_text(
                input.position + 1,
                "X".into(),
            )))
        }));

        syntax.add(TextRule::new(|input, matches| {
            assert_eq!(input.text(), "aXb");
            assert!(input.after_decoded_text);
            let start = input.range.start + 1;
            matches.emit(atom(start..start + 1, "first"))
        }));

        syntax.add(TextRule::new(|input, matches| {
            let label = match (input.text(), input.after_decoded_text) {
                ("a", true) => "left",
                ("b", false) => "right",
                other => panic!("unexpected literal {other:?}"),
            };

            matches.emit(atom(input.range.clone(), label))
        }));

        let document = parser(&syntax).parse_inline("~aXb").unwrap();
        let values = document
            .children()
            .map(|node| node.payload::<Text>().unwrap().0.as_str())
            .collect::<Vec<_>>();

        assert_eq!(values, ["X", "left", "first", "right"]);
    }
}

fn probe_parser(probes: impl IntoIterator<Item = BlockRule>) -> Parser {
    let mut implementation = plugin();

    // Ignore the inspected lines so later parsing cannot mask a missing charge.
    implementation.add(
        BlockRule::new(|input, budget| {
            input.interrupts(input.start + 1, "paragraph", budget)?;
            Ok(Some(BlockStart::ignore(input.lines.end())))
        })
        .named("caller"),
    );

    for rule in probes {
        implementation.add(rule);
    }

    parser(&implementation)
}

#[test]
fn probes_charge_rejected_candidates_and_only_requested_lookahead() {
    let long = "猫".repeat(1_000);
    let candidate = format!("first\n{long}\nlast");
    let successor = format!("first\nsecond\n{long}");

    let parse = |source: &str, rule| {
        probe_parser([rule])
            .with_limits(ParseLimits {
                work: source.len() + 100,
                ..ParseLimits::default()
            })
            .parse(source)
    };

    let simple = BlockRule::new(|_, _| Ok(None)).interrupts_line(|_| false);
    parse(&successor, simple.clone()).unwrap();
    assert_eq!(
        parse(&candidate, simple).unwrap_err().resource(),
        Some("work")
    );

    let reading = BlockRule::new(|_, _| Ok(None)).interrupts(|probe| {
        assert_eq!(probe.context::<&str>(), Some(&"paragraph"));
        assert_eq!(probe.line(), "second");
        Ok(probe.next_line()? == Some("end"))
    });

    assert_eq!(
        parse(&successor, reading).unwrap_err().resource(),
        Some("work")
    );

    let expensive = BlockRule::new(|_, _| Ok(None)).interrupts(|probe| {
        probe.spend(1_000)?;
        Ok(false)
    });

    assert_eq!(
        parse(&successor, expensive).unwrap_err().resource(),
        Some("work")
    );
}

#[test]
fn probes_stop_at_the_first_match_and_report_the_failing_rule_at_the_probed_line() {
    let source = "猫\r\nsecond\r\nthird";
    let failed = BlockRule::new(|_, _| Ok(None))
        .named("failed-probe")
        .interrupts(|_| Err(ParseError::InternalError));

    let accepted = BlockRule::new(|_, _| Ok(None)).interrupts(|probe| {
        assert_eq!(probe.next_line()?, Some("third"));
        Ok(probe.line() == "second")
    });

    probe_parser([accepted, failed.clone()])
        .parse(source)
        .unwrap();

    assert!(matches!(
        probe_parser([failed]).parse(source),
        Err(ParseError::InvalidRuleOutput {
            phase: markdown_parser::ParsePhase::Block,
            rule: Some(name),
            position: 5,
            ..
        }) if name == "failed-probe"
    ));
}
