package handlers

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/abdullaabdullazade/freedrive/internal/repository"
	"github.com/go-chi/chi/v5"
)

// GroupHandler manages user groups (permission profiles).
type GroupHandler struct {
	groupRepo repository.GroupRepository
	userRepo  repository.UserRepository
}

// NewGroupHandler creates a new group handler.
func NewGroupHandler(groupRepo repository.GroupRepository, userRepo repository.UserRepository) *GroupHandler {
	return &GroupHandler{groupRepo: groupRepo, userRepo: userRepo}
}

// List handles GET /api/v1/admin/groups
func (h *GroupHandler) List(w http.ResponseWriter, r *http.Request) {
	groups, err := h.groupRepo.List(r.Context())
	if err != nil {
		writeError(w, "failed to list groups", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{
		"groups":      groups,
		"permissions": domain.AllCapabilities,
	})
}

// Create handles POST /api/v1/admin/groups
func (h *GroupHandler) Create(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name        string   `json:"name"`
		Description string   `json:"description"`
		Permissions []string `json:"permissions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		writeError(w, "group name is required", http.StatusBadRequest)
		return
	}
	existing, err := h.groupRepo.GetByName(r.Context(), name)
	if err != nil {
		writeError(w, "failed to validate group name", http.StatusInternalServerError)
		return
	}
	if existing != nil {
		writeError(w, "a group with this name already exists", http.StatusConflict)
		return
	}

	group := &domain.UserGroup{
		Name:        name,
		Description: strings.TrimSpace(req.Description),
		Permissions: domain.NormalizeCapabilities(req.Permissions),
	}
	if err := h.groupRepo.Create(r.Context(), group); err != nil {
		writeError(w, "failed to create group", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusCreated, group)
}

// Update handles PATCH /api/v1/admin/groups/{id}
func (h *GroupHandler) Update(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	group, err := h.groupRepo.GetByID(r.Context(), id)
	if err != nil {
		writeError(w, "failed to load group", http.StatusInternalServerError)
		return
	}
	if group == nil {
		writeError(w, "group not found", http.StatusNotFound)
		return
	}

	var req struct {
		Name        *string   `json:"name"`
		Description *string   `json:"description"`
		Permissions *[]string `json:"permissions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}

	if req.Name != nil {
		name := strings.TrimSpace(*req.Name)
		if name == "" {
			writeError(w, "group name is required", http.StatusBadRequest)
			return
		}
		if !strings.EqualFold(name, group.Name) {
			existing, err := h.groupRepo.GetByName(r.Context(), name)
			if err != nil {
				writeError(w, "failed to validate group name", http.StatusInternalServerError)
				return
			}
			if existing != nil && existing.ID != group.ID {
				writeError(w, "a group with this name already exists", http.StatusConflict)
				return
			}
		}
		group.Name = name
	}
	if req.Description != nil {
		group.Description = strings.TrimSpace(*req.Description)
	}
	if req.Permissions != nil {
		group.Permissions = domain.NormalizeCapabilities(*req.Permissions)
	}

	if err := h.groupRepo.Update(r.Context(), group); err != nil {
		writeError(w, "failed to update group", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, group)
}

// Delete handles DELETE /api/v1/admin/groups/{id}. Members move to the default
// group so no account silently loses every permission.
func (h *GroupHandler) Delete(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if id == domain.DefaultGroupID {
		writeError(w, "the default group cannot be deleted", http.StatusBadRequest)
		return
	}
	group, err := h.groupRepo.GetByID(r.Context(), id)
	if err != nil {
		writeError(w, "failed to load group", http.StatusInternalServerError)
		return
	}
	if group == nil {
		writeError(w, "group not found", http.StatusNotFound)
		return
	}
	if err := h.groupRepo.Delete(r.Context(), id); err != nil {
		writeError(w, err.Error(), http.StatusBadRequest)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
