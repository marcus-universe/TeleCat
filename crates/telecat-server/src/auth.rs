//! Optional password protection. Clients exchange the password once for a random bearer token.

use crate::store::Store;
use anyhow::{anyhow, Result};
use argon2::password_hash::phc::PasswordHash;
use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use argon2::Argon2;
use sha2::{Digest, Sha256};

const SETTING_PASSWORD_HASH: &str = "password_hash";

pub fn hash_password(password: &str) -> Result<String> {
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|hash| hash.to_string())
        .map_err(|e| anyhow!("hashing password: {e}"))
}

pub fn verify_password(password: &str, phc: &str) -> bool {
    PasswordHash::new(phc)
        .map(|hash| Argon2::default().verify_password(password.as_bytes(), &hash).is_ok())
        .unwrap_or(false)
}

/// 256 bit random token (two v4 UUIDs = 244 random bits, hex encoded)
pub fn new_token() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// Tokens are stored hashed, so a database leak does not leak usable tokens
pub fn token_hash(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Persisted password (desktop: set from the UI). Docker passes it via env instead.
pub async fn load_password_hash(store: &Store) -> Result<Option<String>> {
    store.get_setting(SETTING_PASSWORD_HASH).await
}

pub async fn save_password_hash(store: &Store, hash: Option<&str>) -> Result<()> {
    store.set_setting(SETTING_PASSWORD_HASH, hash).await?;
    // Changing or removing the password invalidates every issued token
    store.clear_tokens().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_roundtrip() {
        let hash = hash_password("geheim").unwrap();
        assert!(verify_password("geheim", &hash));
        assert!(!verify_password("falsch", &hash));
    }

    #[test]
    fn tokens_are_random_and_hashed() {
        let a = new_token();
        let b = new_token();
        assert_ne!(a, b);
        assert_eq!(a.len(), 64);
        assert_eq!(token_hash(&a).len(), 64);
        assert_ne!(token_hash(&a), a);
    }
}
