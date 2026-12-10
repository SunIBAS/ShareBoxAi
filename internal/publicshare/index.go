package publicshare

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Shared directories are plain host folders: they are not stored in the drive
// database, so the SQL search never sees them. This file keeps an in-memory
// index per mount that is rebuilt on a timer (and immediately after a write
// through the mount API), so a search can match items inside them too.
const (
	// DefaultIndexInterval is how often the background scheduler rebuilds every
	// enabled mount. FREEDRIVE_MOUNT_INDEX_INTERVAL overrides it.
	DefaultIndexInterval = 5 * time.Minute
	// minIndexInterval keeps a misconfigured environment from constantly
	// stat-ing large directory trees.
	minIndexInterval = 30 * time.Second

	// maxIndexEntriesPerMount bounds memory for very large shared folders. When
	// the budget is reached the mount is marked truncated and the rest of the
	// tree is skipped; an empty query never scans, so this only limits hits.
	maxIndexEntriesPerMount = 100000
	// maxIndexDepth keeps pathological trees from consuming the walk budget.
	maxIndexDepth = 16

	// DefaultSearchLimit is the page size for shared-directory search hits.
	DefaultSearchLimit = 50
	// MaxSearchLimit caps a single shared-directory search.
	MaxSearchLimit = 200
)

// IndexEntry is one indexed item inside a shared directory.
type IndexEntry struct {
	MountID   string `json:"mount_id"`
	MountName string `json:"mount_name"`
	// Path is slash separated and relative to the mount root.
	Path     string    `json:"path"`
	Name     string    `json:"name"`
	IsDir    bool      `json:"is_dir"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

type mountIndex struct {
	entries   []IndexEntry
	builtAt   time.Time
	truncated bool
}

var (
	indexMu      sync.RWMutex
	mountIndexes = map[string]*mountIndex{}

	indexLocksMu sync.Mutex
	indexLocks   = map[string]*sync.Mutex{}
)

func lockForMount(mountID string) *sync.Mutex {
	indexLocksMu.Lock()
	defer indexLocksMu.Unlock()
	lock, ok := indexLocks[mountID]
	if !ok {
		lock = &sync.Mutex{}
		indexLocks[mountID] = lock
	}
	return lock
}

// StartIndex builds the current mounts' indexes and keeps them fresh on a
// timer. It returns immediately; the first build runs in the background so a
// large shared directory never delays startup. Search calls rebuild a mount
// index on demand when it is missing, so the first query is still correct.
func StartIndex(ctx context.Context) {
	go func() {
		buildAllMountIndexes()
		ticker := time.NewTicker(indexInterval())
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				buildAllMountIndexes()
			}
		}
	}()
}

func indexInterval() time.Duration {
	raw := strings.TrimSpace(os.Getenv("FREEDRIVE_MOUNT_INDEX_INTERVAL"))
	if raw == "" {
		return DefaultIndexInterval
	}
	interval, err := time.ParseDuration(raw)
	if err != nil || interval < minIndexInterval {
		return DefaultIndexInterval
	}
	return interval
}

func buildAllMountIndexes() {
	mounts := Mounts()
	seen := make(map[string]bool, len(mounts))
	for _, mount := range mounts {
		seen[mount.ID] = true
		rebuildMountIndex(mount)
	}

	indexMu.Lock()
	for id := range mountIndexes {
		if !seen[id] {
			delete(mountIndexes, id)
		}
	}
	indexMu.Unlock()
}

// InvalidateMount drops a mount's cached index, so the next search or
// scheduled rebuild picks up a file that was just uploaded or deleted.
func InvalidateMount(mountID string) {
	if strings.TrimSpace(mountID) == "" {
		return
	}
	indexMu.Lock()
	delete(mountIndexes, mountID)
	indexMu.Unlock()
}

func rebuildMountIndex(mount Mount) *mountIndex {
	lock := lockForMount(mount.ID)
	lock.Lock()
	defer lock.Unlock()

	index := buildMountIndex(mount)
	indexMu.Lock()
	mountIndexes[mount.ID] = index
	indexMu.Unlock()
	return index
}

func buildMountIndex(mount Mount) *mountIndex {
	root := mount.Root()
	index := &mountIndex{builtAt: time.Now()}
	entries := make([]IndexEntry, 0, 256)

	_ = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			// Unreadable subtrees (permissions, files vanishing mid-walk) are
			// skipped instead of failing the whole mount.
			if entry != nil && entry.IsDir() && path != root {
				return fs.SkipDir
			}
			return nil
		}
		if path == root {
			return nil
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return nil
		}

		rel, relErr := filepath.Rel(root, path)
		if relErr != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if rel == "." || rel == ".." || strings.HasPrefix(rel, "../") || strings.HasPrefix(rel, "/") {
			return nil
		}
		if strings.Count(rel, "/") >= maxIndexDepth {
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}

		info, infoErr := entry.Info()
		if infoErr != nil {
			return nil
		}
		if !entry.IsDir() && !info.Mode().IsRegular() {
			return nil
		}
		if len(entries) >= maxIndexEntriesPerMount {
			index.truncated = true
			return fs.SkipAll
		}

		item := IndexEntry{
			MountID:   mount.ID,
			MountName: mount.Name,
			Path:      rel,
			Name:      entry.Name(),
			IsDir:     entry.IsDir(),
			Modified:  info.ModTime(),
		}
		if !entry.IsDir() {
			item.Size = info.Size()
		}
		entries = append(entries, item)
		return nil
	})

	index.entries = entries
	return index
}

// indexFor returns a mount's index, rebuilding it when the cached copy is
// older than the configured interval. That keeps a query correct even when the
// scheduler has not ticked yet (for example right after adding a mount).
func indexFor(mount Mount, interval time.Duration) *mountIndex {
	indexMu.RLock()
	cached := mountIndexes[mount.ID]
	indexMu.RUnlock()
	if cached != nil && time.Since(cached.builtAt) < interval {
		return cached
	}
	return rebuildMountIndex(mount)
}

// Search returns shared-directory entries visible to the caller that match
// query. An empty account id means an anonymous visitor, who only sees public
// mounts; an administrator sees every mount.
func Search(userID string, isAdmin bool, query, fileType string, limit int) []IndexEntry {
	query = strings.ToLower(strings.TrimSpace(query))
	if query == "" {
		return nil
	}
	if limit <= 0 {
		limit = DefaultSearchLimit
	}
	if limit > MaxSearchLimit {
		limit = MaxSearchLimit
	}

	var mounts []Mount
	if userID == "" && !isAdmin {
		mounts = PublicMounts()
	} else {
		mounts = MountsVisibleTo(userID, isAdmin)
	}
	if len(mounts) == 0 {
		return nil
	}

	interval := indexInterval()
	matches := make([]IndexEntry, 0, limit)
	for _, mount := range mounts {
		index := indexFor(mount, interval)
		if index == nil {
			continue
		}
		for _, item := range index.entries {
			if !MatchesType(item, fileType) {
				continue
			}
			if !matchesMountQuery(item, query) {
				continue
			}
			matches = append(matches, item)
		}
	}

	sortMountMatches(matches, query)
	if len(matches) > limit {
		matches = matches[:limit]
	}
	return matches
}

func matchesMountQuery(item IndexEntry, query string) bool {
	if strings.Contains(strings.ToLower(item.Name), query) {
		return true
	}
	// A query with a slash may address a path inside the directory.
	if strings.Contains(query, "/") && strings.Contains(strings.ToLower(item.Path), query) {
		return true
	}
	return false
}

func sortMountMatches(items []IndexEntry, query string) {
	sort.SliceStable(items, func(i, j int) bool {
		ri, rj := mountMatchRank(items[i], query), mountMatchRank(items[j], query)
		if ri != rj {
			return ri < rj
		}
		if items[i].IsDir != items[j].IsDir {
			return items[i].IsDir
		}
		ni := strings.ToLower(items[i].Name)
		nj := strings.ToLower(items[j].Name)
		if ni != nj {
			return ni < nj
		}
		if items[i].Path != items[j].Path {
			return items[i].Path < items[j].Path
		}
		return items[i].MountName < items[j].MountName
	})
}

func mountMatchRank(item IndexEntry, query string) int {
	name := strings.ToLower(item.Name)
	switch {
	case name == query:
		return 0
	case strings.HasPrefix(name, query):
		return 1
	case strings.Contains(name, query):
		return 2
	default:
		return 3
	}
}

var (
	imageExtensions = extSet("jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "ico", "heic", "heif", "tif", "tiff", "avif")
	docExtensions   = extSet("txt", "md", "markdown", "rtf", "doc", "docx", "odt", "tex", "log")
	sheetExtensions = extSet("xls", "xlsx", "csv", "tsv", "ods")
	presExtensions  = extSet("ppt", "pptx", "odp", "key")
	audioExtensions = extSet("mp3", "wav", "flac", "m4a", "aac", "ogg", "opus", "wma")
	videoExtensions = extSet("mp4", "webm", "mov", "mkv", "avi", "wmv", "m4v", "flv")
	zipExtensions   = extSet("zip", "rar", "7z", "gz", "tar", "bz2", "xz", "tgz")
)

func extSet(exts ...string) map[string]bool {
	set := make(map[string]bool, len(exts))
	for _, ext := range exts {
		set[ext] = true
	}
	return set
}

// MatchesType reports whether an indexed item belongs to one of the drive
// type filters used by advanced search. Mounts have no MIME database entry, so
// the extension decides.
func MatchesType(item IndexEntry, fileType string) bool {
	switch fileType {
	case "":
		return true
	case "Folders":
		return item.IsDir
	}
	if item.IsDir {
		return false
	}
	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(item.Name)), ".")
	switch fileType {
	case "Photos", "Images":
		return imageExtensions[ext]
	case "PDFs":
		return ext == "pdf"
	case "Documents":
		return docExtensions[ext]
	case "Spreadsheets":
		return sheetExtensions[ext]
	case "Presentations":
		return presExtensions[ext]
	case "Audio":
		return audioExtensions[ext]
	case "Videos":
		return videoExtensions[ext]
	case "Archives":
		return zipExtensions[ext]
	default:
		return true
	}
}
