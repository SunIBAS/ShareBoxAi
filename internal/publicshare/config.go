// Package publicshare manages host directories that are published to every
// visitor, including users who are not signed in. The list lives in a small
// JSON file next to the binary so it can be edited from the admin UI and then
// applied by restarting FreeDrive.
package publicshare

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/google/uuid"
)

const (
	// ModeReadOnly allows browsing and downloads for everyone who can see the mount.
	ModeReadOnly = "ro"
	// ModeReadWrite additionally allows uploads, folders and deletes.
	ModeReadWrite = "rw"

	// VisibilityPublic is open to every visitor, including anonymous ones.
	VisibilityPublic = "public"
	// VisibilityUsers is open to every signed-in account.
	VisibilityUsers = "users"
	// VisibilityRestricted is open only to the accounts listed in UserIDs.
	VisibilityRestricted = "restricted"

	defaultConfigName = "freedrive.json"
)

// Mount is one host directory exposed through the public share page.
type Mount struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Path    string `json:"path"`
	Mode    string `json:"mode"`
	Enabled bool   `json:"enabled"`
	// Visibility decides who may see the directory: public, users, restricted.
	Visibility string `json:"visibility,omitempty"`
	// UserIDs lists the accounts allowed when Visibility is restricted.
	UserIDs []string `json:"user_ids,omitempty"`
}

// UnmarshalJSON keeps hand-written config files friendly: a mount without
// "enabled" stays visible and a missing mode means read-only.
func (m *Mount) UnmarshalJSON(data []byte) error {
	type plain Mount
	def := plain{Enabled: true, Mode: ModeReadOnly, Visibility: VisibilityPublic}
	if err := json.Unmarshal(data, &def); err != nil {
		return err
	}
	*m = Mount(def)
	return nil
}

// IsPublic reports whether the mount is open to unauthenticated visitors.
func (m Mount) IsPublic() bool {
	return m.normalizedVisibility() == VisibilityPublic
}

// VisibleTo reports whether an account (empty for a visitor) may see the mount.
func (m Mount) VisibleTo(userID string) bool {
	switch m.normalizedVisibility() {
	case VisibilityPublic:
		return true
	case VisibilityUsers:
		return userID != ""
	case VisibilityRestricted:
		if userID == "" {
			return false
		}
		for _, id := range m.UserIDs {
			if id == userID {
				return true
			}
		}
		return false
	default:
		return false
	}
}

// EffectiveVisibility returns the normalized visibility value.
func (m Mount) EffectiveVisibility() string {
	return m.normalizedVisibility()
}

func (m Mount) normalizedVisibility() string {
	v := strings.ToLower(strings.TrimSpace(m.Visibility))
	switch v {
	case VisibilityUsers, VisibilityRestricted:
		return v
	default:
		return VisibilityPublic
	}
}

// ReadOnly reports whether the mount forbids anonymous writes.
func (m Mount) ReadOnly() bool {
	return !strings.EqualFold(strings.TrimSpace(m.Mode), ModeReadWrite)
}

// Config is the runtime configuration stored in the JSON config file.
type Config struct {
	Port     int     `json:"port"`
	Language string  `json:"language,omitempty"`
	Mounts   []Mount `json:"mounts"`
}

var (
	mu       sync.RWMutex
	current  = Config{Port: 8080, Language: "zh-CN", Mounts: []Mount{}}
	confPath string
)

// ConfigPath returns the absolute path of the runtime config file.
func ConfigPath() string {
	mu.RLock()
	defer mu.RUnlock()
	return confPath
}

// Init loads the runtime config file, creating defaults when it is missing.
// The config file wins over environment values, so an admin can change the
// port from the web UI and restart.
func Init(defaultPort int, defaultLanguage string) error {
	path, err := resolveConfigPath()
	if err != nil {
		return err
	}
	if defaultPort <= 0 {
		defaultPort = 8080
	}
	if strings.TrimSpace(defaultLanguage) == "" {
		defaultLanguage = "zh-CN"
	}

	cfg := Config{Port: defaultPort, Language: defaultLanguage, Mounts: []Mount{}}
	data, readErr := os.ReadFile(path)
	if readErr != nil && !os.IsNotExist(readErr) {
		return fmt.Errorf("read config %s: %w", path, readErr)
	}
	if readErr == nil {
		var file Config
		if err := json.Unmarshal(data, &file); err != nil {
			return fmt.Errorf("parse config %s: %w", path, err)
		}
		if file.Port > 0 {
			cfg.Port = file.Port
		}
		if strings.TrimSpace(file.Language) != "" {
			cfg.Language = normalizeLanguage(file.Language)
		}
		mounts, err := normalizeMounts(file.Mounts, false)
		if err != nil {
			return err
		}
		cfg.Mounts = mounts
	}

	mu.Lock()
	confPath = path
	current = cfg
	mu.Unlock()

	if os.IsNotExist(readErr) {
		// Persist defaults so the file exists and can be edited from the UI.
		if err := Save(cfg); err != nil {
			return err
		}
	}
	return nil
}

// Get returns a copy of the active runtime config.
func Get() Config {
	mu.RLock()
	defer mu.RUnlock()
	out := current
	out.Mounts = append([]Mount(nil), current.Mounts...)
	return out
}

// PublicMounts returns enabled mounts that anonymous visitors may see.
func PublicMounts() []Mount {
	cfg := Get()
	out := make([]Mount, 0, len(cfg.Mounts))
	for _, m := range cfg.Mounts {
		if m.Enabled && m.IsPublic() {
			out = append(out, m)
		}
	}
	return out
}

// MountsVisibleTo returns enabled mounts an account may see. An empty userID
// means an anonymous visitor. Admins see every enabled mount.
func MountsVisibleTo(userID string, isAdmin bool) []Mount {
	cfg := Get()
	out := make([]Mount, 0, len(cfg.Mounts))
	for _, m := range cfg.Mounts {
		if !m.Enabled {
			continue
		}
		if isAdmin || m.VisibleTo(userID) {
			out = append(out, m)
		}
	}
	return out
}

// Mounts returns all enabled mounts in configured order.
func Mounts() []Mount {
	cfg := Get()
	out := make([]Mount, 0, len(cfg.Mounts))
	for _, m := range cfg.Mounts {
		if m.Enabled {
			out = append(out, m)
		}
	}
	return out
}

// MountByID looks up an enabled mount.
func MountByID(id string) (Mount, bool) {
	id = strings.TrimSpace(id)
	if id == "" {
		return Mount{}, false
	}
	for _, m := range Mounts() {
		if m.ID == id {
			return m, true
		}
	}
	return Mount{}, false
}

// Save validates and writes the configuration, then makes it active.
// Mount paths must exist and be directories.
func Save(cfg Config) error {
	if cfg.Port <= 0 || cfg.Port > 65535 {
		return fmt.Errorf("端口必须是 1-65535 之间的数字")
	}
	if strings.TrimSpace(cfg.Language) == "" {
		language := Get().Language
		if language == "" {
			language = "zh-CN"
		}
		cfg.Language = language
	} else {
		cfg.Language = normalizeLanguage(cfg.Language)
	}

	mounts, err := normalizeMounts(cfg.Mounts, true)
	if err != nil {
		return err
	}
	cfg.Mounts = mounts

	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')

	path := ConfigPath()
	if path == "" {
		return fmt.Errorf("配置文件路径未初始化")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("创建配置目录失败: %w", err)
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return fmt.Errorf("写入配置失败: %w", err)
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("保存配置失败: %w", err)
	}

	mu.Lock()
	current = cfg
	mu.Unlock()
	return nil
}

func normalizeMounts(in []Mount, strict bool) ([]Mount, error) {
	out := make([]Mount, 0, len(in))
	seen := map[string]bool{}
	for i, m := range in {
		m.Name = strings.TrimSpace(m.Name)
		if m.Name == "" {
			m.Name = fmt.Sprintf("共享目录 %d", i+1)
		}
		if len([]rune(m.Name)) > 80 {
			return nil, fmt.Errorf("共享目录名称过长: %s", m.Name)
		}
		p := strings.TrimSpace(m.Path)
		if p == "" {
			return nil, fmt.Errorf("共享目录 %q 未设置路径", m.Name)
		}
		abs, err := filepath.Abs(expandHome(p))
		if err != nil {
			return nil, fmt.Errorf("共享目录 %q 路径无效: %w", m.Name, err)
		}
		m.Path = abs
		if strict {
			info, err := os.Stat(abs)
			if err != nil {
				return nil, fmt.Errorf("共享目录 %q 无法访问 %s: %w", m.Name, abs, err)
			}
			if !info.IsDir() {
				return nil, fmt.Errorf("共享目录 %q 的路径不是文件夹: %s", m.Name, abs)
			}
		}
		if m.ReadOnly() {
			m.Mode = ModeReadOnly
		} else {
			m.Mode = ModeReadWrite
		}

		m.Visibility = m.normalizedVisibility()
		if m.Visibility == VisibilityRestricted {
			seenUsers := map[string]bool{}
			users := make([]string, 0, len(m.UserIDs))
			for _, id := range m.UserIDs {
				id = strings.TrimSpace(id)
				if id == "" || seenUsers[id] {
					continue
				}
				seenUsers[id] = true
				users = append(users, id)
			}
			if len(users) == 0 {
				return nil, fmt.Errorf("共享目录 %q 设为“指定用户”时，至少需要选择一个用户", m.Name)
			}
			if len(users) > 500 {
				return nil, fmt.Errorf("共享目录 %q 指定的用户过多", m.Name)
			}
			m.UserIDs = users
		} else {
			m.UserIDs = nil
		}
		m.ID = strings.TrimSpace(m.ID)
		if m.ID == "" || seen[m.ID] {
			m.ID = uuid.New().String()
		}
		seen[m.ID] = true
		out = append(out, m)
	}
	return out, nil
}

// PathKey normalizes a host path for comparisons (case-insensitive on all
// platforms, which is also what Windows mounts need).
func PathKey(p string) string {
	abs, err := filepath.Abs(expandHome(strings.TrimSpace(p)))
	if err != nil {
		abs = p
	}
	return strings.ToLower(filepath.Clean(abs))
}

func resolveConfigPath() (string, error) {
	if p := strings.TrimSpace(os.Getenv("FREEDRIVE_CONFIG")); p != "" {
		return filepath.Abs(expandHome(p))
	}
	return filepath.Abs(defaultConfigName)
}

func expandHome(p string) string {
	if p == "~" || strings.HasPrefix(p, "~/") || strings.HasPrefix(p, `~\`) {
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			return filepath.Join(home, p[1:])
		}
	}
	return p
}

func normalizeLanguage(v string) string {
	lang := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(v), "_", "-"))
	if strings.HasPrefix(lang, "zh") {
		return "zh-CN"
	}
	if lang == "en" || lang == "" {
		return "en"
	}
	return v
}
