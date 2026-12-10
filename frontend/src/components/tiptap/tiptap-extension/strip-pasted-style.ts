// ProseMirror tags HTML it put on the clipboard itself, so copy and paste inside
// the editor keeps deliberately applied colors and sizes.
const OWN_CLIPBOARD_MARKER = "data-pm-slice";

const PASTED_PROPERTIES = ["color", "background-color", "background", "font-size"];

// A page's copied HTML carries its computed styles, so text copied in dark mode
// arrives with a fixed light color and stays unreadable in light mode.
export function stripPastedStyle(html: string): string {
	if (html.includes(OWN_CLIPBOARD_MARKER)) return html;

	const doc = new DOMParser().parseFromString(html, "text/html");
	for (const element of doc.body.querySelectorAll<HTMLElement>("[style]")) {
		for (const property of PASTED_PROPERTIES) element.style.removeProperty(property);
		if (element.getAttribute("style")?.trim() === "") element.removeAttribute("style");
	}
	return doc.body.innerHTML;
}
