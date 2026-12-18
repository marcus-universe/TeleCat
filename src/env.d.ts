// Attributes that browsers know but Astro's types do not yet
declare namespace astroHTML.JSX {
	interface HTMLAttributes {
		focusgroup?: string;
		focusgroupstart?: string | undefined;
	}
}
