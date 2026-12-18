// Puts the Linux install scripts together from src/install/. One script per distribution family
// plus install.sh, which picks the right one by itself.
import type { APIRoute } from "astro";
import appimage from "../../install/appimage.sh?raw";
import auto from "../../install/auto.sh?raw";
import common from "../../install/common.sh?raw";
import deb from "../../install/deb.sh?raw";
import dnf from "../../install/dnf.sh?raw";
import main from "../../install/main.sh?raw";
import zypper from "../../install/zypper.sh?raw";

const scripts: Record<string, { title: string; parts: string[]; call: string }> = {
	install: { title: "Installs TeleCat and picks the right package for your Linux distribution", parts: [deb, dnf, zypper, appimage, auto], call: "install_auto" },
	debian: { title: "Installs TeleCat on Debian, Ubuntu, Linux Mint and relatives (.deb)", parts: [deb], call: "install_deb" },
	fedora: { title: "Installs TeleCat on Fedora, RHEL and relatives (.rpm)", parts: [dnf], call: "install_dnf" },
	opensuse: { title: "Installs TeleCat on openSUSE (.rpm)", parts: [zypper], call: "install_zypper" },
	appimage: { title: "Installs the TeleCat AppImage for the current user, works on any distribution", parts: [appimage], call: "install_appimage" }
};

export const getStaticPaths = () => Object.keys(scripts).map(file => ({ params: { file } }));

export const GET: APIRoute = ({ params }) => {
	const { title, parts, call } = scripts[params.file!]!;
	const text = [common, ...parts, main].join("")
		.replaceAll("\r\n", "\n").replace("__TITLE__", title).replace("__FILE__", `${params.file}.sh`).replace("__INSTALL__", call);
	return new Response(text);
};
