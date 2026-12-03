//! Git Graph plugin for OpenIDEA (Sourcetree + VS Code Git Graph style).
//!
//! Provides a high-contrast commit graph WebView with:
//! - Working Copy management (staged/unstaged/untracked/conflicted status, stage/unstage/discard, commit/amend, working diff)
//! - Full branch/remote/tag/stash sidebar and context actions
//! - Double-click branch/commit checkout and two-commit comparison
//! - Native Diff viewer integration (`open_file_diff`) and `VcsChanged` auto-refresh

use openidea_plugin::host::{self, Command};
use openidea_plugin::views::{View, ViewEvent, Viewport, Views};
use openidea_plugin::{
    Context, Error, Event, EventKind, FileDiff, Invocation, NotificationLevel, Plugin, Project,
    register_plugin,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;

pub const VIEW: &str = "git-graph";
const DEFAULT_LIMIT: u32 = 250;
const MAX_LIMIT: u32 = 2000;

#[derive(Default)]
pub struct GitGraph;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RefInfo {
    pub full_name: String,
    pub name: String,
    pub kind: String,
    pub hash: String,
    pub is_head: bool,
    pub upstream: Option<String>,
    pub track: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitInfo {
    pub hash: String,
    pub short_hash: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub subject: String,
    pub refs: Vec<RefInfo>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub status: String,
    pub path: String,
    pub old_path: Option<String>,
    pub additions: Option<u32>,
    pub deletions: Option<u32>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkingFile {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub staged: bool,
    pub untracked: bool,
    pub conflicted: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorkingCopyStatus {
    pub staged: Vec<WorkingFile>,
    pub unstaged: Vec<WorkingFile>,
    pub conflicted: Vec<WorkingFile>,
    pub total_count: u32,
    pub operation: Option<String>,
    pub last_commit_message: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StashInfo {
    pub selector: String,
    pub hash: String,
    pub timestamp: i64,
    pub message: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GraphPayload {
    pub repo_root: String,
    pub head_branch: Option<String>,
    pub head_hash: Option<String>,
    pub uncommitted_count: u32,
    pub working_copy: WorkingCopyStatus,
    pub stashes: Vec<StashInfo>,
    pub branches: Vec<RefInfo>,
    pub remotes: Vec<String>,
    pub commits: Vec<CommitInfo>,
}

fn resolve_project(ctx: &Invocation) -> Result<Project, Error> {
    if let Some(p) = ctx.project() {
        return Ok(p);
    }
    if let Some(p) = host::invoking_project() {
        return Ok(p);
    }
    host::projects()?
        .into_iter()
        .next()
        .ok_or_else(|| Error::NotFound("No project is open.".into()))
}

fn run_git(project: &Project, args: &[&str]) -> Result<openidea_plugin::ProcessOutput, Error> {
    let mut cmd = Command::new("git").args(["-c", "core.quotepath=false"]);
    cmd = cmd.args(args.iter().copied());
    host::run_command(&cmd, Some(project), None)
}

fn run_git_ok(project: &Project, args: &[&str]) -> Result<String, Error> {
    let out = run_git(project, args)?;
    if out.status == Some(0) {
        Ok(out.stdout)
    } else {
        let msg = if !out.stderr.trim().is_empty() {
            out.stderr.trim().to_owned()
        } else {
            out.stdout.trim().to_owned()
        };
        Err(Error::Failed(if msg.is_empty() {
            format!("git {} failed (exit {:?})", args.join(" "), out.status)
        } else {
            msg
        }))
    }
}

pub fn validate_safe_arg(s: &str, label: &str) -> Result<String, Error> {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return Err(Error::Invalid(format!("{label} is empty.")));
    }
    if trimmed.starts_with('-') || trimmed.contains('\0') || trimmed.contains('\n') || trimmed.contains('\r') {
        return Err(Error::Invalid(format!("Invalid {label}: {trimmed}")));
    }
    Ok(trimmed.to_owned())
}

pub fn validate_path(s: &str) -> Result<String, Error> {
    if s.is_empty() || s.contains('\0') || s.contains('\n') || s.contains('\r') {
        return Err(Error::Invalid("Invalid file path.".into()));
    }
    Ok(s.to_owned())
}

pub fn validate_stash_ref(s: &str) -> Result<String, Error> {
    let trimmed = s.trim();
    let valid = trimmed
        .strip_prefix("stash@{")
        .and_then(|rest| rest.strip_suffix('}'))
        .is_some_and(|num| !num.is_empty() && num.chars().all(|c| c.is_ascii_digit()));
    if !valid {
        return Err(Error::Invalid(format!("Invalid stash reference: {trimmed}")));
    }
    Ok(trimmed.to_owned())
}

pub fn parse_refs(raw: &str) -> Vec<RefInfo> {
    let mut refs = Vec::new();
    for line in raw.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() < 3 {
            continue;
        }
        let full_name = parts[0].trim();
        let hash = parts[1].trim();
        let is_head = parts[2].trim() == "*";
        let upstream = parts.get(3).map(|s| s.trim()).filter(|s| !s.is_empty()).map(str::to_owned);
        let track = parts.get(4).map(|s| s.trim()).filter(|s| !s.is_empty()).map(str::to_owned);

        let (kind, name) = if let Some(rest) = full_name.strip_prefix("refs/heads/") {
            ("local", rest)
        } else if let Some(rest) = full_name.strip_prefix("refs/remotes/") {
            if rest.ends_with("/HEAD") {
                continue;
            }
            ("remote", rest)
        } else if let Some(rest) = full_name.strip_prefix("refs/tags/") {
            ("tag", rest)
        } else {
            continue;
        };

        refs.push(RefInfo {
            full_name: full_name.to_owned(),
            name: name.to_owned(),
            kind: kind.to_owned(),
            hash: hash.to_owned(),
            is_head,
            upstream,
            track,
        });
    }
    refs
}

pub fn parse_commits(raw: &str, refs_by_hash: &HashMap<String, Vec<RefInfo>>) -> Vec<CommitInfo> {
    let mut commits = Vec::new();
    for rec in raw.split('\x1e') {
        let rec = rec.trim_matches(|c| c == '\n' || c == '\r');
        if rec.is_empty() {
            continue;
        }
        let fields: Vec<&str> = rec.split('\x1f').collect();
        if fields.len() < 7 {
            continue;
        }
        let hash = fields[0].trim().to_owned();
        let short_hash = fields[1].trim().to_owned();
        let parents = fields[2]
            .split_whitespace()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect();
        let author = fields[3].to_owned();
        let email = fields[4].to_owned();
        let timestamp = fields[5].trim().parse::<i64>().unwrap_or(0);
        let subject = fields[6].to_owned();
        let refs = refs_by_hash.get(&hash).cloned().unwrap_or_default();

        commits.push(CommitInfo {
            hash,
            short_hash,
            parents,
            author,
            email,
            timestamp,
            subject,
            refs,
        });
    }
    commits
}

pub fn parse_changed_files(name_status_raw: &str, numstat_raw: &str) -> Vec<ChangedFile> {
    let mut stats: HashMap<String, (Option<u32>, Option<u32>)> = HashMap::new();
    for line in numstat_raw.lines() {
        let parts: Vec<&str> = line.split('\t').collect();
        if parts.len() >= 3 {
            let add = parts[0].trim().parse::<u32>().ok();
            let del = parts[1].trim().parse::<u32>().ok();
            let path = parts[parts.len() - 1].trim().to_owned();
            stats.insert(path, (add, del));
        }
    }

    let mut files = Vec::new();
    for line in name_status_raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split('\t').collect();
        if parts.len() < 2 {
            continue;
        }
        let raw_status = parts[0].trim();
        let code = raw_status.chars().next().unwrap_or('M').to_string();
        let (path, old_path) = if (code == "R" || code == "C") && parts.len() >= 3 {
            (parts[2].to_owned(), Some(parts[1].to_owned()))
        } else {
            (parts[1].to_owned(), None)
        };
        let (additions, deletions) = stats.get(&path).copied().unwrap_or((None, None));
        files.push(ChangedFile {
            status: code,
            path,
            old_path,
            additions,
            deletions,
        });
    }
    files
}

fn push_porcelain_entry(
    x: char,
    y: char,
    path: String,
    old_path: Option<String>,
    unique_paths: &mut std::collections::HashSet<String>,
    staged: &mut Vec<WorkingFile>,
    unstaged: &mut Vec<WorkingFile>,
    conflicted: &mut Vec<WorkingFile>,
) {
    if path.is_empty() {
        return;
    }
    unique_paths.insert(path.clone());

    let is_conflict = matches!((x, y), ('U', _) | (_, 'U') | ('A', 'A') | ('D', 'D'));
    if is_conflict {
        conflicted.push(WorkingFile {
            path,
            old_path,
            status: format!("{x}{y}"),
            staged: false,
            untracked: false,
            conflicted: true,
        });
        return;
    }

    if x == '?' && y == '?' {
        unstaged.push(WorkingFile {
            path,
            old_path: None,
            status: "?".into(),
            staged: false,
            untracked: true,
            conflicted: false,
        });
        return;
    }

    if x != ' ' && x != '?' {
        staged.push(WorkingFile {
            path: path.clone(),
            old_path: old_path.clone(),
            status: x.to_string(),
            staged: true,
            untracked: false,
            conflicted: false,
        });
    }
    if y != ' ' && y != '?' {
        unstaged.push(WorkingFile {
            path,
            old_path: None,
            status: y.to_string(),
            staged: false,
            untracked: false,
            conflicted: false,
        });
    }
}

/// Parses git status porcelain v1 with -z: NUL-delimited records whose paths are literal,
/// so names with spaces, quotes or newlines need no unquoting. A rename or copy record is
/// followed by one extra NUL-delimited record holding the original path.
pub fn parse_porcelain_status(raw: &str) -> WorkingCopyStatus {
    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut conflicted = Vec::new();
    let mut unique_paths: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut records = raw.split('\0');

    while let Some(entry) = records.next() {
        if entry.len() < 4 || entry.as_bytes()[2] != b' ' {
            continue;
        }
        let bytes = entry.as_bytes();
        let x = bytes[0] as char;
        let y = bytes[1] as char;
        let path = entry[3..].to_owned();
        let old_path = if matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C') {
            records.next().filter(|s| !s.is_empty()).map(str::to_owned)
        } else {
            None
        };
        push_porcelain_entry(
            x,
            y,
            path,
            old_path,
            &mut unique_paths,
            &mut staged,
            &mut unstaged,
            &mut conflicted,
        );
    }

    WorkingCopyStatus {
        total_count: unique_paths.len() as u32,
        staged,
        unstaged,
        conflicted,
        operation: None,
        last_commit_message: None,
    }
}

pub fn parse_stashes(raw: &str) -> Vec<StashInfo> {
    let mut stashes = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let fields: Vec<&str> = trimmed.split('\x1f').collect();
        if fields.len() < 4 {
            continue;
        }
        stashes.push(StashInfo {
            selector: fields[0].trim().to_owned(),
            hash: fields[1].trim().to_owned(),
            timestamp: fields[2].trim().parse::<i64>().unwrap_or(0),
            message: fields[3].to_owned(),
        });
    }
    stashes
}

fn detect_in_progress_op(project: &Project) -> Option<String> {
    for (ref_name, label) in [
        ("MERGE_HEAD", "merge"),
        ("REBASE_HEAD", "rebase"),
        ("CHERRY_PICK_HEAD", "cherry-pick"),
        ("REVERT_HEAD", "revert"),
    ] {
        if run_git(project, &["rev-parse", "--verify", "-q", ref_name])
            .ok()
            .is_some_and(|o| o.status == Some(0))
        {
            return Some(label.to_owned());
        }
    }
    None
}

fn load_working_copy(project: &Project, has_head: bool) -> Result<WorkingCopyStatus, Error> {
    let raw = run_git_ok(project, &["status", "--porcelain=v1", "-z", "-uall"])?;
    let mut status = parse_porcelain_status(&raw);
    // Avoid 4 rev-parse subprocesses on every refresh when no staged/conflicted state exists.
    if !status.conflicted.is_empty() || !status.staged.is_empty() {
        status.operation = detect_in_progress_op(project);
    }
    if has_head {
        status.last_commit_message = run_git(project, &["log", "-1", "--format=%B"])
            .ok()
            .filter(|o| o.status == Some(0))
            .map(|o| o.stdout.trim_end().to_owned())
            .filter(|s| !s.is_empty());
    }
    Ok(status)
}

fn load_stashes(project: &Project) -> Vec<StashInfo> {
    run_git(project, &["stash", "list", "--format=%gd%x1f%H%x1f%at%x1f%gs"])
        .ok()
        .filter(|o| o.status == Some(0))
        .map(|o| parse_stashes(&o.stdout))
        .unwrap_or_default()
}

fn load_graph(project: &Project, limit: u32, branch: Option<&str>, order: &str) -> Result<GraphPayload, Error> {
    let repo_root = run_git_ok(project, &["rev-parse", "--show-toplevel"])?.trim().to_owned();

    let refs_raw = run_git_ok(
        project,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            "--format=%(refname)%09%(objectname)%09%(HEAD)%09%(upstream:short)%09%(upstream:track,nobracket)",
            "refs/heads",
            "refs/remotes",
            "refs/tags",
        ],
    )?;
    let branches = parse_refs(&refs_raw);
    let mut head_branch: Option<String> = None;
    let mut head_hash: Option<String> = None;
    let mut refs_by_hash: HashMap<String, Vec<RefInfo>> = HashMap::new();
    for r in &branches {
        if r.is_head && r.kind == "local" && head_branch.is_none() {
            head_branch = Some(r.name.clone());
            head_hash = Some(r.hash.clone());
        }
        refs_by_hash.entry(r.hash.clone()).or_default().push(r.clone());
    }

    // Only spawn symbolic-ref / rev-parse HEAD on detached HEAD or unborn repos.
    if head_hash.is_none() {
        head_branch = run_git(project, &["symbolic-ref", "--short", "HEAD"])
            .ok()
            .filter(|o| o.status == Some(0))
            .map(|o| o.stdout.trim().to_owned())
            .filter(|s| !s.is_empty());
        head_hash = run_git(project, &["rev-parse", "HEAD"])
            .ok()
            .filter(|o| o.status == Some(0))
            .map(|o| o.stdout.trim().to_owned())
            .filter(|s| !s.is_empty());
    }

    let working_copy = load_working_copy(project, head_hash.is_some()).unwrap_or_default();
    let uncommitted_count = working_copy.total_count;
    let stashes = load_stashes(project);

    let remotes = run_git(project, &["remote"])
        .ok()
        .filter(|o| o.status == Some(0))
        .map(|o| {
            o.stdout
                .lines()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();

    let clamped = limit.clamp(20, MAX_LIMIT);
    let max_arg = format!("--max-count={clamped}");
    let order_arg = if order == "topo" { "--topo-order" } else { "--date-order" };

    let mut log_args: Vec<String> = vec![
        "log".into(),
        order_arg.into(),
        max_arg,
        "--format=%x1e%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s".into(),
    ];
    if let Some(b) = branch.filter(|s| !s.trim().is_empty() && *s != "__ALL__") {
        let safe = validate_safe_arg(b, "branch")?;
        log_args.push(safe);
    } else {
        log_args.push("--all".into());
    }
    let log_arg_refs: Vec<&str> = log_args.iter().map(String::as_str).collect();
    let log_raw = match run_git(project, &log_arg_refs) {
        Ok(o) if o.status == Some(0) => o.stdout,
        Ok(o) if o.stderr.contains("does not have any commits yet") => String::new(),
        Ok(o) => return Err(Error::Failed(o.stderr.trim().to_owned())),
        Err(e) => return Err(e),
    };

    let commits = parse_commits(&log_raw, &refs_by_hash);
    Ok(GraphPayload {
        repo_root,
        head_branch,
        head_hash,
        uncommitted_count,
        working_copy,
        stashes,
        branches,
        remotes,
        commits,
    })
}

pub fn parse_show_body_and_name_status(raw: &str) -> (String, &str) {
    if let Some((body, rest)) = raw.split_once('\x1e') {
        (body.trim_end().to_owned(), rest.trim_start_matches(['\r', '\n']))
    } else {
        (raw.trim_end().to_owned(), "")
    }
}

fn load_commit_details(project: &Project, hash: &str) -> Result<Value, Error> {
    let safe_hash = validate_safe_arg(hash, "commit hash")?;
    let show_raw = run_git_ok(
        project,
        &[
            "show",
            "--first-parent",
            "-m",
            "--root",
            "--format=%B%x1e",
            "--name-status",
            &safe_hash,
        ],
    )?;
    let (body, name_status) = parse_show_body_and_name_status(&show_raw);
    let numstat = run_git(
        project,
        &[
            "diff-tree",
            "--no-commit-id",
            "--numstat",
            "-r",
            "-m",
            "--first-parent",
            "--root",
            &safe_hash,
        ],
    )
    .ok()
    .filter(|o| o.status == Some(0))
    .map(|o| o.stdout)
    .unwrap_or_default();

    let files = parse_changed_files(&name_status, &numstat);
    Ok(json!({
        "hash": safe_hash,
        "body": body.trim_end(),
        "files": files,
    }))
}

fn load_compare_commits(project: &Project, from_hash: &str, to_hash: &str) -> Result<Value, Error> {
    let safe_from = validate_safe_arg(from_hash, "from commit")?;
    let safe_to = validate_safe_arg(to_hash, "to commit")?;
    let name_status = run_git_ok(project, &["diff", "--name-status", &safe_from, &safe_to])?;
    let numstat = run_git(project, &["diff", "--numstat", &safe_from, &safe_to])
        .ok()
        .filter(|o| o.status == Some(0))
        .map(|o| o.stdout)
        .unwrap_or_default();
    let files = parse_changed_files(&name_status, &numstat);
    Ok(json!({
        "fromHash": safe_from,
        "toHash": safe_to,
        "files": files,
    }))
}

fn open_commit_file_diff(
    project: &Project,
    hash: &str,
    path: &str,
    old_path: Option<&str>,
    status: &str,
) -> Result<(), Error> {
    let safe_hash = validate_safe_arg(hash, "commit hash")?;
    let safe_path = validate_path(path)?;
    let short: String = safe_hash.chars().take(7).collect();
    let left_path = old_path.unwrap_or(&safe_path);

    let left = if status == "A" {
        None
    } else {
        let spec = format!("{safe_hash}^:{left_path}");
        run_git(project, &["show", &spec])
            .ok()
            .filter(|o| o.status == Some(0))
            .map(|o| o.stdout)
    };

    let right = if status == "D" {
        None
    } else {
        let spec = format!("{safe_hash}:{safe_path}");
        run_git(project, &["show", &spec])
            .ok()
            .filter(|o| o.status == Some(0))
            .map(|o| o.stdout)
    };

    if left.is_none() && right.is_none() {
        return Err(Error::Failed(format!("Could not load the diff of {safe_path}.")));
    }

    let diff = FileDiff {
        left,
        right,
        left_label: Some(format!("{left_path} ({short}^)")),
        right_label: Some(format!("{safe_path} ({short})")),
        title: Some(format!("{safe_path} ({short})")),
    };
    host::open_file_diff(&diff, Some(&safe_path))
}

fn open_compare_file_diff(
    project: &Project,
    from_hash: &str,
    to_hash: &str,
    path: &str,
    old_path: Option<&str>,
    status: &str,
) -> Result<(), Error> {
    let safe_from = validate_safe_arg(from_hash, "from commit")?;
    let safe_to = validate_safe_arg(to_hash, "to commit")?;
    let safe_path = validate_path(path)?;
    let from_short: String = safe_from.chars().take(7).collect();
    let to_short: String = safe_to.chars().take(7).collect();
    let left_path = old_path.unwrap_or(&safe_path);

    let left = if status == "A" {
        None
    } else {
        let spec = format!("{safe_from}:{left_path}");
        run_git(project, &["show", &spec])
            .ok()
            .filter(|o| o.status == Some(0))
            .map(|o| o.stdout)
    };

    let right = if status == "D" {
        None
    } else {
        let spec = format!("{safe_to}:{safe_path}");
        run_git(project, &["show", &spec])
            .ok()
            .filter(|o| o.status == Some(0))
            .map(|o| o.stdout)
    };

    if left.is_none() && right.is_none() {
        return Err(Error::Failed(format!("Could not load the comparison diff of {safe_path}.")));
    }

    let diff = FileDiff {
        left,
        right,
        left_label: Some(format!("{left_path} ({from_short})")),
        right_label: Some(format!("{safe_path} ({to_short})")),
        title: Some(format!("{safe_path} ({from_short}..{to_short})")),
    };
    host::open_file_diff(&diff, Some(&safe_path))
}

fn open_working_file_diff(
    project: &Project,
    path: &str,
    old_path: Option<&str>,
    staged: bool,
    status: &str,
) -> Result<(), Error> {
    let safe_path = validate_path(path)?;
    let left_path = old_path.unwrap_or(&safe_path);

    let (left, right, left_label, right_label) = if staged {
        let head_content = if status == "A" {
            None
        } else {
            let spec = format!("HEAD:{left_path}");
            run_git(project, &["show", &spec])
                .ok()
                .filter(|o| o.status == Some(0))
                .map(|o| o.stdout)
        };
        let index_content = if status == "D" {
            None
        } else {
            let spec = format!(":0:{safe_path}");
            run_git(project, &["show", &spec])
                .ok()
                .filter(|o| o.status == Some(0))
                .map(|o| o.stdout)
        };
        (
            head_content,
            index_content,
            format!("{left_path} (HEAD)"),
            format!("{safe_path} (Staged)"),
        )
    } else {
        let base_content = if status == "?" {
            None
        } else {
            let idx_spec = format!(":0:{left_path}");
            run_git(project, &["show", &idx_spec])
                .ok()
                .filter(|o| o.status == Some(0))
                .map(|o| o.stdout)
                .or_else(|| {
                    let head_spec = format!("HEAD:{left_path}");
                    run_git(project, &["show", &head_spec])
                        .ok()
                        .filter(|o| o.status == Some(0))
                        .map(|o| o.stdout)
                })
        };
        let work_content = if status == "D" {
            None
        } else {
            project.read_file(&safe_path).ok()
        };
        (
            base_content,
            work_content,
            format!("{left_path} (Index)"),
            format!("{safe_path} (Working Copy)"),
        )
    };

    if left.is_none() && right.is_none() {
        return Err(Error::Failed(format!("Could not load the working tree diff of {safe_path}.")));
    }

    let diff = FileDiff {
        left,
        right,
        left_label: Some(left_label),
        right_label: Some(right_label),
        title: Some(format!("{safe_path} ({})", if staged { "Staged" } else { "Working Copy" })),
    };
    host::open_file_diff(&diff, Some(&safe_path))
}

fn execute_git_action(project: &Project, req: &Value) -> Result<String, Error> {
    let action = req
        .get("action")
        .and_then(Value::as_str)
        .ok_or_else(|| Error::Invalid("The action field is required.".into()))?;

    let str_field = |k: &str| req.get(k).and_then(Value::as_str);
    let bool_field = |k: &str| req.get(k).and_then(Value::as_bool).unwrap_or(false);

    match action {
        "copy" => {
            let text = str_field("text").unwrap_or_default();
            host::copy_to_clipboard(text)?;
            Ok("Copied to the clipboard.".into())
        }
        "fetch" => {
            let out = run_git_ok(project, &["fetch", "--all", "--prune", "--tags"])?;
            Ok(if out.trim().is_empty() {
                "Fetch finished (--all --prune --tags)".into()
            } else {
                out.trim().to_owned()
            })
        }
        "pull" => {
            let mut args: Vec<String> = vec!["pull".into()];
            if bool_field("rebase") {
                args.push("--rebase".into());
            }
            if let Some(remote) = str_field("remote").filter(|s| !s.trim().is_empty()) {
                args.push(validate_safe_arg(remote, "remote")?);
                if let Some(branch) = str_field("branch").filter(|s| !s.trim().is_empty()) {
                    args.push(validate_safe_arg(branch, "branch")?);
                }
            }
            let refs: Vec<&str> = args.iter().map(String::as_str).collect();
            let out = run_git_ok(project, &refs)?;
            Ok(if out.trim().is_empty() { "Pull finished".into() } else { out.trim().to_owned() })
        }
        "push" => {
            let mut args: Vec<String> = vec!["push".into()];
            if bool_field("setUpstream") {
                args.push("-u".into());
            }
            if bool_field("forceWithLease") {
                args.push("--force-with-lease".into());
            }
            if bool_field("tags") {
                args.push("--tags".into());
            }
            if let Some(remote) = str_field("remote").filter(|s| !s.trim().is_empty()) {
                args.push(validate_safe_arg(remote, "remote")?);
                if let Some(branch) = str_field("branch").filter(|s| !s.trim().is_empty()) {
                    args.push(validate_safe_arg(branch, "branch")?);
                }
            }
            let refs: Vec<&str> = args.iter().map(String::as_str).collect();
            let out = run_git_ok(project, &refs)?;
            Ok(if out.trim().is_empty() { "Push finished".into() } else { out.trim().to_owned() })
        }
        "stage" => {
            if bool_field("all") {
                let _ = run_git_ok(project, &["add", "-A"])?;
                return Ok("Staged every changed file.".into());
            }
            let path = validate_path(str_field("path").unwrap_or_default())?;
            let _ = run_git_ok(project, &["add", "--", &path])?;
            Ok(format!("Staged {path}"))
        }
        "unstage" => {
            if bool_field("all") {
                let res = run_git(project, &["reset", "HEAD"])?;
                if res.status == Some(0) {
                    return Ok("Unstaged everything.".into());
                }
                let _ = run_git_ok(project, &["rm", "-r", "--cached", "."])?;
                return Ok("Unstaged everything.".into());
            }
            let path = validate_path(str_field("path").unwrap_or_default())?;
            let res = run_git(project, &["reset", "HEAD", "--", &path])?;
            if res.status != Some(0) {
                let _ = run_git_ok(project, &["rm", "--cached", "--", &path])?;
            }
            Ok(format!("Unstaged {path}"))
        }
        "discard" => {
            let path = validate_path(str_field("path").unwrap_or_default())?;
            if bool_field("untracked") {
                let _ = run_git_ok(project, &["clean", "-f", "-d", "--", &path])?;
                return Ok(format!("Deleted the untracked file {path}"));
            }
            let _ = run_git_ok(project, &["checkout", "--", &path])?;
            Ok(format!("Discarded the changes to {path}."))
        }
        "commit" => {
            let message = str_field("message").unwrap_or("").trim();
            if message.is_empty() {
                return Err(Error::Invalid("Enter a commit message.".into()));
            }
            let mut args = vec!["commit", "-m", message];
            if bool_field("amend") {
                args.push("--amend");
            }
            if bool_field("noVerify") {
                args.push("--no-verify");
            }
            let _ = run_git_ok(project, &args)?;
            Ok(if bool_field("amend") {
                "Amended the last commit.".into()
            } else {
                "Created the commit.".into()
            })
        }
        "stash-save" => {
            let mut args: Vec<String> = vec!["stash".into(), "push".into()];
            if bool_field("includeUntracked") {
                args.push("-u".into());
            }
            if let Some(msg) = str_field("message").map(str::trim).filter(|s| !s.is_empty()) {
                args.push("-m".into());
                args.push(msg.to_owned());
            }
            let refs: Vec<&str> = args.iter().map(String::as_str).collect();
            let out = run_git_ok(project, &refs)?;
            Ok(if out.trim().is_empty() { "Saved to the stash.".into() } else { out.trim().to_owned() })
        }
        "stash-apply" => {
            let selector = validate_stash_ref(str_field("selector").unwrap_or("stash@{0}"))?;
            let _ = run_git_ok(project, &["stash", "apply", &selector])?;
            Ok(format!("Applied {selector}"))
        }
        "stash-pop" => {
            let selector = validate_stash_ref(str_field("selector").unwrap_or("stash@{0}"))?;
            let _ = run_git_ok(project, &["stash", "pop", &selector])?;
            Ok(format!("Popped {selector}"))
        }
        "stash-drop" => {
            let selector = validate_stash_ref(str_field("selector").unwrap_or("stash@{0}"))?;
            let _ = run_git_ok(project, &["stash", "drop", &selector])?;
            Ok(format!("Dropped {selector}"))
        }
        "stash-branch" => {
            let selector = validate_stash_ref(str_field("selector").unwrap_or("stash@{0}"))?;
            let name = validate_safe_arg(str_field("name").unwrap_or_default(), "branch name")?;
            let _ = run_git_ok(project, &["stash", "branch", &name, &selector])?;
            Ok(format!("Created and checked out the branch '{name}' from {selector}."))
        }
        "reset-uncommitted" => {
            let mode = match str_field("mode").unwrap_or("mixed") {
                "hard" => "--hard",
                _ => "--mixed",
            };
            let _ = run_git_ok(project, &["reset", mode, "HEAD"])?;
            Ok(format!("Reset the uncommitted changes to HEAD ({mode})"))
        }
        "clean-untracked" => {
            let mut args: Vec<&str> = vec!["clean", "-f"];
            if bool_field("directories") {
                args.push("-d");
            }
            let out = run_git_ok(project, &args)?;
            Ok(if out.trim().is_empty() {
                "Cleaned the untracked files.".into()
            } else {
                out.trim().to_owned()
            })
        }
        "reset-file" => {
            let hash = validate_safe_arg(str_field("hash").unwrap_or("HEAD"), "commit hash")?;
            let path = validate_path(str_field("path").unwrap_or_default())?;
            let _ = run_git_ok(project, &["checkout", &hash, "--", &path])?;
            Ok(format!("Reset {path} to {}.", &hash[..hash.len().min(7)]))
        }
        "checkout" => {
            let target = validate_safe_arg(str_field("target").unwrap_or_default(), "target")?;
            let kind = str_field("kind").unwrap_or("local");
            if kind == "remote" {
                if let Some(local_name) = str_field("localName").filter(|s| !s.trim().is_empty()) {
                    let safe_local = validate_safe_arg(local_name, "branch name")?;
                    let res = run_git(project, &["checkout", "-b", &safe_local, "--track", &target])?;
                    if res.status == Some(0) {
                        return Ok(format!("Checked out the remote branch '{target}' as '{safe_local}'."));
                    }
                    // Local branch already exists: switch to it directly.
                    if res.stderr.contains("already exists") {
                        let _ = run_git_ok(project, &["checkout", &safe_local])?;
                        return Ok(format!("Checked out the existing local branch '{safe_local}'."));
                    }
                    return Err(Error::Failed(res.stderr.trim().to_owned()));
                }
            }
            let _ = run_git_ok(project, &["checkout", &target])?;
            Ok(format!("Checked out '{target}'."))
        }
        "create-branch" => {
            let name = validate_safe_arg(str_field("name").unwrap_or_default(), "branch name")?;
            let start = validate_safe_arg(str_field("startPoint").unwrap_or("HEAD"), "start point")?;
            let checkout = req.get("checkout").and_then(Value::as_bool).unwrap_or(true);
            if checkout {
                let _ = run_git_ok(project, &["checkout", "-b", &name, &start])?;
                Ok(format!("Created and checked out the branch '{name}'."))
            } else {
                let _ = run_git_ok(project, &["branch", &name, &start])?;
                Ok(format!("Created the branch '{name}'."))
            }
        }
        "rename-branch" => {
            let old_name = validate_safe_arg(str_field("oldName").unwrap_or_default(), "branch name")?;
            let new_name = validate_safe_arg(str_field("newName").unwrap_or_default(), "new branch name")?;
            let _ = run_git_ok(project, &["branch", "-m", &old_name, &new_name])?;
            Ok(format!("Renamed the branch '{old_name}' to '{new_name}'."))
        }
        "delete-branch" => {
            let name = validate_safe_arg(str_field("name").unwrap_or_default(), "branch name")?;
            let flag = if bool_field("force") { "-D" } else { "-d" };
            let _ = run_git_ok(project, &["branch", flag, &name])?;
            Ok(format!("Deleted the local branch '{name}'."))
        }
        "delete-remote-branch" => {
            let remote = validate_safe_arg(str_field("remote").unwrap_or("origin"), "remote")?;
            let branch = validate_safe_arg(str_field("branch").unwrap_or_default(), "branch name")?;
            let _ = run_git_ok(project, &["push", &remote, "--delete", &branch])?;
            Ok(format!("Deleted the remote branch '{remote}/{branch}'."))
        }
        "merge" => {
            let target = validate_safe_arg(str_field("target").unwrap_or_default(), "merge target")?;
            let mut args = vec!["merge"];
            if bool_field("noFf") {
                args.push("--no-ff");
            }
            if bool_field("squash") {
                args.push("--squash");
            }
            args.push(&target);
            let out = run_git_ok(project, &args)?;
            Ok(if out.trim().is_empty() {
                format!("Merged '{target}'.")
            } else {
                out.trim().to_owned()
            })
        }
        "rebase" => {
            let target = validate_safe_arg(str_field("target").unwrap_or_default(), "rebase target")?;
            let out = run_git_ok(project, &["rebase", &target])?;
            Ok(if out.trim().is_empty() {
                format!("Rebased onto '{target}'.")
            } else {
                out.trim().to_owned()
            })
        }
        "abort-op" => {
            let op = str_field("operation").unwrap_or("");
            let sub = match op {
                "merge" => "merge",
                "rebase" => "rebase",
                "cherry-pick" => "cherry-pick",
                "revert" => "revert",
                _ => return Err(Error::Invalid("There is no operation in progress to abort.".into())),
            };
            let _ = run_git_ok(project, &[sub, "--abort"])?;
            Ok(format!("Aborted the {sub}."))
        }
        "cherry-pick" => {
            let hash = validate_safe_arg(str_field("hash").unwrap_or_default(), "commit hash")?;
            let _ = run_git_ok(project, &["cherry-pick", &hash])?;
            Ok(format!("Cherry-picked {}.", &hash[..hash.len().min(7)]))
        }
        "revert" => {
            let hash = validate_safe_arg(str_field("hash").unwrap_or_default(), "commit hash")?;
            let _ = run_git_ok(project, &["revert", "--no-edit", &hash])?;
            Ok(format!("Reverted {}.", &hash[..hash.len().min(7)]))
        }
        "reset" => {
            let hash = validate_safe_arg(str_field("hash").unwrap_or_default(), "commit hash")?;
            let mode = match str_field("mode").unwrap_or("mixed") {
                "soft" => "--soft",
                "hard" => "--hard",
                _ => "--mixed",
            };
            let _ = run_git_ok(project, &["reset", mode, &hash])?;
            Ok(format!("Reset {} ({mode}).", &hash[..hash.len().min(7)]))
        }
        "create-tag" => {
            let name = validate_safe_arg(str_field("name").unwrap_or_default(), "tag name")?;
            let hash = validate_safe_arg(str_field("hash").unwrap_or("HEAD"), "commit hash")?;
            if let Some(msg) = str_field("message").map(str::trim).filter(|s| !s.is_empty()) {
                let _ = run_git_ok(project, &["tag", "-a", &name, &hash, "-m", msg])?;
            } else {
                let _ = run_git_ok(project, &["tag", &name, &hash])?;
            }
            Ok(format!("Created the tag '{name}'."))
        }
        "delete-tag" => {
            let name = validate_safe_arg(str_field("name").unwrap_or_default(), "tag name")?;
            let _ = run_git_ok(project, &["tag", "-d", &name])?;
            if bool_field("deleteRemote") {
                let remote = validate_safe_arg(str_field("remote").unwrap_or("origin"), "remote")?;
                let refspec = format!(":refs/tags/{name}");
                let _ = run_git_ok(project, &["push", &remote, &refspec])?;
                return Ok(format!("Deleted the tag '{name}' locally and on {remote}."));
            }
            Ok(format!("Deleted the tag '{name}'."))
        }
        "push-tag" => {
            let name = validate_safe_arg(str_field("name").unwrap_or_default(), "tag name")?;
            let remote = validate_safe_arg(str_field("remote").unwrap_or("origin"), "remote")?;
            let _ = run_git_ok(project, &["push", &remote, &name])?;
            Ok(format!("Pushed the tag '{name}' to {remote}."))
        }
        "fetch-branch" => {
            let remote = validate_safe_arg(str_field("remote").unwrap_or("origin"), "remote")?;
            let branch = validate_safe_arg(str_field("branch").unwrap_or_default(), "branch name")?;
            let local = validate_safe_arg(str_field("localName").unwrap_or(&branch), "local branch")?;
            let _ = run_git_ok(project, &["fetch", &remote, &branch])?;
            let _ = run_git_ok(project, &["checkout", &local])?;
            let _ = run_git_ok(project, &["merge", "--ff-only", &format!("{remote}/{branch}")])?;
            Ok(format!("Fetched {remote}/{branch} and fast-forwarded '{local}'."))
        }
        other => Err(Error::Invalid(format!("Unknown Git action: {other}"))),
    }
}

fn post(msg: &Value) -> Result<(), Error> {
    host::post_view_message(VIEW, &msg.to_string())
}

impl Plugin for GitGraph {
    fn activate(&mut self, _ctx: &Context) -> Result<(), Error> {
        let _ = host::subscribe(EventKind::VcsChanged);
        Ok(())
    }

    fn run_command(&mut self, id: &str, _ctx: &Invocation, _arg: Option<&str>) -> Result<Option<String>, Error> {
        match id {
            "open" => {
                host::reveal_view(VIEW)?;
                Ok(None)
            }
            "refresh" => {
                let _ = post(&json!({ "op": "vcs-changed" }));
                Ok(None)
            }
            _ => Err(Error::NotFound(format!("command {id}"))),
        }
    }

    fn handle_events(&mut self, events: &[Event], _ctx: &Invocation) {
        if events.iter().any(|e| matches!(e, Event::VcsChanged(_))) {
            let _ = post(&json!({ "op": "vcs-changed" }));
        }
    }
}

impl Views for GitGraph {
    fn render(&mut self, view: &str, _viewport: Option<Viewport>, _ctx: &Invocation) -> Result<View, Error> {
        if view != VIEW {
            return Err(Error::NotFound(view.into()));
        }
        Ok(View::message("Loading the Git Graph view."))
    }

    fn handle(&mut self, view: &str, event: ViewEvent, ctx: &Invocation) -> Result<(), Error> {
        if view != VIEW {
            return Err(Error::NotFound(view.into()));
        }
        let ViewEvent::Message(raw) = event else {
            return Ok(());
        };
        let Ok(v) = serde_json::from_str::<Value>(&raw) else {
            return Ok(());
        };
        let seq = v.get("seq").and_then(Value::as_u64).unwrap_or(0);
        let op = v.get("op").and_then(Value::as_str).unwrap_or("");

        match op {
            "load" => {
                let limit = v
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|n| n as u32)
                    .unwrap_or(DEFAULT_LIMIT);
                let branch = v.get("branch").and_then(Value::as_str);
                let order = v.get("order").and_then(Value::as_str).unwrap_or("date");
                match resolve_project(ctx).and_then(|p| load_graph(&p, limit, branch, order)) {
                    Ok(data) => post(&json!({ "op": "graph", "seq": seq, "data": data })),
                    Err(e) => post(&json!({ "op": "error", "seq": seq, "message": e.to_string() })),
                }
            }
            "details" => {
                let hash = v.get("hash").and_then(Value::as_str).unwrap_or("");
                match resolve_project(ctx).and_then(|p| load_commit_details(&p, hash)) {
                    Ok(data) => post(&json!({ "op": "details", "seq": seq, "data": data })),
                    Err(e) => post(&json!({ "op": "error", "seq": seq, "message": e.to_string() })),
                }
            }
            "compare" => {
                let from_hash = v.get("fromHash").and_then(Value::as_str).unwrap_or("");
                let to_hash = v.get("toHash").and_then(Value::as_str).unwrap_or("");
                match resolve_project(ctx).and_then(|p| load_compare_commits(&p, from_hash, to_hash)) {
                    Ok(data) => post(&json!({ "op": "compare", "seq": seq, "data": data })),
                    Err(e) => post(&json!({ "op": "error", "seq": seq, "message": e.to_string() })),
                }
            }
            // Not "open-diff": the IDE's web view host takes that op itself (it expects the diff text).
            "open-commit-diff" => {
                let hash = v.get("hash").and_then(Value::as_str).unwrap_or("");
                let path = v.get("path").and_then(Value::as_str).unwrap_or("");
                let old_path = v.get("oldPath").and_then(Value::as_str);
                let status = v.get("status").and_then(Value::as_str).unwrap_or("M");
                if let Err(e) = resolve_project(ctx)
                    .and_then(|p| open_commit_file_diff(&p, hash, path, old_path, status))
                {
                    host::notify(NotificationLevel::Error, "Git Graph", &e.to_string());
                    let _ = post(&json!({ "op": "error", "seq": seq, "message": e.to_string() }));
                }
                Ok(())
            }
            "open-compare-diff" => {
                let from_hash = v.get("fromHash").and_then(Value::as_str).unwrap_or("");
                let to_hash = v.get("toHash").and_then(Value::as_str).unwrap_or("");
                let path = v.get("path").and_then(Value::as_str).unwrap_or("");
                let old_path = v.get("oldPath").and_then(Value::as_str);
                let status = v.get("status").and_then(Value::as_str).unwrap_or("M");
                if let Err(e) = resolve_project(ctx).and_then(|p| {
                    open_compare_file_diff(&p, from_hash, to_hash, path, old_path, status)
                }) {
                    host::notify(NotificationLevel::Error, "Git Graph", &e.to_string());
                    let _ = post(&json!({ "op": "error", "seq": seq, "message": e.to_string() }));
                }
                Ok(())
            }
            "open-working-diff" => {
                let path = v.get("path").and_then(Value::as_str).unwrap_or("");
                let old_path = v.get("oldPath").and_then(Value::as_str);
                let staged = v.get("staged").and_then(Value::as_bool).unwrap_or(false);
                let status = v.get("status").and_then(Value::as_str).unwrap_or("M");
                if let Err(e) = resolve_project(ctx)
                    .and_then(|p| open_working_file_diff(&p, path, old_path, staged, status))
                {
                    host::notify(NotificationLevel::Error, "Git Graph", &e.to_string());
                    let _ = post(&json!({ "op": "error", "seq": seq, "message": e.to_string() }));
                }
                Ok(())
            }
            "git-action" => {
                let action = v.get("action").and_then(Value::as_str).unwrap_or("");
                match resolve_project(ctx).and_then(|p| execute_git_action(&p, &v)) {
                    Ok(msg) => post(&json!({
                        "op": "action-result",
                        "seq": seq,
                        "ok": true,
                        "action": action,
                        "message": msg,
                    })),
                    Err(e) => {
                        let msg = e.to_string();
                        host::notify(NotificationLevel::Error, "Git Graph", &msg);
                        post(&json!({
                            "op": "action-result",
                            "seq": seq,
                            "ok": false,
                            "action": action,
                            "message": msg,
                        }))
                    }
                }
            }
            _ => Ok(()),
        }
    }
}

register_plugin!(GitGraph, views);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_refs_and_filters_remote_head() {
        let raw = concat!(
            "refs/heads/main\taaa111\t*\torigin/main\t>\n",
            "refs/remotes/origin/HEAD\taaa111\t \t\t\n",
            "refs/remotes/origin/main\taaa111\t \t\t\n",
            "refs/tags/v1.0.0\tbbb222\t \t\t\n",
        );
        let refs = parse_refs(raw);
        assert_eq!(refs.len(), 3);
        assert_eq!(refs[0].kind, "local");
        assert_eq!(refs[0].name, "main");
        assert!(refs[0].is_head);
        assert_eq!(refs[0].upstream.as_deref(), Some("origin/main"));
        assert_eq!(refs[0].track.as_deref(), Some(">"));
        assert_eq!(refs[1].kind, "remote");
        assert_eq!(refs[1].name, "origin/main");
        assert_eq!(refs[2].kind, "tag");
        assert_eq!(refs[2].name, "v1.0.0");
    }

    #[test]
    fn parses_commits_with_merge_and_refs() {
        let refs = parse_refs("refs/heads/main\t1111111\t*\t\t\n");
        let mut map: HashMap<String, Vec<RefInfo>> = HashMap::new();
        for r in refs {
            map.entry(r.hash.clone()).or_default().push(r);
        }
        let log = concat!(
            "\x1e1111111\x1f1111111\x1f2222222 3333333\x1fAlice\x1falice@x.io\x1f1700000000\x1fMerge branch 'feat'\n",
            "\x1e2222222\x1f2222222\x1f\x1fBob\x1fbob@x.io\x1f1699999000\x1fInitial commit\n",
        );
        let commits = parse_commits(log, &map);
        assert_eq!(commits.len(), 2);
        assert_eq!(commits[0].parents, vec!["2222222", "3333333"]);
        assert_eq!(commits[0].refs.len(), 1);
        assert_eq!(commits[1].parents.len(), 0);
        assert_eq!(commits[1].subject, "Initial commit");
    }

    #[test]
    fn parses_changed_files_with_rename_and_numstat() {
        let name_status = "M\tsrc/a.rs\nA\tsrc/new.rs\nR100\tsrc/old.rs\tsrc/renamed.rs\nD\tsrc/del.rs\n";
        let numstat = "10\t2\tsrc/a.rs\n25\t0\tsrc/new.rs\n0\t0\tsrc/renamed.rs\n0\t8\tsrc/del.rs\n";
        let files = parse_changed_files(name_status, numstat);
        assert_eq!(files.len(), 4);
        assert_eq!(files[0].additions, Some(10));
        assert_eq!(files[0].deletions, Some(2));
        assert_eq!(files[2].status, "R");
        assert_eq!(files[2].old_path.as_deref(), Some("src/old.rs"));
        assert_eq!(files[2].path, "src/renamed.rs");
    }

    #[test]
    fn parses_porcelain_status_into_staged_unstaged_and_conflicted() {
        let raw = concat!(
            "M  src/staged.rs\0",
            " M src/unstaged.rs\0",
            "MM src/both.rs\0",
            "R  src/new.rs\0src/old.rs\0",
            "?? src/untracked.rs\0",
            "UU src/conflict.rs\0",
        );
        let st = parse_porcelain_status(raw);
        assert_eq!(st.total_count, 6);
        assert_eq!(st.staged.len(), 3);
        assert_eq!(st.unstaged.len(), 3);
        assert_eq!(st.conflicted.len(), 1);
        assert_eq!(st.staged[2].path, "src/new.rs");
        assert_eq!(st.staged[2].old_path.as_deref(), Some("src/old.rs"));
        assert!(st.unstaged[2].untracked);
        assert!(st.conflicted[0].conflicted);
    }

    #[test]
    fn parses_stashes_and_validates_selectors() {
        let raw = "stash@{0}\x1faaa111\x1f1700000000\x1fWIP on main: test\n";
        let stashes = parse_stashes(raw);
        assert_eq!(stashes.len(), 1);
        assert_eq!(stashes[0].selector, "stash@{0}");
        assert_eq!(stashes[0].message, "WIP on main: test");
        assert!(validate_stash_ref("stash@{0}").is_ok());
        assert!(validate_stash_ref("stash@{12}").is_ok());
        assert!(validate_stash_ref("--all").is_err());
        assert!(validate_stash_ref("stash@{abc}").is_err());
    }

    #[test]
    fn rejects_unsafe_git_args() {
        assert!(validate_safe_arg("--upload-pack=evil", "branch").is_err());
        assert!(validate_safe_arg("", "branch").is_err());
        assert_eq!(validate_safe_arg("feature/git-graph", "branch").unwrap(), "feature/git-graph");
    }

    #[test]
    fn splits_show_body_and_name_status() {
        let raw = "Subject line\n\nBody text\n\x1e\nM\tsrc/a.rs\nA\tsrc/b.rs\n";
        let (body, ns) = parse_show_body_and_name_status(raw);
        assert_eq!(body, "Subject line\n\nBody text");
        assert_eq!(ns, "M\tsrc/a.rs\nA\tsrc/b.rs\n");
    }

    #[test]
    fn parses_porcelain_z_with_spaces_quotes_and_renames() {
        let raw = concat!(
            "R  new name.txt\0old name.txt\0",
            "?? my file.txt\0",
            " M file \"quoted\".txt\0",
            "MM both \"spaced\" name.txt\0",
        );
        let st = parse_porcelain_status(raw);
        assert_eq!(st.total_count, 4);
        assert_eq!(st.staged.len(), 2);
        assert_eq!(st.staged[0].path, "new name.txt");
        assert_eq!(st.staged[0].old_path.as_deref(), Some("old name.txt"));
        assert_eq!(st.staged[1].path, "both \"spaced\" name.txt");
        assert_eq!(st.unstaged.len(), 3);
        assert_eq!(st.unstaged[0].path, "my file.txt");
        assert!(st.unstaged[0].untracked);
        assert_eq!(st.unstaged[1].path, "file \"quoted\".txt");
        assert_eq!(st.unstaged[2].path, "both \"spaced\" name.txt");
    }

    #[test]
    fn load_and_stage_preserves_literal_spaced_quoted_and_renamed_paths() {
        use openidea_plugin::mock::MockHost;
        use openidea_plugin::ProcessOutput;

        let host = MockHost::install().with_capabilities(&["project.read", "events", "process:git", "clipboard"]);
        host.set_project_root(Some("/repo"));
        host.on_process("git", |args, _stdin| {
            let tail: Vec<&str> = args.iter().skip(2).map(String::as_str).collect();
            let (stdout, status) = match tail.as_slice() {
                ["rev-parse", "--show-toplevel"] => ("/repo\n".to_owned(), 0),
                ["for-each-ref", ..] => ("refs/heads/main\taaa1111\t*\t\t\n".to_owned(), 0),
                ["status", "--porcelain=v1", "-z", "-uall"] => (
                    concat!(
                        "R  new name.txt\0old name.txt\0",
                        "?? my file.txt\0",
                        " M quote \"file\".txt\0",
                    )
                    .to_owned(),
                    0,
                ),
                ["log", "-1", "--format=%B"] => ("init\n".to_owned(), 0),
                ["stash", "list", ..] => (String::new(), 0),
                ["remote"] => (String::new(), 0),
                ["log", ..] => (
                    "\x1eaaa1111\x1faaa1111\x1f\x1fAlice\x1falice@x.io\x1f1700000000\x1finit\n".to_owned(),
                    0,
                ),
                ["rev-parse", "--verify", "-q", _] => (String::new(), 1),
                ["add", "--", _] => (String::new(), 0),
                other => panic!("unexpected git args: {other:?}"),
            };
            Ok(ProcessOutput {
                status: Some(status),
                stdout,
                stderr: String::new(),
            })
        });

        let mut plugin = GitGraph::default();
        let ctx = host.invocation();
        plugin
            .handle(
                VIEW,
                ViewEvent::Message(json!({ "op": "load", "seq": 1 }).to_string()),
                &ctx,
            )
            .expect("load should succeed");

        let messages = host.view_messages();
        let graph: Value = serde_json::from_str(&messages.last().expect("a graph message").1).unwrap();
        assert_eq!(graph["op"], "graph");
        let wc = &graph["data"]["workingCopy"];
        assert_eq!(wc["staged"][0]["path"], "new name.txt");
        assert_eq!(wc["staged"][0]["oldPath"], "old name.txt");
        assert_eq!(wc["unstaged"][0]["path"], "my file.txt");
        assert_eq!(wc["unstaged"][1]["path"], "quote \"file\".txt");

        for (seq, index) in [(2u64, 0usize), (3, 1)] {
            let path = wc["unstaged"][index]["path"].as_str().unwrap().to_owned();
            plugin
                .handle(
                    VIEW,
                    ViewEvent::Message(
                        json!({ "op": "git-action", "seq": seq, "action": "stage", "path": path })
                            .to_string(),
                    ),
                    &ctx,
                )
                .expect("stage should succeed");
            let result: Value = serde_json::from_str(&host.view_messages().last().unwrap().1).unwrap();
            assert_eq!(result["op"], "action-result");
            assert_eq!(result["ok"], true, "stage failed: {result}");
        }

        let stage_runs: Vec<Vec<String>> = host
            .process_runs()
            .into_iter()
            .filter(|run| run.args.get(2).map(String::as_str) == Some("add"))
            .map(|run| run.args)
            .collect();
        assert_eq!(
            stage_runs,
            vec![
                vec!["-c", "core.quotepath=false", "add", "--", "my file.txt"],
                vec!["-c", "core.quotepath=false", "add", "--", "quote \"file\".txt"],
            ]
        );
    }

    #[test]
    fn open_commit_diff_opens_parent_against_commit() {
        use openidea_plugin::mock::MockHost;
        use openidea_plugin::ProcessOutput;

        let host = MockHost::install().with_capabilities(&["project.read", "events", "process:git"]);
        host.set_project_root(Some("/repo"));
        host.on_process("git", |args, _stdin| {
            let tail: Vec<&str> = args.iter().skip(2).map(String::as_str).collect();
            let (stdout, status) = match tail.as_slice() {
                ["show", "bbb2222^:src/old.ts"] => ("before\n".to_owned(), 0),
                ["show", "bbb2222:src/new.ts"] => ("after\n".to_owned(), 0),
                other => panic!("unexpected git args: {other:?}"),
            };
            Ok(ProcessOutput { status: Some(status), stdout, stderr: String::new() })
        });

        let mut plugin = GitGraph::default();
        plugin
            .handle(
                VIEW,
                ViewEvent::Message(
                    json!({
                        "op": "open-commit-diff",
                        "seq": 1,
                        "hash": "bbb2222",
                        "path": "src/new.ts",
                        "oldPath": "src/old.ts",
                        "status": "R",
                    })
                    .to_string(),
                ),
                &host.invocation(),
            )
            .expect("open-commit-diff should succeed");

        let diffs = host.opened_diffs();
        assert_eq!(diffs.len(), 1, "messages: {:?}", host.view_messages());
        let (diff, file_name) = &diffs[0];
        assert_eq!(diff.left.as_deref(), Some("before\n"));
        assert_eq!(diff.right.as_deref(), Some("after\n"));
        assert_eq!(file_name.as_deref(), Some("src/new.ts"));
    }
}
