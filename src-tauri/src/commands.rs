use base64::Engine;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::{DirEntry, WalkDir};

const MAX_SEARCH_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TOTAL_SEARCH_MATCHES: usize = 200;
const MAX_SNIPPET_CHARS: usize = 200;
const MAX_PASTE_IMAGE_BYTES: usize = 20 * 1024 * 1024;
const MAX_READ_IMAGE_BYTES: u64 = 15 * 1024 * 1024;

static IMAGE_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub children: Option<Vec<FileNode>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatch {
    pub line_number: usize,
    pub line_text: String,
    pub match_start: usize,
    pub match_end: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchFileResult {
    pub path: String,
    pub name: String,
    pub relative_path: String,
    pub matches: Vec<SearchMatch>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileStamp {
    pub mtime_ms: u64,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedImageResult {
    pub relative_path: String,
    pub absolute_path: String,
    pub file_name: String,
}

fn should_skip_name(name: &str) -> bool {
    name.starts_with('.')
        || matches!(
            name,
            "node_modules" | "target" | "dist" | "build" | "__pycache__"
        )
}

fn is_supported_note_file(path: &Path) -> bool {
    match path.extension().and_then(|ext| ext.to_str()) {
        Some(ext) => matches!(
            ext.to_ascii_lowercase().as_str(),
            "md" | "markdown" | "mdx" | "txt"
        ),
        None => false,
    }
}

fn compare_nodes(a: &FileNode, b: &FileNode) -> Ordering {
    match (a.is_dir, b.is_dir) {
        (true, false) => Ordering::Less,
        (false, true) => Ordering::Greater,
        _ => a
            .name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name)),
    }
}

fn build_tree(dir: &Path) -> Result<Vec<FileNode>, String> {
    let entries = fs::read_dir(dir)
        .map_err(|e| format!("无法读取目录 {}: {}", dir.display(), e))?;

    let mut nodes = Vec::new();

    for entry_res in entries {
        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => continue,
        };
        let file_name = entry.file_name().to_string_lossy().to_string();
        if should_skip_name(&file_name) {
            continue;
        }

        let path = entry.path();
        let file_type = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };

        if file_type.is_symlink() {
            continue;
        }

        if file_type.is_dir() {
            let children = build_tree(&path)?;
            nodes.push(FileNode {
                name: file_name,
                path: path.to_string_lossy().to_string(),
                is_dir: true,
                children: Some(children),
            });
        } else if file_type.is_file() && is_supported_note_file(&path) {
            nodes.push(FileNode {
                name: file_name,
                path: path.to_string_lossy().to_string(),
                is_dir: false,
                children: None,
            });
        }
    }

    nodes.sort_by(compare_nodes);
    Ok(nodes)
}

#[tauri::command]
pub fn read_workspace_tree(root: String) -> Result<Vec<FileNode>, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.exists() {
        return Err(format!("目录不存在: {}", root));
    }
    if !root_path.is_dir() {
        return Err(format!("路径不是目录: {}", root));
    }
    build_tree(&root_path)
}

#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("无法读取文件 {}: {}", path, e))
}

#[tauri::command]
pub fn write_text_file(path: String, content: String) -> Result<(), String> {
    let target = Path::new(&path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("无法创建父目录 {}: {}", parent.display(), e))?;
        }
    }
    fs::write(target, content).map_err(|e| format!("无法保存文件 {}: {}", path, e))
}

#[tauri::command]
pub fn create_file(path: String, content: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.exists() {
        return Err(format!("目标已存在: {}", path));
    }
    write_text_file(path, content)
}

#[tauri::command]
pub fn create_directory(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.exists() {
        return Err(format!("目录已存在: {}", path));
    }
    fs::create_dir_all(target).map_err(|e| format!("无法创建目录 {}: {}", path, e))
}

#[tauri::command]
pub fn rename_entry(old_path: String, new_path: String) -> Result<(), String> {
    let src = Path::new(&old_path);
    let dst = Path::new(&new_path);

    if !src.exists() {
        return Err(format!("原路径不存在: {}", old_path));
    }

    let is_case_only_rename = old_path.eq_ignore_ascii_case(&new_path) && old_path != new_path;
    if !is_case_only_rename && dst.exists() {
        return Err(format!("目标名称已存在: {}", new_path));
    }

    if let Some(parent) = dst.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("无法创建目标父目录 {}: {}", parent.display(), e))?;
        }
    }

    fs::rename(src, dst).map_err(|e| format!("重命名失败: {}", e))
}

#[tauri::command]
pub fn delete_entry(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err(format!("路径不存在: {}", path));
    }
    if target.is_dir() {
        fs::remove_dir_all(target).map_err(|e| format!("删除目录失败 {}: {}", path, e))
    } else {
        fs::remove_file(target).map_err(|e| format!("删除文件失败 {}: {}", path, e))
    }
}

fn should_visit_entry(entry: &DirEntry, root: &Path) -> bool {
    if entry.path() == root {
        return true;
    }
    let name = entry.file_name().to_string_lossy();
    !should_skip_name(&name)
}

fn find_first_match_char_range(
    line: &str,
    query: &str,
    case_sensitive: bool,
) -> Option<(usize, usize)> {
    if query.is_empty() {
        return None;
    }

    if case_sensitive {
        let byte_start = line.find(query)?;
        let char_start = line[..byte_start].chars().count();
        let char_len = query.chars().count();
        return Some((char_start, char_start + char_len));
    }

    let line_chars: Vec<char> = line.chars().collect();
    let query_lower: Vec<char> = query.to_lowercase().chars().collect();
    if query_lower.is_empty() || line_chars.len() < query_lower.len() {
        return None;
    }

    let line_lower: Vec<char> = line_chars
        .iter()
        .flat_map(|c| c.to_lowercase())
        .collect();

    if line_lower.len() == line_chars.len() {
        for idx in 0..=line_lower.len() - query_lower.len() {
            if line_lower[idx..idx + query_lower.len()] == query_lower[..] {
                return Some((idx, idx + query_lower.len()));
            }
        }
        return None;
    }

    // Fallback when case folding changes character counts (e.g. İ -> i\u{307})
    let query_str_lower = query.to_lowercase();
    for start_char in 0..line_chars.len() {
        let mut folded = String::new();
        for end_char in start_char..line_chars.len() {
            for lc in line_chars[end_char].to_lowercase() {
                folded.push(lc);
            }
            if folded == query_str_lower {
                return Some((start_char, end_char + 1));
            }
            if folded.len() > query_str_lower.len() + 4 {
                break;
            }
        }
    }
    None
}

fn build_line_snippet(line: &str, query: &str, case_sensitive: bool) -> Option<SearchMatch> {
    let trimmed = line.trim_start();
    let (char_start, char_end) = find_first_match_char_range(trimmed, query, case_sensitive)?;
    let chars: Vec<char> = trimmed.chars().collect();

    let (snippet, rel_start_char, rel_end_char) = if chars.len() <= MAX_SNIPPET_CHARS {
        (trimmed.to_string(), char_start, char_end)
    } else {
        let context_before = 60usize;
        let window_start = char_start.saturating_sub(context_before);
        let window_end = (window_start + MAX_SNIPPET_CHARS).min(chars.len());
        let mut out = String::new();
        let prefix_ellipsis = window_start > 0;
        if prefix_ellipsis {
            out.push('…');
        }
        for &c in &chars[window_start..window_end] {
            out.push(c);
        }
        if window_end < chars.len() {
            out.push('…');
        }
        let offset = if prefix_ellipsis { 1 } else { 0 };
        let rel_start = char_start - window_start + offset;
        let rel_end = (char_end - window_start + offset).min(out.chars().count());
        (out, rel_start, rel_end)
    };

    let snippet_chars: Vec<char> = snippet.chars().collect();
    let match_start: usize = snippet_chars[..rel_start_char]
        .iter()
        .map(|c| c.len_utf16())
        .sum();
    let match_end: usize = snippet_chars[..rel_end_char]
        .iter()
        .map(|c| c.len_utf16())
        .sum();

    Some(SearchMatch {
        line_number: 0, // populated by caller
        line_text: snippet,
        match_start,
        match_end,
    })
}

#[tauri::command]
pub fn search_workspace(
    root: String,
    query: String,
    case_sensitive: bool,
) -> Result<Vec<SearchFileResult>, String> {
    let trimmed_query = query.trim();
    if trimmed_query.is_empty() {
        return Ok(Vec::new());
    }

    let root_path = PathBuf::from(&root);
    if !root_path.exists() || !root_path.is_dir() {
        return Err(format!("无效的工作区目录: {}", root));
    }

    let mut results = Vec::new();
    let mut total_matches = 0usize;

    for entry_res in WalkDir::new(&root_path)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| should_visit_entry(e, &root_path))
    {
        if total_matches >= MAX_TOTAL_SEARCH_MATCHES {
            break;
        }

        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => continue,
        };

        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();
        if !is_supported_note_file(path) {
            continue;
        }

        if let Ok(meta) = entry.metadata() {
            if meta.len() > MAX_SEARCH_FILE_BYTES {
                continue;
            }
        }

        let content = match fs::read_to_string(path) {
            Ok(text) => text,
            Err(_) => continue,
        };

        let mut file_matches = Vec::new();
        for (idx, line) in content.lines().enumerate() {
            if total_matches >= MAX_TOTAL_SEARCH_MATCHES {
                break;
            }
            if let Some(mut m) = build_line_snippet(line, trimmed_query, case_sensitive) {
                m.line_number = idx + 1;
                file_matches.push(m);
                total_matches += 1;
            }
        }

        if !file_matches.is_empty() {
            let relative_path = path
                .strip_prefix(&root_path)
                .unwrap_or(path)
                .to_string_lossy()
                .replace('\\', "/");
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| relative_path.clone());

            results.push(SearchFileResult {
                path: path.to_string_lossy().to_string(),
                name,
                relative_path,
                matches: file_matches,
            });
        }
    }

    results.sort_by(|a, b| {
        a.relative_path
            .to_lowercase()
            .cmp(&b.relative_path.to_lowercase())
    });

    Ok(results)
}

pub fn extract_file_args<I: IntoIterator<Item = String>>(
    args: I,
    cwd: Option<&str>,
) -> Vec<String> {
    let mut files = Vec::new();
    for raw in args {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('-') {
            continue;
        }
        let candidate = PathBuf::from(trimmed);
        let resolved = if candidate.is_absolute() {
            candidate
        } else if let Some(base) = cwd {
            Path::new(base).join(candidate)
        } else if let Ok(curr) = std::env::current_dir() {
            curr.join(candidate)
        } else {
            candidate
        };
        if resolved.is_file() {
            files.push(resolved.to_string_lossy().to_string());
        }
    }
    files
}

#[tauri::command]
pub fn get_startup_files() -> Vec<String> {
    extract_file_args(std::env::args().skip(1), None)
}

#[tauri::command]
pub fn get_file_mtime(path: String) -> Result<FileStamp, String> {
    let meta = fs::metadata(&path).map_err(|e| format!("无法获取文件属性 {}: {}", path, e))?;
    let modified = meta
        .modified()
        .map_err(|e| format!("无法读取修改时间 {}: {}", path, e))?;
    let mtime_ms = modified
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(FileStamp {
        mtime_ms,
        size: meta.len(),
    })
}

fn resolve_assets_base_dir(
    note_path: Option<&str>,
    workspace_root: Option<&str>,
) -> Result<PathBuf, String> {
    if let Some(np) = note_path.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(parent) = Path::new(np).parent() {
            if !parent.as_os_str().is_empty() {
                return Ok(parent.to_path_buf());
            }
        }
    }
    if let Some(wr) = workspace_root.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(PathBuf::from(wr));
    }
    Err("请先保存当前笔记或打开文件夹，再插入本地图片".to_string())
}

fn sanitize_image_ext(hint: &str) -> String {
    let ext = Path::new(hint)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or(hint)
        .trim()
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "svg" | "ico" | "avif" => ext,
        _ => "png".to_string(),
    }
}

fn next_unique_image_name(assets_dir: &Path, ext: &str) -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    loop {
        let seq = IMAGE_SEQ.fetch_add(1, AtomicOrdering::Relaxed);
        let candidate = format!("img-{}-{}.{}", millis, seq, ext);
        if !assets_dir.join(&candidate).exists() {
            return candidate;
        }
    }
}

#[tauri::command]
pub fn save_pasted_image(
    note_path: Option<String>,
    workspace_root: Option<String>,
    filename_hint: String,
    data_base64: String,
) -> Result<SavedImageResult, String> {
    let base_dir = resolve_assets_base_dir(note_path.as_deref(), workspace_root.as_deref())?;
    let assets_dir = base_dir.join("assets");
    fs::create_dir_all(&assets_dir)
        .map_err(|e| format!("无法创建图片目录 {}: {}", assets_dir.display(), e))?;

    let payload = match data_base64.split_once(";base64,") {
        Some((_, b64)) => b64,
        None => data_base64.as_str(),
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|e| format!("图片编码解析失败: {}", e))?;

    if bytes.len() > MAX_PASTE_IMAGE_BYTES {
        return Err("图片大小超过 20MB 上限".to_string());
    }

    let ext = sanitize_image_ext(&filename_hint);
    let file_name = next_unique_image_name(&assets_dir, &ext);
    let abs_path = assets_dir.join(&file_name);
    fs::write(&abs_path, &bytes)
        .map_err(|e| format!("写入图片失败 {}: {}", abs_path.display(), e))?;

    Ok(SavedImageResult {
        relative_path: format!("./assets/{}", file_name),
        absolute_path: abs_path.to_string_lossy().to_string(),
        file_name,
    })
}

fn sanitize_file_stem(stem: &str) -> String {
    let cleaned: String = stem
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '-'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "image".to_string()
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
pub fn copy_image_to_assets(
    source_path: String,
    note_path: Option<String>,
    workspace_root: Option<String>,
) -> Result<SavedImageResult, String> {
    let src = Path::new(&source_path);
    if !src.is_file() {
        return Err(format!("图片文件不存在: {}", source_path));
    }
    let meta = fs::metadata(src).map_err(|e| format!("无法读取图片属性: {}", e))?;
    if meta.len() > MAX_PASTE_IMAGE_BYTES as u64 {
        return Err("图片大小超过 20MB 上限".to_string());
    }

    let base_dir = resolve_assets_base_dir(note_path.as_deref(), workspace_root.as_deref())?;
    let assets_dir = base_dir.join("assets");
    fs::create_dir_all(&assets_dir)
        .map_err(|e| format!("无法创建图片目录 {}: {}", assets_dir.display(), e))?;

    // Reuse directly if the file already resides in <base_dir>/assets
    if let (Ok(canon_src_parent), Ok(canon_assets)) = (
        src.parent()
            .unwrap_or_else(|| Path::new(""))
            .canonicalize(),
        assets_dir.canonicalize(),
    ) {
        if canon_src_parent == canon_assets {
            if let Some(name) = src.file_name().map(|n| n.to_string_lossy().to_string()) {
                return Ok(SavedImageResult {
                    relative_path: format!("./assets/{}", name),
                    absolute_path: src.to_string_lossy().to_string(),
                    file_name: name,
                });
            }
        }
    }

    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .map(sanitize_image_ext)
        .unwrap_or_else(|| "png".to_string());
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .map(sanitize_file_stem)
        .unwrap_or_else(|| "image".to_string());

    let preferred = format!("{}.{}", stem, ext);
    let file_name = if !assets_dir.join(&preferred).exists() {
        preferred
    } else {
        next_unique_image_name(&assets_dir, &ext)
    };

    let dst = assets_dir.join(&file_name);
    fs::copy(src, &dst).map_err(|e| format!("复制图片失败: {}", e))?;

    Ok(SavedImageResult {
        relative_path: format!("./assets/{}", file_name),
        absolute_path: dst.to_string_lossy().to_string(),
        file_name,
    })
}

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn image_mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("ico") => "image/x-icon",
        Some("avif") => "image/avif",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub fn read_image_data_url(
    image_path: String,
    note_path: Option<String>,
    workspace_root: Option<String>,
) -> Result<String, String> {
    let trimmed = image_path.trim();
    if trimmed.is_empty() {
        return Err("图片路径为空".to_string());
    }

    let without_query = trimmed.split(&['?', '#']).next().unwrap_or(trimmed);
    let stripped = if let Some(rest) = without_query.strip_prefix("file:///") {
        // Keep leading '/' on Unix paths, strip on Windows drive paths like C:/...
        if rest.as_bytes().get(1) == Some(&b':') {
            rest.to_string()
        } else {
            format!("/{}", rest)
        }
    } else if let Some(rest) = without_query.strip_prefix("file://") {
        rest.to_string()
    } else {
        without_query.to_string()
    };

    let decoded = percent_decode_utf8(&stripped);
    let raw_candidate = PathBuf::from(&decoded);

    let resolved = if raw_candidate.is_absolute() && raw_candidate.is_file() {
        Some(raw_candidate)
    } else {
        let mut found = None;
        if let Some(np) = note_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(parent) = Path::new(np).parent() {
                let p = parent.join(&decoded);
                if p.is_file() {
                    found = Some(p);
                }
            }
        }
        if found.is_none() {
            if let Some(wr) = workspace_root
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                let p = Path::new(wr).join(&decoded);
                if p.is_file() {
                    found = Some(p);
                }
            }
        }
        found
    }
    .ok_or_else(|| format!("找不到图片文件: {}", image_path))?;

    let meta = fs::metadata(&resolved).map_err(|e| format!("无法读取图片信息: {}", e))?;
    if meta.len() > MAX_READ_IMAGE_BYTES {
        return Err("图片超过 15MB 读取上限".to_string());
    }

    let bytes = fs::read(&resolved).map_err(|e| format!("无法读取图片内容: {}", e))?;
    let mime = image_mime_for_path(&resolved);
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{};base64,{}", mime, b64))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDirGuard {
        path: PathBuf,
    }

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let path = std::env::temp_dir().join(format!(
                "folio_md_test_{}_{}_{}",
                label,
                std::process::id(),
                nanos
            ));
            fs::create_dir_all(&path).unwrap();
            Self { path }
        }

        fn path_str(&self) -> String {
            self.path.to_string_lossy().to_string()
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn test_read_workspace_tree_sorting_and_filtering() {
        let dir = TempDirGuard::new("tree");
        fs::create_dir_all(dir.path.join(".git")).unwrap();
        fs::write(dir.path.join(".git").join("config.md"), "ignored").unwrap();
        fs::create_dir_all(dir.path.join("node_modules")).unwrap();
        fs::write(dir.path.join("node_modules").join("pkg.md"), "ignored").unwrap();

        fs::create_dir_all(dir.path.join("Beta")).unwrap();
        fs::create_dir_all(dir.path.join("alpha")).unwrap();
        fs::write(dir.path.join("alpha").join("nested.md"), "# Nested").unwrap();
        fs::write(dir.path.join("zeta.md"), "# Zeta").unwrap();
        fs::write(dir.path.join("apple.markdown"), "# Apple").unwrap();
        fs::write(dir.path.join("image.png"), [0u8, 1, 2]).unwrap();

        let tree = read_workspace_tree(dir.path_str()).unwrap();
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, vec!["alpha", "Beta", "apple.markdown", "zeta.md"]);
        assert!(tree[0].is_dir);
        assert!(tree[1].is_dir);
        assert!(!tree[2].is_dir);
        assert_eq!(
            tree[0].children.as_ref().unwrap()[0].name,
            "nested.md".to_string()
        );
    }

    #[test]
    fn test_crud_commands() {
        let dir = TempDirGuard::new("crud");
        let sub_dir = dir.path.join("Notes");
        create_directory(sub_dir.to_string_lossy().to_string()).unwrap();

        let file_path = sub_dir.join("hello.md");
        let file_str = file_path.to_string_lossy().to_string();
        create_file(file_str.clone(), "# 标题\n正文".to_string()).unwrap();
        assert!(create_file(file_str.clone(), "dup".to_string()).is_err());

        let content = read_text_file(file_str.clone()).unwrap();
        assert_eq!(content, "# 标题\n正文");

        write_text_file(file_str.clone(), "# 更新\n第二行".to_string()).unwrap();
        assert_eq!(read_text_file(file_str.clone()).unwrap(), "# 更新\n第二行");

        let stamp = get_file_mtime(file_str.clone()).unwrap();
        assert!(stamp.mtime_ms > 0);
        assert_eq!(stamp.size, "# 更新\n第二行".len() as u64);

        let renamed_path = sub_dir.join("renamed.md");
        let renamed_str = renamed_path.to_string_lossy().to_string();
        rename_entry(file_str.clone(), renamed_str.clone()).unwrap();
        assert!(!file_path.exists());
        assert_eq!(
            read_text_file(renamed_str.clone()).unwrap(),
            "# 更新\n第二行"
        );

        delete_entry(renamed_str).unwrap();
        assert!(!renamed_path.exists());
    }

    #[test]
    fn test_search_workspace_cjk_and_case_sensitivity() {
        let dir = TempDirGuard::new("search");
        fs::create_dir_all(dir.path.join("Notes")).unwrap();
        fs::write(
            dir.path.join("README.md"),
            "# Folio 笔记\nFolio 支持实时预览与公式。\n",
        )
        .unwrap();
        fs::write(
            dir.path.join("Notes").join("guide.md"),
            "  folio in lowercase and 中文排版指南\n",
        )
        .unwrap();

        let insensitive =
            search_workspace(dir.path_str(), "folio".to_string(), false).unwrap();
        assert_eq!(insensitive.len(), 2);
        assert_eq!(insensitive[0].relative_path, "Notes/guide.md");
        let first_match = &insensitive[0].matches[0];
        let matched_slice: String = first_match
            .line_text
            .encode_utf16()
            .skip(first_match.match_start)
            .take(first_match.match_end - first_match.match_start)
            .collect::<Vec<u16>>()
            .into_iter()
            .map(|u| char::from_u32(u as u32).unwrap())
            .collect();
        assert_eq!(matched_slice, "folio");

        let sensitive =
            search_workspace(dir.path_str(), "Folio".to_string(), true).unwrap();
        assert_eq!(sensitive.len(), 1);
        assert_eq!(sensitive[0].name, "README.md");
        assert_eq!(sensitive[0].matches.len(), 2);

        let cjk = search_workspace(dir.path_str(), "中文排版".to_string(), false).unwrap();
        assert_eq!(cjk.len(), 1);
        let cjk_match = &cjk[0].matches[0];
        let utf16: Vec<u16> = cjk_match.line_text.encode_utf16().collect();
        let extracted =
            String::from_utf16(&utf16[cjk_match.match_start..cjk_match.match_end]).unwrap();
        assert_eq!(extracted, "中文排版");
    }

    #[test]
    fn test_extract_file_args_and_image_assets() {
        let dir = TempDirGuard::new("assets");
        let note_dir = dir.path.join("中文笔记");
        fs::create_dir_all(&note_dir).unwrap();
        let note_path = note_dir.join("笔记.md");
        fs::write(&note_path, "# 笔记").unwrap();

        let args = vec![
            "--flag".to_string(),
            "笔记.md".to_string(),
            "missing.md".to_string(),
            ".".to_string(),
        ];
        let extracted = extract_file_args(args, Some(&note_dir.to_string_lossy()));
        assert_eq!(extracted.len(), 1);
        assert!(extracted[0].ends_with("笔记.md"));

        // Save pasted PNG bytes
        let sample_bytes = vec![137u8, 80, 78, 71, 13, 10, 26, 10];
        let data_url = format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&sample_bytes)
        );
        let saved = save_pasted_image(
            Some(note_path.to_string_lossy().to_string()),
            None,
            "screenshot.png".to_string(),
            data_url,
        )
        .unwrap();
        assert!(saved.relative_path.starts_with("./assets/"));
        assert!(Path::new(&saved.absolute_path).is_file());

        // Read back via relative path with CJK parent
        let read_back = read_image_data_url(
            saved.relative_path.clone(),
            Some(note_path.to_string_lossy().to_string()),
            None,
        )
        .unwrap();
        assert!(read_back.starts_with("data:image/png;base64,"));

        // Copy external image into assets and reuse when already inside assets
        let external_img = dir.path.join("diagram sample.webp");
        fs::write(&external_img, [1u8, 2, 3, 4]).unwrap();
        let copied = copy_image_to_assets(
            external_img.to_string_lossy().to_string(),
            Some(note_path.to_string_lossy().to_string()),
            None,
        )
        .unwrap();
        assert_eq!(copied.relative_path, "./assets/diagram sample.webp");
        let reused = copy_image_to_assets(
            copied.absolute_path.clone(),
            Some(note_path.to_string_lossy().to_string()),
            None,
        )
        .unwrap();
        assert_eq!(reused.absolute_path, copied.absolute_path);

        // Percent-encoded relative path read
        let encoded_read = read_image_data_url(
            "./assets/diagram%20sample.webp".to_string(),
            Some(note_path.to_string_lossy().to_string()),
            None,
        )
        .unwrap();
        assert!(encoded_read.starts_with("data:image/webp;base64,"));
    }
}
