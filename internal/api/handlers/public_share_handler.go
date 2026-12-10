package handlers

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/abdullaabdullazade/freedrive/internal/api/middleware"
	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/abdullaabdullazade/freedrive/internal/publicshare"
	"github.com/go-chi/chi/v5"
)

// MountScope selects who the handler serves.
type MountScope int

const (
	// ScopeVisitor serves anonymous visitors: only public mounts.
	ScopeVisitor MountScope = iota
	// ScopeAccount serves signed-in accounts: public, shared and restricted mounts.
	ScopeAccount
)

// downloadTicket lets a browser download a private shared file with a plain
// link (no Authorization header), while keeping streams and Range requests.
type downloadTicket struct {
	mountID   string
	path      string
	userID    string
	expiresAt time.Time
}

type ticketStore struct {
	mu sync.Mutex
	m  map[string]downloadTicket
}

var mountTickets = &ticketStore{m: map[string]downloadTicket{}}

const ticketTTL = 60 * time.Second

func (s *ticketStore) create(mountID, path, userID string) (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	token := hex.EncodeToString(buf)
	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	for key, t := range s.m {
		if now.After(t.expiresAt) {
			delete(s.m, key)
		}
	}
	s.m[token] = downloadTicket{mountID: mountID, path: path, userID: userID, expiresAt: now.Add(ticketTTL)}
	return token, nil
}

// take returns and invalidates a ticket.
func (s *ticketStore) take(token string) (downloadTicket, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	t, ok := s.m[token]
	if !ok {
		return downloadTicket{}, false
	}
	delete(s.m, token)
	if time.Now().After(t.expiresAt) {
		return downloadTicket{}, false
	}
	return t, true
}

func (s *ticketStore) consume(token, mountID, path string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	t, ok := s.m[token]
	if !ok {
		return false
	}
	delete(s.m, token)
	if time.Now().After(t.expiresAt) {
		return false
	}
	return t.mountID == mountID && t.path == path
}

// PublicShareHandler serves mounted host directories. With ScopeVisitor it
// only exposes public mounts to anonymous visitors; with ScopeAccount it
// follows each account's visibility rules.
type PublicShareHandler struct {
	maxUpload int64
	scope     MountScope
}

// NewPublicShareHandler creates a handler for the given audience.
func NewPublicShareHandler(maxUpload int64, scope MountScope) *PublicShareHandler {
	if maxUpload <= 0 {
		maxUpload = int64(5) << 30
	}
	return &PublicShareHandler{maxUpload: maxUpload, scope: scope}
}

func (h *PublicShareHandler) visibleMounts(r *http.Request) []publicshare.Mount {
	if h.scope == ScopeVisitor {
		return publicshare.PublicMounts()
	}
	userID := middleware.GetUserID(r.Context())
	isAdmin := middleware.GetUserRole(r.Context()) == domain.RoleAdmin
	return publicshare.MountsVisibleTo(userID, isAdmin)
}

func (h *PublicShareHandler) mountFor(r *http.Request) (publicshare.Mount, bool) {
	id := chi.URLParam(r, "id")
	for _, m := range h.visibleMounts(r) {
		if m.ID == id {
			return m, true
		}
	}
	return publicshare.Mount{}, false
}

func publicShareError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, publicshare.ErrNotFound):
		writeError(w, "文件或文件夹不存在", http.StatusNotFound)
	case errors.Is(err, publicshare.ErrForbidden):
		writeError(w, "无权访问该路径", http.StatusForbidden)
	case errors.Is(err, publicshare.ErrExists):
		writeError(w, "同名文件已存在", http.StatusConflict)
	case errors.Is(err, publicshare.ErrBadName):
		writeError(w, "名称无效", http.StatusBadRequest)
	case errors.Is(err, publicshare.ErrNotFile), errors.Is(err, publicshare.ErrNotDir):
		writeError(w, "目标类型不匹配", http.StatusBadRequest)
	default:
		writeError(w, "操作失败: "+err.Error(), http.StatusInternalServerError)
	}
}

type mountView struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Mode     string `json:"mode"`
	ReadOnly bool   `json:"read_only"`
	// CanWrite is computed per request: administrators always may write an rw
	// mount, a restricted mount only for its write users and write groups.
	CanWrite bool `json:"can_write"`
	// CanCreate allows uploads and folder creation, which a CreateGroups or
	// CreateUsers entry grants without a full write (deletes stay forbidden).
	CanCreate       bool   `json:"can_create"`
	CreateLevel     string `json:"create_level"`
	WriteLevel      string `json:"write_level"`
	WriteRestricted bool   `json:"write_restricted"`
	Visibility      string `json:"visibility"`
	Public          bool   `json:"public"`
}

// canWrite reports whether the current request's account may deletes the mount.
// The per-directory setting is authoritative: "who may delete" is chosen in the
// mount editor, so a general mount.write capability in the account's group no
// longer overrides a narrower (or none) choice, and a named account may delete
// even when its group lacks the capability. Administrators always pass.
func (h *PublicShareHandler) canWrite(r *http.Request, m publicshare.Mount) bool {
	if m.ReadOnly() {
		return false
	}
	isAdmin := middleware.GetUserRole(r.Context()) == domain.RoleAdmin
	userID := middleware.GetUserID(r.Context())
	groupID := middleware.GetGroupID(r.Context())
	return m.CanWrite(isAdmin, userID == "", userID, groupID)
}

// canCreate reports whether the current request's account may upload or create
// folders. Uploads sit on top of the delete right, so a delete grantee always
// may upload, and the same per-directory level decides the rest.
func (h *PublicShareHandler) canCreate(r *http.Request, m publicshare.Mount) bool {
	if m.ReadOnly() {
		return false
	}
	isAdmin := middleware.GetUserRole(r.Context()) == domain.RoleAdmin
	userID := middleware.GetUserID(r.Context())
	groupID := middleware.GetGroupID(r.Context())
	return m.CanCreate(isAdmin, userID == "", userID, groupID)
}

func (h *PublicShareHandler) viewOf(r *http.Request, m publicshare.Mount) mountView {
	return mountView{
		ID:              m.ID,
		Name:            m.Name,
		Mode:            m.Mode,
		ReadOnly:        m.ReadOnly(),
		CanWrite:        h.canWrite(r, m),
		CanCreate:       h.canCreate(r, m),
		CreateLevel:     m.CreateAccessLevel(),
		WriteLevel:      m.WriteAccessLevel(),
		WriteRestricted: m.WriteRestricted(),
		Visibility:      m.EffectiveVisibility(),
		Public:          m.IsPublic(),
	}
}

// Mounts handles GET /api/v1/public/mounts and GET /api/v1/mounts.
func (h *PublicShareHandler) Mounts(w http.ResponseWriter, r *http.Request) {
	mounts := h.visibleMounts(r)
	items := make([]mountView, 0, len(mounts))
	for _, m := range mounts {
		items = append(items, h.viewOf(r, m))
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, map[string]interface{}{"mounts": items})
}

type mountSearchView struct {
	MountID   string `json:"mount_id"`
	MountName string `json:"mount_name"`
	Path      string `json:"path"`
	Name      string `json:"name"`
	IsDir     bool   `json:"is_dir"`
	Size      int64  `json:"size"`
	Modified  string `json:"modified"`
	MimeType  string `json:"mime_type"`
}

// SearchMounts handles GET /api/v1/search/mounts and
// GET /api/v1/public/search/mounts. Shared directories live on disk instead of
// the drive database, so the regular search cannot see them; this endpoint
// serves them from the scheduled mount index, filtered by the same visibility
// rules as browsing.
func (h *PublicShareHandler) SearchMounts(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	fileType := strings.TrimSpace(r.URL.Query().Get("type"))
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 {
		limit = publicshare.DefaultSearchLimit
	}

	userID := middleware.GetUserID(r.Context())
	isAdmin := middleware.GetUserRole(r.Context()) == domain.RoleAdmin
	if h.scope == ScopeVisitor {
		userID = ""
		isAdmin = false
	}

	entries := publicshare.Search(userID, isAdmin, query, fileType, limit)
	results := make([]mountSearchView, 0, len(entries))
	for _, entry := range entries {
		mimeType := ""
		if entry.IsDir {
			mimeType = "folder"
		} else {
			mimeType = mime.TypeByExtension(strings.ToLower(filepath.Ext(entry.Name)))
		}
		results = append(results, mountSearchView{
			MountID:   entry.MountID,
			MountName: entry.MountName,
			Path:      entry.Path,
			Name:      entry.Name,
			IsDir:     entry.IsDir,
			Size:      entry.Size,
			Modified:  entry.Modified.UTC().Format(time.RFC3339),
			MimeType:  mimeType,
		})
	}

	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"results": results,
		"total":   len(results),
		"query":   query,
	})
}

// List handles GET .../mounts/{id}/list?path=.
func (h *PublicShareHandler) List(w http.ResponseWriter, r *http.Request) {
	mount, ok := h.mountFor(r)
	if !ok {
		writeError(w, "共享目录不存在", http.StatusNotFound)
		return
	}
	rel, entries, err := mount.List(r.URL.Query().Get("path"))
	if err != nil {
		publicShareError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"mount":   h.viewOf(r, mount),
		"path":    rel,
		"entries": entries,
	})
}

// Ticket handles POST .../mounts/{id}/ticket for private downloads.
func (h *PublicShareHandler) Ticket(w http.ResponseWriter, r *http.Request) {
	mount, ok := h.mountFor(r)
	if !ok {
		writeError(w, "共享目录不存在", http.StatusNotFound)
		return
	}
	var req struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "请求格式无效", http.StatusBadRequest)
		return
	}
	rel := strings.TrimSpace(req.Path)
	if rel == "" {
		writeError(w, "缺少文件路径", http.StatusBadRequest)
		return
	}
	file, info, err := mount.OpenFile(rel)
	if err != nil {
		publicShareError(w, err)
		return
	}
	file.Close()
	_ = info

	token, err := mountTickets.create(mount.ID, rel, middleware.GetUserID(r.Context()))
	if err != nil {
		writeError(w, "无法生成下载凭证", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]interface{}{"ticket": token, "expires_in": int(ticketTTL.Seconds())})
}

// TicketDownload handles GET /api/v1/shared/download?ticket=… . It is
// registered outside the auth middleware so a plain browser link can stream a
// private shared file: the ticket itself carries the mount, path and account.
func (h *PublicShareHandler) TicketDownload(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.URL.Query().Get("ticket"))
	if token == "" {
		writeError(w, "缺少下载凭证", http.StatusUnauthorized)
		return
	}
	ticket, ok := mountTickets.take(token)
	if !ok {
		writeError(w, "下载链接已过期，请刷新页面后重试", http.StatusUnauthorized)
		return
	}
	mount, ok := publicshare.MountByID(ticket.mountID)
	if !ok {
		writeError(w, "共享目录不存在", http.StatusNotFound)
		return
	}
	file, info, err := mount.OpenFile(ticket.path)
	if err != nil {
		publicShareError(w, err)
		return
	}
	defer file.Close()

	name := info.Name()
	if r.URL.Query().Get("view") == "1" {
		w.Header().Set("Content-Disposition", inlineDisposition(name))
	} else {
		w.Header().Set("Content-Disposition", attachmentDisposition(name))
	}
	w.Header().Set("Cache-Control", "private, no-store")
	http.ServeContent(w, r, name, info.ModTime(), file)
}

// Download handles GET .../mounts/{id}/download?path=.
func (h *PublicShareHandler) Download(w http.ResponseWriter, r *http.Request) {
	mount, ok := h.mountFor(r)
	if !ok {
		writeError(w, "共享目录不存在", http.StatusNotFound)
		return
	}
	rel := strings.TrimSpace(r.URL.Query().Get("path"))
	if rel == "" {
		writeError(w, "缺少文件路径", http.StatusBadRequest)
		return
	}

	// Public mounts stream directly; private mounts need a short-lived ticket.
	if !mount.IsPublic() {
		token := r.URL.Query().Get("ticket")
		if token == "" || !mountTickets.consume(token, mount.ID, rel) {
			writeError(w, "下载链接已过期，请刷新页面后重试", http.StatusUnauthorized)
			return
		}
	}

	file, info, err := mount.OpenFile(rel)
	if err != nil {
		publicShareError(w, err)
		return
	}
	defer file.Close()

	name := info.Name()
	if r.URL.Query().Get("view") == "1" {
		w.Header().Set("Content-Disposition", inlineDisposition(name))
	} else {
		w.Header().Set("Content-Disposition", attachmentDisposition(name))
	}
	w.Header().Set("Cache-Control", "private, no-store")
	http.ServeContent(w, r, name, info.ModTime(), file)
}

// Upload handles POST .../mounts/{id}/upload (multipart "file").
func (h *PublicShareHandler) Upload(w http.ResponseWriter, r *http.Request) {
	mount, ok := h.mountFor(r)
	if !ok {
		writeError(w, "共享目录不存在", http.StatusNotFound)
		return
	}
	if !h.canCreate(r, mount) {
		writeError(w, "该共享目录没有写入权限", http.StatusForbidden)
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, h.maxUpload+(32<<20))
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeError(w, "上传数据无效或超过大小限制", http.StatusBadRequest)
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, "缺少上传文件", http.StatusBadRequest)
		return
	}
	defer file.Close()

	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" && header != nil {
		name = header.Filename
	}
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	overwrite := r.URL.Query().Get("overwrite") == "1"
	written, err := mount.SaveFile(r.URL.Query().Get("path"), name, io.LimitReader(file, h.maxUpload), overwrite)
	if err != nil {
		publicShareError(w, err)
		return
	}
	publicshare.InvalidateMount(mount.ID)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]interface{}{"status": "ok", "name": name, "size": written})
}

type mountPathRequest struct {
	Path string `json:"path"`
	Name string `json:"name"`
}

// Mkdir handles POST .../mounts/{id}/mkdir.
func (h *PublicShareHandler) Mkdir(w http.ResponseWriter, r *http.Request) {
	mount, ok := h.mountFor(r)
	if !ok {
		writeError(w, "共享目录不存在", http.StatusNotFound)
		return
	}
	if !h.canCreate(r, mount) {
		writeError(w, "该共享目录没有写入权限", http.StatusForbidden)
		return
	}
	var req mountPathRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "请求格式无效", http.StatusBadRequest)
		return
	}
	if err := mount.Mkdir(req.Path, strings.TrimSpace(req.Name)); err != nil {
		publicShareError(w, err)
		return
	}
	publicshare.InvalidateMount(mount.ID)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// Delete handles POST .../mounts/{id}/delete.
func (h *PublicShareHandler) Delete(w http.ResponseWriter, r *http.Request) {
	mount, ok := h.mountFor(r)
	if !ok {
		writeError(w, "共享目录不存在", http.StatusNotFound)
		return
	}
	if !h.canWrite(r, mount) {
		writeError(w, "该共享目录没有写入权限", http.StatusForbidden)
		return
	}
	var req mountPathRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "请求格式无效", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Path) == "" {
		writeError(w, "不能删除共享目录根路径", http.StatusBadRequest)
		return
	}
	if err := mount.Remove(req.Path); err != nil {
		publicShareError(w, err)
		return
	}
	publicshare.InvalidateMount(mount.ID)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// inlineDisposition keeps a preview in the browser tab.
func inlineDisposition(filename string) string {
	return "inline; filename*=UTF-8''" + urlEncode(filename)
}

func urlEncode(v string) string {
	var b strings.Builder
	for _, c := range []byte(v) {
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '.' || c == '-' || c == '_' {
			b.WriteByte(c)
			continue
		}
		b.WriteString("%")
		b.WriteString(strings.ToUpper(strconv.FormatInt(int64(c)>>4, 16)))
		b.WriteString(strings.ToUpper(strconv.FormatInt(int64(c)&0xf, 16)))
	}
	return b.String()
}
