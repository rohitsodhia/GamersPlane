from app.helpers.email import get_template
from app.helpers.html_to_text import html_to_text


class TestHtmlToText:
    def test_omits_head_images_and_image_only_links(self):
        html = (
            "<!DOCTYPE html><html><head><title>Title</title>"
            "<style>p { color: red; }</style></head><body>"
            '<a href="http://x.test"><img src="a.png" alt="Logo"></a>'
            "<h1>Heading</h1></body></html>"
        )

        assert html_to_text(html) == "Heading"

    def test_marked_image_prints_alt_without_the_link_url(self):
        html = (
            '<a href="http://x.test"><img data-text="alt" src="a.png" alt="Site"></a>'
            "<p>Body</p>"
        )

        assert html_to_text(html) == "Site\n\nBody"

    def test_layout_tables_and_spacers_leave_single_blank_lines(self):
        html = (
            "<table><tr><td><div></div></td><td>\n  <p>One\n  two</p>\n</td></tr>"
            "</table>\n<div>&nbsp;</div>\n<p>Three</p>"
        )

        assert html_to_text(html) == "One two\n\nThree"

    def test_preserves_br_including_blank_lines(self):
        assert html_to_text("<p>Hi,<br><br>Bye<br>Me</p>") == "Hi,\n\nBye\nMe"

    def test_link_without_href_keeps_only_its_label(self):
        assert html_to_text("<p>See <a>this</a>.</p>") == "See this."

    def test_omit_marker_on_void_element_keeps_following_text(self):
        html = '<img data-text="omit"><p>Kept</p>'

        assert html_to_text(html) == "Kept"

    def test_inline_link_puts_url_in_parentheses(self):
        html = '<p>See your <a href="http://x.test/p">profile</a>.</p>'

        assert html_to_text(html) == "See your profile (http://x.test/p)."

    def test_inline_link_drops_url_that_a_button_repeats(self):
        html = (
            '<p>New post in <a href="http://x.test/t">My thread</a>.</p>'
            '<div><a href="http://x.test/t">View</a></div>'
        )

        assert html_to_text(html) == "New post in My thread.\n\nView: http://x.test/t"

    def test_url_as_label_is_printed_once(self):
        html = '<p><a href="http://x.test">http://x.test</a></p>'

        assert html_to_text(html) == "http://x.test"

    def test_omits_marked_elements_with_their_children(self):
        html = '<div data-text="omit"><div>Inner</div>Outer</div><p>Kept</p>'

        assert html_to_text(html) == "Kept"


class TestTemplateText:
    def test_button_email_has_heading_once_and_url_once(self):
        link = "http://x.test/activate?token=abc"

        text = html_to_text(
            get_template(
                "auth/templates/activation.html",
                username="DiceGoblin",
                activation_link=link,
            )
        )

        assert text.startswith("Gamers' Plane\n\nActivate your account\n\n")
        assert text.count("Activate your account") == 1
        assert text.count(link) == 1
        assert f"Activate account: {link}" in text
        assert "\xa0" not in text
        assert "\n\n\n" not in text

    def test_user_content_comes_through_unescaped(self):
        text = html_to_text(
            get_template(
                "contact/templates/contact.html",
                name="A & B",
                email="a@example.com",
                subject="<b>Help</b>",
                message="First line\nif 1 < 2 & 3 > 2\n\nLast",
                user_id=None,
                username="",
            )
        )

        assert "Name: A & B" in text
        assert "Subject: <b>Help</b>" in text
        assert "First line\nif 1 < 2 & 3 > 2\n\nLast" in text
