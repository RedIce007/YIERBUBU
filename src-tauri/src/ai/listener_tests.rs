use super::*;

#[test]
fn shutdown_requires_an_empty_datagram_from_the_listener_itself() {
    let local = SocketAddr::from(([127, 0, 0, 1], 12345));
    assert!(is_shutdown(0, local, local));
    assert!(!is_shutdown(1, local, local));
    assert!(!is_shutdown(0, ([127, 0, 0, 1], 12346).into(), local));
    assert!(!is_shutdown(0, ([127, 0, 0, 2], 12345).into(), local));
}

#[test]
fn retry_interrupted_reads_and_winsock_oversize_datagrams() {
    assert!(retry_receive(&io::ErrorKind::Interrupted.into()));
    assert!(!retry_receive(&io::ErrorKind::PermissionDenied.into()));
    assert_eq!(
        retry_receive(&io::Error::from_raw_os_error(10040)),
        cfg!(windows)
    );
}

#[cfg(unix)]
#[test]
fn linked_config_directory_allows_preferences_but_not_the_endpoint() {
    use std::os::unix::fs::{symlink, PermissionsExt};

    let root = std::env::temp_dir().join(format!("yb-ai-{}-{}", std::process::id(), now()));
    fs::create_dir(&root).unwrap();
    let dir = root.join("config");
    let target = root.join("target");
    fs::create_dir(&target).unwrap();
    symlink(&target, &dir).unwrap();
    let endpoint = dir.join("ai-v1.json");
    assert_eq!(
        save(&endpoint, b"{}", FileKind::Endpoint)
            .unwrap_err()
            .kind(),
        io::ErrorKind::InvalidInput
    );
    assert!(!endpoint.exists());

    let prefs = dir.join("ai.json");
    let original = root.join("original");
    fs::write(&original, b"unchanged").unwrap();
    symlink(&original, &prefs).unwrap();
    save(&prefs, b"{}", FileKind::Preferences).unwrap();
    assert_eq!(fs::read(&prefs).unwrap(), b"{}");
    assert_eq!(fs::read(&original).unwrap(), b"unchanged");
    assert_eq!(prefs.metadata().unwrap().permissions().mode() & 0o077, 0);
    fs::remove_dir_all(root).unwrap();
}
