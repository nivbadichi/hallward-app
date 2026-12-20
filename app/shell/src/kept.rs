// The group of processes that Windows ends when the core ends, however it ends
// (ADR-0039, decision 2).
//
// Closing the window is a hard exit, and the core may also be ended from outside. So the
// programs the core starts are never ended by the core's own code: they are put into a job
// object of Windows that is set to end every process in it once its last handle is closed.
// The core holds the only handle, and Windows closes it when the core's process ends.
//
// - Only the programs the core starts are put in. The core itself is not, so the page
//   viewer's own processes, which the window library starts, are never in the group.
// - The handle is not inherited: a program the core starts cannot hold the group open
//   after the core is gone.
// - A process in the group cannot leave it, and what it starts is in the group too.

use std::io;
use std::process::{Child, Command};

#[cfg(windows)]
mod imp {
    use super::*;
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::{mem::size_of, ptr::null};
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, IsProcessInJob, JobObjectExtendedLimitInformation, SetInformationJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

    pub struct Kept(HANDLE);
    // The handle is only ever handed to Windows, which takes it from any thread.
    unsafe impl Send for Kept {}
    unsafe impl Sync for Kept {}

    impl Kept {
        pub fn new() -> io::Result<Kept> {
            // No name, so no other program can open it; no attributes, so the handle is not inherited.
            let job = unsafe { CreateJobObjectW(null(), null()) };
            if job.is_null() {
                return Err(io::Error::last_os_error());
            }
            let kept = Kept(job);
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let set = unsafe {
                SetInformationJobObject(
                    kept.0,
                    JobObjectExtendedLimitInformation,
                    (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                )
            };
            if set == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(kept)
        }

        /// Puts a program the core started into the group.
        pub fn take(&self, child: &Child) -> io::Result<()> {
            if unsafe { AssignProcessToJobObject(self.0, child.as_raw_handle() as HANDLE) } == 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        }

        /// Whether a program is in the group.
        pub fn holds(&self, child: &Child) -> bool {
            let mut inside = 0;
            unsafe { IsProcessInJob(child.as_raw_handle() as HANDLE, self.0, &mut inside) != 0 && inside != 0 }
        }

        #[cfg(test)]
        /// Whether a program the core starts would be handed the group's handle.
        pub fn is_inherited(&self) -> bool {
            use windows_sys::Win32::Foundation::{GetHandleInformation, HANDLE_FLAG_INHERIT};
            let mut flags = 0u32;
            unsafe { GetHandleInformation(self.0, &mut flags) == 0 || flags & HANDLE_FLAG_INHERIT != 0 }
        }
    }

    impl Drop for Kept {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }

    /// The core has no console of its own; without this Windows would open one for each program it starts.
    pub fn no_window(command: &mut Command) {
        command.creation_flags(CREATE_NO_WINDOW);
    }
}

#[cfg(not(windows))]
mod imp {
    // The app is Windows only for now (ADR-0039, "Not decided here": the Mac). Elsewhere nothing
    // is kept, and the team is not started at all (see team.rs).
    use super::*;

    pub struct Kept;
    impl Kept {
        pub fn new() -> io::Result<Kept> {
            Err(io::Error::new(io::ErrorKind::Unsupported, "only on Windows"))
        }
        pub fn take(&self, _: &Child) -> io::Result<()> {
            Err(io::Error::new(io::ErrorKind::Unsupported, "only on Windows"))
        }
        pub fn holds(&self, _: &Child) -> bool {
            false
        }
        pub fn is_inherited(&self) -> bool {
            false
        }
    }
    pub fn no_window(_: &mut Command) {}
}

pub use imp::{no_window, Kept};

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    // A program of Windows itself that would run for about a minute. With `through_another` it is
    // started by a second program, as the door is started by Node: both must end with the group.
    fn a_long_one(through_another: bool) -> Child {
        let mut command = if through_another { Command::new("cmd.exe") } else { Command::new("ping.exe") };
        if through_another {
            command.args(["/c", "ping -n 60 127.0.0.1"]);
        } else {
            command.args(["-n", "60", "127.0.0.1"]);
        }
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        no_window(&mut command);
        command.spawn().expect("the program could not be started")
    }

    fn ended_within(child: &mut Child, limit: Duration) -> bool {
        let until = Instant::now() + limit;
        while Instant::now() < until {
            if child.try_wait().expect("the program could not be asked").is_some() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }

    #[test]
    fn what_is_in_the_group_ends_when_the_group_is_let_go() {
        let kept = Kept::new().unwrap();
        let mut child = a_long_one(true);
        kept.take(&child).unwrap();
        assert!(kept.holds(&child));
        assert!(!ended_within(&mut child, Duration::from_millis(600)), "it ended by itself, so this proves nothing");
        drop(kept); // what Windows does with the core's handle when the core ends
        let ended = ended_within(&mut child, Duration::from_secs(5));
        if !ended {
            let _ = child.kill(); // nothing of the test is left running
        }
        assert!(ended, "the program outlived the group");
    }

    #[test]
    fn a_program_that_was_never_taken_is_not_in_the_group() {
        let kept = Kept::new().unwrap();
        let mut child = a_long_one(false);
        assert!(!kept.holds(&child));
        drop(kept);
        assert!(!ended_within(&mut child, Duration::from_millis(600)), "a program outside the group was ended with it");
        child.kill().unwrap();
        child.wait().unwrap();
    }

    #[test]
    fn the_groups_handle_is_not_inherited() {
        assert!(!Kept::new().unwrap().is_inherited());
    }
}
