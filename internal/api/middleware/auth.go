package middleware

import (
	"context"
	"net/http"
	"strings"

	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/abdullaabdullazade/freedrive/internal/publicshare"
	"github.com/abdullaabdullazade/freedrive/internal/repository"
	"github.com/abdullaabdullazade/freedrive/internal/service"
	"github.com/go-chi/chi/v5"
)

type contextKey string

const (
	UserIDKey       contextKey = "user_id"
	UserRoleKey     contextKey = "user_role"
	CapabilitiesKey contextKey = "user_permissions"
	UserEmailKey    contextKey = "user_email"
	GroupIDKey      contextKey = "user_group_id"
	UsernameKey     contextKey = "username"
	SessionIDKey    contextKey = "session_id"
)

// Auth returns middleware that validates JWT tokens and active sessions. The
// resolved effective permissions (group permissions plus per-user extras) are
// attached to the request context so handlers can enforce them.
func Auth(authService *service.AuthService, groups repository.GroupRepository) func(next http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			header := r.Header.Get("Authorization")
			if header == "" {
				http.Error(w, `{"error":"missing authorization header"}`, http.StatusUnauthorized)
				return
			}

			parts := strings.SplitN(header, " ", 2)
			if len(parts) != 2 || parts[0] != "Bearer" {
				http.Error(w, `{"error":"invalid authorization format"}`, http.StatusUnauthorized)
				return
			}

			claims, err := authService.ValidateAccessToken(parts[1])
			if err != nil {
				http.Error(w, `{"error":"invalid or expired token"}`, http.StatusUnauthorized)
				return
			}

			user, err := authService.ValidateSession(r.Context(), claims.SessionID, claims.UserID)
			if err != nil {
				http.Error(w, `{"error":"session expired"}`, http.StatusUnauthorized)
				return
			}

			deviceType := strings.ToLower(strings.TrimSpace(r.Header.Get("X-Device-Type")))
			if deviceType == domain.DeviceTypeMobile {
				authService.SyncSessionDeviceMeta(r.Context(), claims.SessionID, service.DeviceInfo{
					DeviceType: domain.DeviceTypeMobile,
					DeviceName: strings.TrimSpace(r.Header.Get("X-Device-Name")),
				})
			}

			permissions := service.EffectiveCapabilities(r.Context(), user, groups)

			ctx := context.WithValue(r.Context(), UserIDKey, user.ID)
			ctx = context.WithValue(ctx, UserRoleKey, user.Role)
			ctx = context.WithValue(ctx, CapabilitiesKey, permissions)
			ctx = context.WithValue(ctx, UserEmailKey, user.Email)
			ctx = context.WithValue(ctx, GroupIDKey, user.GroupID)
			ctx = context.WithValue(ctx, UsernameKey, user.Username)
			ctx = context.WithValue(ctx, SessionIDKey, claims.SessionID)

			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// RequireAdmin returns middleware that restricts access to admin users.
func RequireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		role, ok := r.Context().Value(UserRoleKey).(domain.Role)
		if !ok || role != domain.RoleAdmin {
			http.Error(w, `{"error":"admin access required"}`, http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// GetUserID extracts the user ID from the request context.
func GetUserID(ctx context.Context) string {
	if v, ok := ctx.Value(UserIDKey).(string); ok {
		return v
	}
	return ""
}

// GetGroupID extracts the account's primary group ID from the request context.
func GetGroupID(ctx context.Context) string {
	if v, ok := ctx.Value(GroupIDKey).(string); ok {
		return v
	}
	return ""
}

// GetUserRole extracts the user role from the request context.
func GetUserRole(ctx context.Context) domain.Role {
	if v, ok := ctx.Value(UserRoleKey).(domain.Role); ok {
		return v
	}
	return ""
}

// GetPermissions returns the effective permissions resolved for the request.
func GetCapabilities(ctx context.Context) []string {
	if v, ok := ctx.Value(CapabilitiesKey).([]string); ok {
		return v
	}
	return nil
}

// HasPermission reports whether the request's account holds perm.
func HasCapability(ctx context.Context, perm domain.Capability) bool {
	return domain.HasCapability(GetCapabilities(ctx), perm)
}

// denyMountWrite answers a mount-scoped request the account may not perform.
func denyMountWrite(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusForbidden)
	w.Write([]byte(`{"error":"permission denied: ` + string(domain.CapMountWrite) + `"}`))
}

// RequireMountCreate lets uploads and folder creation through when the mount's
// own upload setting admits the account. The per-directory choice is
// authoritative: administrators always pass, everyone else is decided by the
// directory (visibility first, then the upload level, where a delete grantee
// always uploads too).
func RequireMountCreate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mountID := chi.URLParam(r, "id")
		if mount, ok := publicshare.MountByID(mountID); ok {
			userID := GetUserID(r.Context())
			isAdmin := GetUserRole(r.Context()) == domain.RoleAdmin
			if mount.CanCreate(isAdmin, userID == "", userID, GetGroupID(r.Context())) {
				next.ServeHTTP(w, r)
				return
			}
		}
		denyMountWrite(w)
	})
}

// RequireMountDelete lets deletes through when the mount's own delete setting
// admits the account. A create-only grantee is rejected, so a group may upload
// without being allowed to remove files.
func RequireMountDelete(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mountID := chi.URLParam(r, "id")
		if mount, ok := publicshare.MountByID(mountID); ok {
			userID := GetUserID(r.Context())
			isAdmin := GetUserRole(r.Context()) == domain.RoleAdmin
			if mount.CanWrite(isAdmin, userID == "", userID, GetGroupID(r.Context())) {
				next.ServeHTTP(w, r)
				return
			}
		}
		denyMountWrite(w)
	})
}

// RequireMountWrite is kept for callers that mean a full write grant.
func RequireMountWrite(next http.Handler) http.Handler {
	return RequireMountDelete(next)
}

// RequireCapability rejects requests whose account lacks perm.
func RequireCapability(perm domain.Capability) func(next http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !HasCapability(r.Context(), perm) {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusForbidden)
				w.Write([]byte(`{"error":"permission denied: ` + string(perm) + `"}`))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// GetSessionID extracts the session ID from the request context.
func GetSessionID(ctx context.Context) string {
	if v, ok := ctx.Value(SessionIDKey).(string); ok {
		return v
	}
	return ""
}
