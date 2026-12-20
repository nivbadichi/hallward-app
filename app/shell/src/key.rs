// The app's own key for the owner's yes (ADR-0039, decision 4).
//
// The owner ruled (2026-12-08) that inside the app nothing more is asked of him: a click on
// Yes is his yes. So the key is the app's own and asks for no one. It is one RSA key of 2048
// bits, made new each time the app runs, in Windows's ordinary software key store, with no
// name: it is never written to disk and is gone when the app ends. It signs only. The core
// holds its handle; the page never sees the key, a slip or a signature.
//
// What it still gives: the door records a yes only with a one-use slip signed by the key the
// app's core handed it on its own input. The door's token alone gives no yes.
// What it does not give: proof that a person pressed Yes. Whatever can press Yes in the app's
// window can give the yes.

/// The public half: the modulus and the exponent, each big-endian, as Windows gives them.
#[derive(Debug, Clone, PartialEq)]
pub struct Public {
    pub n: Vec<u8>,
    pub e: Vec<u8>,
}

/// What signs the owner's yes. Errors are words for the person.
pub trait Signer: Send + Sync {
    /// The key's public half. The key is made the first time it is asked for.
    fn public(&self) -> Result<Public, String>;
    /// Signs 32 bytes that are a SHA-256.
    fn sign(&self, digest: &[u8; 32]) -> Result<Vec<u8>, String>;
}

/// Reads the public half out of Windows's own form of it (BCRYPT_RSAKEY_BLOB, "RSAPUBLICBLOB"):
/// six numbers of four bytes, then the exponent, then the modulus. Anything else is no key.
pub fn parse_public_blob(blob: &[u8]) -> Option<Public> {
    const RSA_PUBLIC_MAGIC: u32 = 0x3141_5352; // "RSA1"
    let number = |at: usize| blob.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let (magic, bits, e_len, n_len) = (number(0)?, number(4)?, number(8)? as usize, number(12)? as usize);
    if magic != RSA_PUBLIC_MAGIC || bits < 2048 || e_len == 0 || e_len > 8 || n_len != (bits as usize).div_ceil(8) {
        return None;
    }
    if number(16)? != 0 || number(20)? != 0 || blob.len() != 24 + e_len + n_len {
        return None;
    }
    let e = blob[24..24 + e_len].to_vec();
    let n = blob[24 + e_len..].to_vec();
    // a modulus of the size it says: its first bit is set
    (n[0] & 0x80 != 0).then_some(Public { n, e })
}

const B64URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/// Bytes as base64url with no padding: only letters, digits, "-" and "_".
pub fn base64url(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for part in bytes.chunks(3) {
        let b = [part[0], *part.get(1).unwrap_or(&0), *part.get(2).unwrap_or(&0)];
        let all = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        for (i, shift) in [18u32, 12, 6, 0].into_iter().enumerate() {
            if i <= part.len() {
                out.push(B64URL[((all >> shift) & 63) as usize] as char);
            }
        }
    }
    out
}

/// Base64url with no padding back to bytes. Anything that is not exactly that is nothing.
pub fn from_base64url(text: &str) -> Option<Vec<u8>> {
    if text.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(text.len() / 4 * 3 + 2);
    let mut all = 0u32;
    let mut held = 0u32;
    for c in text.bytes() {
        let v = B64URL.iter().position(|b| *b == c)? as u32;
        all = (all << 6) | v;
        held += 6;
        if held >= 8 {
            held -= 8;
            out.push((all >> held) as u8);
            all &= (1 << held) - 1;
        }
    }
    // what is left over must be empty: a text that was not made by `base64url` is refused
    (all == 0).then_some(out)
}

#[cfg(windows)]
mod windows {
    use super::{parse_public_blob, Public};
    use std::ffi::c_void;
    use std::ptr::null;
    use std::sync::OnceLock;
    use windows_sys::core::{w, HRESULT, PCWSTR};
    use windows_sys::Win32::Security::Cryptography::{
        BCryptHash, NCryptCreatePersistedKey, NCryptExportKey, NCryptFinalizeKey, NCryptFreeObject, NCryptOpenStorageProvider, NCryptSetProperty,
        NCryptSignHash, BCRYPT_PKCS1_PADDING_INFO, BCRYPT_RSA_ALGORITHM, BCRYPT_SHA256_ALG_HANDLE, MS_KEY_STORAGE_PROVIDER, NCRYPT_ALLOW_SIGNING_FLAG,
        NCRYPT_PAD_PKCS1_FLAG, NCRYPT_SILENT_FLAG,
    };

    const LENGTH: PCWSTR = w!("Length");
    const KEY_USAGE: PCWSTR = w!("Key Usage");
    const PUBLIC_BLOB: PCWSTR = w!("RSAPUBLICBLOB");
    const SHA256: PCWSTR = w!("SHA256");
    const BITS: u32 = 2048;

    /// An ncrypt handle, let go when dropped.
    struct Held(usize);
    impl Drop for Held {
        fn drop(&mut self) {
            if self.0 != 0 {
                unsafe { NCryptFreeObject(self.0) };
            }
        }
    }

    fn failed(what: &str, code: HRESULT) -> String {
        format!("{what} (Windows said 0x{:08X}).", code as u32)
    }

    fn set(key: &Held, property: PCWSTR, value: &[u8]) -> HRESULT {
        unsafe { NCryptSetProperty(key.0, property, value.as_ptr(), value.len() as u32, 0) }
    }

    fn public_of(key: &Held) -> Result<Public, String> {
        const NOT_READ: &str = "The public half of the key for your yes could not be read";
        let mut blob = [0u8; 1024];
        let mut used = 0u32;
        let code = unsafe { NCryptExportKey(key.0, 0, PUBLIC_BLOB, null(), blob.as_mut_ptr(), blob.len() as u32, &mut used, NCRYPT_SILENT_FLAG) };
        if code != 0 {
            return Err(failed(NOT_READ, code));
        }
        parse_public_blob(&blob[..used as usize]).ok_or_else(|| format!("{NOT_READ}."))
    }

    /// A new key with no name: Windows keeps it in memory only, and it is gone when it is let go.
    fn make() -> Result<(Held, Public), String> {
        const NOT_MADE: &str = "The key for your yes could not be made";
        let mut provider = 0usize;
        let code = unsafe { NCryptOpenStorageProvider(&mut provider, MS_KEY_STORAGE_PROVIDER, 0) };
        if code != 0 {
            return Err(failed(NOT_MADE, code));
        }
        let provider = Held(provider);
        let mut handle = 0usize;
        let code = unsafe { NCryptCreatePersistedKey(provider.0, &mut handle, BCRYPT_RSA_ALGORITHM, null(), 0, 0) };
        if code != 0 {
            return Err(failed(NOT_MADE, code));
        }
        let key = Held(handle);
        let mut code = set(&key, LENGTH, &BITS.to_le_bytes());
        if code == 0 {
            code = set(&key, KEY_USAGE, &NCRYPT_ALLOW_SIGNING_FLAG.to_le_bytes());
        }
        if code == 0 {
            code = unsafe { NCryptFinalizeKey(key.0, NCRYPT_SILENT_FLAG) };
        }
        if code != 0 {
            return Err(failed(NOT_MADE, code));
        }
        let public = public_of(&key)?;
        Ok((key, public))
    }

    /// The one signing call: RSA, PKCS#1 v1.5, over 32 bytes that are a SHA-256.
    fn sign_with(key: &Held, digest: &[u8; 32]) -> Result<Vec<u8>, String> {
        let padding = BCRYPT_PKCS1_PADDING_INFO { pszAlgId: SHA256 };
        let mut signature = [0u8; 1024];
        let mut used = 0u32;
        let code = unsafe {
            NCryptSignHash(
                key.0,
                (&raw const padding).cast::<c_void>(),
                digest.as_ptr(),
                digest.len() as u32,
                signature.as_mut_ptr(),
                signature.len() as u32,
                &mut used,
                NCRYPT_PAD_PKCS1_FLAG | NCRYPT_SILENT_FLAG,
            )
        };
        if code != 0 {
            return Err(failed("The yes could not be signed", code));
        }
        Ok(signature[..used as usize].to_vec())
    }

    pub fn sha256(bytes: &[u8]) -> Option<[u8; 32]> {
        let mut digest = [0u8; 32];
        let status = unsafe { BCryptHash(BCRYPT_SHA256_ALG_HANDLE, null(), 0, bytes.as_ptr(), bytes.len() as u32, digest.as_mut_ptr(), 32) };
        (status == 0).then_some(digest)
    }

    /// The app's own key, made the first time it is needed and kept for this run of the app.
    pub struct Own {
        made: OnceLock<Result<(Held, Public), String>>,
    }

    impl Own {
        pub fn new() -> Own {
            Own { made: OnceLock::new() }
        }
        fn key(&self) -> Result<&(Held, Public), String> {
            self.made.get_or_init(make).as_ref().map_err(Clone::clone)
        }
    }

    impl super::Signer for Own {
        fn public(&self) -> Result<Public, String> {
            self.key().map(|(_, public)| public.clone())
        }
        fn sign(&self, digest: &[u8; 32]) -> Result<Vec<u8>, String> {
            sign_with(&self.key()?.0, digest)
        }
    }
}

#[cfg(windows)]
pub use windows::{sha256, Own};

// The app is Windows only for now (ADR-0039, "Not decided here": the Mac).
#[cfg(not(windows))]
mod elsewhere {
    use super::Public;
    const ONLY_WINDOWS: &str = "A yes is signed by the app on Windows only.";
    pub struct Own;
    impl Own {
        pub fn new() -> Own {
            Own
        }
    }
    impl super::Signer for Own {
        fn public(&self) -> Result<Public, String> {
            Err(ONLY_WINDOWS.to_string())
        }
        fn sign(&self, _: &[u8; 32]) -> Result<Vec<u8>, String> {
            Err(ONLY_WINDOWS.to_string())
        }
    }
    pub fn sha256(_: &[u8]) -> Option<[u8; 32]> {
        None
    }
}
#[cfg(not(windows))]
pub use elsewhere::{sha256, Own};

#[cfg(test)]
mod tests {
    use super::*;

    fn blob(bits: u32, e: &[u8], n: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        for v in [0x3141_5352u32, bits, e.len() as u32, n.len() as u32, 0, 0] {
            out.extend_from_slice(&v.to_le_bytes());
        }
        out.extend_from_slice(e);
        out.extend_from_slice(n);
        out
    }

    #[test]
    fn the_public_half_is_read_only_from_windowss_exact_form() {
        let mut n = vec![0xAB; 256];
        n[0] = 0xC1;
        let good = blob(2048, &[1, 0, 1], &n);
        assert_eq!(parse_public_blob(&good), Some(Public { n: n.clone(), e: vec![1, 0, 1] }));

        let mut wrong_magic = good.clone();
        wrong_magic[3] = 0x32; // "RSA2": a blob with the private half
        let mut with_primes = good.clone();
        with_primes[16] = 128;
        let mut longer = good.clone();
        longer.push(0);
        let mut small_first_bit = n.clone();
        small_first_bit[0] = 0x7F;
        for (what, wrong) in [
            ("nothing", Vec::new()),
            ("cut short", good[..40].to_vec()),
            ("another kind of blob", wrong_magic),
            ("primes named", with_primes),
            ("bytes after the key", longer),
            ("a key of 1024 bits", blob(1024, &[1, 0, 1], &[0xC1; 128])),
            ("a modulus shorter than it says", blob(2048, &[1, 0, 1], &[0xC1; 255])),
            ("no exponent", blob(2048, &[], &n)),
            ("a modulus smaller than its size", blob(2048, &[1, 0, 1], &small_first_bit)),
        ] {
            assert_eq!(parse_public_blob(&wrong), None, "{what} was read as a key");
        }
    }

    #[test]
    fn base64url_goes_there_and_back_and_takes_nothing_else() {
        for (bytes, text) in [(&b""[..], ""), (b"f", "Zg"), (b"fo", "Zm8"), (b"foo", "Zm9v"), (b"foob", "Zm9vYg"), (&[0xfb, 0xff][..], "-_8")] {
            assert_eq!(base64url(bytes), text);
            assert_eq!(from_base64url(text).as_deref(), Some(bytes));
        }
        let all: Vec<u8> = (0..=255).collect();
        assert_eq!(from_base64url(&base64url(&all)), Some(all));
        for wrong in ["Z", "Zg==", "Zm9v\n", "Zm 9v", "Zm9v+", "Zm9v/", "Zh", "Zm9", "שלום", "\"", "Zg\\"] {
            assert_eq!(from_base64url(wrong), None, "{wrong:?} was taken");
        }
    }

    #[cfg(windows)]
    #[test]
    fn sha256_is_the_known_one() {
        let hex = |d: [u8; 32]| d.iter().map(|b| format!("{b:02x}")).collect::<String>();
        assert_eq!(hex(sha256(b"").unwrap()), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        assert_eq!(hex(sha256(b"abc").unwrap()), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    // The app's own key, checked against Windows's own verifier: what the app signs is a
    // PKCS#1 v1.5 signature over a SHA-256, under the public half the app reads. The key is
    // one for the whole run, and another run's key is another key.
    #[cfg(windows)]
    #[test]
    fn what_the_apps_key_signs_is_verified_under_the_public_half_it_reads() {
        use std::ffi::c_void;
        use windows_sys::core::w;
        use windows_sys::Win32::Security::Cryptography::{
            BCryptDestroyKey, BCryptImportKeyPair, BCryptVerifySignature, BCRYPT_PAD_PKCS1, BCRYPT_PKCS1_PADDING_INFO, BCRYPT_RSA_ALG_HANDLE,
        };
        let own = Own::new();
        let public = own.public().unwrap();
        assert_eq!(public.n.len(), 256);
        assert_eq!(own.public().unwrap(), public, "the key changed within one run");
        assert_ne!(Own::new().public().unwrap(), public, "two runs were given the same key");
        let digest = sha256(b"HallWard slip 1\nquestion: 3").unwrap();
        let signature = own.sign(&digest).unwrap();
        assert_eq!(signature.len(), 256);

        let verified = |digest: &[u8; 32], signature: &[u8]| unsafe {
            let form = blob(2048, &public.e, &public.n);
            let mut key = std::ptr::null_mut();
            assert_eq!(BCryptImportKeyPair(BCRYPT_RSA_ALG_HANDLE, std::ptr::null_mut(), w!("RSAPUBLICBLOB"), &mut key, form.as_ptr(), form.len() as u32, 0), 0);
            let padding = BCRYPT_PKCS1_PADDING_INFO { pszAlgId: w!("SHA256") };
            let status = BCryptVerifySignature(key, (&raw const padding).cast::<c_void>(), digest.as_ptr(), 32, signature.as_ptr(), signature.len() as u32, BCRYPT_PAD_PKCS1);
            BCryptDestroyKey(key);
            status == 0
        };
        assert!(verified(&digest, &signature));
        assert!(!verified(&sha256(b"HallWard slip 1\nquestion: 4").unwrap(), &signature), "a signature for other bytes was taken");
        let mut changed = signature.clone();
        changed[100] ^= 1;
        assert!(!verified(&digest, &changed));
    }
}
