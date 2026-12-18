// "## Set a password [#password]" gives the heading the id "password".
// Both languages use the same ids, so links and the language switch keep working.
export default function headingIds() {
	return (tree) => {
		const walk = (node) => {
			if (node.type === "element" && /^h[2-4]$/.test(node.tagName)) {
				const last = node.children.at(-1);
				const match = last?.type === "text" && /\s*\[#([a-z0-9-]+)\]\s*$/.exec(last.value);
				if (match) {
					last.value = last.value.slice(0, match.index);
					node.properties = { ...node.properties, id: match[1] };
				}
			}
			node.children?.forEach(walk);
		};
		walk(tree);
	};
}
