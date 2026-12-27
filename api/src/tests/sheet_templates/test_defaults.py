from app.sheet_templates.defaults import default_template_layout


def test_default_template_layout_returns_an_isolated_copy_each_call():
    first = default_template_layout()
    first["elements"].append({"type": "section", "content": []})

    assert default_template_layout() != first
