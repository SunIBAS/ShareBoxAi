// Package publicshare manages host directories that are published to a wide
// audience, including users who are not signed in. The list lives in a small
// JSON file next to the binary so it can be edited from the admin UI; changes
// to visibility and write access apply immediately (the port applies after a
// restart).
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

	// LevelNone closes the action for everyone except administrators. It is how
	// "不允许任何人" is written into the config file, instead of an empty list
	// that only looks closed.
	LevelNone = "none"
	// LevelVisible opens the action to every account (or visitor) who may see
	// the mount. It is the base rule: seeing is the prerequisite of every other
	// right, so an upload or delete grant never reaches beyond the audience.
	LevelVisible = "visible"
	// LevelAnyone is the historical spelling of LevelVisible. New files store
	// "visible"; an old "anyone" is read as "visible" and rewritten on save.
	LevelAnyone = "anyone"
	// LevelUsers opens the action to every signed-in viewer.
	LevelUsers = "users"
	// LevelGranted opens the action only to the accounts and groups named in the
	// allowlists, which is how "a named group may deletes" is expressed.
	LevelGranted = "granted"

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
	// WriteGroups limits writes (upload, mkdir, delete) to administrators and
	// members of these groups. When it is empty, every viewer may write to an
	// rw mount, which is the historical behaviour.
	WriteGroups []string `json:"write_groups,omitempty"`
	// WriteUsers limits writes to administrators and these accounts, in
	// addition to WriteGroups. When both lists are empty every viewer may
	// write an rw mount.
	WriteUsers []string `json:"write_users,omitempty"`
	// CreateGroups limits uploads and folder creation (not deletes) to
	// administrators and members of these groups.
	CreateGroups []string `json:"create_groups,omitempty"`
	// CreateUsers limits uploads and folder creation to administrators and
	// these accounts, in addition to CreateGroups.
	CreateUsers []string `json:"create_users,omitempty"`
	// CreateLevel decides who may upload and create folders: none, visible
	// (everyone who can see the mount), users (every signed-in viewer) or granted
	// (only the create allowlists). An empty value is derived from the
	// allowlists, so old config files keep their behaviour.
	CreateLevel string `json:"create_level,omitempty"`
	// WriteLevel decides who may deletes: none, visible, users or granted (only
	// the write allowlists).
	WriteLevel string `json:"write_level,omitempty"`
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
// Write grantees may always see it: being allowed to manage a directory implies
// being allowed to look at it, even when visibility is restricted.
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
		// Being allowed to change a directory implies being allowed to look at
		// it, whichever of the two grants (upload or delete) named the account.
		return m.GrantsWrite(userID, "") || m.GrantsCreate(userID, "")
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

// ReadOnly reports whether the mount forbids writes for everyone.
func (m Mount) ReadOnly() bool {
	return !strings.EqualFold(strings.TrimSpace(m.Mode), ModeReadWrite)
}

// WriteRestricted reports whether writes are limited to administrators plus the
// groups listed in WriteGroups and the accounts listed in WriteUsers.
func (m Mount) WriteRestricted() bool {
	return !m.ReadOnly() && (len(m.WriteGroups) > 0 || len(m.WriteUsers) > 0)
}

// GrantsWrite reports whether the account is named explicitly in WriteUsers or
// is a member of one of the WriteGroups.
func (m Mount) GrantsWrite(userID, groupID string) bool {
	if m.ReadOnly() {
		return false
	}
	userID = strings.TrimSpace(userID)
	if userID != "" {
		for _, id := range m.WriteUsers {
			if id == userID {
				return true
			}
		}
	}
	groupID = strings.TrimSpace(groupID)
	if groupID == "" {
		return false
	}
	for _, id := range m.WriteGroups {
		if id == groupID {
			return true
		}
	}
	return false
}

// normalizeLevel reads a stored level and returns its canonical spelling. An
// unknown or empty value returns "", which lets the caller derive it from the
// allowlists. "anyone" is the old spelling of "visible".
func normalizeLevel(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case LevelNone:
		return LevelNone
	case LevelVisible, LevelAnyone:
		return LevelVisible
	case LevelUsers:
		return LevelUsers
	case LevelGranted:
		return LevelGranted
	}
	return ""
}

// NormalizeLevel is the exported spelling of normalizeLevel, for callers outside
// this package that accept a level from a JSON config or a request body.
func NormalizeLevel(v string) string {
	return normalizeLevel(v)
}

// WriteAccessLevel returns the effective deletes level. When the config does
// not name one, it is derived from the allowlists so old files keep behaving
// the same: a named list means "granted", no list means "visible".
func (m Mount) WriteAccessLevel() string {
	if l := normalizeLevel(m.WriteLevel); l != "" {
		return l
	}
	if len(m.WriteGroups) > 0 || len(m.WriteUsers) > 0 {
		return LevelGranted
	}
	return LevelVisible
}

// CreateAccessLevel returns the effective uploads level, derived the same way.
func (m Mount) CreateAccessLevel() string {
	if l := normalizeLevel(m.CreateLevel); l != "" {
		return l
	}
	if len(m.CreateGroups) > 0 || len(m.CreateUsers) > 0 {
		return LevelGranted
	}
	// Uploads follow deletes when only write allowlists are set, which keeps the
	// older two-list configuration working.
	if len(m.WriteGroups) > 0 || len(m.WriteUsers) > 0 {
		return LevelGranted
	}
	return LevelVisible
}

// CanWrite reports whether an account may deletes inside the mount. "visible"
// means everyone who can see the directory (anonymous visitors only on a public
// mount), "users" every signed-in viewer, "granted" a name in the write
// allowlists, "none" nobody but administrators.
func (m Mount) CanWrite(isAdmin, isAnonymous bool, userID, groupID string) bool {
	if m.ReadOnly() {
		return false
	}
	if isAdmin {
		return true
	}
	// Seeing is the base right: no upload or delete grant reaches an account
	// that may not see the directory at all.
	if !m.VisibleTo(userID) {
		return false
	}
	switch m.WriteAccessLevel() {
	case LevelNone:
		return false
	case LevelVisible:
		return true
	case LevelUsers:
		return !isAnonymous
	default:
		if isAnonymous {
			return false
		}
		return m.GrantsWrite(userID, groupID)
	}
}

// GrantsCreate reports whether the account may add files or folders: it holds a
// full write grant, is named in CreateUsers, or belongs to one of CreateGroups.
func (m Mount) GrantsCreate(userID, groupID string) bool {
	if m.ReadOnly() {
		return false
	}
	if m.GrantsWrite(userID, groupID) {
		return true
	}
	userID = strings.TrimSpace(userID)
	if userID != "" {
		for _, id := range m.CreateUsers {
			if id == userID {
				return true
			}
		}
	}
	groupID = strings.TrimSpace(groupID)
	if groupID == "" {
		return false
	}
	for _, id := range m.CreateGroups {
		if id == groupID {
			return true
		}
	}
	return false
}

// CanCreate reports whether an account may upload or create folders in the
// mount. Uplods are layered on top of visibility and of the delete right: who
// may delete may always upload, so the two gates never contradict each other.
// Users means every signed-in viewer, anyone includes anonymous visitors,
// granted needs a name in the create (or write) allowlists, none closes uploads
// for everyone but administrators.
func (m Mount) CanCreate(isAdmin, isAnonymous bool, userID, groupID string) bool {
	if m.ReadOnly() {
		return false
	}
	if isAdmin {
		return true
	}
	// Deleting implies uploading: an account that may remove files inside the
	// directory without being able to add one would be an unusable grant.
	if m.CanWrite(false, isAnonymous, userID, groupID) {
		return true
	}
	if !m.VisibleTo(userID) {
		return false
	}
	switch m.CreateAccessLevel() {
	case LevelNone:
		return false
	case LevelVisible:
		return true
	case LevelUsers:
		return !isAnonymous
	default:
		if isAnonymous {
			return false
		}
		return m.GrantsCreate(userID, groupID)
	}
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

// levelRank orders the four levels from narrowest to broadest. It is used to keep
// the upload right at least as wide as the delete right.
func levelRank(level string) int {
	switch level {
	case LevelNone:
		return 0
	case LevelGranted:
		return 1
	case LevelUsers:
		return 2
	case LevelVisible:
		return 3
	}
	return 0
}

// broadestLevel returns whichever of the two levels admits more accounts.
func broadestLevel(a, b string) string {
	if levelRank(b) > levelRank(a) {
		return b
	}
	return a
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

		if m.ReadOnly() {
			// A read-only mount never carries a write allowlist or a level.
			m.WriteGroups = nil
			m.WriteUsers = nil
			m.CreateGroups = nil
			m.CreateUsers = nil
			m.CreateLevel = ""
			m.WriteLevel = ""
		} else {
			seenGroups := map[string]bool{}
			groups := make([]string, 0, len(m.WriteGroups))
			for _, id := range m.WriteGroups {
				id = strings.TrimSpace(id)
				if id == "" || seenGroups[id] {
					continue
				}
				seenGroups[id] = true
				groups = append(groups, id)
			}
			if len(groups) > 100 {
				return nil, fmt.Errorf("共享目录 %q 指定的可写入用户组过多", m.Name)
			}
			m.WriteGroups = groups

			seenUsers := map[string]bool{}
			users := make([]string, 0, len(m.WriteUsers))
			for _, id := range m.WriteUsers {
				id = strings.TrimSpace(id)
				if id == "" || seenUsers[id] {
					continue
				}
				seenUsers[id] = true
				users = append(users, id)
			}
			if len(users) > 500 {
				return nil, fmt.Errorf("共享目录 %q 指定的可写入用户过多", m.Name)
			}
			m.WriteUsers = users

			seenCreateGroups := map[string]bool{}
			createGroups := make([]string, 0, len(m.CreateGroups))
			for _, id := range m.CreateGroups {
				id = strings.TrimSpace(id)
				if id == "" || seenCreateGroups[id] {
					continue
				}
				seenCreateGroups[id] = true
				createGroups = append(createGroups, id)
			}
			if len(createGroups) > 100 {
				return nil, fmt.Errorf("共享目录 %q 指定的可上传用户组过多", m.Name)
			}
			m.CreateGroups = createGroups

			seenCreateUsers := map[string]bool{}
			createUsers := make([]string, 0, len(m.CreateUsers))
			for _, id := range m.CreateUsers {
				id = strings.TrimSpace(id)
				if id == "" || seenCreateUsers[id] {
					continue
				}
				seenCreateUsers[id] = true
				createUsers = append(createUsers, id)
			}
			if len(createUsers) > 500 {
				return nil, fmt.Errorf("共享目录 %q 指定的可上传用户过多", m.Name)
			}
			m.CreateUsers = createUsers
		}

		m.Visibility = m.normalizedVisibility()
		if !m.ReadOnly() {
			// Pin the effective levels so the saved file states them plainly, and
			// so the three rights stay a ladder: an upload grant is never
			// narrower than the delete grant, because deleting implies uploading.
			m.CreateLevel = broadestLevel(m.CreateAccessLevel(), m.WriteAccessLevel())
			m.WriteLevel = m.WriteAccessLevel()
		}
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
			// A write or create grantee must be able to see the directory, so
			// fold those accounts into the visible account list automatically.
			for _, id := range m.WriteUsers {
				if !seenUsers[id] {
					seenUsers[id] = true
					users = append(users, id)
				}
			}
			for _, id := range m.CreateUsers {
				if !seenUsers[id] {
					seenUsers[id] = true
					users = append(users, id)
				}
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
