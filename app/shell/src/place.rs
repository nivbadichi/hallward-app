// Where the team's files are, and the company's folder: `<app data>\company`. The towns of the earlier
// versions stay beside it in `<app data>\towns`, never written to.
//
// What follows is how a sample town is made. No start of the app makes one any more (ADR-0054): it is
// kept for the app's own tests of the parts that still speak to a town.
//
// The copy lives in the app's own data folder on this computer:
//
//   %LOCALAPPDATA%\app.hallward.desktop\towns\sample-<number>\
//       town\          the copy of engine/sample-town
//       data\          the town's private data
//       agent-files\   the agents' compiled files
//       ready          written once the town was opened and given its money
//       ready-for-a-yes  written once the agent whose job needs the owner's yes has money too
//       fits-any-limit   written last: the town's money lets the owner set any daily limit from 1 to 20
//
// It is made once and then used at every start. Only a town with all three marks is used. A town
// made the old way (a ceiling of 20 and shares of 4 and 2: no third mark) is left aside as it is,
// and a new one is made beside it under the next number; the same for a making that was cut short.
// The app never deletes or changes a town folder that is already there. Removing any of it is the
// owner's own act.

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const TOWNS: &str = "towns";
const NAME: &str = "sample-";
const READY: &str = "ready";
/// The agent whose job needs the owner's yes (pippa, in the district "people") has money in a new
/// town: without it her job would wait for money and never ask. This mark says the money was given.
const YES_READY: &str = "ready-for-a-yes";

/// The money a town the app makes is given (ADR-0043, decision 12). The town's day ceiling is the
/// owner's ruling of three dollars. The engine's check holds that the districts' shares add up to no
/// more than the ceiling, and the door refuses a ceiling below them; the owner may set it as low as 1.
/// So the two districts that have agents with money (town-hall and people) get a half dollar each,
/// which add up to exactly 1, and each of their agents gets that whole half. Any ceiling from 1 to 20
/// is then accepted by the check. A share must not be left empty: the engine counts an empty share as
/// "nothing to spend", and a job would wait for money for ever.
pub const TOWN_CEILING: &str = "3";
pub const SHARE: &str = "0.5";
/// Written last in a new making: the town was given the money above, so the daily limit can be set to any
/// whole dollar from 1 to 20. A town without it was made the old way and is never used again (ADR-0043, decision 13).
const FITS: &str = "fits-any-limit";

pub struct Place {
    pub town: PathBuf,
    pub data: PathBuf,
    pub out: PathBuf,
}

impl Place {
    fn at(root: &Path) -> Place {
        Place { town: root.join("town"), data: root.join("data"), out: root.join("agent-files") }
    }
}

/// The folder that holds the door and the engine. An installed copy (its uninstaller is beside it)
/// looks in its own folder only: a folder higher up may be one that other people on the computer can
/// write to, and what is found here is run (ADR-0048). A copy run from where it was built takes the
/// nearest one above the program.
pub fn home_above(program: &Path) -> Option<PathBuf> {
    let installed = program.parent().is_some_and(|dir| dir.join(UNINSTALLER).is_file());
    let how_far = if installed { 1 } else { usize::MAX };
    program.ancestors().skip(1).take(how_far).find(|dir| is_home(dir)).map(Path::to_path_buf)
}

/// What the install file puts beside the program.
const UNINSTALLER: &str = "uninstall.exe";

fn is_home(dir: &Path) -> bool {
    dir.join("door").join("bin").join("door.js").is_file()
        && dir.join("engine").join("bin").join("hallward.js").is_file()
        && dir.join("engine").join("sample-town").join("town.json").is_file()
}

/// The folder each real run works in: under the app's own data folder, beside the towns and never
/// inside one. Made here, only when real runs are switched on (gate.rs). It is never the
/// repository and never the person's home folder, and the app never deletes it.
const REAL_WORK: &str = "real-work";

pub fn real_work_folder(base: &Path) -> io::Result<PathBuf> {
    let folder = real_work_place(base);
    fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// Where the folder for real runs is, made or not.
pub fn real_work_place(base: &Path) -> PathBuf {
    base.join(REAL_WORK)
}

/// The company's own folder (ADR-0054): its store, and every client's projects. Made here when it is not there.
pub fn company_folder(base: &Path) -> io::Result<PathBuf> {
    let folder = base.join("company");
    fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// Where the towns of the earlier versions are, when there are any. Only named to the door, which has the engine
/// copy them; nothing is ever made or written there by the app that opens the company.
pub fn old_towns(base: &Path) -> PathBuf {
    base.join(TOWNS)
}

/// The town folders under `base`, by number: (number, folder, whether it is whole: all three marks).
/// A folder that is not there yet means no towns; any other failure to read it is an error, never "no
/// towns", so that a number already in use is never taken for a free one.
fn towns_in(base: &Path) -> io::Result<Vec<(u32, PathBuf, bool)>> {
    let entries = match fs::read_dir(base.join(TOWNS)) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut found = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(number) = entry.file_name().into_string().ok().and_then(|name| name.strip_prefix(NAME)?.parse::<u32>().ok()) else { continue };
        let dir = entry.path();
        if dir.is_dir() {
            let whole = dir.join(READY).is_file() && dir.join(YES_READY).is_file() && dir.join(FITS).is_file();
            found.push((number, dir, whole));
        }
    }
    found.sort_by_key(|(number, _, _)| *number);
    Ok(found)
}

/// The town to open: the newest one that is whole (all three marks), or a new one made now beside the others.
/// `engine` runs one of the engine's own commands (its words after `hallward`) and says why when it failed.
pub fn the_town(home: &Path, base: &Path, engine: &dyn Fn(Vec<OsString>) -> Result<(), String>) -> Result<Place, String> {
    let word = |text: &str| OsString::from(text);
    let for_a_yes = |root: &Path, place: &Place| -> Result<(), String> {
        if root.join(YES_READY).is_file() {
            return Ok(());
        }
        for words in [["budget", "district", "people", SHARE], ["budget", "agent", "pippa", SHARE]] {
            let [first, rest @ ..] = words;
            let mut said = vec![word(first), place.town.clone().into_os_string()];
            said.extend(rest.iter().map(|text| word(text)));
            said.extend([word("--data"), place.data.clone().into_os_string(), word("--out"), place.out.clone().into_os_string()]);
            engine(said)?;
        }
        fs::write(root.join(YES_READY), "The agent whose job needs the owner's yes was given money for it, for trying.\n")
            .map_err(|e| format!("The sample town could not be made ready for a yes ({e})."))
    };
    let towns = towns_in(base).map_err(|e| format!("The sample towns could not be looked at ({e})."))?;
    if let Some((_, dir, _)) = towns.iter().rev().find(|(_, _, whole)| *whole) {
        return Ok(Place::at(dir));
    }
    let number = towns.last().map_or(1, |(number, _, _)| number + 1);
    let root = base.join(TOWNS).join(format!("{NAME}{number}"));
    let place = Place::at(&root);
    let could_not = |what: &str, error: io::Error| format!("The sample town could not be made ({what}: {error}).");
    // `create_dir` fails when the folder is already there, so a town that exists is never written into.
    fs::create_dir_all(base.join(TOWNS)).and_then(|()| fs::create_dir(&root)).map_err(|e| could_not("its folder", e))?;
    copy_folder(&home.join("engine").join("sample-town"), &place.town).map_err(|e| could_not("its copy", e))?;

    // As scripts/open-town-here.sh does it: money for the town, the lead's district and the lead,
    // then the town is opened, so the lead's job is done by the stand-in and does not wait.
    let with_place = |mut words: Vec<OsString>| {
        words.extend([word("--data"), place.data.clone().into_os_string(), word("--out"), place.out.clone().into_os_string()]);
        words
    };
    let town = || place.town.clone().into_os_string();
    engine(with_place(vec![word("budget"), town(), word("town"), word(TOWN_CEILING)]))?;
    engine(with_place(vec![word("budget"), town(), word("district"), word("town-hall"), word(SHARE)]))?;
    engine(with_place(vec![word("budget"), town(), word("agent"), word("douglas"), word(SHARE)]))?;
    engine(with_place(vec![word("open"), town()]))?;
    fs::write(root.join(READY), "This copy of the sample town was made by the HallWard app, for trying. Its agents are stand-ins.\n")
        .map_err(|e| could_not("its mark", e))?;
    for_a_yes(&root, &place)?;
    fs::write(root.join(FITS), "This town's money lets the owner set a daily limit of any whole dollar from 1 to 20.\n")
        .map_err(|e| could_not("its last mark", e))?;
    Ok(place)
}

/// Copies a folder with everything in it. Links are not followed and not copied.
fn copy_folder(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_folder(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    // A new empty folder of the test's own under the system's temporary folder, removed when the test ends.
    struct Scratch(PathBuf);
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn scratch(name: &str) -> Scratch {
        let dir = std::env::temp_dir().join(format!("hallward-shell-test-{name}-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }

    fn a_home(root: &Path) -> PathBuf {
        let home = root.join("repo");
        for file in ["door/bin/door.js", "engine/bin/hallward.js", "engine/sample-town/town.json", "engine/sample-town/agents/douglas.json"] {
            let path = home.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "{}").unwrap();
        }
        home
    }

    #[test]
    fn an_installed_copy_looks_for_the_teams_files_in_its_own_folder_only() {
        let top = std::env::temp_dir().join(format!("hallward-shell-installed-{}", std::process::id()));
        let app = top.join("app");
        fs::create_dir_all(&app).unwrap();
        for file in [["door", "bin", "door.js"], ["engine", "bin", "hallward.js"], ["engine", "sample-town", "town.json"]] {
            let path = file.iter().fold(top.clone(), |path, part| path.join(part));
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"").unwrap();
        }
        let program = app.join("hallward.exe");
        assert_eq!(home_above(&program), Some(top.clone()));
        fs::write(app.join("uninstall.exe"), b"").unwrap();
        assert_eq!(home_above(&program), None);
        fs::remove_dir_all(&top).unwrap();
    }

    #[test]
    fn the_teams_files_are_found_above_the_program_and_nowhere_else() {
        let kept = scratch("home");
        let root = kept.0.clone();
        let home = a_home(&root);
        let program = home.join("app").join("shell").join("target").join("release").join("hallward.exe");
        assert_eq!(home_above(&program), Some(home.clone()));
        assert_eq!(home_above(&root.join("elsewhere").join("hallward.exe")), None);
        // a folder with only part of the team is not it
        fs::remove_file(home.join("door/bin/door.js")).unwrap();
        assert_eq!(home_above(&program), None);
    }

    #[test]
    fn the_companys_folder_is_made_beside_the_old_towns_which_are_left_as_they_are() {
        let kept = scratch("company");
        let base = kept.0.join("app-data");
        let company = company_folder(&base).unwrap();
        assert_eq!(company, base.join("company"));
        assert!(company.is_dir());
        assert!(!old_towns(&base).exists(), "a folder for towns was made");
        fs::create_dir_all(old_towns(&base).join("sample-1")).unwrap();
        fs::write(old_towns(&base).join("sample-1").join("ready"), "as it was").unwrap();
        let before = snapshot(&old_towns(&base));
        assert_eq!(company_folder(&base).unwrap(), company);
        assert_eq!(snapshot(&old_towns(&base)), before);
    }

    #[test]
    fn the_folder_for_real_runs_is_made_under_the_apps_own_data_beside_the_towns() {
        let kept = scratch("real-work");
        let base = kept.0.join("app-data");
        assert!(!base.exists(), "nothing is made before real runs are asked for");
        let work = real_work_folder(&base).unwrap();
        assert!(work.is_dir() && work.starts_with(&base) && work != base);
        assert!(!work.starts_with(base.join(TOWNS)), "the work folder is inside the towns' folder");
        assert_eq!(real_work_folder(&base).unwrap(), work, "a second asking made another folder");
        // a town made afterwards is not inside it, and it is not inside a town
        the_town(&a_home(&kept.0), &base, &|_| Ok(())).unwrap();
        assert!(work.read_dir().unwrap().next().is_none(), "something was put in the work folder");
    }

    // The engine's own check (engine/src/checker.js, "budgets-add-up") and the guard (engine/src/guard.js), written out:
    // a share must be there for a job to be paid, the agents of a district add up to no more than its share, and the
    // districts add up to no more than the town's ceiling. The door takes 1 to 20.
    #[test]
    fn the_money_a_new_town_is_given_fits_every_ceiling_the_owner_can_set() {
        let share: f64 = SHARE.parse().unwrap();
        let ceiling: f64 = TOWN_CEILING.parse().unwrap();
        let districts_with_money = 2.0; // town-hall (douglas) and people (pippa)
        assert!(share > 0.0, "an empty share leaves a job waiting for money for ever");
        for owner_sets in 1..=20 {
            assert!(districts_with_money * share <= f64::from(owner_sets), "the door would refuse a ceiling of {owner_sets}");
        }
        assert_eq!(ceiling, 3.0, "the owner's ruling is three dollars a day");
    }

    #[test]
    fn the_town_is_made_once_and_then_used_again() {
        let kept = scratch("town");
        let root = kept.0.clone();
        let home = a_home(&root);
        let base = root.join("app-data");
        let asked = RefCell::new(Vec::<String>::new());
        let engine = |words: Vec<OsString>| {
            asked.borrow_mut().push(words.iter().map(|w| w.to_string_lossy().into_owned()).collect::<Vec<_>>().join(" "));
            Ok(())
        };
        let first = the_town(&home, &base, &engine).unwrap();
        assert_eq!(first.town, base.join("towns").join("sample-1").join("town"));
        assert!(first.town.join("agents").join("douglas.json").is_file());
        assert!(base.join("towns").join("sample-1").join("ready").is_file());
        let said = asked.borrow().clone();
        assert_eq!(said.len(), 6);
        assert!(said[4].starts_with("budget ") && said[4].contains(" district people 0.5 --data "));
        assert!(said[5].starts_with("budget ") && said[5].contains(" agent pippa 0.5 --data "));
        assert!(base.join("towns").join("sample-1").join("ready-for-a-yes").is_file());
        assert!(base.join("towns").join("sample-1").join("fits-any-limit").is_file());
        assert!(said[0].starts_with("budget ") && said[0].contains(" town 3 --data "));
        assert!(said[1].contains(" district town-hall 0.5 --data "));
        assert!(said[2].contains(" agent douglas 0.5 --data "));
        assert!(said[3].starts_with("open ") && said[3].contains(" --out "));
        // the data is beside the town, never inside it
        assert!(!first.data.starts_with(&first.town) && !first.out.starts_with(&first.town));

        let again = the_town(&home, &base, &engine).unwrap();
        assert_eq!(again.town, first.town);
        assert_eq!(asked.borrow().len(), 6, "a town that is ready was made again");
    }

    // Every file under `dir`, by path, with its bytes.
    fn snapshot(dir: &Path) -> std::collections::BTreeMap<PathBuf, Vec<u8>> {
        fn walk(at: &Path, base: &Path, into: &mut std::collections::BTreeMap<PathBuf, Vec<u8>>) {
            for entry in fs::read_dir(at).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    walk(&path, base, into);
                } else {
                    into.insert(path.strip_prefix(base).unwrap().to_path_buf(), fs::read(&path).unwrap());
                }
            }
        }
        let mut into = std::collections::BTreeMap::new();
        walk(dir, dir, &mut into);
        into
    }

    // A folder that cannot be looked at, or a number that is already taken, ends the making with an error:
    // nothing is ever written into a town that is there.
    #[test]
    fn a_towns_folder_that_cannot_be_read_or_a_taken_number_never_leads_to_writing_into_it() {
        let kept = scratch("unreadable");
        let root = kept.0.clone();
        let home = a_home(&root);
        let base = root.join("app-data");
        let asked = RefCell::new(0u32);
        let engine = |_: Vec<OsString>| {
            *asked.borrow_mut() += 1;
            Ok(())
        };
        // `towns` is a file: it cannot be read as a folder (not "not found")
        fs::create_dir_all(&base).unwrap();
        fs::write(base.join("towns"), "a file").unwrap();
        assert!(the_town(&home, &base, &engine).is_err());
        assert_eq!(fs::read_to_string(base.join("towns")).unwrap(), "a file");
        fs::remove_file(base.join("towns")).unwrap();
        // `sample-1` is there but is not a folder, so it is not listed; its number is still taken and is not written into
        fs::create_dir_all(base.join("towns")).unwrap();
        fs::write(base.join("towns").join("sample-1"), "taken").unwrap();
        assert!(the_town(&home, &base, &engine).is_err());
        assert_eq!(fs::read_to_string(base.join("towns").join("sample-1")).unwrap(), "taken");
        assert_eq!(*asked.borrow(), 0, "the engine was asked about a town that could not be made");
    }

    // The owner's town on this computer was made the old way (ceiling 20, shares 4 and 2, no third mark).
    // It must stay exactly as it is, and the app opens a new town beside it that fits any limit.
    #[test]
    fn a_town_made_the_old_way_is_left_aside_untouched_and_a_new_one_is_made_beside_it() {
        let kept = scratch("older");
        let root = kept.0.clone();
        let home = a_home(&root);
        let base = root.join("app-data");
        let older = base.join("towns").join("sample-1");
        fs::create_dir_all(older.join("town")).unwrap();
        fs::write(older.join("town").join("town.json"), "as it was").unwrap();
        fs::write(older.join("ready"), "made earlier").unwrap();
        fs::write(older.join("ready-for-a-yes"), "given earlier").unwrap();
        fs::create_dir_all(older.join("town").join("agents").join("deeper")).unwrap();
        fs::write(older.join("town").join("agents").join("deeper").join("x.json"), [0u8, 1, 2, 255]).unwrap();
        let before = snapshot(&older);
        let asked = RefCell::new(Vec::<String>::new());
        let engine = |words: Vec<OsString>| {
            asked.borrow_mut().push(words.iter().map(|w| w.to_string_lossy().into_owned()).collect::<Vec<_>>().join(" "));
            Ok(())
        };
        let place = the_town(&home, &base, &engine).unwrap();
        let newer = base.join("towns").join("sample-2");
        assert_eq!(place.town, newer.join("town"));
        assert!(newer.join("fits-any-limit").is_file());
        let said = asked.borrow().clone();
        assert_eq!(said.len(), 6, "{said:?}");
        assert!(said.iter().all(|line| !line.contains("sample-1")), "the old town was spoken to: {said:?}");
        assert_eq!(before, snapshot(&older), "the old town was changed");
        assert!(!older.join("fits-any-limit").exists(), "the old town was marked");
        // and from then on the new town is the one used
        assert_eq!(the_town(&home, &base, &engine).unwrap().town, newer.join("town"));
        assert_eq!(asked.borrow().len(), 6, "a town that is whole was made again");
    }

    // The engine refusing in the middle of a making leaves no last mark, so that making is never used.
    #[test]
    fn a_making_the_engine_refused_in_its_last_step_is_not_used() {
        let kept = scratch("refused");
        let root = kept.0.clone();
        let home = a_home(&root);
        let base = root.join("app-data");
        let failing = |words: Vec<OsString>| if words.get(3).is_some_and(|w| w == "pippa") { Err("The engine refused.".to_string()) } else { Ok(()) };
        assert!(the_town(&home, &base, &failing).is_err());
        let half = base.join("towns").join("sample-1");
        assert!(half.join("ready").is_file() && !half.join("ready-for-a-yes").exists() && !half.join("fits-any-limit").exists());
        assert_eq!(the_town(&home, &base, &|_| Ok(())).unwrap().town, base.join("towns").join("sample-2").join("town"));
    }

    #[test]
    fn a_making_that_was_cut_short_is_left_alone_and_a_new_town_is_made_beside_it() {
        let kept = scratch("cut");
        let root = kept.0.clone();
        let home = a_home(&root);
        let base = root.join("app-data");
        let failing = |words: Vec<OsString>| if words[0] == "open" { Err("The engine refused.".to_string()) } else { Ok(()) };
        assert_eq!(the_town(&home, &base, &failing).err(), Some("The engine refused.".to_string()));
        let half = base.join("towns").join("sample-1");
        assert!(half.join("town").is_dir() && !half.join("ready").exists());

        let second = the_town(&home, &base, &|_| Ok(())).unwrap();
        assert_eq!(second.town, base.join("towns").join("sample-2").join("town"));
        assert!(half.join("town").join("town.json").is_file(), "the half-made town was touched");
    }
}
