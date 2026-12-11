import { useLocalStorage } from "@vueuse/core";

/**
 * Collapsed state of the top navigation, remembered per machine.
 * Collapsing sets `nav-collapsed` on <html>, which drops --navHeight to 0 so
 * every layout that offsets itself by the nav height moves up with it.
 */
const collapsed = useLocalStorage("telecat-nav-collapsed", false);

if (import.meta.client) {
	watch(collapsed, (value) => {
		document.documentElement.classList.toggle("nav-collapsed", value);
	}, { immediate: true });
}

export function useNavCollapse() {
	function toggleNav() {
		collapsed.value = !collapsed.value;
	}
	return { navCollapsed: collapsed, toggleNav };
}
