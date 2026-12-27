// What the core asks of the door for the company page, and nothing else (ADR-0054).
//
// Everything here is plain text work with no connection of its own, so it can be tested whole: which
// address a read may have, which requests may be sent and how large, what a slip for a gate must say
// before it is signed, and which address may be opened in the person's browser.

use crate::key;
use crate::speak::json_string;
use tauri::ipc::InvokeBody;

/// The requests the page may send, by the names it uses. Nothing else is sent.
const SENDS: [(&str, &str); 12] = [
    ("open", "/company/open"),
    ("round", "/company/round"),
    ("change-answer", "/company/change-answer"),
    ("playback", "/company/playback"),
    ("say", "/company/say"),
    ("answers", "/company/answers"),
    ("change", "/company/change"),
    ("add-link", "/company/add-link"),
    ("correct-reference", "/company/correct-reference"),
    ("hold", "/company/hold"),
    ("resume", "/company/resume"),
    ("settings", "/company/settings"),
];
pub const GATE_SLIP: &str = "/company/gate-slip";
pub const GATE: &str = "/company/gate";
pub const PREVIEW: &str = "/company/preview";
/// The five answers at a gate (door/src/company.js).
const DECISIONS: [&str; 5] = ["go", "go_with_change", "recycle", "hold", "kill"];
/// The door's own limits: the opening form carries the person's files, everything else is words.
const OPEN_MAX_BYTES: usize = 8 * 1024 * 1024;
const SEND_MAX_BYTES: usize = crate::speak::BODY_MAX_BYTES;
const PATH_MAX_BYTES: usize = 512;

fn is_id(text: &str) -> bool {
    !text.is_empty() && text.len() <= 64 && text.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

/// Every byte but the ones that never need it, written as %XX.
fn percent(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// The door's address for a read: "home", "project:<id>" or "doc:<id>:<path>". A path is a relative
/// one in plain parts: no part that is empty or begins with a dot, no backslash, no colon.
pub fn read_address(what: &str) -> Option<String> {
    if what == "home" {
        return Some("/company".to_string());
    }
    if let Some(id) = what.strip_prefix("project:") {
        return is_id(id).then(|| format!("/company/project?id={id}"));
    }
    let (id, path) = what.strip_prefix("doc:")?.split_once(':')?;
    let plain = path.len() <= PATH_MAX_BYTES && !path.chars().any(|c| c == '\\' || c == ':' || c.is_control()) && path.split('/').all(|part| !part.is_empty() && !part.starts_with('.'));
    (is_id(id) && plain).then(|| format!("/company/doc?project={id}&path={}", percent(path)))
}

/// The door's address for a request the page may send, and the most its body may be.
pub fn send_address(what: &str) -> Option<(&'static str, usize)> {
    let (_, path) = SENDS.iter().find(|(name, _)| *name == what)?;
    Some((path, if what == "open" { OPEN_MAX_BYTES } else { SEND_MAX_BYTES }))
}

/// The refusal of a body past its limit, in the door's own shape.
pub fn too_big(most: usize) -> (u16, String) {
    (413, format!("{{\"refused\":[{{\"rule\":\"too-big\",\"message\":\"a request may be at most {most} bytes\"}}]}}"))
}

/// What the page called with: the text named `what`, and the JSON object named `body`, written out again
/// by the program's own JSON writer. Nothing when either is not that.
pub fn sent_by_the_page(called: &InvokeBody) -> Option<(String, String)> {
    let InvokeBody::Json(value) = called else { return None };
    let body = value.get("body").filter(|body| body.is_object())?;
    Some((value.get("what")?.as_str()?.to_string(), body.to_string()))
}

/// The text named `name` in an answer of the door that is a JSON object.
fn text_in(answer: &str, name: &str) -> Option<String> {
    let read = InvokeBody::Json(answer.parse().ok()?);
    let InvokeBody::Json(value) = read else { return None };
    Some(value.get(name)?.as_str()?.to_string())
}

pub fn project_body(project: &str) -> Option<String> {
    is_id(project).then(|| format!("{{\"project\":\"{project}\"}}"))
}

/// The body that asks for a slip; with a slip and its signature, the answer itself. None for a decision
/// that is not one of the five, or a slip or signature that is not plain base64url.
pub fn gate_body(gate: u64, decision: &str, text: &str, signed: Option<(&str, &str)>) -> Option<String> {
    if !DECISIONS.contains(&decision) {
        return None;
    }
    let plain = |text: &str| !text.is_empty() && text.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_');
    let signed = match signed {
        Some((slip, signature)) if plain(slip) && plain(signature) => format!(",\"slip\":\"{slip}\",\"signature\":\"{signature}\""),
        Some(_) => return None,
        None => String::new(),
    };
    Some(format!("{{\"gate\":{gate},\"decision\":\"{decision}\",\"text\":{}{signed}}}", json_string(text)))
}

/// The first line of a gate's slip, and the names of its lines after it, in order (door/src/company.js).
const SLIP_HEAD: &str = "HallWard gate slip 1";
const SLIP_LINES: [&str; 8] = ["gate", "decision", "project", "seat", "text", "issued", "expires", "nonce"];

/// Whether a slip is exactly a slip for this gate, this decision and these words. Nothing else is
/// ever signed: the words are held by their own sha256, made here and not taken from the door.
pub fn is_the_slip(slip: &str, gate: u64, decision: &str, text: &str) -> bool {
    let Some(digest) = key::sha256(text.as_bytes()) else { return false };
    let words: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    let mut lines = slip.split('\n');
    if lines.next() != Some(SLIP_HEAD) {
        return false;
    }
    let mut values = [""; 8];
    for (name, value) in SLIP_LINES.iter().zip(values.iter_mut()) {
        let Some(said) = lines.next().and_then(|line| line.strip_prefix(name)?.strip_prefix(": ")) else { return false };
        *value = said;
    }
    let [for_gate, answer, project, seat, held, issued, expires, nonce] = values;
    let time = |said: &str| said.len() == 24 && said.ends_with('Z') && said.bytes().all(|c| c.is_ascii_digit() || b"-:.TZ".contains(&c));
    lines.next().is_none()
        && for_gate == gate.to_string()
        && DECISIONS.contains(&decision)
        && answer == decision
        && is_id(project)
        && is_id(seat)
        && held == words
        && time(issued)
        && time(expires)
        && nonce.len() == 64
        && nonce.bytes().all(|c| c.is_ascii_hexdigit())
}

/// The address of a result in the door's answer, only when it is a plain address on this computer
/// and not the door itself. It is handed to Windows to open, so every character is held to a short list.
pub fn result_address(answer: &str, door_port: u16) -> Option<String> {
    let url = text_in(answer, "url")?;
    let (port, path) = url.strip_prefix("http://127.0.0.1:")?.split_once('/')?;
    let number = port.parse::<u16>().ok().filter(|n| *n != 0 && *n != door_port && n.to_string() == port);
    let plain = !path.is_empty() && path.len() <= 2048 && !path.contains("..") && path.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_.~/%".contains(&c));
    (number.is_some() && plain).then_some(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_read_is_the_company_one_project_or_one_document_and_nothing_else() {
        assert_eq!(read_address("home").as_deref(), Some("/company"));
        assert_eq!(read_address("project:p-1").as_deref(), Some("/company/project?id=p-1"));
        assert_eq!(read_address("doc:p-1:docs/hallward/prd.md").as_deref(), Some("/company/doc?project=p-1&path=docs%2Fhallward%2Fprd.md"));
        assert_eq!(read_address("doc:p-1:a+b &c=d#e?מ.md").as_deref(), Some("/company/doc?project=p-1&path=a%2Bb%20%26c%3Dd%23e%3F%D7%9E.md"));
        let long = format!("doc:p-1:{}", "a".repeat(PATH_MAX_BYTES + 1));
        for wrong in [
            "", "Home", "home ", "town", "/company", "project:", "project:../x", "project:p 1", "project:p-1&x=1", "project:p-1\r\nX: y", "doc:p-1", "doc:p-1:", "doc::a.md", "doc:p/1:a.md",
            "doc:p-1:/etc/x", "doc:p-1:../company.db", "doc:p-1:docs/../x", "doc:p-1:docs//x", "doc:p-1:docs/", "doc:p-1:docs\\x", "doc:p-1:C:/x", "doc:p-1:.git/config", "doc:p-1:a\nb", "doc:p-1:a\0b", long.as_str(),
        ] {
            assert_eq!(read_address(wrong), None, "{wrong:?}");
        }
    }

    #[test]
    fn only_the_listed_requests_are_sent_and_only_the_opening_form_may_be_large() {
        for (name, path) in SENDS {
            let most = if name == "open" { 8 * 1024 * 1024 } else { 32 * 1024 };
            assert_eq!(send_address(name), Some((path, most)));
        }
        for wrong in ["", "gate", "gate-slip", "preview", "Open", "say ", "/company/say", "sentence"] {
            assert_eq!(send_address(wrong), None, "{wrong:?}");
        }
        assert!(too_big(5).1.contains("\"too-big\""));
    }

    fn called(text: &str) -> InvokeBody {
        InvokeBody::Json(text.parse().unwrap())
    }

    #[test]
    fn a_body_is_a_json_object_and_nothing_else() {
        assert_eq!(sent_by_the_page(&called("{\"what\":\"hold\",\"body\":{\"project\":\"p-1\"}}")), Some(("hold".to_string(), "{\"project\":\"p-1\"}".to_string())));
        let (_, body) = sent_by_the_page(&called("{\"what\":\"say\",\"body\":{\"text\":\"\\\"a\\\"\\r\\n\u{5e9}\"}}")).unwrap();
        assert_eq!(body, "{\"text\":\"\\\"a\\\"\\r\\n\u{5e9}\"}");
        for wrong in ["{\"what\":\"hold\"}", "{\"what\":\"hold\",\"body\":\"{}\"}", "{\"what\":\"hold\",\"body\":[1]}", "{\"what\":\"hold\",\"body\":null}", "{\"what\":5,\"body\":{}}", "[]", "null"] {
            assert_eq!(sent_by_the_page(&called(wrong)), None, "{wrong}");
        }
        assert_eq!(sent_by_the_page(&InvokeBody::Raw(b"{}".to_vec())), None);
    }

    #[test]
    fn the_answer_at_a_gate_is_one_of_five_with_plain_slip_and_signature() {
        assert_eq!(gate_body(7, "go", "\"a\"", None).as_deref(), Some("{\"gate\":7,\"decision\":\"go\",\"text\":\"\\\"a\\\"\"}"));
        assert_eq!(gate_body(7, "kill", "", Some(("c2-_", "sig"))).as_deref(), Some("{\"gate\":7,\"decision\":\"kill\",\"text\":\"\",\"slip\":\"c2-_\",\"signature\":\"sig\"}"));
        for wrong in ["", "yes", "GO", "go\",\"x\":\"", "go "] {
            assert_eq!(gate_body(7, wrong, "", None), None);
        }
        assert_eq!(gate_body(7, "go", "", Some(("a\"b", "s"))), None);
        assert_eq!(gate_body(7, "go", "", Some(("s", ""))), None);
        assert_eq!(project_body("p-1").as_deref(), Some("{\"project\":\"p-1\"}"));
        assert_eq!(project_body("p\"1"), None);
    }

    /// The slip as door/src/company.js writes it. The hash is the sha256 of "abc".
    pub fn a_slip() -> String {
        format!(
            "HallWard gate slip 1\ngate: 7\ndecision: go\nproject: p-1\nseat: client\ntext: ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\nissued: 2026-12-27T10:00:00.000Z\nexpires: 2026-12-27T10:02:00.000Z\nnonce: {}",
            "0f".repeat(32)
        )
    }

    #[cfg(windows)]
    #[test]
    fn a_slip_is_signed_only_for_this_gate_this_decision_and_these_words() {
        let good = a_slip();
        assert!(is_the_slip(&good, 7, "go", "abc"));
        assert!(!is_the_slip(&good, 8, "go", "abc"), "another gate");
        assert!(!is_the_slip(&good, 7, "kill", "abc"), "another decision");
        for words in ["", "abd", "abc ", "abc\n"] {
            assert!(!is_the_slip(&good, 7, "go", words), "other words: {words:?}");
        }
        for (from, to) in [
            ("gate slip 1", "slip 1"), ("HallWard gate slip 1\n", ""), ("gate: 7", "gate: 07"), ("gate: 7", "gate: 7 "), ("decision: go", "decision: go_with_change"), ("decision: go", "decision:go"),
            ("project: p-1", "project: p-1 and all others"), ("project: p-1\n", ""), ("seat: client", "seat: "), ("seat: client\n", "seat: client\nseat: owner\n"), ("nonce: 0f", "nonce: zz"), ("issued: 2026", "issued: soon 2026"), ("\n", "\r\n"),
        ] {
            let wrong = good.replacen(from, to, if from == "\n" { 99 } else { 1 });
            assert_ne!(wrong, good);
            assert!(!is_the_slip(&wrong, 7, "go", "abc"), "{wrong:?}");
        }
        assert!(!is_the_slip(&format!("{good}\n"), 7, "go", "abc"));
        assert!(!is_the_slip("", 7, "go", "abc"));
        // A decision that is none of the five is never signed, even when the slip says the same.
        assert!(!is_the_slip(&good.replace("decision: go", "decision: all"), 7, "all", "abc"));
    }

    #[test]
    fn only_a_plain_address_on_this_computer_that_is_not_the_door_is_opened() {
        let answer = |url: &str| format!("{{\"url\":{}}}", json_string(url));
        let good = format!("http://127.0.0.1:50123/{}/index.html", "ab".repeat(32));
        assert_eq!(result_address(&answer(&good), 4711), Some(good.clone()));
        assert_eq!(result_address(&answer(&good), 50123), None, "the door itself");
        for wrong in [
            "", "https://127.0.0.1:50123/x", "http://localhost:50123/x", "http://127.0.0.1/x", "http://127.0.0.1:50123", "http://127.0.0.1:50123/", "http://127.0.0.1:0/x", "http://127.0.0.1:050123/x", "http://127.0.0.1:70000/x",
            "http://127.0.0.1:50123@evil.example/x", "http://127.0.0.1:80.evil.example/x", "http://127.0.0.1.evil.example:80/x", "http://127.0.0.1:50123/x y", "http://127.0.0.1:50123/x\" --y", "http://127.0.0.1:50123/x?y=1", "http://127.0.0.1:50123/../x",
            "file:///C:/Windows/notepad.exe", "C:\\Windows\\notepad.exe", "ms-settings:privacy", " http://127.0.0.1:50123/x",
        ] {
            assert_eq!(result_address(&answer(wrong), 4711), None, "{wrong:?}");
        }
        for wrong in ["", "{}", "[]", "{\"url\":5}", &good] {
            assert_eq!(result_address(wrong, 4711), None);
        }
    }
}
