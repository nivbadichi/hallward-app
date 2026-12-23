// Before the program is built: the approved page is copied from app/design into
// dist/ beside this file, and Tauri packs that folder into the program. It reads
// one file and writes one file. It starts nothing and reaches no network.
use std::{fs, path::Path};

fn main() {
    // Tauri reads an empty list of capabilities in tauri.conf.json as "every file in
    // capabilities/". So what keeps the page from every built-in operation is that the
    // folder does not exist. A build with that folder present stops here, so that what
    // the page may ask the core can only be widened in tauri.conf.json, in plain sight.
    println!("cargo:rerun-if-changed=capabilities");
    if Path::new("capabilities").exists() {
        panic!("app/shell/capabilities exists: Tauri would grant what is in it to the page. Remove it; name what the page may ask in tauri.conf.json instead.");
    }

    let page = Path::new("../design/first-page.html");
    println!("cargo:rerun-if-changed={}", page.display());
    fs::create_dir_all("dist").expect("the dist folder could not be made");
    fs::copy(page, "dist/index.html").expect("the page was not built: run  node app/design/build-arena.mjs  from the repository root first");
    // The small window for the person's key has its own tiny local page, beside this file.
    for file in ["key.html", "key.js"] {
        println!("cargo:rerun-if-changed=ui/{file}");
        fs::copy(Path::new("ui").join(file), Path::new("dist").join(file)).expect("a file of the key window was not found in app/shell/ui");
    }
    // The closed list of what a page may ask the core. Each name here gets a permission of its
    // own, and a page is granted it only where tauri.conf.json names it. A core operation that
    // is not on this list cannot be granted to any page at all.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["town_read", "say_to_lead", "line_open", "guarded_yes", "say_no", "set_day_budget", "set_run_budget", "set_usage_guard", "plan_status", "runs_are_on", "key_state", "key_open", "key_keep", "key_remove", "key_close"])))
        .expect("the app could not be prepared for building");
}
