//! Linux firewall rule for LAN sharing. Many distributions (e.g. CachyOS, Ubuntu with ufw,
//! Fedora with firewalld) block incoming connections, so other devices time out. Windows asks
//! by itself when the server starts listening; on Linux the app opens the port with `pkexec`,
//! which shows the system's password dialog.

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FirewallBlock {
    /// "ufw" or "firewalld"
    tool: &'static str,
    /// What the user can run by hand when the automatic way fails
    command: String,
}

/// Whether an active firewall blocks the port; None when it is open or there is no firewall
#[tauri::command]
pub async fn firewall_check(port: u16) -> Option<FirewallBlock> {
    #[cfg(target_os = "linux")]
    {
        tauri::async_runtime::spawn_blocking(move || linux::check(port)).await.ok().flatten()
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = port;
        None
    }
}

/// Adds the rule (asks for the admin password). Ok(false) when the user cancelled.
#[tauri::command]
pub async fn firewall_open(port: u16) -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    {
        tauri::async_runtime::spawn_blocking(move || linux::open(port)).await.map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = port;
        Ok(true)
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use super::FirewallBlock;
    use std::process::{Command, Stdio};

    /// Only devices in private networks get access, never the whole internet
    const PRIVATE_NETS: [&str; 3] = ["192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12"];

    enum Tool {
        Ufw,
        Firewalld,
    }

    fn active_tool() -> Option<Tool> {
        if ufw_enabled() {
            return Some(Tool::Ufw);
        }
        // `--state` works without root
        let running = Command::new("firewall-cmd")
            .arg("--state")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|s| s.success());
        running.then_some(Tool::Firewalld)
    }

    fn ufw_enabled() -> bool {
        let Ok(conf) = std::fs::read_to_string("/etc/ufw/ufw.conf") else { return false };
        let enabled = conf.lines().any(|l| l.trim().eq_ignore_ascii_case("ENABLED=yes"));
        // Incoming connections allowed by default: nothing to open
        let accepts_all = std::fs::read_to_string("/etc/default/ufw")
            .is_ok_and(|d| d.lines().any(|l| l.trim() == "DEFAULT_INPUT_POLICY=\"ACCEPT\""));
        enabled && !accepts_all
    }

    /// `/etc/ufw/user.rules` is readable without root; each rule has a line like
    /// `### tuple ### allow tcp 4000 0.0.0.0/0 any 192.168.50.0/24 in`
    fn ufw_allows(port: u16) -> bool {
        let Ok(rules) = std::fs::read_to_string("/etc/ufw/user.rules") else { return false };
        rules.lines().filter_map(|l| l.strip_prefix("### tuple ###")).any(|tuple| {
            let fields: Vec<&str> = tuple.split_whitespace().collect();
            let [action, proto, ports, ..] = fields[..] else { return false };
            let incoming = fields.last() == Some(&"in");
            action == "allow" && incoming && (proto == "tcp" || proto == "any") && ports_contain(ports, port)
        })
    }

    /// `4000`, `4000,4001` or `4000:4010`
    fn ports_contain(spec: &str, port: u16) -> bool {
        spec.split(',').any(|part| match part.split_once(':') {
            Some((from, to)) => matches!((from.parse::<u16>(), to.parse::<u16>()), (Ok(a), Ok(b)) if (a..=b).contains(&port)),
            None => part.parse() == Ok(port),
        })
    }

    fn firewalld_allows(port: u16) -> bool {
        Command::new("firewall-cmd")
            .arg(format!("--query-port={port}/tcp"))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|s| s.success())
    }

    /// The commands run as root, joined into one script so the password is asked only once
    fn script(tool: &Tool, port: u16) -> String {
        match tool {
            Tool::Ufw => PRIVATE_NETS
                .iter()
                .map(|net| format!("ufw allow from {net} to any port {port} proto tcp comment TeleCat"))
                .collect::<Vec<_>>()
                .join(" && "),
            Tool::Firewalld => {
                format!("firewall-cmd --permanent --add-port={port}/tcp && firewall-cmd --add-port={port}/tcp")
            }
        }
    }

    fn blocked(port: u16) -> Option<Tool> {
        let tool = active_tool()?;
        let open = match tool {
            Tool::Ufw => ufw_allows(port),
            Tool::Firewalld => firewalld_allows(port),
        };
        (!open).then_some(tool)
    }

    pub fn check(port: u16) -> Option<FirewallBlock> {
        let tool = blocked(port)?;
        let command = match tool {
            Tool::Ufw => format!("sudo ufw allow from 192.168.0.0/16 to any port {port} proto tcp"),
            Tool::Firewalld => format!("sudo firewall-cmd --permanent --add-port={port}/tcp && sudo firewall-cmd --reload"),
        };
        let tool = match tool {
            Tool::Ufw => "ufw",
            Tool::Firewalld => "firewalld",
        };
        Some(FirewallBlock { tool, command })
    }

    pub fn open(port: u16) -> Result<bool, String> {
        let Some(tool) = blocked(port) else { return Ok(true) };
        // `pkexec` shows the desktop's password dialog (polkit); `port` is a number, so the
        // script cannot contain anything else
        let status = Command::new("pkexec")
            .args(["/bin/sh", "-c", &script(&tool, port)])
            .stdin(Stdio::null())
            .status()
            .map_err(|e| format!("pkexec: {e}"))?;
        match status.code() {
            Some(0) => Ok(true),
            // Dialog closed or wrong password
            Some(126) => Ok(false),
            Some(127) => Err("not authorized (polkit)".into()),
            _ => Err(format!("firewall command failed ({status})")),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::ports_contain;

        #[test]
        fn port_specs() {
            assert!(ports_contain("4000", 4000));
            assert!(ports_contain("80,4000", 4000));
            assert!(ports_contain("3999:4001", 4000));
            assert!(!ports_contain("40000", 4000));
            assert!(!ports_contain("4001:4010", 4000));
        }
    }
}
