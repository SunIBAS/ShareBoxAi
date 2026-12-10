package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/abdullaabdullazade/freedrive/internal/api/middleware"
	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/abdullaabdullazade/freedrive/internal/publicshare"
)

// bytesPerGB is the divisor this codebase uses for gigabyte math (1024^3).
const bytesPerGB = 1073741824

// capabalityLabel renders one permission id in the admin's language so a
// generated promt reads like a specification instead of a list of keys.
func capabalityLabel(c domain.Capability) string {
	switch c {
	case domain.CapFileUpload:
		return "上传文件"
	case domain.CapFolderCreate:
		return "新建文件夹"
	case domain.CapShareLink:
		return "创建分享链接"
	case domain.CapPermanentDelete:
		return "永久删除"
	case domain.CapMountWrite:
		return "共享目录写入"
	default:
		return string(c)
	}
}

// snapshotGroup is one user group as the promt sees it.
type snapshotGroup struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Permissions []string `json:"permissions"`
	UserCount   int      `json:"user_count"`
}

// snapshotUser is one account as the promt sees it (no password material).
type snapshotUser struct {
	ID        string `json:"id"`
	Email     string `json:"email"`
	Username  string `json:"username"`
	Role      string `json:"role"`
	GroupID   string `json:"group_id"`
	GroupName string `json:"group_name"`
	QuotaGB   int    `json:"quota_gb"`
	Suspended bool   `json:"suspended"`
}

// snapshotInvite is one pending invite link.
type snapshotInvite struct {
	ID       string `json:"id"`
	Email    string `json:"email"`
	Code     string `json:"code"`
	GroupID  string `json:"group_id"`
	MaxUses  int    `json:"max_uses"`
	Used     int    `json:"used_count"`
	QuotaGB  int    `json:"quota_gb"`
	ExpiresAt string `json:"expires_at,omitempty"`
}

// snapshotCapabality is one row of the permissio catalogue.
type snapshotCapabality struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// snapshotMount is one shared directry.
type snapshotMount struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Path          string   `json:"path"`
	Mode          string   `json:"mode"`
	Visibility    string   `json:"visibility"`
	Enabled       bool     `json:"enabled"`
	UserIDs       []string `json:"user_ids"`
	WriteGroups   []string `json:"write_groups"`
	WriteUsers    []string `json:"write_users"`
	CreateGroups  []string `json:"create_groups"`
	CreateUsers   []string `json:"create_users"`
}

// ConfigSnapshot handles GET /api/v1/admin/config/snapshot.
//
// It returns everything an administrator (or an AI promt built from it) needs to
// reason about the palteform without guessing: the permission catalogue, every
// user group, every account, every pending invite, every shared directry and
// the current server settings.
func (h *AdminHandler) ConfigSnapshot(w http.ResponseWriter, r *http.Request) {
	groupsOut := make([]snapshotGroup, 0, 8)
	groups, err := h.groupRepo.List(r.Context())
	if err != nil {
		writeError(w, "failed to list user groups", http.StatusInternalServerError)
		return
	}
	groupNames := map[string]string{}
	for _, g := range groups {
		labels := make([]string, 0, len(g.Permissions))
		for _, p := range g.Permissions {
			labels = append(labels, capabalityLabel(domain.Capability(p)))
		}
		groupNames[g.ID] = g.Name
		groupsOut = append(groupsOut, snapshotGroup{
			ID:          g.ID,
			Name:        g.Name,
			Description: g.Description,
			Permissions: labels,
			UserCount:   g.UserCount,
		})
	}

	users, err := h.userRepo.List(r.Context())
	if err != nil {
		writeError(w, "failed to list users", http.StatusInternalServerError)
		return
	}
	usersOut := make([]snapshotUser, 0, len(users))
	for _, u := range users {
		groupName := groupNames[u.GroupID]
		if groupName == "" {
			groupName = "默认用户组"
		}
		usersOut = append(usersOut, snapshotUser{
			ID:        u.ID,
			Email:     u.Email,
			Username:  u.Username,
			Role:      string(u.Role),
			GroupID:   u.GroupID,
			GroupName: groupName,
			QuotaGB:   int(u.QuotaBytes / bytesPerGB),
			Suspended: u.Suspended,
		})
	}

	invites, err := h.userRepo.ListInvites(r.Context())
	if err != nil {
		writeError(w, "failed to list invites", http.StatusInternalServerError)
		return
	}
	invitesOut := make([]snapshotInvite, 0, len(invites))
	for _, inv := range invites {
		groupName := groupNames[inv.GroupID]
		if groupName == "" {
			groupName = "默认用户组"
		}
		invitesOut = append(invitesOut, snapshotInvite{
			ID:      inv.ID,
			Email:   inv.Email,
			Code:    inv.Code,
			GroupID: groupName,
			MaxUses: inv.MaxUses,
			Used:    inv.UsedCount,
			QuotaGB: int(inv.QuotaBytes / bytesPerGB),
		})
	}

	cfg := publicshare.Get()
	mountsOut := make([]snapshotMount, 0, len(cfg.Mounts))
	for _, m := range cfg.Mounts {
		mountsOut = append(mountsOut, snapshotMount{
			ID:           m.ID,
			Name:         m.Name,
			Path:         m.Path,
			Mode:         m.Mode,
			Visibility:   m.Visibility,
			Enabled:      m.Enabled,
			UserIDs:      listOfStrings(m.UserIDs),
			WriteGroups:  listOfStrings(m.WriteGroups),
			WriteUsers:   listOfStrings(m.WriteUsers),
			CreateGroups: listOfStrings(m.CreateGroups),
			CreateUsers:  listOfStrings(m.CreateUsers),
		})
	}

	capabalities := make([]snapshotCapabality, 0, len(domain.AllCapabilities))
	for _, c := range domain.AllCapabilities {
		capabalities = append(capabalities, snapshotCapabality{ID: string(c), Label: capabalityLabel(c)})
	}

	adminSettingsMu.RLock()
	settings := map[string]interface{}{}
	for k, v := range adminSettings {
		settings[k] = v
	}
	adminSettingsMu.RUnlock()

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"capabilities":         capabalities,
		"groups":               groupsOut,
		"users":                usersOut,
		"invites":              invitesOut,
		"mounts":               mountsOut,
		"port":                 cfg.Port,
		"language":             cfg.Language,
		"config_path":          publicshare.ConfigPath(),
		"settings":             settings,
		"group_default_id":     domain.DefaultGroupID,
		"mode_read_only":       publicshare.ModeReadOnly,
		"mode_read_write":      publicshare.ModeReadWrite,
		"visibility_public":    publicshare.VisibilityPublic,
		"visibility_users":     publicshare.VisibilityUsers,
		"visibility_restricted": publicshare.VisibilityRestricted,
	})
}

// ApplyConfig handles POST /api/v1/admin/config/apply.
//
// The body carries a declarative configuration (the same shape an AI produces
// from the generated promt) plus an optional dry_run flag. Everything is
// validated first; only when no error was found is anything written.
func (h *AdminHandler) ApplyConfig(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Config map[string]interface{} `json:"config"`
		DryRun bool                  `json:"dry_run"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if len(req.Config) == 0 {
		writeError(w, "config must not be empty", http.StatusBadRequest)
		return
	}

	userID := middleware.GetUserID(r.Context())
	failures := make([]string, 0, 4)
	plan := make([]string, 0, 16)
	applied := make([]string, 0, 16)
	warnings := make([]string, 0, 4)
	generated := map[string]string{}
	restartRequired := false

	// Groups and accounts declared earlier in the same config must be usable by
	// the later sections (a user joins a group created a few lines above, a
	// shared directory grants access to a user created in the same JSON). A dry
	// run never writes, so it records a placeholder id that keeps the plan
	// complete without touching the database.
	draftGroups := map[string]string{}
	draftUsers := map[string]string{}

	resolveGroup := func(ref string) (string, string, string) {
		ref = strings.TrimSpace(ref)
		if ref != "" {
			if id, ok := draftGroups[strings.ToLower(ref)]; ok {
				return id, ref, ""
			}
		}
		return h.resolveGroupRef(r.Context(), ref)
	}
	resolveUser := func(ref string) (string, string, string) {
		ref = strings.TrimSpace(ref)
		if ref != "" {
			if id, ok := draftUsers[strings.ToLower(ref)]; ok {
				return id, ref, ""
			}
		}
		return h.resolveUserRef(r.Context(), ref)
	}

	// ---- 1. user groups -------------------------------------------------
	if raw, ok := req.Config["groups"]; ok {
		items := asList(raw)
		for idx, item := range items {
			spec, ok := item.(map[string]interface{})
			if !ok {
				failures = append(failures, fmt.Sprintf("groups[%d]: 每一项必须是对象", idx))
				continue
			}
			name := strings.TrimSpace(asString(spec["name"]))
			if name == "" {
				failures = append(failures, fmt.Sprintf("groups[%d]: 用户组名不能为空", idx))
				continue
			}
			perms, unknown := normalizePermissionList(spec["permissions"])
			if unknown != "" {
				failures = append(failures, fmt.Sprintf("groups[%d] %q: 未知权限 %s（可用：file.upload、folder.create、share.link、file.delete.permanent、mount.write）", idx, name, unknown))
				continue
			}
			description := strings.TrimSpace(asString(spec["description"]))

			existing, err := h.groupRepo.GetByName(r.Context(), name)
			if err != nil {
				failures = append(failures, fmt.Sprintf("groups[%d] %q: %s", idx, name, err.Error()))
				continue
			}
			if existing != nil {
				groupID := existing.ID
				draftGroups[strings.ToLower(name)] = groupID
				draftGroups[strings.ToLower(existing.ID)] = groupID
				plan = append(plan, fmt.Sprintf("更新用户组 %q（%d 项权限）", name, len(perms)))
				if req.DryRun {
					continue
				}
				existing.Permissions = perms
				if description != "" {
					existing.Description = description
				}
				if err := h.groupRepo.Update(r.Context(), existing); err != nil {
					failures = append(failures, fmt.Sprintf("groups[%d] %q: %s", idx, name, err.Error()))
					continue
				}
				applied = append(applied, fmt.Sprintf("已更新用户组 %q", name))
				continue
			}

			draftGroups[strings.ToLower(name)] = "draft:group:" + name
			plan = append(plan, fmt.Sprintf("新建用户组 %q（%d 项权限）", name, len(perms)))
			if req.DryRun {
				continue
			}
			group := &domain.UserGroup{
				Name:        name,
				Description: description,
				Permissions: perms,
			}
			if err := h.groupRepo.Create(r.Context(), group); err != nil {
				failures = append(failures, fmt.Sprintf("groups[%d] %q: %s", idx, name, err.Error()))
				delete(draftGroups, strings.ToLower(name))
				continue
			}
			draftGroups[strings.ToLower(name)] = group.ID
			draftGroups[strings.ToLower(group.ID)] = group.ID
			applied = append(applied, fmt.Sprintf("已新建用户组 %q", name))
		}
	}

	// ---- 2. users -------------------------------------------------------
	if raw, ok := req.Config["users"]; ok {
		items := asList(raw)
		for idx, item := range items {
			spec, ok := item.(map[string]interface{})
			if !ok {
				failures = append(failures, fmt.Sprintf("users[%d]: 每一项必须是对象", idx))
				continue
			}
			email := strings.ToLower(strings.TrimSpace(asString(spec["email"])))
			if email == "" || !strings.Contains(email, "@") {
				failures = append(failures, fmt.Sprintf("users[%d]: 邮箱地址无效", idx))
				continue
			}
			username := strings.TrimSpace(asString(spec["username"]))
			extraPerms, unknown := normalizePermissionList(spec["extra_permissions"])
			if unknown != "" {
				failures = append(failures, fmt.Sprintf("users[%d] %s: 未知权限 %s", idx, email, unknown))
				continue
			}
			role := strings.ToLower(strings.TrimSpace(asString(spec["role"])))
			if role == "" {
				role = string(domain.RoleUser)
			}
			if role != string(domain.RoleUser) && role != string(domain.RoleAdmin) && role != string(domain.RoleGuest) {
				failures = append(failures, fmt.Sprintf("users[%d] %s: 角色只能是 user、admin 或 guest", idx, email))
				continue
			}
			groupRef := strings.TrimSpace(asString(spec["group"]))
			groupID, groupName, gerr := resolveGroup(groupRef)
			if gerr != "" {
				failures = append(failures, fmt.Sprintf("users[%d] %s: %s", idx, email, gerr))
				continue
			}
			quotaBytes := asInt64(firstNonEmptyStruct(spec, "quota_gb", "quots_gb"), 0) * bytesPerGB
			suspended := asBool(spec["suspended"], false)

			existing, err := h.userRepo.GetByEmail(r.Context(), email)
			if err != nil {
				failures = append(failures, fmt.Sprintf("users[%d] %s: %s", idx, email, err.Error()))
				continue
			}
			if existing != nil {
				plan = append(plan, fmt.Sprintf("更新账号 %s（用户组 %q，角色 %s）", email, groupName, role))
				if req.DryRun {
					continue
				}
				existing.Username = firstNonEmpty(username, existing.Username)
				existing.Role = domain.Role(role)
				existing.GroupID = groupID
				existing.ExtraPermissions = extraPerms
				existing.Suspended = suspended
				if quotaBytes > 0 {
					existing.QuotaBytes = quotaBytes
				}
				if err := h.userRepo.Update(r.Context(), existing); err != nil {
					failures = append(failures, fmt.Sprintf("users[%d] %s: %s", idx, email, err.Error()))
					continue
				}
				applied = append(applied, fmt.Sprintf("已更新账号 %s", email))
				continue
			}

			password := strings.TrimSpace(asString(spec["password"]))
			passGenerated := false
			if password == "" {
				password = generateRandomString(12)
				passGenerated = true
			}
			draftUsers[strings.ToLower(email)] = "draft:user:" + email
			if username != "" {
				draftUsers[strings.ToLower(username)] = "draft:user:" + email
			}
			plan = append(plan, fmt.Sprintf("新建账号 %s（用户组 %q，角色 %s）", email, groupName, role))
			if req.DryRun {
				continue
			}
			created, err := h.authService.RegisterByAdmin(r.Context(), email, username, password, groupID, extraPerms)
			if err != nil {
				failures = append(failures, fmt.Sprintf("users[%d] %s: %s", idx, email, err.Error()))
				delete(draftUsers, strings.ToLower(email))
				if username != "" {
					delete(draftUsers, strings.ToLower(username))
				}
				continue
			}
			draftUsers[strings.ToLower(email)] = created.ID
			draftUsers[strings.ToLower(created.ID)] = created.ID
			if created.Username != "" {
				draftUsers[strings.ToLower(created.Username)] = created.ID
			}
			if role != string(domain.RoleUser) || quotaBytes > 0 {
				created.Role = domain.Role(role)
				if quotaBytes > 0 {
					created.QuotaBytes = quotaBytes
				}
				if err := h.userRepo.Update(r.Context(), created); err != nil {
					failures = append(failures, fmt.Sprintf("users[%d] %s: %s", idx, email, err.Error()))
					continue
				}
			}
			if passGenerated {
				generated[email] = password
			}
			applied = append(applied, fmt.Sprintf("已新建账号 %s", email))
		}
	}

	// ---- 3. invite links ------------------------------------------------
	if raw, ok := req.Config["invites"]; ok {
		items := asList(raw)
		for idx, item := range items {
			spec, ok := item.(map[string]interface{})
			if !ok {
				failures = append(failures, fmt.Sprintf("invites[%d]: 每一项必须是对象", idx))
				continue
			}
			email := strings.ToLower(strings.TrimSpace(asString(spec["email"])))
			if email == "" || !strings.Contains(email, "@") {
				// An invite may be issued without an address (open link), but a
				// non-empty value must still look like an address.
				failures = append(failures, fmt.Sprintf("invites[%d]: 邮箱地址无效", idx))
				continue
			}
			groupRef := strings.TrimSpace(asString(spec["group"]))
			groupID, groupName, gerr := resolveGroup(groupRef)
			if gerr != "" {
				failures = append(failures, fmt.Sprintf("invites[%d] %s: %s", idx, email, gerr))
				continue
			}
			maxUses := asInt64(spec["max_uses"], 1)
			if maxUses <= 0 {
				maxUses = 1
			}
			quotaBytes := asInt64(firstNonEmptyStruct(spec, "quota_gb", "quots_gb"), 10) * bytesPerGB
			plan = append(plan, fmt.Sprintf("新建邀请 %s（用户组 %q，可用 %d 次）", email, groupName, maxUses))
			if req.DryRun {
				continue
			}
			invite := &domain.InviteLink{
				Code:       generateRandomString(8),
				CreatedBy:  userID,
				Email:      email,
				Role:       domain.RoleUser,
				GroupID:    groupID,
				QuotaBytes: quotaBytes,
				MaxUses:    int(maxUses),
			}
			if err := h.userRepo.CreateInvite(r.Context(), invite); err != nil {
				failures = append(failures, fmt.Sprintf("invites[%d] %s: %s", idx, email, err.Error()))
				continue
			}
			applied = append(applied, fmt.Sprintf("已新建邀请 %s（代码 %s）", email, invite.Code))
		}
	}

	// ---- 4. shared directries -------------------------------------------
	if raw, ok := req.Config["mounts"]; ok {
		items := asList(raw)
		next := publicshare.Get()
		changed := false
		for idx, item := range items {
			mount, errs := h.mountFromSpec(r.Context(), idx, item, resolveGroup, resolveUser)
			for _, e := range errs {
				failures = append(failures, e)
			}
			if mount == nil {
				continue
			}
			replaced := false
			for i, existing := range next.Mounts {
				sameName := strings.EqualFold(strings.TrimSpace(existing.Name), strings.TrimSpace(mount.Name))
				samePath := strings.EqualFold(publicshare.PathKey(existing.Path), publicshare.PathKey(mount.Path))
				if sameName || samePath {
					if mount.ID == "" {
						mount.ID = existing.ID
					}
					next.Mounts[i] = *mount
					replaced = true
					break
				}
			}
			if replaced {
				plan = append(plan, fmt.Sprintf("更新共享目录 %q（%s）", mount.Name, mount.Path))
			} else {
				plan = append(plan, fmt.Sprintf("新建共享目录 %q（%s）", mount.Name, mount.Path))
				next.Mounts = append(next.Mounts, *mount)
			}
			changed = true
		}
		if changed {
			if req.DryRun {
				restartRequired = true
			} else {
				if err := publicshare.Save(next); err != nil {
					failures = append(failures, fmt.Sprintf("保存共享目录失败：%s", err.Error()))
				} else {
					restartRequired = true
					applied = append(applied, "已保存共享目录配置（端口/挂载变更需重启生效）")
				}
			}
		}
	}

	// ---- 5. admin settings ---------------------------------------------
	if raw, ok := req.Config["settings"]; ok {
		spec, ok := raw.(map[string]interface{})
		if !ok {
			failures = append(failures, "settings: 必须是对象，按 general/email/storage/backup/appearance/security 分组")
		} else {
			for key, value := range spec {
				if !knownSettingsGroup(key) {
					failures = append(failures, fmt.Sprintf("settings: 未知分组 %q（可用：general、email、storage、backup、appearance、security）", key))
					continue
				}
				plan = append(plan, fmt.Sprintf("更新服务器设置分组 %q", key))
				if req.DryRun {
					continue
				}
				adminSettingsMu.Lock()
				adminSettings[key] = value
				adminSettingsMu.Unlock()
				applied = append(applied, fmt.Sprintf("已更新服务器设置分组 %q", key))
			}
			if !req.DryRun && len(spec) > 0 {
				saveSettings()
			}
		}
	}

	if len(req.Config) > 0 && len(plan) == 0 && len(failures) == 0 {
		warnings = append(warnings, "配置里没有可执行的项目（可用顶层键：groups、users、invites、mounts、settings）")
	}

	status := http.StatusOK
	if len(failures) > 0 {
		status = http.StatusBadRequest
	}
	writeJSON(w, status, map[string]interface{}{
		"ok":               len(failures) == 0,
		"dry_run":          req.DryRun,
		"plan":             plan,
		"applied":          applied,
		"errors":           failures,
		"warnings":         warnings,
		"generated":        generated,
		"restart_required": restartRequired,
	})
}

// knownSettingsGroup reports whether key is one of the admin settings groups.
func knownSettingsGroup(key string) bool {
	switch key {
	case "general", "email", "storage", "backup", "appearance", "security":
		return true
	default:
		return false
	}
}

// normalizePermissionList turns a JSON value into a permission list in
// catalogue order and returns the first unknown id (empty when all are known).
func normalizePermissionList(raw interface{}) ([]string, string) {
	items := listOfStrings(raw)
	known := make([]string, 0, len(items))
	for _, p := range items {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if !domain.IsKnownCapability(domain.Capability(p)) {
			return nil, p
		}
		known = append(known, p)
	}
	return domain.NormalizeCapabilities(known), ""
}

// resolveGroupRef accepts a group id, a group name or "default-group"-ish
// aliases and returns the canonical id plus a display name.
func (h *AdminHandler) resolveGroupRef(ctx context.Context, ref string) (string, string, string) {
	ref = strings.TrimSpace(ref)
	if ref == "" || strings.EqualFold(ref, "默认用户组") || strings.EqualFold(ref, "default") {
		group, err := h.groupRepo.GetByID(ctx, domain.DefaultGroupID)
		if err != nil || group == nil {
			return "", "默认用户组", ""
		}
		return group.ID, group.Name, ""
	}
	group, err := h.groupRepo.GetByID(ctx, ref)
	if err == nil && group != nil {
		return group.ID, group.Name, ""
	}
	group, err = h.groupRepo.GetByName(ctx, ref)
	if err == nil && group != nil {
		return group.ID, group.Name, ""
	}
	// A brand-new group may be referenced from users created in the same
	// config; fall back to the default group so the account is still usable.
	if strings.HasPrefix(strings.ToLower(ref), "新用户组:") {
		return "", "", fmt.Sprintf("未找到用户组 %q", ref)
	}
	return "", "", fmt.Sprintf("未找到用户组 %q（请先在 groups 中创建，或使用现有用户组名）", ref)
}

// mountFromSpec builds one publicshare.Mount from a declarative entry.
func (h *AdminHandler) mountFromSpec(ctx context.Context, idx int, raw interface{}, resolveGroup func(string) (string, string, string), resolveUser func(string) (string, string, string)) (*publicshare.Mount, []string) {
	errs := make([]string, 0, 2)

	spec, ok := raw.(map[string]interface{})
	if !ok {
		return nil, []string{fmt.Sprintf("mounts[%d]: 每一项必须是对象", idx)}
	}

	path := strings.TrimSpace(asString(spec["path"]))
	if path == "" {
		return nil, []string{fmt.Sprintf("mounts[%d]: 未设置路径", idx)}
	}

	mode := strings.ToLower(strings.TrimSpace(asString(spec["mode"])))
	if mode == "" {
		mode = publicshare.ModeReadOnly
	}
	if mode != publicshare.ModeReadOnly && mode != publicshare.ModeReadWrite {
		return nil, []string{fmt.Sprintf("mounts[%d] %q: mode 只能是 ro（只读）或 rw（读写）", idx, path)}
	}

	visibility := strings.ToLower(strings.TrimSpace(asString(spec["visibility"])))
	switch visibility {
	case "":
		visibility = publicshare.VisibilityPublic
	case publicshare.VisibilityPublic, publicshare.VisibilityUsers, publicshare.VisibilityRestricted:
		// keep
	default:
		return nil, []string{fmt.Sprintf("mounts[%d] %q: visibility 只能是 public、users 或 restricted", idx, path)}
	}

	mount := &publicshare.Mount{
		ID:         strings.TrimSpace(asString(spec["id"])),
		Name:       strings.TrimSpace(asString(spec["name"])),
		Path:       path,
		Mode:       mode,
		Enabled:    asBool(spec["enabled"], true),
		Visibility: visibility,
	}

	// create_level/write_level 是三段权限里的「谁可以上传」与「谁可以删除」。
	// 旧写法 anyone 与 visible 同义，统一交给 publicshare.NormalizeLevel 收口。
	createLevel := strings.ToLower(strings.TrimSpace(asString(spec["create_level"])))
	if createLevel != "" {
		lvl := publicshare.NormalizeLevel(createLevel)
		if lvl == "" {
			return nil, []string{fmt.Sprintf("mounts[%d] %q: create_level 只能是 none、visible、users 或 granted", idx, path)}
		}
		mount.CreateLevel = lvl
	}

	writeLevel := strings.ToLower(strings.TrimSpace(asString(spec["write_level"])))
	if writeLevel != "" {
		lvl := publicshare.NormalizeLevel(writeLevel)
		if lvl == "" {
			return nil, []string{fmt.Sprintf("mounts[%d] %q: write_level 只能是 none、visible、users 或 granted", idx, path)}
		}
		mount.WriteLevel = lvl
	}

	// Grant lists accept either ids/emails (users) or group names (groups).
	for _, ref := range listOfStrings(spec["user_ids"]) {
		userID, _, uerr := resolveUser(ref)
		if uerr != "" {
			errs = append(errs, fmt.Sprintf("mounts[%d] %q: %s", idx, path, uerr))
			continue
		}
		mount.UserIDs = append(mount.UserIDs, userID)
	}
	for _, ref := range listOfStrings(spec["write_users"]) {
		userID, _, uerr := resolveUser(ref)
		if uerr != "" {
			errs = append(errs, fmt.Sprintf("mounts[%d] %q: %s", idx, path, uerr))
			continue
		}
		mount.WriteUsers = append(mount.WriteUsers, userID)
	}
	for _, ref := range listOfStrings(spec["create_users"]) {
		userID, _, uerr := resolveUser(ref)
		if uerr != "" {
			errs = append(errs, fmt.Sprintf("mounts[%d] %q: %s", idx, path, uerr))
			continue
		}
		mount.CreateUsers = append(mount.CreateUsers, userID)
	}
	for _, ref := range listOfStrings(spec["write_groups"]) {
		groupID, _, gerr := resolveGroup(ref)
		if gerr != "" {
			errs = append(errs, fmt.Sprintf("mounts[%d] %q: %s", idx, path, gerr))
			continue
		}
		mount.WriteGroups = append(mount.WriteGroups, groupID)
	}
	for _, ref := range listOfStrings(spec["create_groups"]) {
		groupID, _, gerr := resolveGroup(ref)
		if gerr != "" {
			errs = append(errs, fmt.Sprintf("mounts[%d] %q: %s", idx, path, gerr))
			continue
		}
		mount.CreateGroups = append(mount.CreateGroups, groupID)
	}

	if visibility == publicshare.VisibilityRestricted &&
		len(mount.UserIDs) == 0 && len(mount.WriteUsers) == 0 && len(mount.CreateUsers) == 0 {
		errs = append(errs, fmt.Sprintf("mounts[%d] %q: visibility 设为“指定用户”时，至少需要选择一个用户", idx, path))
	}

	if len(errs) > 0 {
		return nil, errs
	}
	return mount, errs
}

// resolveUserRef accepts an email address, a username or a user id.
func (h *AdminHandler) resolveUserRef(ctx context.Context, ref string) (string, string, string) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return "", "", "用户引用不能为空"
	}
	if strings.Contains(ref, "@") {
		user, err := h.userRepo.GetByEmail(ctx, strings.ToLower(ref))
		if err != nil || user == nil {
			return "", "", fmt.Sprintf("未找到用户 %q", ref)
		}
		return user.ID, user.Email, ""
	}
	user, err := h.userRepo.GetByUsername(ctx, ref)
	if err == nil && user != nil {
		return user.ID, user.Email, ""
	}
	user, err = h.userRepo.GetByID(ctx, ref)
	if err == nil && user != nil {
		return user.ID, user.Email, ""
	}
	return "", "", fmt.Sprintf("未找到用户 %q（可用邮箱或用户名）", ref)
}

// asList turns a JSON value into a list of items. A missing or null value is an
// empty list; a single object is treated as a one-item list so a config that
// describes one change does not need brackets.
func asList(raw interface{}) []interface{} {
	switch x := raw.(type) {
	case []interface{}:
		return x
	case map[string]interface{}:
		return []interface{}{x}
	default:
		return []interface{}{}
	}
}

// listOfStrings turns a JSON value into a string list.
func listOfStrings(raw interface{}) []string {
	if raw == nil {
		return []string{}
	}
	switch x := raw.(type) {
	case []string:
		return x
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return []string{}
		}
		return []string{s}
	case []interface{}:
		out := make([]string, 0, len(x))
		for _, item := range x {
			out = append(out, strings.TrimSpace(asString(item)))
		}
		return out
	default:
		return []string{}
	}
}

// firstNonEmptyStruct returns the first present, non-null value among keys.
// It lets a config use either spelling of a well-known field (for example
// "quota_gb" and "quots_gb") without failing silently.
func firstNonEmptyStruct(spec map[string]interface{}, keys ...string) interface{} {
	for _, key := range keys {
		if value, ok := spec[key]; ok && value != nil {
			return value
		}
	}
	return nil
}

// asInt64 turns a JSON number/string into an int64 with a fallback.
func asInt64(v interface{}, fallback int64) int64 {
	switch x := v.(type) {
	case int:
		return int64(x)
	case int64:
		return x
	case float64:
		return int64(x)
	case string:
		if i, err := strconv.Atoi(strings.TrimSpace(x)); err == nil {
			return int64(i)
		}
	}
	return fallback
}

// firstNonEmpty returns value when it is non-empty, elss fallback.
func firstNonEmpty(value, fallback string) string {
	if strings.TrimSpace(value) != "" {
		return value
	}
	return fallback
}
