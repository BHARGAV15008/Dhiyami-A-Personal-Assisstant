//! Open Dhiyami for Android. The HUD (frontend/) does the work; this shell adds
//! the phone's own speech recognizer and voice (VoicePlugin.kt), since Android's
//! WebView has no Web Speech API.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

fn voice<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("dhiyamivoice")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.dhiyami.phone", "VoicePlugin")?;
            Ok(())
        })
        .build()
}

/// The phone's own brain: Gemma on the phone, and AI services a web page can't call.
fn brain<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("dhiyamibrain")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.dhiyami.phone", "BrainPlugin")?;
            Ok(())
        })
        .build()
}

/// Pilot: does things in other apps for you, once Android's Accessibility switch is on.
fn pilot<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("dhiyamipilot")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.dhiyami.phone", "PilotPlugin")?;
            Ok(())
        })
        .build()
}

/// Instant commands that need no AI: open an app, alarms, timers, music, volume, flashlight.
fn command<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("dhiyamicommand")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.dhiyami.phone", "CommandPlugin")?;
            Ok(())
        })
        .build()
}

/// Dhiyami's own updates: download a new version from this project's releases, open Android's installer.
fn update<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("dhiyamiupdate")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            _api.register_android_plugin("com.dhiyami.phone", "UpdatePlugin")?;
            Ok(())
        })
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(voice())
        .plugin(brain())
        .plugin(pilot())
        .plugin(command())
        .plugin(update())
        .run(tauri::generate_context!())
        .expect("error while running Dhiyami");
}
