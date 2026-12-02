package domain

import "time"

// Capability is something an account may do. A user's effective capabilities
// are the union of their group's permissions and the extra permissions an
// administrator granted to that user directly.
type Capability string

const (
	// CapFileUpload allows uploading files and opening resumable upload sessions.
	CapFileUpload Capability = "file.upload"
	// CapFolderCreate allows creating folders.
	CapFolderCreate Capability = "folder.create"
	// CapShareLink allows creating public share links.
	CapShareLink Capability = "share.link"
	// CapPermanentDelete allows permanently deleting files and folders.
	CapPermanentDelete Capability = "file.delete.permanent"
	// CapMountWrite allows writing inside shared mount directories.
	CapMountWrite Capability = "mount.write"
)

// DefaultGroupID is the group every new account joins. It is created by the
// database migration and holds every permission, so existing behaviour is
// unchanged until an administrator narrows a group down.
const DefaultGroupID = "default-group"

// AllCapabilities is every permission the system understands, in display order.
var AllCapabilities = []Capability{
	CapFileUpload,
	CapFolderCreate,
	CapShareLink,
	CapPermanentDelete,
	CapMountWrite,
}

// IsKnownCapability reports whether p is a permission the server enforces.
func IsKnownCapability(p Capability) bool {
	for _, known := range AllCapabilities {
		if known == p {
			return true
		}
	}
	return false
}

// NormalizeCapabilities drops unknown and duplicate entries, returning a stable
// list in AllCapabilities order so stored JSON does not drift.
func NormalizeCapabilities(in []string) []string {
	set := make(map[string]bool, len(in))
	for _, raw := range in {
		p := Capability(trimPermission(raw))
		if IsKnownCapability(p) {
			set[string(p)] = true
		}
	}
	out := make([]string, 0, len(set))
	for _, known := range AllCapabilities {
		if set[string(known)] {
			out = append(out, string(known))
		}
	}
	return out
}

func trimPermission(s string) string {
	for len(s) > 0 && (s[0] == ' ' || s[0] == '\t' || s[0] == '\n' || s[0] == '\r') {
		s = s[1:]
	}
	for len(s) > 0 {
		c := s[len(s)-1]
		if c != ' ' && c != '\t' && c != '\n' && c != '\r' {
			break
		}
		s = s[:len(s)-1]
	}
	return s
}

// ResolveCapabilities returns the effective permissions for an account: admins
// implicitly hold every permission, everyone else gets their group's
// permissions plus the extra permissions granted to the user directly.
func ResolveCapabilities(role Role, groupPerms, extraPerms []string) []string {
	if role == RoleAdmin {
		out := make([]string, 0, len(AllCapabilities))
		for _, p := range AllCapabilities {
			out = append(out, string(p))
		}
		return out
	}
	merged := make([]string, 0, len(groupPerms)+len(extraPerms))
	merged = append(merged, groupPerms...)
	merged = append(merged, extraPerms...)
	return NormalizeCapabilities(merged)
}

// HasCapability reports whether the effective permission list contains perm.
func HasCapability(effective []string, perm Capability) bool {
	for _, p := range effective {
		if p == string(perm) {
			return true
		}
	}
	return false
}

// UserGroup is a reusable permission profile. Users inherit every permission
// of their group; administrators may grant a user additional permissions
// without changing the group.
type UserGroup struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Permissions []string  `json:"permissions"`
	UserCount   int       `json:"user_count"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}
