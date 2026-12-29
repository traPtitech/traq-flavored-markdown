use serde::Deserialize;
use std::{
    collections::{BTreeMap, BTreeSet, hash_map::DefaultHasher},
    fs,
    hash::Hasher,
    path::{Path, PathBuf},
    process::Command,
};

#[path = "src/memory.rs"]
mod memory;

// An accidental-mismatch identifier, not an authenticity signature. Hash bytes
// directly and normalize text/paths so Windows and Unix export the same ID.
fn input(root: &Path, path: &Path, hash: &mut DefaultHasher) {
    println!("cargo::rerun-if-changed={}", path.display());

    if path.is_dir() {
        let mut entries: Vec<_> = fs::read_dir(path)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();

        entries.sort();

        for entry in entries {
            input(root, &entry, hash);
        }
    } else {
        hash.write(
            path.strip_prefix(root)
                .unwrap()
                .to_str()
                .unwrap()
                .replace('\\', "/")
                .as_bytes(),
        );
        hash.write(&[0]);

        hash.write(
            fs::read_to_string(path)
                .unwrap()
                .replace("\r\n", "\n")
                .as_bytes(),
        );

        hash.write(&[0]);
    }
}

#[derive(Deserialize)]
struct Workspace {
    workspace_root: PathBuf,
    packages: Vec<Package>,
}

#[derive(Deserialize)]
struct Package {
    name: String,
    manifest_path: PathBuf,
    dependencies: Vec<Dependency>,
}

#[derive(Deserialize)]
struct Dependency {
    name: String,
    kind: Option<String>,
    path: Option<PathBuf>,
}

// Contract export and Wasm compilation use different features. Include optional
// local dependencies in both fingerprints so they identify the same source.
fn fingerprint() -> u64 {
    let output = Command::new(std::env::var_os("CARGO").expect("Cargo executable"))
        .args([
            "metadata",
            "--offline",
            "--no-deps",
            "--format-version",
            "1",
        ])
        .output()
        .expect("read workspace metadata");

    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let workspace: Workspace = serde_json::from_slice(&output.stdout).expect("Cargo metadata");
    let root = &workspace.workspace_root;
    let packages: BTreeMap<_, _> = workspace
        .packages
        .iter()
        .map(|package| (package.name.as_str(), package))
        .collect();

    let mut pending = vec![env!("CARGO_PKG_NAME")];
    let mut sources = BTreeSet::new();

    while let Some(name) = pending.pop() {
        if !sources.insert(name) {
            continue;
        }

        for dependency in &packages[name].dependencies {
            if dependency.path.is_some() && dependency.kind.as_deref() != Some("dev") {
                pending.push(&dependency.name);
            }
        }
    }

    let mut hash = DefaultHasher::new();

    for file in ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml"] {
        input(root, &root.join(file), &mut hash);
    }

    for name in sources {
        let manifest = &packages[name].manifest_path;
        let directory = manifest.parent().unwrap();

        input(root, manifest, &mut hash);
        input(root, &directory.join("src"), &mut hash);

        let build = directory.join("build.rs");
        if build.is_file() {
            input(root, &build, &mut hash);
        }
    }

    hash.finish()
}

fn main() {
    if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32") {
        println!(
            "cargo::rustc-link-arg-cdylib=--max-memory={}",
            memory::MEMORY_BYTES
        );
    }

    for name in [
        "MARKDOWN_CONTRACT_ID",
        "MARKDOWN_PROTOCOL_ID",
        "MARKDOWN_PROCESSING_ID",
    ] {
        println!("cargo::rerun-if-env-changed={name}");
        if std::env::var_os(name).is_none() {
            println!("cargo::rustc-env={name}=development-unbound");
        }
    }

    println!(
        "cargo::rustc-env=MARKDOWN_SOURCE_FINGERPRINT={:016x}",
        fingerprint()
    );
}
