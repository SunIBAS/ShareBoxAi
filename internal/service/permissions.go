package service

import (
	"context"

	"github.com/abdullaabdullazade/freedrive/internal/domain"
	"github.com/abdullaabdullazade/freedrive/internal/repository"
)

// EffectiveCapabilities returns the permissions an account actually holds and
// annotates the user with the group name and resolved list for API responses.
//
// Order of precedence, as configured by an administrator:
//  1. administrators implicitly hold every permission;
//  2. every user inherits the complete permission set of their group;
//  3. an administrator may additionally grant single permissions to one user
//     (extra permissions) without touching the group.
//
// Extra permissions only ever add capabilities; revoking one requires changing
// the group or moving the user to another group.
func EffectiveCapabilities(ctx context.Context, user *domain.User, groups repository.GroupRepository) []string {
	if user == nil {
		return nil
	}
	var groupPerms []string
	if groups != nil && user.GroupID != "" {
		group, err := groups.GetByID(ctx, user.GroupID)
		if err == nil && group != nil {
			groupPerms = group.Permissions
			user.GroupName = group.Name
		}
	}
	user.Permissions = domain.ResolveCapabilities(user.Role, groupPerms, user.ExtraPermissions)
	return user.Permissions
}
