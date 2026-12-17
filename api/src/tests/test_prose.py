from app.helpers.prose import (
    all_mention_user_ids,
    mentioned_user_ids,
    prose_snippet,
    prose_to_text,
    raw_content_npc_ids,
    raw_mention_user_ids,
    summarize,
    content_npc_ids,
)
from tests.factories import prose_doc


def para(*texts):
    return {
        "type": "paragraph",
        "content": [{"type": "text", "text": text} for text in texts],
    }


def doc(*blocks):
    return {"type": "doc", "content": list(blocks)}


class TestSummarize:
    def test_text_within_the_limit_is_only_whitespace_collapsed(self):
        assert summarize("a  short\n text", 160) == "a short text"

    def test_text_exactly_at_the_limit_is_not_cut(self):
        assert summarize("alpha beta", 10) == "alpha beta"

    def test_long_text_is_cut_at_a_word_boundary_with_an_ellipsis(self):
        result = summarize("alpha beta gamma delta", 14)

        assert result == "alpha beta…"
        assert len(result) <= 14

    def test_cut_falling_on_a_space_keeps_the_whole_word_before_it(self):
        assert summarize("alpha beta gamma", 11) == "alpha beta…"

    def test_text_without_spaces_is_hard_cut(self):
        result = summarize("x" * 50, 10)

        assert result == "x" * 9 + "…"


class TestProseToText:
    def test_adjacent_text_nodes_in_a_paragraph_are_joined_without_a_gap(self):
        assert prose_to_text(doc(para("Hel", "lo ", "world"))) == "Hello world"

    def test_blocks_are_separated_by_a_space(self):
        assert prose_to_text(doc(para("One"), para("Two"))) == "One Two"

    def test_nested_blocks_are_walked(self):
        bullets = {
            "type": "bulletList",
            "content": [
                {"type": "listItem", "content": [para("a")]},
                {"type": "listItem", "content": [para("b")]},
            ],
        }

        assert prose_to_text(doc(bullets)) == "a b"

    def test_hard_break_separates_words(self):
        paragraph = {
            "type": "paragraph",
            "content": [
                {"type": "text", "text": "line one"},
                {"type": "hardBreak"},
                {"type": "text", "text": "line two"},
            ],
        }

        assert prose_to_text(doc(paragraph)) == "line one line two"

    def test_whitespace_is_collapsed(self):
        assert prose_to_text(doc(para("  a \n\n b  "), para(""))) == "a b"

    def test_quote_note_and_blockquote_are_skipped(self):
        body = doc(
            para("before"),
            {"type": "quote", "attrs": {"quotee": "bob"}, "content": [para("quoted")]},
            {"type": "note", "attrs": {"users": ["al"]}, "content": [para("secret")]},
            {"type": "blockquote", "content": [para("also quoted")]},
            para("after"),
        )

        assert prose_to_text(body) == "before after"

    def test_quote_nested_inside_another_block_is_skipped(self):
        item = {
            "type": "listItem",
            "content": [
                para("keep"),
                {"type": "quote", "content": [para("drop")]},
            ],
        }

        assert prose_to_text(doc({"type": "bulletList", "content": [item]})) == "keep"

    def test_ooc_is_kept_though_it_is_a_quote_node(self):
        ooc = {"type": "quote", "attrs": {"variant": "ooc"}, "content": [para("ooc")]}
        plain = {"type": "quote", "attrs": {"variant": "quote"}, "content": [para("q")]}

        assert prose_to_text(doc(para("a"), ooc, plain)) == "a ooc"


class TestSpoilerText:
    spoiler = {
        "type": "spoiler",
        "attrs": {"title": "Twist"},
        "content": [para("the butler did it")],
    }

    def test_spoiler_text_is_kept_for_search_by_default(self):
        assert prose_to_text(doc(para("a"), self.spoiler)) == "a the butler did it"

    def test_a_preview_shows_a_placeholder_instead_of_the_spoiler(self):
        body = doc(para("before"), self.spoiler, para("after"))

        assert prose_snippet(body, 200) == "before [Spoiler] after"


class TestImagePlaceholder:
    def test_images_are_dropped_by_default(self):
        body = doc(para("before"), {"type": "image"}, para("after"))

        assert prose_to_text(body) == "before after"

    def test_placeholder_stands_in_for_each_image_without_running_into_text(self):
        inline = {
            "type": "paragraph",
            "content": [
                {"type": "text", "text": "a"},
                {"type": "image", "attrs": {"src": "x"}},
                {"type": "text", "text": "b"},
            ],
        }
        body = doc(inline, {"type": "imageUpload"})

        assert prose_to_text(body, image_placeholder="[image]") == "a [image] b [image]"


def speaker(npc_id, *blocks):
    return {"type": "npcSpeaker", "attrs": {"npcId": npc_id}, "content": list(blocks)}


class TestSpeakerBlocks:
    def test_text_is_kept_and_prefixed_with_the_name_when_known(self):
        body = doc(para("Intro"), speaker(4, para("Halt!")), para("Outro"))

        assert prose_to_text(body, {4: "Guard"}) == "Intro Guard: Halt! Outro"

    def test_text_is_kept_without_a_prefix_when_the_name_is_unknown(self):
        body = doc(speaker(4, para("Halt!")))

        assert prose_to_text(body) == "Halt!"
        assert prose_to_text(body, {9: "Other"}) == "Halt!"

    def test_each_block_gets_its_own_speaker(self):
        body = doc(speaker(1, para("Hi")), speaker(2, para("Bye")))

        assert prose_to_text(body, {1: "Al", 2: "Bo"}) == "Al: Hi Bo: Bye"

    def test_snippet_passes_names_through(self):
        body = doc(speaker(1, para("Hi")))

        assert prose_snippet(body, 200, {1: "Al"}) == "Al: Hi"


def roster(npc_ids, title=""):
    return {"type": "npcRoster", "attrs": {"title": title, "npcIds": npc_ids}}


class TestRosterBlocks:
    def test_text_is_the_title_and_the_names(self):
        body = doc(para("Intro"), roster([1, 2], "The Guard"), para("Outro"))

        assert (
            prose_to_text(body, {1: "Al", 2: "Bo"}) == "Intro The Guard: Al, Bo Outro"
        )

    def test_without_a_title_it_is_just_the_names(self):
        assert prose_to_text(doc(roster([1, 2])), {1: "Al", 2: "Bo"}) == "Al, Bo"

    def test_unknown_names_are_left_out(self):
        body = doc(roster([1, 9, 2], "Crew"))

        assert prose_to_text(body, {1: "Al", 2: "Bo"}) == "Crew: Al, Bo"

    def test_no_known_names_leaves_only_the_title(self):
        assert prose_to_text(doc(roster([9], "Crew"))) == "Crew"

    def test_no_title_and_no_known_names_leaves_nothing(self):
        assert prose_to_text(doc(para("a"), roster([9]), para("b"))) == "a b"

    def test_ids_are_collected_with_speakers_in_order(self):
        nested = {
            "type": "bulletList",
            "content": [{"type": "listItem", "content": [roster([5, 3])]}],
        }
        body = doc(speaker(3, para("a")), nested, roster([8, 5]))

        assert content_npc_ids(body) == [3, 5, 8]

    def test_malformed_ids_show_in_the_raw_list(self):
        body = doc(roster(["1", True, 4]), {"type": "npcRoster", "attrs": {}})

        assert content_npc_ids(body) == [4]
        assert raw_content_npc_ids(body) == ["1", True, 4, None]


def map_block(pins, src="https://example.com/map.png"):
    return {"type": "map", "attrs": {"src": src, "zoom": None, "pins": pins}}


class TestMapBlocks:
    def test_text_is_the_pin_labels_and_nothing_else(self):
        pins = [
            {"x": 1, "y": 2, "label": "Tavern", "color": "red"},
            {"x": 3, "y": 4, "label": "Docks", "color": "default"},
        ]

        assert (
            prose_to_text(doc(para("Intro"), map_block(pins), para("Outro")))
            == "Intro Tavern Docks Outro"
        )

    def test_malformed_attrs_contribute_nothing_and_do_not_raise(self):
        malformed = [
            {"type": "map"},
            {"type": "map", "attrs": {"pins": "nope"}},
            map_block([None, "x", {"label": 5}, {"x": 1}]),
        ]

        assert prose_to_text(doc(para("a"), *malformed, para("b"))) == "a b"


class TestContentNpcIds:
    def test_ids_are_collected_recursively_in_order_without_repeats(self):
        nested = {
            "type": "bulletList",
            "content": [{"type": "listItem", "content": [speaker(7, para("x"))]}],
        }
        body = doc(speaker(3, para("a")), nested, speaker(3, para("b")), speaker(5))

        assert content_npc_ids(body) == [3, 7, 5]

    def test_malformed_ids_are_skipped_but_visible_in_the_raw_list(self):
        body = doc(
            speaker("3"), speaker(None), speaker(True), speaker(2**40), speaker(6)
        )

        assert content_npc_ids(body) == [6]
        assert raw_content_npc_ids(body) == ["3", None, True, 2**40, 6]

    def test_a_speaker_with_no_attrs_is_malformed(self):
        body = doc({"type": "npcSpeaker", "content": []})

        assert raw_content_npc_ids(body) == [None]


def mention(user_id):
    return {"type": "mention", "attrs": {"userId": user_id}}


def inline(*nodes):
    return {"type": "paragraph", "content": list(nodes)}


def text(value):
    return {"type": "text", "text": value}


class TestMentionText:
    def test_a_mention_reads_as_the_users_name_without_running_into_text(self):
        body = doc(inline(text("Hi "), mention(3), text(", welcome")))

        assert prose_to_text(body, user_names={3: "Bob"}) == "Hi @Bob, welcome"

    def test_an_unknown_or_malformed_user_reads_as_deleted(self):
        body = doc(inline(mention(3), text(" "), mention("3"), text(" "), mention(9)))

        assert (
            prose_to_text(body, user_names={9: "Zed"}) == "@[deleted] @[deleted] @Zed"
        )

    def test_a_mention_inside_a_quote_adds_nothing(self):
        quote = {"type": "quote", "content": [inline(mention(3))]}

        assert prose_to_text(doc(para("a"), quote), user_names={3: "Bob"}) == "a"

    def test_snippet_passes_names_through(self):
        assert prose_snippet(doc(inline(mention(3))), 200, user_names={3: "Bob"}) == (
            "@Bob"
        )


class TestMentionIds:
    def test_mentions_are_collected_recursively_in_order_without_repeats(self):
        nested = {
            "type": "bulletList",
            "content": [{"type": "listItem", "content": [inline(mention(7))]}],
        }
        body = doc(inline(mention(3)), nested, inline(mention(3), mention(5)))

        assert mentioned_user_ids(body) == [3, 7, 5]

    def test_a_mention_in_ooc_counts_but_one_in_a_plain_quote_does_not(self):
        ooc = {
            "type": "quote",
            "attrs": {"variant": "ooc"},
            "content": [inline(mention(4))],
        }
        quote = {"type": "quote", "content": [inline(mention(5))]}

        assert mentioned_user_ids(doc(ooc, quote)) == [4]

    def test_quotes_and_notes_are_skipped_but_still_listed_for_rendering(self):
        quote = {"type": "quote", "content": [inline(mention(4))]}
        blockquote = {"type": "blockquote", "content": [inline(mention(5))]}
        note = {"type": "note", "content": [inline(mention(6))]}
        body = doc(inline(mention(3)), quote, blockquote, note)

        assert mentioned_user_ids(body) == [3]
        assert all_mention_user_ids(body) == [3, 4, 5, 6]

    def test_malformed_ids_are_skipped_but_visible_in_the_raw_list(self):
        body = doc(
            inline(mention("3"), mention(None), mention(True), mention(2**40)),
            inline(mention(6), {"type": "mention"}),
        )

        assert mentioned_user_ids(body) == [6]
        assert raw_mention_user_ids(body) == ["3", None, True, 2**40, 6, None]


class TestProseSnippet:
    def test_short_text_is_returned_whole(self):
        assert prose_snippet(prose_doc("short"), 200) == "short"

    def test_text_at_the_limit_is_not_cut(self):
        assert prose_snippet(prose_doc("a" * 200), 200) == "a" * 200

    def test_longer_text_is_cut_to_the_limit_with_an_ellipsis(self):
        snippet = prose_snippet(prose_doc("a" * 300), 200)

        assert snippet == "a" * 199 + "…"
        assert len(snippet) == 200
