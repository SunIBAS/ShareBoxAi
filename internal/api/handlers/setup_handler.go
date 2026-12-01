package handlers

import (
	"encoding/json"
	"net/http"
	"net/mail"
	"strings"

	"github.com/abdullaabdullazade/freedrive/internal/publicshare"
	"github.com/abdullaabdullazade/freedrive/internal/repository"
	"github.com/abdullaabdullazade/freedrive/internal/service"
)

// SetupHandler implements the first-run wizard. The admin account is created
// in the browser after the binary starts, never during installation.
type SetupHandler struct {
	authService *service.AuthService
	userRepo    repository.UserRepository
}

// NewSetupHandler creates the setup handler.
func NewSetupHandler(authService *service.AuthService, userRepo repository.UserRepository) *SetupHandler {
	return &SetupHandler{authService: authService, userRepo: userRepo}
}

// Status handles GET /api/v1/setup/status.
func (h *SetupHandler) Status(w http.ResponseWriter, r *http.Request) {
	count, err := h.userRepo.Count(r.Context())
	if err != nil {
		writeError(w, "无法读取用户数量", http.StatusInternalServerError)
		return
	}
	language := publicshare.Get().Language
	if language == "" {
		language = "zh-CN"
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"required": count == 0,
		"language": language,
	})
}

// Create handles POST /api/v1/setup/admin.
func (h *SetupHandler) Create(w http.ResponseWriter, r *http.Request) {
	count, err := h.userRepo.Count(r.Context())
	if err != nil {
		writeError(w, "无法读取用户数量", http.StatusInternalServerError)
		return
	}
	if count > 0 {
		writeError(w, "管理员已存在，请在登录页登录", http.StatusConflict)
		return
	}

	var req struct {
		Username string `json:"username"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "请求格式无效", http.StatusBadRequest)
		return
	}

	username := strings.TrimSpace(req.Username)
	if len([]rune(username)) < 2 || len([]rune(username)) > 64 {
		writeError(w, "用户名长度需为 2-64 个字符", http.StatusBadRequest)
		return
	}
	if len(req.Password) < 8 {
		writeError(w, "密码至少需要 8 个字符", http.StatusBadRequest)
		return
	}
	if len(req.Password) > 200 {
		writeError(w, "密码过长", http.StatusBadRequest)
		return
	}

	email := strings.ToLower(strings.TrimSpace(req.Email))
	if email == "" {
		email = "admin@freedrive.local"
	} else if _, err := mail.ParseAddress(email); err != nil {
		writeError(w, "邮箱格式不正确", http.StatusBadRequest)
		return
	}

	// Register grants the admin role because this is the first account.
	if _, err := h.authService.Register(r.Context(), email, username, req.Password, ""); err != nil {
		writeError(w, "创建管理员失败: "+err.Error(), http.StatusBadRequest)
		return
	}

	tokens, user, err := h.authService.Login(r.Context(), email, req.Password, service.DeviceInfo{
		DeviceID:   strings.TrimSpace(r.Header.Get("X-Device-Id")),
		DeviceName: "浏览器",
		DeviceType: "web",
		UserAgent:  r.UserAgent(),
		IPAddress:  clientIP(r),
	})
	if err != nil {
		// The account exists; the browser can sign in normally.
		writeJSON(w, http.StatusOK, map[string]interface{}{"status": "ok", "email": email})
		return
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"status":        "ok",
		"access_token":  tokens.AccessToken,
		"refresh_token": tokens.RefreshToken,
		"expires_in":    tokens.ExpiresIn,
		"user":          user,
	})
}

func clientIP(r *http.Request) string {
	if ip := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); ip != "" {
		if i := strings.Index(ip, ","); i > 0 {
			return strings.TrimSpace(ip[:i])
		}
		return ip
	}
	host := r.RemoteAddr
	if i := strings.LastIndex(host, ":"); i > 0 {
		host = host[:i]
	}
	return strings.Trim(host, "[]")
}
