/// Returns `len` bytes from the OS CSPRNG.
///
/// Panics only if the OS random source is unavailable, which is not recoverable.
pub fn random_bytes(len: usize) -> Vec<u8> {
    let mut buf = vec![0u8; len];
    getrandom::getrandom(&mut buf).expect("OS random number generator unavailable");
    buf
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn returns_requested_length() {
        assert_eq!(random_bytes(0).len(), 0);
        assert_eq!(random_bytes(24).len(), 24);
    }

    #[test]
    fn produces_different_values() {
        assert_ne!(random_bytes(16), random_bytes(16));
    }
}
