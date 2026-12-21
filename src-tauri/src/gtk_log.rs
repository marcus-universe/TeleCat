//! Linux: hides two GLib warnings that every start prints and that TeleCat cannot change.
//! - `Gtk: Theme parsing error: …` comes from the user's GTK theme (system CSS file)
//! - `libayatana-appindicator is deprecated …` comes from the tray library the system ships
//!
//! All other messages are written as usual.

use glib::{LogField, LogLevel, LogWriterOutput};

fn field<'a>(fields: &'a [LogField<'_>], key: &str) -> Option<&'a str> {
    fields.iter().find(|f| f.key() == key).and_then(|f| f.value_str())
}

fn is_noise(domain: Option<&str>, message: &str) -> bool {
    match domain {
        Some("Gtk") => message.starts_with("Theme parsing error:"),
        Some("libayatana-appindicator") => message.contains("is deprecated"),
        _ => false,
    }
}

/// Must run before GTK starts, i.e. before the Tauri builder
pub fn install() {
    glib::log_set_writer_func(|level, fields| {
        if level == LogLevel::Warning {
            if let Some(message) = field(fields, "MESSAGE") {
                if is_noise(field(fields, "GLIB_DOMAIN"), message) {
                    return LogWriterOutput::Handled;
                }
            }
        }
        glib::log_writer_default(level, fields)
    });
}

#[cfg(test)]
mod tests {
    use super::is_noise;

    #[test]
    fn only_the_known_warnings() {
        assert!(is_noise(Some("Gtk"), "Theme parsing error: gtk-dark.css:6691:68: Invalid name of pseudo-class"));
        assert!(is_noise(
            Some("libayatana-appindicator"),
            "libayatana-appindicator is deprecated. Please use libayatana-appindicator-glib in newly written code."
        ));
        assert!(!is_noise(Some("Gtk"), "gtk_widget_show: assertion failed"));
        assert!(!is_noise(None, "Theme parsing error: x"));
    }
}
