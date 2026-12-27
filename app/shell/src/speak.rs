// How the core speaks to the door it started (ADR-0039, decision 3).
//
// - Only to 127.0.0.1, and only to the port the core's own door reported. A program that
//   already held some other port is never sent the token.
// - Every request carries the door's token in the Authorization header and no Origin.
// - Only what is on a closed list is ever asked. For the company (ADR-0054) that list is in company.rs.
//   The one below is a town's, which no start of the app opens any more: the door's reads, the
//   owner's sentence, the line of changes, a slip for a yes, an answer to a question, and the
//   town's daily limit.
// The token lives in this struct, in the core's memory, and nowhere else: it is never
// written to a file, a log, an error or an answer.
//
// The door is Node's own HTTP server on this computer, so this is a small HTTP/1.1 client
// over the standard library: one request per connection, the answer read to its end.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

/// The door's reads the page may ask for, by the names the page uses. Nothing else is a read.
const READS: [(&str, &str); 9] = [
    ("town", "/town"),
    ("agents", "/agents"),
    ("jobs", "/jobs"),
    ("runs", "/runs"),
    ("questions", "/questions"),
    ("change-log", "/change-log"),
    ("money", "/money"),
    ("starter", "/starter"),
    ("usage", "/usage"),
];
const SENTENCE: &str = "/sentence";
const LINE: &str = "/line";
const SLIP: &str = "/slip";
const ANSWER: &str = "/answer";
const DAY_BUDGET: &str = "/day-budget";
/// The town's daily limit, in whole dollars (door/src/day-budget.js): the door's own range.
pub const DAY_BUDGET_LOWEST: u64 = 1;
pub const DAY_BUDGET_HIGHEST: u64 = 20;
const USAGE_GUARD: &str = "/usage-guard";
/// Where HallWard pauses new work on the owner's own Claude plan, in percent of his Claude limits, in steps of five (door/src/usage-guard.js): the door's own range.
pub const USAGE_GUARD_LOWEST: u64 = 50;
pub const USAGE_GUARD_HIGHEST: u64 = 95;
const RUN_BUDGET: &str = "/run-budget";
/// What one run may cost, in US dollars, in steps of half a dollar (door/src/run-budget.js): the door's own range.
pub const RUN_BUDGET_LOWEST: f64 = 0.5;
pub const RUN_BUDGET_HIGHEST: f64 = 20.0;
/// The first line of every slip the door hands out (door/src/slip.js).
const SLIP_HEAD: &str = "HallWard slip 1";

/// The door's own limit on a request (door/src/door.js). A larger sentence is refused here, unsent.
pub const BODY_MAX_BYTES: usize = 32 * 1024;
/// More than the door ever answers; an answer past it is cut and counts as no answer.
const ANSWER_MAX_BYTES: u64 = 16 * 1024 * 1024;
/// How long a body past BODY_MAX_BYTES may take to be sent, and then to be answered.
const LARGE_WAIT: Duration = Duration::from_secs(120);
const HEAD_MAX_BYTES: usize = 64 * 1024;

pub const OUT_OF_REACH: &str = "The town did not answer.";

/// The path of a read on the closed list, or nothing.
pub fn read_path(what: &str) -> Option<&'static str> {
    READS.iter().find(|(name, _)| *name == what).map(|(_, path)| *path)
}

/// Whether an address is the core's own door: 127.0.0.1 and the port that door reported.
pub fn is_the_door(address: &SocketAddr, port: u16) -> bool {
    matches!(address, SocketAddr::V4(a) if *a.ip() == Ipv4Addr::LOCALHOST && a.port() == port && port != 0)
}

/// The door's first line: `HALLWARD_DOOR_PORT=<number>`, alone on its line. Anything else is no port.
pub fn parse_port_line(line: &str) -> Option<u16> {
    let line = line.strip_suffix('\n').unwrap_or(line);
    let line = line.strip_suffix('\r').unwrap_or(line);
    let digits = line.strip_prefix("HALLWARD_DOOR_PORT=")?;
    if digits.is_empty() || digits.len() > 5 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse::<u16>().ok().filter(|port| *port != 0)
}

/// A piece of text as a JSON string, with its quotes.
pub fn json_string(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 || c == '\u{2028}' || c == '\u{2029}' => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// The slip in the door's answer to a request for one: `{"slip":"<base64url>", ...}`, the slip first.
/// Only the letters of base64url are taken, so nothing in the answer needs to be unescaped.
pub fn slip_in(answer: &str) -> Option<&str> {
    let rest = answer.strip_prefix("{\"slip\":\"")?;
    let end = rest.find('"')?;
    let slip = &rest[..end];
    (!slip.is_empty() && slip.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')).then_some(slip)
}

/// What a slip says it is a yes to, in the engine's own short values: the job, its kind and its agent.
/// The core needs only that the slip reads as one; the values are read by the tests.
#[cfg_attr(not(test), allow(dead_code))]
#[derive(Debug, PartialEq)]
pub struct Asked<'a> {
    pub job: &'a str,
    pub kind: &'a str,
    pub agent: &'a str,
}

/// The names of a slip's lines after its first, in their fixed order (door/src/slip.js).
const SLIP_LINES: [&str; 10] = ["question", "answer", "job", "kind", "agent", "project", "cost", "issued", "expires", "nonce"];

/// Reads a slip the door handed out, as the text it is. It is read only when it is exactly a
/// slip for a yes to this very question: every line there once, in its place, and the job, its
/// kind and its agent short plain values. Nothing else is ever signed.
pub fn read_slip(slip: &str, question: u64) -> Option<Asked<'_>> {
    let mut lines = slip.split('\n');
    if lines.next() != Some(SLIP_HEAD) {
        return None;
    }
    let mut values = [""; 10];
    for (name, value) in SLIP_LINES.iter().zip(values.iter_mut()) {
        *value = lines.next()?.strip_prefix(name)?.strip_prefix(": ")?;
    }
    if lines.next().is_some() {
        return None;
    }
    let number = |said: &str| (!said.is_empty() && said.len() <= 15 && said.bytes().all(|c| c.is_ascii_digit()) && !said.starts_with('0')).then(|| said.parse::<u64>().ok()).flatten();
    let short = |said: &str| !said.is_empty() && said.len() <= SLIP_NAME_MAX && said.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-');
    let [said, answer, job, kind, agent, ..] = values;
    (number(said) == Some(question) && answer == "yes" && number(job).is_some() && short(kind) && short(agent)).then_some(Asked { job, kind, agent })
}

/// The longest kind or agent a slip may name.
pub const SLIP_NAME_MAX: usize = 40;

/// How the line of changes ended.
#[derive(Debug, PartialEq)]
pub enum Ended {
    /// The door answered the request for the line with a refusal: its status and its own words.
    Refused(u16, String),
    /// The line could not be opened, or it dropped.
    Dropped,
}

pub struct Door {
    port: u16,
    token: String,
}

impl Door {
    pub fn new(port: u16, token: String) -> Door {
        Door { port, token }
    }

    #[cfg(test)]
    pub fn token_for_the_test(&self) -> &str {
        &self.token
    }

    fn connect(&self) -> io::Result<TcpStream> {
        let address = SocketAddr::from((Ipv4Addr::LOCALHOST, self.port));
        if !is_the_door(&address, self.port) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "not the door's address"));
        }
        let stream = TcpStream::connect_timeout(&address, Duration::from_secs(3))?;
        // What was reached is asked too, before the token is sent.
        if !stream.peer_addr().is_ok_and(|peer| is_the_door(&peer, self.port)) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "not the door's address"));
        }
        stream.set_write_timeout(Some(Duration::from_secs(10)))?;
        stream.set_read_timeout(Some(Duration::from_secs(30)))?;
        Ok(stream)
    }

    /// The whole request as it is sent. No Origin, ever.
    fn request(&self, method: &str, path: &str, accept: &str, body: Option<&str>) -> String {
        let mut text = format!(
            "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nAccept: {accept}\r\nConnection: close\r\n",
            self.port, self.token
        );
        if let Some(body) = body {
            text.push_str(&format!("Content-Type: application/json\r\nContent-Length: {}\r\n", body.len()));
        }
        text.push_str("\r\n");
        if let Some(body) = body {
            text.push_str(body);
        }
        text
    }

    /// The port the door reported, to know its own address from a result's.
    pub fn port(&self) -> u16 {
        self.port
    }

    /// A read of the company, by an address company.rs made.
    pub fn company_get(&self, address: &str) -> Result<(u16, String), String> {
        self.ask("GET", address, None).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// A request about the company, to an address of company.rs's list.
    pub fn company_post(&self, address: &str, body: &str) -> Result<(u16, String), String> {
        self.ask("POST", address, Some(body)).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// One request, the answer read to its end: the status and the answer's text.
    fn ask(&self, method: &str, path: &str, body: Option<&str>) -> io::Result<(u16, String)> {
        let mut stream = self.connect()?;
        // The opening form with the person's files: more to send, to check and to put on the disk.
        if body.is_some_and(|body| body.len() > BODY_MAX_BYTES) {
            stream.set_write_timeout(Some(LARGE_WAIT))?;
            stream.set_read_timeout(Some(LARGE_WAIT))?;
        }
        stream.write_all(self.request(method, path, "application/json", body).as_bytes())?;
        stream.flush()?;
        let mut reader = BufReader::new(stream);
        let head = read_head(&mut reader)?;
        let mut answer = Vec::new();
        body_of(reader, &head).take(ANSWER_MAX_BYTES + 1).read_to_end(&mut answer)?;
        if answer.len() as u64 > ANSWER_MAX_BYTES {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "the answer is too long"));
        }
        Ok((head.status, String::from_utf8_lossy(&answer).into_owned()))
    }

    /// One of the door's reads. `None` when the name is not on the list: nothing is sent then.
    pub fn read(&self, what: &str) -> Option<Result<(u16, String), String>> {
        let path = read_path(what)?;
        Some(self.ask("GET", path, None).map_err(|_| OUT_OF_REACH.to_string()))
    }

    /// The owner's sentence for the lead. The key is the page's own name for this one sentence.
    pub fn say(&self, key: &str, text: &str, real: bool) -> Result<(u16, String), String> {
        let real = if real { ",\"real\":true" } else { "" };
        let body = format!("{{\"key\":{},\"text\":{}{real}}}", json_string(key), json_string(text));
        if body.len() > BODY_MAX_BYTES {
            return Ok((413, format!("{{\"refused\":[{{\"rule\":\"too-big\",\"message\":\"a request may be at most {BODY_MAX_BYTES} bytes\"}}]}}")));
        }
        self.ask("POST", SENTENCE, Some(&body)).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// Asks the door for a slip for a yes to one question. Nothing is answered by this.
    pub fn slip(&self, question: u64) -> Result<(u16, String), String> {
        self.ask("POST", SLIP, Some(&format!("{{\"question\":{question}}}"))).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// The owner's no to one question. A no needs no slip.
    pub fn answer_no(&self, question: u64) -> Result<(u16, String), String> {
        self.ask("POST", ANSWER, Some(&format!("{{\"question\":{question},\"answer\":\"no\"}}"))).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// The town's daily limit, whole dollars from 1 to 20. Outside that nothing is sent: the answer is a
    /// refusal in the door's own shape, so the page reads it as it reads the door's.
    pub fn set_day_budget(&self, dollars: u64) -> Result<(u16, String), String> {
        if !(DAY_BUDGET_LOWEST..=DAY_BUDGET_HIGHEST).contains(&dollars) {
            return Ok((400, format!("{{\"refused\":[{{\"rule\":\"day-budget-not-understood\",\"message\":\"the town's daily limit is a whole number of dollars, {DAY_BUDGET_LOWEST} to {DAY_BUDGET_HIGHEST}\"}}]}}")));
        }
        self.ask("POST", DAY_BUDGET, Some(&format!("{{\"amount\":{dollars}}}"))).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// Where HallWard pauses new work, a share of the owner's own Claude limits from 50 to 95 percent in steps of five. Outside that
    /// nothing is sent: the answer is a refusal in the door's own shape, as for the day's limit.
    pub fn set_usage_guard(&self, pause: u64) -> Result<(u16, String), String> {
        if !(USAGE_GUARD_LOWEST..=USAGE_GUARD_HIGHEST).contains(&pause) || pause % 5 != 0 {
            return Ok((400, format!("{{\"refused\":[{{\"rule\":\"usage-guard-not-understood\",\"message\":\"where HallWard pauses is a share of your Claude limits from {USAGE_GUARD_LOWEST} to {USAGE_GUARD_HIGHEST} percent, in steps of 5\"}}]}}")));
        }
        self.ask("POST", USAGE_GUARD, Some(&format!("{{\"pause\":{pause}}}"))).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// What one run may cost, dollars from 0.5 to 20 in steps of half a dollar. Outside that nothing is sent: the
    /// answer is a refusal in the door's own shape, as for the day's limit.
    pub fn set_run_budget(&self, dollars: f64) -> Result<(u16, String), String> {
        let halves = dollars * 2.0;
        let on_a_half = dollars.is_finite() && (halves - halves.round()).abs() < 1e-9;
        if !on_a_half || !(RUN_BUDGET_LOWEST..=RUN_BUDGET_HIGHEST).contains(&dollars) {
            return Ok((400, format!("{{\"refused\":[{{\"rule\":\"run-budget-not-understood\",\"message\":\"what one run may cost is an amount of dollars from {RUN_BUDGET_LOWEST} to {RUN_BUDGET_HIGHEST}, in steps of half a dollar\"}}]}}")));
        }
        self.ask("POST", RUN_BUDGET, Some(&format!("{{\"amount\":{dollars}}}"))).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// For the app's own test only: an answer in any words, to see the door refuse it.
    #[cfg(test)]
    pub fn answer_in_any_words(&self, body: &str) -> Result<(u16, String), String> {
        self.ask("POST", ANSWER, Some(body)).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// The owner's yes to one question: the slip the door handed out, and its signature.
    /// Both are base64url; anything else is not sent.
    pub fn answer_yes(&self, question: u64, slip: &str, signature: &str) -> Result<(u16, String), String> {
        let plain = |text: &str| !text.is_empty() && text.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_');
        if !plain(slip) || !plain(signature) {
            return Err(OUT_OF_REACH.to_string());
        }
        let body = format!("{{\"question\":{question},\"answer\":\"yes\",\"slip\":\"{slip}\",\"signature\":\"{signature}\"}}");
        if body.len() > BODY_MAX_BYTES {
            return Err(OUT_OF_REACH.to_string());
        }
        self.ask("POST", ANSWER, Some(&body)).map_err(|_| OUT_OF_REACH.to_string())
    }

    /// Holds the door's line of changes open and calls `heard` with the name of each event
    /// ("open", "changed"). Returns when the line ends, with how it ended.
    pub fn listen(&self, mut heard: impl FnMut(&str)) -> Ended {
        let opened = (|| -> io::Result<(Head, BufReader<TcpStream>)> {
            let mut stream = self.connect()?;
            stream.write_all(self.request("GET", LINE, "text/event-stream", None).as_bytes())?;
            stream.flush()?;
            let mut reader = BufReader::new(stream);
            let head = read_head(&mut reader)?;
            Ok((head, reader))
        })();
        let Ok((head, reader)) = opened else { return Ended::Dropped };
        if head.status != 200 {
            let mut answer = Vec::new();
            let _ = body_of(reader, &head).take(HEAD_MAX_BYTES as u64).read_to_end(&mut answer);
            return Ended::Refused(head.status, String::from_utf8_lossy(&answer).into_owned());
        }
        // The door says nothing while nothing changes, for as long as that is: no time limit on the line.
        if reader.get_ref().set_read_timeout(None).is_err() {
            return Ended::Dropped;
        }
        let mut lines = BufReader::new(body_of(reader, &head));
        let mut event = String::new();
        let mut line = String::new();
        loop {
            line.clear();
            match (&mut lines).take(HEAD_MAX_BYTES as u64).read_line(&mut line) {
                Ok(n) if n > 0 && line.ends_with('\n') => {}
                _ => return Ended::Dropped,
            }
            let text = line.trim_end_matches(['\r', '\n']);
            if let Some(name) = text.strip_prefix("event:") {
                event = name.trim().to_string();
            } else if text.is_empty() && !event.is_empty() {
                heard(&event);
                event.clear();
            }
        }
    }
}

struct Head {
    status: u16,
    chunked: bool,
    length: Option<u64>,
}

/// The status line and the headers of an answer.
fn read_head(reader: &mut impl BufRead) -> io::Result<Head> {
    let bad = || io::Error::new(io::ErrorKind::InvalidData, "not an answer of the door");
    let mut seen = 0usize;
    let mut next = |reader: &mut dyn BufRead| -> io::Result<String> {
        let mut line = String::new();
        let n = reader.take((HEAD_MAX_BYTES - seen) as u64 + 1).read_line(&mut line)?;
        seen += n;
        if n == 0 || !line.ends_with('\n') || seen > HEAD_MAX_BYTES {
            return Err(bad());
        }
        Ok(line.trim_end_matches(['\r', '\n']).to_string())
    };
    let first = next(reader)?;
    let mut words = first.split(' ');
    if !words.next().is_some_and(|w| w == "HTTP/1.1" || w == "HTTP/1.0") {
        return Err(bad());
    }
    let status = words.next().filter(|w| w.len() == 3).and_then(|w| w.parse::<u16>().ok()).ok_or_else(bad)?;
    let mut head = Head { status, chunked: false, length: None };
    loop {
        let line = next(reader)?;
        if line.is_empty() {
            return Ok(head);
        }
        let (name, value) = line.split_once(':').ok_or_else(bad)?;
        let value = value.trim();
        if name.eq_ignore_ascii_case("transfer-encoding") {
            head.chunked = value.to_ascii_lowercase().contains("chunked");
        } else if name.eq_ignore_ascii_case("content-length") {
            head.length = Some(value.parse::<u64>().map_err(|_| bad())?);
        }
    }
}

/// What follows the headers, as plain bytes whichever way the door framed it.
fn body_of<R: BufRead + 'static>(reader: R, head: &Head) -> Box<dyn Read> {
    if head.chunked {
        Box::new(Chunked { inner: reader, left: 0, done: false })
    } else if let Some(length) = head.length {
        Box::new(reader.take(length))
    } else {
        Box::new(reader)
    }
}

/// An answer sent in pieces, each with its length before it (HTTP/1.1 "chunked"), read as one.
struct Chunked<R> {
    inner: R,
    left: u64,
    done: bool,
}

impl<R: BufRead> Read for Chunked<R> {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        let cut = || io::Error::new(io::ErrorKind::UnexpectedEof, "the answer was cut");
        if self.done || into.is_empty() {
            return Ok(0);
        }
        if self.left == 0 {
            let mut line = String::new();
            if (&mut self.inner).take(64).read_line(&mut line)? == 0 || !line.ends_with('\n') {
                return Err(cut());
            }
            let size = line.trim().split(';').next().unwrap_or("").trim();
            self.left = u64::from_str_radix(size, 16).map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "not a length"))?;
            if self.left == 0 {
                self.done = true;
                return Ok(0);
            }
        }
        let most = into.len().min(usize::try_from(self.left).unwrap_or(usize::MAX));
        let n = self.inner.read(&mut into[..most])?;
        if n == 0 {
            return Err(cut());
        }
        self.left -= n as u64;
        if self.left == 0 {
            let mut end = [0u8; 2];
            self.inner.read_exact(&mut end)?;
            if &end != b"\r\n" {
                return Err(io::Error::new(io::ErrorKind::InvalidData, "a piece did not end where it said"));
            }
        }
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::sync::mpsc;
    use std::thread;

    const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    // A stand-in for the door: takes one connection, keeps what was sent, answers with the given bytes.
    fn stand_in(answer: &[u8]) -> (u16, mpsc::Receiver<String>) {
        let answer = answer.to_vec();
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (said, heard) = mpsc::channel();
        thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut got = Vec::new();
            let mut part = [0u8; 4096];
            // the request's head, and a body when a length was named
            loop {
                let n = stream.read(&mut part).unwrap();
                got.extend_from_slice(&part[..n]);
                let text = String::from_utf8_lossy(&got).into_owned();
                if let Some(at) = text.find("\r\n\r\n") {
                    let length = text.lines().find_map(|l| l.strip_prefix("Content-Length: ")).and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
                    if got.len() >= at + 4 + length || n == 0 {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            let _ = said.send(String::from_utf8_lossy(&got).into_owned());
            stream.write_all(&answer).unwrap();
        });
        (port, heard)
    }

    // One piece of an answer sent in pieces: its length in hex, the piece, and the end of the piece.
    #[test]
    fn a_piece_that_does_not_end_where_it_said_is_not_read_on() {
        let whole = |bytes: &'static [u8]| {
            let mut read = String::new();
            Chunked { inner: io::BufReader::new(bytes), left: 0, done: false }.read_to_string(&mut read).map(|_| read)
        };
        assert_eq!(whole(b"3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n").unwrap(), "abcde");
        assert!(whole(b"3\r\nabcXX2\r\nde\r\n0\r\n\r\n").is_err());
        assert!(whole(b"3\r\nabc").is_err());
    }

    fn piece(text: &str) -> String {
        format!("{:x}\r\n{text}\r\n", text.len())
    }

    #[test]
    fn the_port_line_is_read_only_in_its_exact_form() {
        assert_eq!(parse_port_line("HALLWARD_DOOR_PORT=51234"), Some(51234));
        assert_eq!(parse_port_line("HALLWARD_DOOR_PORT=51234\r\n"), Some(51234));
        assert_eq!(parse_port_line("HALLWARD_DOOR_PORT=1\n"), Some(1));
        assert_eq!(parse_port_line("HALLWARD_DOOR_PORT=65535"), Some(65535));
        for wrong in [
            "",
            "HALLWARD_DOOR_PORT=",
            "HALLWARD_DOOR_PORT=0",
            "HALLWARD_DOOR_PORT=65536",
            "HALLWARD_DOOR_PORT=123456",
            "HALLWARD_DOOR_PORT=-1",
            "HALLWARD_DOOR_PORT=+80",
            "HALLWARD_DOOR_PORT= 80",
            "HALLWARD_DOOR_PORT=80 ",
            "HALLWARD_DOOR_PORT=8o",
            "HALLWARD_DOOR_PORT=80\nHALLWARD_DOOR_PORT=81",
            " HALLWARD_DOOR_PORT=80",
            "hallward_door_port=80",
            "The door is open at http://127.0.0.1:4790, on this computer only.",
            "HALLWARD_DOOR_PORT=80=81",
            "HALLWARD_DOOR_PORT=８０",
        ] {
            assert_eq!(parse_port_line(wrong), None, "{wrong:?} was read as a port");
        }
    }

    #[test]
    fn only_127_0_0_1_and_the_reported_port_is_the_door() {
        let at = |text: &str| text.parse::<SocketAddr>().unwrap();
        assert!(is_the_door(&at("127.0.0.1:51234"), 51234));
        for other in ["127.0.0.1:51235", "127.0.0.2:51234", "0.0.0.0:51234", "192.168.1.10:51234", "8.8.8.8:51234", "[::1]:51234", "[::ffff:127.0.0.1]:51234"] {
            assert!(!is_the_door(&at(other), 51234), "{other} was taken for the door");
        }
        assert!(!is_the_door(&at("127.0.0.1:0"), 0));
    }

    #[test]
    fn the_reads_are_a_closed_list() {
        for (name, path) in READS {
            assert_eq!(read_path(name), Some(path));
        }
        assert_eq!(READS.len(), 9);
        for other in ["", "line", "Starter", "starter/", "starters", "sentence", "/town", "town/", "town?x=1", "Town", "../town", "answer", "yes", "start", "token", "town\r\nHost: x"] {
            assert_eq!(read_path(other), None, "{other:?} is not a read");
        }
        // a name that is not on the list sends nothing at all
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        assert!(Door::new(port, TOKEN.into()).read("answer").is_none());
        assert!(heard.try_recv().is_err());
    }

    #[test]
    fn a_read_brings_the_token_names_this_computer_and_sends_no_origin() {
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n7\r\n{\"name\"\r\nb\r\n:\"Sample\"}\n\r\n0\r\n\r\n");
        let answer = Door::new(port, TOKEN.into()).read("town").unwrap().unwrap();
        assert_eq!(answer, (200, "{\"name\":\"Sample\"}\n".to_string()));
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("GET /town HTTP/1.1\r\n"), "{sent}");
        assert!(sent.contains(&format!("\r\nHost: 127.0.0.1:{port}\r\n")));
        assert!(sent.contains(&format!("\r\nAuthorization: Bearer {TOKEN}\r\n")));
        assert!(!sent.to_ascii_lowercase().contains("origin"), "an origin was sent");
        assert!(!sent.to_ascii_lowercase().contains("referer"));
    }

    #[test]
    fn an_answer_with_a_length_and_a_refusal_are_both_read() {
        let (port, _) = stand_in(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 14\r\n\r\n{\"refused\":[]}and more that is not the answer");
        assert_eq!(Door::new(port, TOKEN.into()).read("jobs").unwrap().unwrap(), (401, "{\"refused\":[]}".to_string()));
    }

    #[test]
    fn something_that_is_not_the_door_gives_no_answer_and_no_words_of_its_own() {
        for junk in [&b"SSH-2.0-OpenSSH\r\n"[..], b"HTTP/1.1 abc\r\n\r\n", b"", b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n"] {
            let (port, _) = stand_in(junk);
            assert_eq!(Door::new(port, TOKEN.into()).read("town").unwrap(), Err(OUT_OF_REACH.to_string()));
        }
        // nothing listens there at all
        let free = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap().local_addr().unwrap().port();
        let said = Door::new(free, TOKEN.into()).read("town").unwrap().unwrap_err();
        assert_eq!(said, OUT_OF_REACH);
        assert!(!said.contains(TOKEN));
    }

    #[test]
    fn the_company_is_asked_and_told_with_the_token_and_no_origin_also_with_a_large_body() {
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        assert_eq!(Door::new(port, TOKEN.into()).company_get("/company/project?id=p-1").unwrap(), (200, "{}".to_string()));
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("GET /company/project?id=p-1 HTTP/1.1\r\n") && sent.contains(&format!("\r\nAuthorization: Bearer {TOKEN}\r\n")));
        assert!(!sent.to_ascii_lowercase().contains("origin"));

        let (port, heard) = stand_in(b"HTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\n{}");
        let body = format!("{{\"need\":\"{}\"}}", "x".repeat(200 * 1024));
        assert_eq!(Door::new(port, TOKEN.into()).company_post("/company/open", &body).unwrap().0, 201);
        assert_eq!(heard.recv().unwrap().split("\r\n\r\n").nth(1).unwrap(), body);
    }

    #[test]
    fn a_sentence_is_sent_as_json_whatever_its_words() {
        let (port, heard) = stand_in(b"HTTP/1.1 201 Created\r\nContent-Length: 16\r\n\r\n{\"created\":true}");
        let text = "He said \"hi\" \\ twice\n\tשלום \u{1}\u{2028}";
        let answer = Door::new(port, TOKEN.into()).say("key-1", text, false).unwrap();
        assert_eq!(answer, (201, "{\"created\":true}".to_string()));
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("POST /sentence HTTP/1.1\r\n"));
        assert!(sent.contains("\r\nContent-Type: application/json\r\n"));
        let body = sent.split("\r\n\r\n").nth(1).unwrap();
        assert_eq!(body, "{\"key\":\"key-1\",\"text\":\"He said \\\"hi\\\" \\\\ twice\\n\\tשלום \\u0001\\u2028\"}");
        assert!(sent.contains(&format!("\r\nContent-Length: {}\r\n", body.len())));
    }

    #[test]
    fn a_sentence_past_the_doors_limit_is_refused_unsent() {
        let (port, heard) = stand_in(b"HTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\n{}");
        let (status, said) = Door::new(port, TOKEN.into()).say("k", &"a".repeat(BODY_MAX_BYTES), true).unwrap();
        assert_eq!(status, 413);
        assert!(said.contains("too-big"));
        assert!(heard.try_recv().is_err(), "it was sent");
    }

    #[test]
    fn the_line_tells_each_event_and_then_that_it_dropped() {
        let answer = format!(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n{}{}40\r\nevent: changed\nda",
            piece("event: open\ndata: {\"at\":\"2026-12-08T10:00\"}\n\n"),
            piece("event: changed\ndata: {\"what\":1}\n\n"),
        );
        let (port, heard) = stand_in(answer.as_bytes());
        let mut events = Vec::new();
        let ended = Door::new(port, TOKEN.into()).listen(|event| events.push(event.to_string()));
        assert_eq!(events, ["open", "changed"]);
        assert_eq!(ended, Ended::Dropped);
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("GET /line HTTP/1.1\r\n"));
        assert!(sent.contains(&format!("\r\nAuthorization: Bearer {TOKEN}\r\n")));
        assert!(!sent.to_ascii_lowercase().contains("origin"));
    }

    #[test]
    fn a_refused_line_says_the_doors_own_words() {
        let (port, _) = stand_in(b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 14\r\n\r\n{\"refused\":[]}");
        assert_eq!(Door::new(port, TOKEN.into()).listen(|_| panic!("no event")), Ended::Refused(401, "{\"refused\":[]}".to_string()));
    }

    #[test]
    fn a_slip_is_taken_from_the_doors_answer_only_in_its_exact_form() {
        assert_eq!(slip_in("{\"slip\":\"SGFsbFdhcmQ-_0\",\"expires\":\"2026-12-08T10:02:00.000Z\"}"), Some("SGFsbFdhcmQ-_0"));
        for wrong in ["", "{}", "{\"slip\":\"\"}", "{\"slip\":\"ab+c\"}", "{\"slip\":\"ab\\\"c\"}", "{\"refused\":[{\"message\":\"{\\\"slip\\\":\\\"abc\\\"\"}]}", " {\"slip\":\"abc\"}", "{\"slip\":\"abc"] {
            assert_eq!(slip_in(wrong), None, "{wrong:?}");
        }
    }

    fn a_slip(question: &str, answer: &str) -> String {
        format!(
            "HallWard slip 1\nquestion: {question}\nanswer: {answer}\njob: 2\nkind: send_or_post\nagent: pippa\nproject: none\ncost: not recorded\nissued: 2026-12-08T10:00:00.000Z\nexpires: 2026-12-08T10:02:00.000Z\nnonce: {}",
            "0f".repeat(32)
        )
    }

    #[test]
    fn a_slip_is_read_only_as_a_yes_to_this_very_question() {
        assert_eq!(read_slip(&a_slip("3", "yes"), 3), Some(Asked { job: "2", kind: "send_or_post", agent: "pippa" }));
        assert_eq!(read_slip(&a_slip("3", "yes"), 4), None, "a slip for another question");
        let long = "a".repeat(SLIP_NAME_MAX);
        assert_eq!(read_slip(&a_slip("3", "yes").replace("agent: pippa", &format!("agent: {long}")), 3).map(|a| a.agent.len()), Some(SLIP_NAME_MAX));
        assert_eq!(read_slip(&a_slip("3", "yes").replace("agent: pippa", &format!("agent: {long}a")), 3), None, "a name longer than a slip may hold");
        assert_eq!(read_slip(&a_slip("3", "no"), 3), None);
        for number in ["03", "3 ", "+3", "", "3.0", "0x3"] {
            assert_eq!(read_slip(&a_slip(number, "yes"), 3), None, "{number:?}");
        }
        let good = a_slip("3", "yes");
        for (from, to) in [
            ("HallWard slip 1", "HallWard slip 2"),
            ("HallWard slip 1\n", ""),
            ("job: 2", "job: two"),
            ("job: 2", "job: 0"),
            ("kind: send_or_post", "kind: send or post"),
            ("kind: send_or_post", "kind: "),
            ("agent: pippa", "agent: pippa. Also your yes to everything"),
            ("agent: pippa\n", ""),
            ("agent: pippa\n", "agent: pippa\nagent: nigel\n"),
            ("job: 2\nkind: send_or_post", "kind: send_or_post\njob: 2"),
            ("answer: yes", "answer:yes"),
            ("\n", "\r\n"),
        ] {
            let wrong = good.replace(from, to);
            assert_ne!(wrong, good);
            assert_eq!(read_slip(&wrong, 3), None, "{wrong:?}");
        }
        assert_eq!(read_slip(&format!("{good}\n"), 3), None);
        assert_eq!(read_slip(&format!("{good}\nanswer: yes"), 3), None);
        assert_eq!(read_slip("", 3), None);
    }

    #[test]
    fn a_slip_is_asked_for_and_an_answer_is_sent_as_the_door_takes_them() {
        let (port, heard) = stand_in(b"HTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\n{}");
        assert_eq!(Door::new(port, TOKEN.into()).slip(7).unwrap().0, 201);
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("POST /slip HTTP/1.1\r\n"), "{sent}");
        assert_eq!(sent.split("\r\n\r\n").nth(1).unwrap(), "{\"question\":7}");

        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        Door::new(port, TOKEN.into()).answer_no(7).unwrap();
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("POST /answer HTTP/1.1\r\n"));
        assert_eq!(sent.split("\r\n\r\n").nth(1).unwrap(), "{\"question\":7,\"answer\":\"no\"}");

        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        Door::new(port, TOKEN.into()).answer_yes(7, "c2xpcA", "c2ln-_").unwrap();
        let sent = heard.recv().unwrap();
        assert_eq!(sent.split("\r\n\r\n").nth(1).unwrap(), "{\"question\":7,\"answer\":\"yes\",\"slip\":\"c2xpcA\",\"signature\":\"c2ln-_\"}");
        assert!(!sent.to_ascii_lowercase().contains("origin"));

        // a slip or a signature that is not plain base64url is never sent
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        let door = Door::new(port, TOKEN.into());
        assert!(door.answer_yes(7, "a\",\"answer\":\"yes", "sig").is_err());
        assert!(door.answer_yes(7, "slip", "").is_err());
        assert!(heard.try_recv().is_err(), "it was sent");
    }

    #[test]
    fn what_one_run_may_cost_is_sent_in_halves_and_nothing_else_is_sent() {
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        assert_eq!(Door::new(port, TOKEN.into()).set_run_budget(2.5).unwrap().0, 200);
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("POST /run-budget HTTP/1.1\r\n"), "{sent}");
        assert!(sent.contains(&format!("\r\nAuthorization: Bearer {TOKEN}\r\n")));
        assert_eq!(sent.split("\r\n\r\n").nth(1).unwrap(), "{\"amount\":2.5}");

        // the edges and a whole dollar are sent as numbers the door takes
        for (edge, body) in [(0.5f64, "{\"amount\":0.5}"), (20.0, "{\"amount\":20}"), (1.0, "{\"amount\":1}")] {
            let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
            Door::new(port, TOKEN.into()).set_run_budget(edge).unwrap();
            assert_eq!(heard.recv().unwrap().split("\r\n\r\n").nth(1).unwrap(), body);
        }

        // under half a dollar, over twenty, off a half step or not a number: refused here, nothing sent
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        let door = Door::new(port, TOKEN.into());
        for wrong in [0.0f64, 0.25, 0.4, 20.5, 21.0, 1.3, -1.0, f64::NAN, f64::INFINITY] {
            let (status, said) = door.set_run_budget(wrong).unwrap();
            assert_eq!(status, 400, "{wrong}");
            assert!(said.contains("\"run-budget-not-understood\"") && said.contains("0.5 to 20"), "{said}");
        }
        assert!(heard.try_recv().is_err(), "it was sent");
    }

    #[test]
    fn where_hallward_pauses_is_sent_in_fives_from_50_to_95_and_nothing_else_is_sent() {
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        assert_eq!(Door::new(port, TOKEN.into()).set_usage_guard(75).unwrap().0, 200);
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("POST /usage-guard HTTP/1.1\r\n"), "{sent}");
        assert!(sent.contains(&format!("\r\nAuthorization: Bearer {TOKEN}\r\n")));
        assert_eq!(sent.split("\r\n\r\n").nth(1).unwrap(), "{\"pause\":75}");

        for edge in [50u64, 95] {
            let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
            Door::new(port, TOKEN.into()).set_usage_guard(edge).unwrap();
            assert_eq!(heard.recv().unwrap().split("\r\n\r\n").nth(1).unwrap(), format!("{{\"pause\":{edge}}}"));
        }

        // under 50, over 95, or off a step of five: refused here, nothing sent. There is no value that means no guard.
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        let door = Door::new(port, TOKEN.into());
        for wrong in [0u64, 45, 49, 96, 100, 92, 51, u64::MAX] {
            let (status, said) = door.set_usage_guard(wrong).unwrap();
            assert_eq!(status, 400, "{wrong}");
            assert!(said.contains("\"usage-guard-not-understood\"") && said.contains("50 to 95"), "{said}");
        }
        assert!(heard.try_recv().is_err(), "it was sent");
    }

    #[test]
    fn the_daily_limit_is_sent_as_the_door_takes_it_and_nothing_outside_1_to_20_is_sent() {
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        assert_eq!(Door::new(port, TOKEN.into()).set_day_budget(4).unwrap().0, 200);
        let sent = heard.recv().unwrap();
        assert!(sent.starts_with("POST /day-budget HTTP/1.1\r\n"), "{sent}");
        assert!(sent.contains(&format!("\r\nAuthorization: Bearer {TOKEN}\r\n")));
        assert_eq!(sent.split("\r\n\r\n").nth(1).unwrap(), "{\"amount\":4}");
        assert!(!sent.to_ascii_lowercase().contains("origin"));

        // the edges are sent as they are
        for edge in [1u64, 20] {
            let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
            Door::new(port, TOKEN.into()).set_day_budget(edge).unwrap();
            assert_eq!(heard.recv().unwrap().split("\r\n\r\n").nth(1).unwrap(), format!("{{\"amount\":{edge}}}"));
        }

        // 0 and 21 and anything past them are refused here, in the door's own shape, and nothing is sent
        let (port, heard) = stand_in(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}");
        let door = Door::new(port, TOKEN.into());
        for wrong in [0u64, 21, 22, 100, u64::MAX] {
            let (status, said) = door.set_day_budget(wrong).unwrap();
            assert_eq!(status, 400, "{wrong}");
            assert!(said.contains("\"day-budget-not-understood\"") && said.contains("1 to 20"), "{said}");
        }
        assert!(heard.try_recv().is_err(), "something was sent for a number outside 1 to 20");

        // the door's own refusal comes back in its own words and status
        let refusal = b"HTTP/1.1 409 Conflict\r\nContent-Length: 67\r\n\r\n{\"refused\":[{\"rule\":\"town-refused\",\"message\":\"the districts add\"}]}";
        let (port, _) = stand_in(refusal);
        let (status, said) = Door::new(port, TOKEN.into()).set_day_budget(2).unwrap();
        assert_eq!(status, 409);
        assert!(said.contains("town-refused"));
    }

    #[test]
    fn text_becomes_a_json_string() {
        assert_eq!(json_string(""), "\"\"");
        assert_eq!(json_string("a\"b\\c"), "\"a\\\"b\\\\c\"");
        assert_eq!(json_string("\u{0}\u{1f}"), "\"\\u0000\\u001f\"");
        assert_eq!(json_string("שלום 🙂"), "\"שלום 🙂\"");
    }
}
