package handlers

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/abdullaabdullazade/freedrive/internal/adminsettings"
	"github.com/abdullaabdullazade/freedrive/internal/appctl"
	"github.com/abdullaabdullazade/freedrive/internal/publicshare"
)

// SystemHandler exposes the runtime configuration file and the restart action
// so an admin can change the port or the published directories from the web UI.
type SystemHandler struct {
	dataDir string
}

// NewSystemHandler creates the system handler.
func NewSystemHandler(dataDir string) *SystemHandler {
	return &SystemHandler{dataDir: dataDir}
}

// GetConfig handles GET /api/v1/admin/system/config.
func (h *SystemHandler) GetConfig(w http.ResponseWriter, r *http.Request) {
	cfg := publicshare.Get()
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"config_path": publicshare.ConfigPath(),
		"data_dir":    h.dataDir,
		"port":        cfg.Port,
		"language":    cfg.Language,
		"mounts":      nonNilMounts(cfg.Mounts),
		"site_url":    strings.TrimRight(adminsettings.SiteURL(), "/"),
	})
}

// SaveConfig handles POST /api/v1/admin/system/config.
func (h *SystemHandler) SaveConfig(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Port   int                 `json:"port"`
		Mounts []publicshare.Mount `json:"mounts"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "请求格式无效", http.StatusBadRequest)
		return
	}

	previous := publicshare.Get()
	next := previous
	if req.Port > 0 {
		next.Port = req.Port
	}
	if req.Mounts != nil {
		// Keep IDs stable when only the permission or the name changed, so
		// public links to a shared directory keep working.
		known := map[string]string{}
		for _, m := range previous.Mounts {
			known[publicshare.PathKey(m.Path)] = m.ID
		}
		for i := range req.Mounts {
			if strings.TrimSpace(req.Mounts[i].ID) == "" {
				if id, ok := known[publicshare.PathKey(req.Mounts[i].Path)]; ok {
					req.Mounts[i].ID = id
				}
			}
		}
		next.Mounts = req.Mounts
	}
	if err := publicshare.Save(next); err != nil {
		writeError(w, err.Error(), http.StatusBadRequest)
		return
	}

	saved := publicshare.Get()
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"status":           "ok",
		"config_path":      publicshare.ConfigPath(),
		"port":             saved.Port,
		"language":         saved.Language,
		"mounts":           nonNilMounts(saved.Mounts),
		"restart_required": saved.Port != previous.Port,
	})
}

// Restart handles POST /api/v1/admin/system/restart. The response is sent
// first, then the process shuts down and relaunches itself.
func (h *SystemHandler) Restart(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]interface{}{"status": "restarting"})
	if f, ok := w.(http.Flusher); ok {
		f.Flush()
	}
	go func() {
		time.Sleep(400 * time.Millisecond)
		if !appctl.RequestRestart() {
			return
		}
	}()
}

func nonNilMounts(mounts []publicshare.Mount) []publicshare.Mount {
	if mounts == nil {
		return []publicshare.Mount{}
	}
	return mounts
}

// ConfigFileName is the base name shown in the admin UI.
func (h *SystemHandler) ConfigFileName() string {
	return filepath.Base(publicshare.ConfigPath())
}
