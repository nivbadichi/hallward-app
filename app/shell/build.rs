// Before the program is built: the company page is copied from app/company into
// dist/ beside this file, and Tauri packs that folder into the program. It reads
// one file and writes one file, and takes away what an older build left there. It starts nothing and reaches no network.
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

    let page = Path::new("../company/company.html");
    println!("cargo:rerun-if-changed={}", page.display());
    fs::create_dir_all("dist").expect("the dist folder could not be made");
    fs::copy(page, "dist/index.html").expect("the page was not built: run  node app/company/build.mjs  from the repository root first");
    // No window for a key is opened any more (ADR-0054): its page is not carried.
    for file in ["key.html", "key.js"] {
        let _ = fs::remove_file(Path::new("dist").join(file));
    }
    // The closed list of what a page may ask the core. Each name here gets a permission of its
    // own, and a page is granted it only where tauri.conf.json names it. A core operation that
    // is not on this list cannot be granted to any page at all.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["company_read", "company_send", "gate_decide", "open_result", "line_open", "plan_status"])))
        .expect("the app could not be prepared for building");
}
