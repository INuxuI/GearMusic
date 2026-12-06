//! Chromium/Electron `safeStorage` compatible encryption for the profile files.
//!
//! The Electron build encrypted the GearMusic, YouTube and Apple Music sessions with
//! `safeStorage.encryptString`. On Windows that is Chromium's OSCrypt `v10`
//! format: AES-256-GCM with a random 96-bit nonce and a key stored (DPAPI
//! protected) in `<userData>/Local State`. Reading those files lets the Tauri
//! port reuse the tokens the user already signed in with instead of asking them
//! to log in again.
//!
//! New files are written with the same layout, so both builds can read each
//! other's data. If the Chromium key is missing (fresh profile, portable
//! install) a Tauri-only key is generated once and kept next to the sessions.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::Engine as _;
use std::path::Path;

const V10: &[u8] = b"v10";
const NONCE_LEN: usize = 12;

fn b64() -> base64::engine::general_purpose::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

/// Key used by Chromium's OSCrypt, stored in the `Local State` file.
fn chromium_key(root: &Path) -> Option<Vec<u8>> {
    let text = std::fs::read_to_string(root.join("Local State")).ok()?;
    let json: serde_json::Value = serde_json::from_str(&text).ok()?;
    let encoded = json.get("os_crypt")?.get("encrypted_key")?.as_str()?;
    let mut bytes = b64().decode(encoded).ok()?;
    if bytes.starts_with(b"DPAPI") {
        bytes.drain(..5);
    }
    unprotect(&bytes).ok()
}

fn tauri_key(root: &Path) -> Result<Vec<u8>, String> {
    let path = root.join("auth").join("tauri-safe-storage.key");
    if let Ok(bytes) = std::fs::read(&path) {
        if let Ok(key) = unprotect(&bytes) {
            if key.len() == 32 {
                return Ok(key);
            }
        }
    }
    let mut key = vec![0u8; 32];
    getrandom::fill(&mut key).map_err(|err| err.to_string())?;
    let sealed = protect(&key)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    std::fs::write(&path, sealed).map_err(|err| err.to_string())?;
    Ok(key)
}

fn aes_decrypt(key: &[u8], data: &[u8]) -> Result<String, String> {
    if key.len() != 32 || data.len() < NONCE_LEN + 16 {
        return Err("invalid encrypted payload".into());
    }
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "invalid key".to_string())?;
    let nonce = Nonce::from_slice(&data[..NONCE_LEN]);
    let plain = cipher
        .decrypt(nonce, &data[NONCE_LEN..])
        .map_err(|_| "decryption failed".to_string())?;
    String::from_utf8(plain).map_err(|_| "payload is not UTF-8".to_string())
}

fn aes_encrypt(key: &[u8], plain: &str) -> Result<Vec<u8>, String> {
    if key.len() != 32 {
        return Err("invalid key".into());
    }
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "invalid key".to_string())?;
    let mut nonce = [0u8; NONCE_LEN];
    getrandom::fill(&mut nonce).map_err(|err| err.to_string())?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce), plain.as_bytes())
        .map_err(|_| "encryption failed".to_string())?;
    let mut out = Vec::with_capacity(V10.len() + NONCE_LEN + ciphertext.len());
    out.extend_from_slice(V10);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Decrypts a blob written by Electron `safeStorage.encryptString`.
pub fn decrypt(root: &Path, data: &[u8]) -> Result<String, String> {
    if let Some(body) = data.strip_prefix(V10) {
        if let Some(key) = chromium_key(root) {
            if let Ok(text) = aes_decrypt(&key, body) {
                return Ok(text);
            }
        }
        // A few Electron/Windows combinations wrap the DPAPI blob directly.
        if let Ok(bytes) = unprotect(body) {
            return String::from_utf8(bytes).map_err(|_| "payload is not UTF-8".to_string());
        }
        if let Ok(key) = tauri_key(root) {
            if let Ok(text) = aes_decrypt(&key, body) {
                return Ok(text);
            }
        }
    }
    if let Ok(bytes) = unprotect(data) {
        return String::from_utf8(bytes).map_err(|_| "payload is not UTF-8".to_string());
    }
    Err("unsupported safeStorage payload".into())
}

/// Encrypts a string in the format Electron `safeStorage.decryptString` reads.
pub fn encrypt(root: &Path, plain: &str) -> Result<Vec<u8>, String> {
    let key = match chromium_key(root) {
        Some(key) => key,
        None => tauri_key(root)?,
    };
    aes_encrypt(&key, plain)
}

#[cfg(windows)]
fn unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};

    if data.is_empty() {
        return Err("empty DPAPI payload".into());
    }
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptUnprotectData(&input, None, None, None, None, 0, &mut output)
            .map_err(|err| err.to_string())?;
        let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
        let plain = slice.to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut std::ffi::c_void)));
        Ok(plain)
    }
}

#[cfg(windows)]
fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData, CRYPT_INTEGER_BLOB};

    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    unsafe {
        CryptProtectData(&input, None, None, None, None, 0, &mut output)
            .map_err(|err| err.to_string())?;
        let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
        let sealed = slice.to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData as *mut std::ffi::c_void)));
        Ok(sealed)
    }
}

#[cfg(not(windows))]
fn unprotect(_data: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI is only available on Windows".into())
}

#[cfg(not(windows))]
fn protect(_data: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI is only available on Windows".into())
}
