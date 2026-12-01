package publicshare

import (
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Errors returned to HTTP handlers.
var (
	ErrForbidden = errors.New("路径不在共享目录内")
	ErrNotFound  = errors.New("文件或文件夹不存在")
	ErrExists    = errors.New("同名文件已存在")
	ErrNotFile   = errors.New("目标不是文件")
	ErrNotDir    = errors.New("目标不是文件夹")
	ErrBadName   = errors.New("名称无效")
)

// Entry is one item inside a shared directory.
type Entry struct {
	Name     string    `json:"name"`
	IsDir    bool      `json:"is_dir"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

// Root returns the absolute root directory of the mount.
func (m Mount) Root() string {
	abs, err := filepath.Abs(m.Path)
	if err != nil {
		return m.Path
	}
	return abs
}

// resolve turns a client supplied relative path into a host path that is
// guaranteed to stay inside the mount root. Both traversal ("..") and symlink
// escapes are rejected.
func (m Mount) resolve(rel string) (string, error) {
	root := m.Root()
	clean := path.Clean("/" + strings.ReplaceAll(rel, "\\", "/"))
	clean = strings.TrimPrefix(clean, "/")
	target := filepath.Join(root, filepath.FromSlash(clean))

	if !within(root, target) {
		return "", ErrForbidden
	}
	if realRoot, err := filepath.EvalSymlinks(root); err == nil {
		if realTarget, err := filepath.EvalSymlinks(target); err == nil && !within(realRoot, realTarget) {
			return "", ErrForbidden
		}
	}
	return target, nil
}

func within(root, target string) bool {
	rel, err := filepath.Rel(root, target)
	if err != nil {
		return false
	}
	if rel == "." {
		return true
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return false
	}
	return true
}

// List returns the contents of a directory inside the mount.
func (m Mount) List(rel string) (string, []Entry, error) {
	dir, err := m.resolve(rel)
	if err != nil {
		return "", nil, err
	}
	items, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return "", nil, ErrNotFound
		}
		if os.IsPermission(err) {
			return "", nil, ErrForbidden
		}
		return "", nil, err
	}

	out := make([]Entry, 0, len(items))
	for _, item := range items {
		info, err := item.Info()
		if err != nil {
			continue
		}
		entry := Entry{Name: item.Name(), IsDir: item.IsDir(), Modified: info.ModTime()}
		if !entry.IsDir {
			entry.Size = info.Size()
		}
		out = append(out, entry)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].IsDir != out[j].IsDir {
			return out[i].IsDir
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})

	cleanRel := path.Clean("/" + strings.ReplaceAll(rel, "\\", "/"))
	return strings.TrimPrefix(cleanRel, "/"), out, nil
}

// OpenFile opens a regular file inside the mount for streaming.
func (m Mount) OpenFile(rel string) (*os.File, os.FileInfo, error) {
	target, err := m.resolve(rel)
	if err != nil {
		return nil, nil, err
	}
	info, err := os.Stat(target)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil, ErrNotFound
		}
		if os.IsPermission(err) {
			return nil, nil, ErrForbidden
		}
		return nil, nil, err
	}
	if info.IsDir() {
		return nil, nil, ErrNotFile
	}
	f, err := os.Open(target)
	if err != nil {
		if os.IsPermission(err) {
			return nil, nil, ErrForbidden
		}
		return nil, nil, err
	}
	return f, info, nil
}

// Mkdir creates a folder inside rel.
func (m Mount) Mkdir(rel, name string) error {
	if !ValidName(name) {
		return ErrBadName
	}
	parent, err := m.resolve(rel)
	if err != nil {
		return err
	}
	info, err := os.Stat(parent)
	if err != nil {
		if os.IsNotExist(err) {
			return ErrNotFound
		}
		return err
	}
	if !info.IsDir() {
		return ErrNotDir
	}
	return os.Mkdir(filepath.Join(parent, name), 0o755)
}

// SaveFile writes an uploaded stream into rel/name.
func (m Mount) SaveFile(rel, name string, r io.Reader, overwrite bool) (int64, error) {
	if !ValidName(name) {
		return 0, ErrBadName
	}
	parent, err := m.resolve(rel)
	if err != nil {
		return 0, err
	}
	info, err := os.Stat(parent)
	if err != nil {
		if os.IsNotExist(err) {
			return 0, ErrNotFound
		}
		return 0, err
	}
	if !info.IsDir() {
		return 0, ErrNotDir
	}

	final := filepath.Join(parent, name)
	if !overwrite {
		if _, err := os.Stat(final); err == nil {
			return 0, ErrExists
		}
	}

	tmp, err := os.CreateTemp(parent, ".freedrive-upload-*")
	if err != nil {
		return 0, err
	}
	tmpName := tmp.Name()
	written, copyErr := io.Copy(tmp, r)
	closeErr := tmp.Close()
	if copyErr != nil {
		os.Remove(tmpName)
		return 0, copyErr
	}
	if closeErr != nil {
		os.Remove(tmpName)
		return 0, closeErr
	}
	if err := os.Rename(tmpName, final); err != nil {
		// Windows refuses to replace an existing file with Rename.
		if removeErr := os.Remove(final); removeErr == nil {
			err = os.Rename(tmpName, final)
		}
		if err != nil {
			os.Remove(tmpName)
			return 0, err
		}
	}
	return written, nil
}

// Remove deletes a file or folder (recursively) inside the mount.
func (m Mount) Remove(rel string) error {
	target, err := m.resolve(rel)
	if err != nil {
		return err
	}
	if target == m.Root() {
		return ErrForbidden
	}
	if _, err := os.Stat(target); err != nil {
		if os.IsNotExist(err) {
			return ErrNotFound
		}
		return err
	}
	return os.RemoveAll(target)
}

// ValidName accepts a single portable path component.
func ValidName(name string) bool {
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == ".." {
		return false
	}
	if len([]rune(name)) > 200 {
		return false
	}
	if strings.ContainsAny(name, "<>:\"/\\|?*") {
		return false
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f {
			return false
		}
	}
	return true
}
